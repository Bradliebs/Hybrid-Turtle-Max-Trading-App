export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-response';
import {
  AdvisorProviderSchema,
  getMonthlyUsageSummary,
  getOpenRouterConfig,
  recordAdvisorUsage,
} from '@/lib/advisor/store';
import { callAdvisorModel, type OpenRouterMessage } from '@/lib/advisor/openrouter-client';
import { INTELLIGENT_INVESTING_SYSTEM_PROMPT } from '@/lib/advisor/system-prompt';
import { buildAdvisorLiveContext, formatLiveContextForPrompt } from '@/lib/advisor/market-context';
import { extractTradeProposals } from '@/lib/advisor/trade-proposal';
import { extractScorecards } from '@/lib/advisor/scorecard';

const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(12_000),
      })
    )
    .min(1)
    .max(24),
  tickers: z.array(z.string().trim().min(1).max(16)).max(6).optional(),
  providerOverride: AdvisorProviderSchema.optional(),
  modelOverride: z.string().trim().min(1).max(120).optional(),
  webSearch: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid chat payload');
    }

    const config = await getOpenRouterConfig();
    const activeProvider = parsed.data.providerOverride ?? config.provider;

    if (activeProvider === 'openrouter' && !config.apiKey) {
      return apiError(
        400,
        'OPENROUTER_NOT_CONFIGURED',
        'OpenRouter API key is not configured yet. Add your key in Settings (/advisor/settings), set OPENROUTER_API_KEY in .env, or switch provider to Ollama.'
      );
    }

    const liveContext = await buildAdvisorLiveContext({
      extraTickers: parsed.data.tickers,
      includeBenchmarks: true,
    });

    const contextBlock = formatLiveContextForPrompt(liveContext);
    const messages: OpenRouterMessage[] = [
      { role: 'system', content: INTELLIGENT_INVESTING_SYSTEM_PROMPT },
      { role: 'system', content: contextBlock },
      ...parsed.data.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const completion = await callAdvisorModel({
      provider: activeProvider,
      apiKey: config.apiKey,
      openRouterModel:
        activeProvider === 'openrouter' && parsed.data.modelOverride
          ? parsed.data.modelOverride
          : config.model,
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel:
        activeProvider === 'ollama' && parsed.data.modelOverride
          ? parsed.data.modelOverride
          : config.ollamaModel,
      messages,
      temperature: 0.2,
      maxTokens: 8192,
      timeoutMs: 90_000,
      webSearch: activeProvider === 'openrouter' && Boolean(parsed.data.webSearch),
    });

    await recordAdvisorUsage({
      provider: activeProvider,
      promptTokens: completion.usage.promptTokens,
      completionTokens: completion.usage.completionTokens,
      costUsd: completion.usage.costUsd ?? null,
      webSearch: activeProvider === 'openrouter' && Boolean(parsed.data.webSearch),
    });

    const [monthlyUsage] = await Promise.all([getMonthlyUsageSummary()]);
    const proposals = extractTradeProposals(completion.content);
    const scorecards = extractScorecards(completion.content);

    return NextResponse.json({
      ok: true,
      provider: activeProvider,
      reply: completion.content,
      proposals,
      scorecards,
      citations: completion.citations ?? [],
      webSearchUsed: activeProvider === 'openrouter' && Boolean(parsed.data.webSearch),
      model: completion.model,
      usage: completion.usage,
      monthlyUsage,
      groundedAtUtc: liveContext.fetchedAtUtc,
      marketRegime: liveContext.marketRegime,
      verifiedTickers: liveContext.requestedTickers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI provider chat failed';
    return apiError(502, 'ADVISOR_MODEL_ERROR', message);
  }
}
