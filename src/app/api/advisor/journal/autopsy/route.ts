export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { apiError } from '@/lib/api-response';
import {
  getMonthlyUsageSummary,
  getOpenRouterConfig,
  listDecisionJournal,
  recordAdvisorUsage,
} from '@/lib/advisor/store';
import { fetchVerifiedTickerSnapshot } from '@/lib/advisor/market-context';
import { callAdvisorModel } from '@/lib/advisor/openrouter-client';

export async function POST() {
  try {
    const entries = await listDecisionJournal();
    if (entries.length === 0) {
      return apiError(400, 'EMPTY_JOURNAL', 'Log at least one Decision Journal entry before running an autopsy.');
    }

    const config = await getOpenRouterConfig();
    if (config.provider === 'openrouter' && !config.apiKey) {
      return apiError(400, 'OPENROUTER_NOT_CONFIGURED', 'Configure OpenRouter or Ollama in /advisor/settings first.');
    }

    const uniqueTickers = Array.from(new Set(entries.slice(0, 15).map((e) => e.ticker))).slice(0, 10);
    const [snaps, vwrlSnap] = await Promise.all([
      Promise.all(uniqueTickers.map((t) => fetchVerifiedTickerSnapshot(t))),
      fetchVerifiedTickerSnapshot('VWRL.L'),
    ]);

    const priceMap = new Map<string, { price: number; priceDisplay: string; asOfDate: string }>();
    for (let i = 0; i < uniqueTickers.length; i += 1) {
      const s = snaps[i];
      if (s) priceMap.set(uniqueTickers[i], { price: s.price, priceDisplay: s.priceDisplay, asOfDate: s.asOfDate });
    }

    const lines = entries.slice(0, 20).map((e) => {
      const live = priceMap.get(e.ticker);
      const driftPct =
        live && e.entryPrice && e.entryPrice > 0
          ? `${(((live.price / e.entryPrice) - 1) * 100).toFixed(1)}% since logged price`
          : 'no entry price logged';
      return `- [${e.createdAt.slice(0, 10)}] ${e.ticker} (${e.classification}) | Decision: ${e.decision} | Score: ${e.score ?? 'n/a'} | Logged entry: ${e.entryPrice ?? 'n/a'} | Live: ${live ? `${live.priceDisplay} (${live.asOfDate}, ${driftPct})` : 'n/a'} | Realised GBP: ${e.netReturnGbp != null ? `£${e.netReturnGbp.toFixed(2)}` : 'open/unreviewed'} | Thesis: ${e.thesis.slice(0, 180)} | Lessons: ${e.lessons || 'none yet'}`;
    });

    const prompt = `Conduct a brutally honest Decision Journal Autopsy (Section 14 & 16 of Intelligent Investing & Trading).
Benchmark reference: VWRL.L is currently ${vwrlSnap ? `${vwrlSnap.priceDisplay} (1m ${vwrlSnap.return1mPct ?? 'n/a'}%, 6m ${vwrlSnap.return6mPct ?? 'n/a'}%)` : 'unavailable'}.

JOURNAL ENTRIES (${entries.length} total, showing up to 20 most recent):
${lines.join('\n')}

Deliver:
1. Decision Quality vs Outcome: Separate good process from luck (did WAIT/AVOID calls save capital? Did BUY calls beat VWRL.L?).
2. Pattern Detection: Recurring strengths and blind spots across classifications (CORE vs GROWTH vs TACTICAL).
3. Concrete 3-Bullet Playbook Update: What to KEEP, what to STOP, and one measurable habit to improve next month.`;

    const completion = await callAdvisorModel({
      provider: config.provider,
      apiKey: config.apiKey,
      openRouterModel: config.model,
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: config.ollamaModel,
      messages: [
        {
          role: 'system',
          content:
            'You are an objective portfolio performance auditor. Grade decision quality independently of short-term luck, never invent missing history, and be concise and direct.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.2,
      maxTokens: 3072,
      timeoutMs: 75_000,
    });

    await recordAdvisorUsage({
      provider: config.provider,
      promptTokens: completion.usage.promptTokens,
      completionTokens: completion.usage.completionTokens,
      costUsd: completion.usage.costUsd ?? null,
    });

    const monthlyUsage = await getMonthlyUsageSummary();

    return NextResponse.json({
      ok: true,
      model: completion.model,
      autopsy: completion.content,
      entriesAnalyzed: Math.min(entries.length, 20),
      monthlyUsage,
      generatedAtUtc: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Decision journal autopsy failed';
    return apiError(502, 'JOURNAL_AUTOPSY_ERROR', message);
  }
}
