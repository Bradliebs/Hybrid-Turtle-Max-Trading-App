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
import { callAdvisorModel } from '@/lib/advisor/openrouter-client';
import { INTELLIGENT_INVESTING_SYSTEM_PROMPT } from '@/lib/advisor/system-prompt';
import { buildAdvisorLiveContext, formatLiveContextForPrompt } from '@/lib/advisor/market-context';
import { extractTradeProposals } from '@/lib/advisor/trade-proposal';
import { extractScorecards } from '@/lib/advisor/scorecard';

const committeeSchema = z.object({
  prompt: z.string().trim().min(3).max(4000),
  tickers: z.array(z.string().trim().min(1).max(16)).max(6).optional(),
  providerOverride: AdvisorProviderSchema.optional(),
  analystModel: z.string().trim().min(1).max(120).optional(),
  criticModel: z.string().trim().min(1).max(120).optional(),
  webSearch: z.boolean().optional(),
});

const CRITIC_SYSTEM_PROMPT = `You are the Devil's Advocate & Chief Risk Officer on an independent UK retail ISA investment committee.
Your ONLY job is to stress-test and try to KILL the Analyst's pitch below before real GBP capital is risked.
Rules:
1. Be ruthlessly sceptical. Hunt for valuation traps, concentration risk, FX fee drag (0.15%/side on non-GBP Trading 212 trades), earnings gap risk, missing evidence, and optimistic assumptions.
2. Never invent prices or data outside the provided verified context.
3. End with a clear Committee Risk Verdict: APPROVE WITH CONDITIONS, WAIT, or REJECT — and if the Analyst proposed a concrete trade or protective stop that survives your scrutiny (or needs a safer stop/smaller size), emit a revised \`\`\`trade-proposal\`\`\` JSON block. If it does NOT survive, emit NO trade-proposal block and recommend WAIT.`;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = committeeSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_COMMITTEE_REQUEST', parsed.error.issues[0]?.message || 'Invalid committee request');
    }

    const config = await getOpenRouterConfig();
    const provider = parsed.data.providerOverride ?? config.provider;
    if (provider === 'openrouter' && !config.apiKey) {
      return apiError(
        400,
        'OPENROUTER_NOT_CONFIGURED',
        'OpenRouter API key is required for the Multi-Model Committee (or switch provider to Ollama).'
      );
    }

    const analystModel =
      parsed.data.analystModel || (provider === 'ollama' ? config.ollamaModel : config.model);
    const criticModel =
      parsed.data.criticModel || (provider === 'ollama' ? config.ollamaModel : config.criticModel);
    const useWeb = provider === 'openrouter' && Boolean(parsed.data.webSearch);

    const liveContext = await buildAdvisorLiveContext({
      extraTickers: parsed.data.tickers,
      includeBenchmarks: true,
    });
    const contextBlock = formatLiveContextForPrompt(liveContext);

    // Pass 1: Lead Analyst builds the Bull/Base thesis + 100-Point Scorecard
    const analystRes = await callAdvisorModel({
      provider,
      apiKey: config.apiKey,
      openRouterModel: analystModel,
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: analystModel,
      messages: [
        { role: 'system', content: INTELLIGENT_INVESTING_SYSTEM_PROMPT },
        { role: 'system', content: contextBlock },
        {
          role: 'user',
          content: `${parsed.data.prompt}\n\nBe structured and concise: provide the Bull/Base thesis, a 100-point \`\`\`scorecard\`\`\` JSON block, and a \`\`\`trade-proposal\`\`\` block ONLY if an immediate action is clearly justified.`,
        },
      ],
      temperature: 0.2,
      maxTokens: 6144,
      timeoutMs: 90_000,
      webSearch: useWeb,
    });

    await recordAdvisorUsage({
      provider,
      promptTokens: analystRes.usage.promptTokens,
      completionTokens: analystRes.usage.completionTokens,
      costUsd: analystRes.usage.costUsd ?? null,
      webSearch: useWeb,
    });

    // Pass 2: Distinct Devil's Advocate model stress-tests the Analyst's pitch
    const criticRes = await callAdvisorModel({
      provider,
      apiKey: config.apiKey,
      openRouterModel: criticModel,
      ollamaBaseUrl: config.ollamaBaseUrl,
      ollamaModel: criticModel,
      messages: [
        { role: 'system', content: CRITIC_SYSTEM_PROMPT },
        { role: 'system', content: contextBlock },
        {
          role: 'user',
          content: `ORIGINAL USER REQUEST:\n${parsed.data.prompt}\n\nLEAD ANALYST (${analystRes.model}) PITCH:\n${analystRes.content}\n\nChallenge every assumption, expose the strongest Bear case and FX/risk flaws, and give the final Committee Risk Verdict.`,
        },
      ],
      temperature: 0.2,
      maxTokens: 4096,
      timeoutMs: 90_000,
      webSearch: false,
    });

    await recordAdvisorUsage({
      provider,
      promptTokens: criticRes.usage.promptTokens,
      completionTokens: criticRes.usage.completionTokens,
      costUsd: criticRes.usage.costUsd ?? null,
      webSearch: false,
    });

    const monthlyUsage = await getMonthlyUsageSummary();
    const analystProposals = extractTradeProposals(analystRes.content);
    const criticProposals = extractTradeProposals(criticRes.content);
    const scorecards = extractScorecards(analystRes.content);

    return NextResponse.json({
      ok: true,
      provider,
      webSearchUsed: useWeb,
      analyst: {
        model: analystRes.model,
        content: analystRes.content,
        citations: analystRes.citations ?? [],
        scorecards,
        proposals: analystProposals,
      },
      critic: {
        model: criticRes.model,
        content: criticRes.content,
        proposals: criticProposals,
      },
      // Prefer Critic-vetted proposals if provided, else Analyst proposals
      proposals: criticProposals.length > 0 ? criticProposals : analystProposals,
      scorecards,
      monthlyUsage,
      groundedAtUtc: liveContext.fetchedAtUtc,
      marketRegime: liveContext.marketRegime,
      verifiedTickers: liveContext.requestedTickers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Investment committee review failed';
    return apiError(502, 'COMMITTEE_ERROR', message);
  }
}
