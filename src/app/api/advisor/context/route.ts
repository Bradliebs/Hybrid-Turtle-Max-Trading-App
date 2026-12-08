export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-response';
import { buildAdvisorLiveContext } from '@/lib/advisor/market-context';
import {
  getMonthlyUsageSummary,
  getOpenRouterConfig,
  SUGGESTED_OLLAMA_MODELS,
  SUGGESTED_OPENROUTER_MODELS,
} from '@/lib/advisor/store';

export async function GET(request: NextRequest) {
  try {
    const tickersParam = request.nextUrl.searchParams.get('tickers') || '';
    const extraTickers = tickersParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const includeBenchmarks = request.nextUrl.searchParams.get('benchmarks') !== 'false';
    const forceBrokerRefresh = request.nextUrl.searchParams.get('refresh') === 'true';

    const [context, openRouter, monthlyUsage] = await Promise.all([
      buildAdvisorLiveContext({ extraTickers, includeBenchmarks, forceBrokerRefresh }),
      getOpenRouterConfig(),
      getMonthlyUsageSummary(),
    ]);

    return NextResponse.json({
      ok: true,
      context,
      monthlyUsage,
      openRouter: {
        provider: openRouter.provider,
        configured: openRouter.configured,
        openRouterConfigured: openRouter.openRouterConfigured,
        source: openRouter.source,
        maskedKey: openRouter.maskedKey,
        model: openRouter.model,
        criticModel: openRouter.criticModel,
        monthlySpendCapGbp: openRouter.monthlySpendCapGbp,
        ollamaBaseUrl: openRouter.ollamaBaseUrl,
        ollamaModel: openRouter.ollamaModel,
        activeModel: openRouter.activeModel,
        updatedAt: openRouter.updatedAt,
        suggestedModels: SUGGESTED_OPENROUTER_MODELS,
        suggestedOllamaModels: SUGGESTED_OLLAMA_MODELS,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build advisor context';
    return apiError(500, 'ADVISOR_CONTEXT_ERROR', message);
  }
}
