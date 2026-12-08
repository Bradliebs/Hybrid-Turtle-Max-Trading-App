/**
 * Rule-Bound AI Portfolio Autopilot Engine.
 *
 * Allows the OpenRouter / Ollama model to autonomously manage your Trading 212
 * portfolio STRICTLY within deterministic server-side rails that the model
 * cannot bypass:
 *   - Mode: ADVISORY (default, zero auto-orders), STOPS_ONLY (auto-place/raise
 *     protective stops on GROWTH/TACTICAL holdings), or FULL_AUTOPILOT (auto
 *     SET_STOP, SELL, and BUY within hard caps).
 *   - Hard caps: maxOrdersPerCycle, maxBuyGbpPerCycle, minBuyScore (default 75),
 *     blockBuysInBearishRegime, requireCriticApproval (2-model Devil's Advocate
 *     veto before any autonomous BUY/SELL), monotonic stops, 0 leverage, 2% max risk.
 */

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { sendAlert } from '@/lib/alert-service';
import {
  getMonthlyUsageSummary,
  getOpenRouterConfig,
  recordAdvisorUsage,
} from './store';
import { callAdvisorModel } from './openrouter-client';
import { INTELLIGENT_INVESTING_SYSTEM_PROMPT } from './system-prompt';
import { buildAdvisorLiveContext, formatLiveContextForPrompt } from './market-context';
import { extractTradeProposals, type TradeProposal } from './trade-proposal';
import { extractScorecards } from './scorecard';
import { executeAdvisorProposal, type AdvisorExecutionReceipt } from './executor';

export const AUTOPILOT_CONFIG_KEY = 'advisor.autopilot.v1';
export const AUTOPILOT_RUNS_KEY = 'advisor.autopilot.runs.v1';
export const AUTOPILOT_LOCK_KEY = 'advisor.autopilot.lock.v1';
const AUTOPILOT_LOCK_TTL_MS = 5 * 60_000;

export const AutopilotModeSchema = z.enum(['ADVISORY', 'STOPS_ONLY', 'FULL_AUTOPILOT']);
export type AutopilotMode = z.infer<typeof AutopilotModeSchema>;

export const AutopilotConfigSchema = z.object({
  mode: AutopilotModeSchema.default('ADVISORY'),
  maxOrdersPerCycle: z.number().int().min(1).max(5).default(2),
  maxBuyGbpPerCycle: z.number().min(5).max(5000).default(60),
  minBuyScore: z.number().int().min(65).max(95).default(75),
  requireCriticApproval: z.boolean().default(true),
  blockBuysInBearishRegime: z.boolean().default(true),
  useWebSearch: z.boolean().default(false),
  notifyTelegram: z.boolean().default(true),
  updatedAt: z.string().optional(),
});

export type AutopilotConfig = z.infer<typeof AutopilotConfigSchema>;

export interface AutopilotActionOutcome {
  proposal: TradeProposal;
  status: 'EXECUTED' | 'DRY_RUN_WOULD_EXECUTE' | 'BLOCKED' | 'VETOED_BY_CRITIC' | 'FAILED';
  reason: string;
  receipt?: AdvisorExecutionReceipt;
}

export interface AutopilotRunRecord {
  id: string;
  ranAtUtc: string;
  mode: AutopilotMode;
  dryRun: boolean;
  marketRegime: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  equityGbp: number;
  analystModel: string;
  criticModel: string | null;
  summary: string;
  outcomes: AutopilotActionOutcome[];
}

async function readSetting<T>(key: string): Promise<T | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  await prisma.appSetting.upsert({
    where: { key },
    update: { value: serialized },
    create: { key, value: serialized },
  });
}

export async function getAutopilotConfig(): Promise<AutopilotConfig> {
  const raw = await readSetting<unknown>(AUTOPILOT_CONFIG_KEY);
  const parsed = AutopilotConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : AutopilotConfigSchema.parse({});
}

export async function saveAutopilotConfig(
  patch: Partial<AutopilotConfig>
): Promise<AutopilotConfig> {
  const existing = await getAutopilotConfig();
  const merged = AutopilotConfigSchema.parse({
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
  await writeSetting(AUTOPILOT_CONFIG_KEY, merged);
  return merged;
}

export async function listAutopilotRuns(): Promise<AutopilotRunRecord[]> {
  const raw = await readSetting<unknown>(AUTOPILOT_RUNS_KEY);
  return Array.isArray(raw) ? (raw as AutopilotRunRecord[]) : [];
}

async function appendAutopilotRun(record: AutopilotRunRecord): Promise<void> {
  const existing = await listAutopilotRuns();
  await writeSetting(AUTOPILOT_RUNS_KEY, [record, ...existing].slice(0, 30));
}

export function shouldSendAutopilotTelegram(
  outcomes: readonly AutopilotActionOutcome[],
  dryRun: boolean,
  now: Date = new Date()
): boolean {
  if (dryRun || outcomes.length > 0) return true;
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  const londonHour = Number(hourStr);
  // Quiet mode: suppress midday "0 orders — staying patient" ping; always send evening (>=19:00 UK) summary
  return Number.isFinite(londonHour) && londonHour >= 19;
}

export function computeRolling24hAutopilotTotals(
  runs: readonly AutopilotRunRecord[],
  nowMs: number = Date.now()
): { ordersLast24h: number; buyGbpLast24h: number } {
  const cutoff = nowMs - 24 * 60 * 60 * 1000;
  let ordersLast24h = 0;
  let buyGbpLast24h = 0;
  for (const run of runs) {
    if (run.dryRun) continue;
    const t = Date.parse(run.ranAtUtc);
    if (!Number.isFinite(t) || t < cutoff) continue;
    for (const o of run.outcomes) {
      if (o.status === 'EXECUTED') {
        ordersLast24h += 1;
        if (o.proposal.action === 'BUY') {
          buyGbpLast24h += o.proposal.amountGbp ?? 0;
        }
      }
    }
  }
  return {
    ordersLast24h,
    buyGbpLast24h: Math.round(buyGbpLast24h * 100) / 100,
  };
}

async function acquireAutopilotLock(lockId: string): Promise<boolean> {
  const existing = await readSetting<{ lockId: string; acquiredAtMs: number }>(AUTOPILOT_LOCK_KEY);
  const now = Date.now();
  if (existing && now - existing.acquiredAtMs < AUTOPILOT_LOCK_TTL_MS) {
    return false;
  }
  await writeSetting(AUTOPILOT_LOCK_KEY, { lockId, acquiredAtMs: now });
  return true;
}

async function releaseAutopilotLock(lockId: string): Promise<void> {
  const existing = await readSetting<{ lockId: string; acquiredAtMs: number }>(AUTOPILOT_LOCK_KEY);
  if (existing?.lockId === lockId) {
    await writeSetting(AUTOPILOT_LOCK_KEY, null);
  }
}

/**
 * Pure deterministic policy gate evaluated BEFORE any Autopilot order touches
 * Trading 212. Exported for unit testing.
 */
export function evaluateAutopilotPolicyGate(input: {
  config: AutopilotConfig;
  proposal: TradeProposal;
  marketRegime: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  ordersExecutedThisCycle: number;
  buyGbpSpentThisCycle: number;
  scoreFromCard: number | null;
}): { allowed: boolean; reason: string } {
  const {
    config,
    proposal,
    marketRegime,
    ordersExecutedThisCycle,
    buyGbpSpentThisCycle,
    scoreFromCard,
  } = input;

  if (config.mode === 'ADVISORY') {
    return { allowed: false, reason: 'Autopilot mode is ADVISORY (automatic execution disabled).' };
  }

  if (config.mode === 'STOPS_ONLY' && proposal.action !== 'SET_STOP') {
    return {
      allowed: false,
      reason: `Autopilot mode is STOPS_ONLY (${proposal.action} requires manual confirmation or FULL_AUTOPILOT).`,
    };
  }

  if (ordersExecutedThisCycle >= config.maxOrdersPerCycle) {
    return {
      allowed: false,
      reason: `Reached hard limit of ${config.maxOrdersPerCycle} order(s) per cycle.`,
    };
  }

  if (proposal.action === 'SET_STOP' && proposal.classification === 'CORE') {
    return {
      allowed: false,
      reason: 'CORE long-term holdings stay stop-free by policy (managed by thesis review).',
    };
  }

  if (proposal.action === 'BUY') {
    if (proposal.classification === 'SPECULATIVE') {
      return {
        allowed: false,
        reason: 'SPECULATIVE buys always require explicit manual approval.',
      };
    }
    if (config.blockBuysInBearishRegime && marketRegime === 'BEARISH') {
      return {
        allowed: false,
        reason: 'Autonomous BUY blocked during BEARISH market regime (capital preservation).',
      };
    }
    const effectiveScore = proposal.score ?? scoreFromCard;
    if (effectiveScore == null || effectiveScore < config.minBuyScore) {
      return {
        allowed: false,
        reason: `BUY score (${effectiveScore ?? 'unscored'}) is below Autopilot minimum (${config.minBuyScore}/100).`,
      };
    }
    const buyAmt = proposal.amountGbp ?? 0;
    if (buyAmt <= 0) {
      return { allowed: false, reason: 'Autonomous BUY must specify a positive amountGbp.' };
    }
    if (buyGbpSpentThisCycle + buyAmt > config.maxBuyGbpPerCycle + 0.01) {
      return {
        allowed: false,
        reason: `BUY £${buyAmt.toFixed(2)} exceeds cycle budget (£${(config.maxBuyGbpPerCycle - buyGbpSpentThisCycle).toFixed(2)} remaining of £${config.maxBuyGbpPerCycle.toFixed(2)}).`,
      };
    }
  }

  return { allowed: true, reason: 'Passed deterministic Autopilot policy gates.' };
}

const AUTOPILOT_CRITIC_PROMPT = `You are the Chief Risk Officer & Devil's Advocate gating an autonomous UK Trading 212 ISA trade.
Review the proposed order against the verified live context and rules (capital preservation, no chasing, 0.5%-1% tactical risk, FX cost drag, concentration).
Respond in 3 concise sentences and end with an exact line:
VERDICT: APPROVE
or
VERDICT: VETO`;

export async function runAdvisorAutopilotCycle(options?: {
  dryRun?: boolean;
  focusPrompt?: string;
}): Promise<AutopilotRunRecord> {
  const [aiConfig, apConfig, monthlyUsage, priorRuns] = await Promise.all([
    getOpenRouterConfig(),
    getAutopilotConfig(),
    getMonthlyUsageSummary(),
    listAutopilotRuns(),
  ]);

  if (aiConfig.provider === 'openrouter' && !aiConfig.apiKey) {
    throw new Error('OpenRouter API key is not configured. Configure OpenRouter or Ollama in /advisor/settings.');
  }

  // Hard circuit breaker: refuse autonomous OpenRouter spend once monthly £ cap is reached
  if (aiConfig.provider === 'openrouter' && monthlyUsage.overCap) {
    const msg = `Autopilot paused: monthly OpenRouter spend (£${monthlyUsage.estimatedCostGbp.toFixed(2)}) reached your £${monthlyUsage.monthlySpendCapGbp.toFixed(2)} cap. Raise the cap or switch to local Ollama in /advisor/settings.`;
    if (apConfig.notifyTelegram) {
      await sendAlert({
        type: 'SYSTEM',
        title: 'AI Autopilot Paused — Monthly Spend Cap Reached',
        message: msg,
        priority: 'WARNING',
      });
    }
    throw new Error(msg);
  }

  const lockId = `lock_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const acquired = await acquireAutopilotLock(lockId);
  if (!acquired) {
    throw new Error('Another AI Autopilot cycle is already running. Wait a moment and try again.');
  }

  try {
    const dryRun = options?.dryRun ?? apConfig.mode === 'ADVISORY';
    const liveContext = await buildAdvisorLiveContext({
      includeBenchmarks: true,
      forceBrokerRefresh: true,
    });

    // Fail closed: never make live autonomous decisions on stale database fallback
    if (!dryRun && liveContext.brokerSyncSource !== 'live_t212') {
      const reason = `Autopilot aborted safely: live Trading 212 sync unavailable (${liveContext.brokerSyncNote || 'database_fallback'}). Refusing to trade on stale data.`;
      if (apConfig.notifyTelegram) {
        await sendAlert({
          type: 'BROKER_SYNC_FAILURE',
          title: 'AI Autopilot Aborted — Stale Broker Data',
          message: reason,
          priority: 'WARNING',
        });
      }
      throw new Error(reason);
    }

    const rolling24h = computeRolling24hAutopilotTotals(priorRuns);
    const contextBlock = formatLiveContextForPrompt(liveContext);

    const cyclePrompt =
      options?.focusPrompt?.trim() ||
      `Run a disciplined Autonomous Portfolio Management review of my live Trading 212 ISA (Autopilot mode: ${apConfig.mode}, rolling 24h limits: ${rolling24h.ordersLast24h}/${apConfig.maxOrdersPerCycle} orders used, £${rolling24h.buyGbpLast24h.toFixed(2)}/£${apConfig.maxBuyGbpPerCycle} buy budget used, min BUY score ${apConfig.minBuyScore}/100).
Note: Ignore the separate legacy breakout scanner's CAPITAL_PRESERVATION flag — you are operating under AI Portfolio Autopilot mode: ${apConfig.mode}.
Check:
1. Every open holding and its active broker stop: if any GROWTH or TACTICAL single stock lacks a protective stop or has risen enough to safely RATCHET UP its stop using verified ATR14 / 10d-20d support (at least 1.5% below current price), emit a \`\`\`trade-proposal\`\`\` with action "SET_STOP". Keep CORE index ETFs (e.g. VWRP.L) stop-free.
2. Any holding whose thesis or trend has broken: emit "SELL" only if clearly justified.
3. Available GBP free cash (£${(liveContext.account.isaCashGbp ?? 0).toFixed(2)}): if cash is small or no candidate scores >=${apConfig.minBuyScore}/100 with clean risk/reward, recommend WAIT and emit NO BUY block.
Emit \`\`\`scorecard\`\`\` blocks for any evaluated stock and \`\`\`trade-proposal\`\`\` blocks ONLY for concrete actions that strictly obey all rules.`;

    const analystRes = await callAdvisorModel({
      provider: aiConfig.provider,
      apiKey: aiConfig.apiKey,
      openRouterModel: aiConfig.model,
      ollamaBaseUrl: aiConfig.ollamaBaseUrl,
      ollamaModel: aiConfig.ollamaModel,
      messages: [
        { role: 'system', content: INTELLIGENT_INVESTING_SYSTEM_PROMPT },
        { role: 'system', content: contextBlock },
        { role: 'user', content: cyclePrompt },
      ],
      temperature: 0.2,
      maxTokens: 6144,
      timeoutMs: 90_000,
      webSearch: aiConfig.provider === 'openrouter' && apConfig.useWebSearch,
    });

    await recordAdvisorUsage({
      provider: aiConfig.provider,
      promptTokens: analystRes.usage.promptTokens,
      completionTokens: analystRes.usage.completionTokens,
      costUsd: analystRes.usage.costUsd ?? null,
      webSearch: aiConfig.provider === 'openrouter' && apConfig.useWebSearch,
    });

    const proposals = extractTradeProposals(analystRes.content);
    const scorecards = extractScorecards(analystRes.content);
    const scoreByTicker = new Map(scorecards.map((s) => [s.ticker, s.computedTotal]));

    const outcomes: AutopilotActionOutcome[] = [];
    let ordersExecuted = rolling24h.ordersLast24h;
    let buySpentGbp = rolling24h.buyGbpLast24h;
    let usedCriticModel: string | null = null;

    for (const proposal of proposals) {
      const gate = evaluateAutopilotPolicyGate({
        config: apConfig,
        proposal,
        marketRegime: liveContext.marketRegime,
        ordersExecutedThisCycle: ordersExecuted,
        buyGbpSpentThisCycle: buySpentGbp,
        scoreFromCard: scoreByTicker.get(proposal.ticker) ?? null,
      });

      if (!gate.allowed) {
        outcomes.push({ proposal, status: 'BLOCKED', reason: gate.reason });
        continue;
      }

      // 2-Model Critic Veto check on autonomous BUY / SELL (when enabled)
      if (apConfig.requireCriticApproval && (proposal.action === 'BUY' || proposal.action === 'SELL')) {
        const criticModel =
          aiConfig.provider === 'ollama' ? aiConfig.ollamaModel : aiConfig.criticModel;
        const criticRes = await callAdvisorModel({
          provider: aiConfig.provider,
          apiKey: aiConfig.apiKey,
          openRouterModel: criticModel,
          ollamaBaseUrl: aiConfig.ollamaBaseUrl,
          ollamaModel: criticModel,
          messages: [
            { role: 'system', content: AUTOPILOT_CRITIC_PROMPT },
            { role: 'system', content: contextBlock },
            {
              role: 'user',
              content: `PROPOSED AUTOPILOT ORDER:\n${JSON.stringify(proposal, null, 2)}\n\nLEAD ANALYST REASONING:\n${analystRes.content.slice(0, 2500)}`,
            },
          ],
          temperature: 0.1,
          maxTokens: 1024,
          timeoutMs: 60_000,
        });
        usedCriticModel = criticRes.model;
        await recordAdvisorUsage({
          provider: aiConfig.provider,
          promptTokens: criticRes.usage.promptTokens,
          completionTokens: criticRes.usage.completionTokens,
          costUsd: criticRes.usage.costUsd ?? null,
        });

        const approved = /\bVERDICT:\s*APPROVE\b/i.test(criticRes.content);
        if (!approved) {
          outcomes.push({
            proposal,
            status: 'VETOED_BY_CRITIC',
            reason: `Critic (${criticRes.model}) vetoed: ${criticRes.content.slice(0, 260)}`,
          });
          continue;
        }
      }

      if (dryRun) {
        outcomes.push({
          proposal,
          status: 'DRY_RUN_WOULD_EXECUTE',
          reason: `Dry run passed all policy gates (${apConfig.mode}). Would submit ${proposal.action} on Trading 212.`,
        });
        ordersExecuted += 1;
        if (proposal.action === 'BUY') buySpentGbp += proposal.amountGbp ?? 0;
        continue;
      }

      const execRes = await executeAdvisorProposal({
        proposal,
        confirmed: true,
        source: 'autopilot',
        sendTelegram: false, // Consolidated cycle summary sent below
      });

      if (execRes.ok) {
        outcomes.push({
          proposal,
          status: 'EXECUTED',
          reason: execRes.receipt.statusMessage,
          receipt: execRes.receipt,
        });
        ordersExecuted += 1;
        if (proposal.action === 'BUY') buySpentGbp += proposal.amountGbp ?? 0;
      } else {
        outcomes.push({
          proposal,
          status: 'FAILED',
          reason: execRes.error,
        });
      }
    }

    const record: AutopilotRunRecord = {
      id: `ap_${Date.now()}`,
      ranAtUtc: new Date().toISOString(),
      mode: apConfig.mode,
      dryRun,
      marketRegime: liveContext.marketRegime,
      equityGbp: liveContext.account.equityGbp,
      analystModel: analystRes.model,
      criticModel: usedCriticModel,
      summary: analystRes.content,
      outcomes,
    };

    await appendAutopilotRun(record);

    if (apConfig.notifyTelegram && shouldSendAutopilotTelegram(outcomes, dryRun)) {
      const executedCount = outcomes.filter((o) => o.status === 'EXECUTED').length;
      const outcomeLines =
        outcomes.length === 0
          ? ['No orders proposed — staying patient.']
          : outcomes.map(
              (o) =>
                `• [${o.status}] ${o.proposal.action} ${o.proposal.ticker}${o.proposal.stopPrice != null ? ` @ ${o.proposal.stopPrice}` : ''}: ${o.reason}`
            );
      const usage = await getMonthlyUsageSummary();
      await sendAlert({
        type: 'SYSTEM',
        title: `AI Autopilot ${dryRun ? '(Dry Run)' : `(${apConfig.mode})`} — £${liveContext.account.equityGbp.toFixed(2)} · ${executedCount} executed`,
        message: `${outcomeLines.join('\n')}\n\nRegime: ${liveContext.marketRegime} | Model: ${analystRes.model} | Monthly AI Spend: £${usage.estimatedCostGbp.toFixed(2)}/£${usage.monthlySpendCapGbp.toFixed(0)}`,
        priority: executedCount > 0 ? 'WARNING' : 'INFO',
      });
    }

    return record;
  } finally {
    await releaseAutopilotLock(lockId);
  }
}
