export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-response';
import {
  getMonthlyUsageSummary,
  getOpenRouterConfig,
  recordAdvisorUsage,
} from '@/lib/advisor/store';
import { callAdvisorModel } from '@/lib/advisor/openrouter-client';
import { INTELLIGENT_INVESTING_SYSTEM_PROMPT } from '@/lib/advisor/system-prompt';
import { buildAdvisorLiveContext, formatLiveContextForPrompt } from '@/lib/advisor/market-context';
import { sendAlert } from '@/lib/alert-service';
import { extractTradeProposals } from '@/lib/advisor/trade-proposal';

const briefingSchema = z.object({
  mode: z.enum(['evening', 'weekly']).default('evening'),
  sendTelegram: z.boolean().default(true),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = briefingSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_BRIEFING_REQUEST', 'Invalid briefing parameters');
    }

    const config = await getOpenRouterConfig();
    if (config.provider === 'openrouter' && !config.apiKey) {
      return apiError(400, 'OPENROUTER_NOT_CONFIGURED', 'Configure OpenRouter or Ollama in /advisor/settings first.');
    }

    const liveContext = await buildAdvisorLiveContext({
      includeBenchmarks: true,
      forceBrokerRefresh: true,
    });
    const contextBlock = formatLiveContextForPrompt(liveContext);

    const isWeekly = parsed.data.mode === 'weekly';
    const userPrompt = isWeekly
      ? `Generate a crisp Weekly Portfolio Review for Telegram (max 220 words, plain English, no fluff):
1. Account snapshot (Total GBP, Cash, P&L, Market Regime).
2. Each holding status (VWRP.L, WRB, BAB.L, etc.): thesis intact? Any upcoming earnings in the next 14 days? Any protective stop that can be safely RATCHETED UP (never lowered)?
3. Comparison vs VWRL.L / VUSA.L passive benchmarks.
4. One-line verdict: either "ALL CLEAR — stay patient, no trades needed this week" or the exact 1-2 actions to review in /advisor/portfolio. Emit \`\`\`trade-proposal\`\`\` ONLY if a stop ratchet or concrete action is genuinely warranted.`
      : `Generate a crisp Evening Briefing for Telegram (max 160 words, plain English, no fluff):
1. Portfolio snapshot & Market Regime.
2. Stop-loss check: are any non-CORE holdings unprotected or ready to ratchet a stop higher based on verified ATR14 / 10d-20d support?
3. 7-day Earnings / Catalyst Radar on held tickers.
4. Bottom line: either "NOTHING TO DO TONIGHT — stay patient" or the exact action to review in /advisor/portfolio. Emit \`\`\`trade-proposal\`\`\` ONLY if an action is warranted.`;

    const completion = await callAdvisorModel({
      provider: config.provider,
      apiKey: config.apiKey,
      openRouterModel: config.model,
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: config.ollamaModel,
      messages: [
        { role: 'system', content: INTELLIGENT_INVESTING_SYSTEM_PROMPT },
        { role: 'system', content: contextBlock },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      maxTokens: 2048,
      timeoutMs: 60_000,
    });

    await recordAdvisorUsage({
      provider: config.provider,
      promptTokens: completion.usage.promptTokens,
      completionTokens: completion.usage.completionTokens,
      costUsd: completion.usage.costUsd ?? null,
    });

    const proposals = extractTradeProposals(completion.content);
    const cleanTelegramText = completion.content
      .replace(/```(?:trade-proposal|scorecard)\s*[\s\S]*?```/gi, '')
      .trim()
      .slice(0, 3200);

    if (parsed.data.sendTelegram) {
      await sendAlert({
        type: isWeekly ? 'WEEKLY_SUMMARY' : 'SYSTEM',
        title: isWeekly
          ? `Weekly AI Portfolio Review (£${liveContext.account.equityGbp.toFixed(2)} · ${liveContext.marketRegime})`
          : `Evening AI Briefing (£${liveContext.account.equityGbp.toFixed(2)} · ${liveContext.marketRegime})`,
        message: cleanTelegramText,
        priority: proposals.length > 0 ? 'WARNING' : 'INFO',
      });
    }

    const monthlyUsage = await getMonthlyUsageSummary();

    return NextResponse.json({
      ok: true,
      mode: parsed.data.mode,
      telegramSent: parsed.data.sendTelegram,
      model: completion.model,
      briefing: completion.content,
      proposals,
      monthlyUsage,
      groundedAtUtc: liveContext.fetchedAtUtc,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI briefing';
    return apiError(502, 'BRIEFING_ERROR', message);
  }
}
