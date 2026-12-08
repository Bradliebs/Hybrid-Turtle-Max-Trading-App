export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-response';
import {
  AdvisorProviderSchema,
  getMonthlyUsageSummary,
  getOpenRouterConfig,
  saveOpenRouterConfig,
  SUGGESTED_OLLAMA_MODELS,
  SUGGESTED_OPENROUTER_MODELS,
} from '@/lib/advisor/store';
import {
  callAdvisorModel,
  fetchOllamaModels,
  fetchOpenRouterModels,
} from '@/lib/advisor/openrouter-client';
import { sendAlert } from '@/lib/alert-service';
import prisma from '@/lib/prisma';
import { ensureDefaultUser } from '@/lib/default-user';
import { isTelegramFromEnv } from '@/lib/secrets';

const updateSettingsSchema = z.object({
  provider: AdvisorProviderSchema.optional(),
  apiKey: z.string().trim().min(10, 'OpenRouter API key looks too short').max(300).optional(),
  clearApiKey: z.boolean().optional(),
  model: z.string().trim().min(2).max(120).optional(),
  criticModel: z.string().trim().min(2).max(120).optional(),
  monthlySpendCapGbp: z.number().min(0.5).max(500).optional(),
  ollamaBaseUrl: z.string().trim().url('Ollama Base URL must be a valid http(s) URL').max(200).optional(),
  ollamaModel: z.string().trim().min(1).max(120).optional(),
});

const testSettingsSchema = z.object({
  action: z.enum(['test', 'test_telegram']),
  provider: AdvisorProviderSchema.optional(),
  model: z.string().trim().min(2).max(120).optional(),
  ollamaBaseUrl: z.string().trim().url().max(200).optional(),
  ollamaModel: z.string().trim().min(1).max(120).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const config = await getOpenRouterConfig();
    const listModels = request.nextUrl.searchParams.get('listModels');

    if (listModels === 'openrouter') {
      const models = await fetchOpenRouterModels(config.apiKey);
      return NextResponse.json({ ok: true, provider: 'openrouter', models });
    }

    if (listModels === 'ollama') {
      const baseUrl = request.nextUrl.searchParams.get('ollamaBaseUrl')?.trim() || config.ollamaBaseUrl;
      const models = await fetchOllamaModels(baseUrl);
      return NextResponse.json({ ok: true, provider: 'ollama', models });
    }

    const userId = await ensureDefaultUser();
    const [userRow, monthlyUsage] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { telegramBotToken: true, telegramChatId: true },
      }),
      getMonthlyUsageSummary(),
    ]);
    const telegramConfigured = Boolean(
      isTelegramFromEnv() || (userRow?.telegramBotToken && userRow?.telegramChatId)
    );

    return NextResponse.json({
      ok: true,
      config: {
        provider: config.provider,
        configured: config.configured,
        openRouterConfigured: config.openRouterConfigured,
        source: config.source,
        maskedKey: config.maskedKey,
        model: config.model,
        criticModel: config.criticModel,
        monthlySpendCapGbp: config.monthlySpendCapGbp,
        ollamaBaseUrl: config.ollamaBaseUrl,
        ollamaModel: config.ollamaModel,
        activeModel: config.activeModel,
        updatedAt: config.updatedAt,
        telegramConfigured,
      },
      monthlyUsage,
      suggestedModels: SUGGESTED_OPENROUTER_MODELS,
      suggestedOllamaModels: SUGGESTED_OLLAMA_MODELS,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load AI provider settings';
    return apiError(502, 'ADVISOR_SETTINGS_LOAD_ERROR', message);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_SETTINGS', parsed.error.issues[0]?.message || 'Invalid settings payload');
    }

    const updated = await saveOpenRouterConfig(parsed.data);
    return NextResponse.json({ ok: true, config: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save AI provider settings';
    return apiError(500, 'ADVISOR_SETTINGS_SAVE_ERROR', message);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = testSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_TEST_REQUEST', 'Expected { action: "test" | "test_telegram" }');
    }

    if (parsed.data.action === 'test_telegram') {
      await sendAlert({
        type: 'SYSTEM',
        title: 'Intelligent Investing — Telegram Connected',
        message: 'Test alert from your Intelligent Investing & Trading AI Desk. Confirmed BUY, SELL, and SET_STOP executions will deliver here.',
        priority: 'INFO',
      });
      return NextResponse.json({
        ok: true,
        reply: 'Test Telegram message sent. Check your Telegram chat.',
      });
    }

    const config = await getOpenRouterConfig();
    const provider = parsed.data.provider ?? config.provider;
    if (provider === 'openrouter' && !config.apiKey) {
      return apiError(400, 'OPENROUTER_NOT_CONFIGURED', 'No OpenRouter API key configured to test.');
    }

    const result = await callAdvisorModel({
      provider,
      apiKey: config.apiKey,
      openRouterModel: parsed.data.model || config.model,
      ollamaBaseUrl: parsed.data.ollamaBaseUrl || config.ollamaBaseUrl,
      ollamaModel: parsed.data.ollamaModel || config.ollamaModel,
      messages: [
        { role: 'system', content: 'Respond concisely with "CONNECTED" and confirm your model identity.' },
        { role: 'user', content: 'Connectivity check.' },
      ],
      temperature: 0,
      maxTokens: 512,
      timeoutMs: 35_000,
    });

    return NextResponse.json({
      ok: true,
      provider,
      model: result.model,
      reply: result.content,
      usage: result.usage,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI provider connectivity test failed';
    return apiError(502, 'ADVISOR_TEST_FAILED', message);
  }
}
