/**
 * Persistent storage for the Intelligent Investing & Trading advisor
 * backed by the existing Prisma AppSetting table (zero schema migration).
 *
 * OpenRouter API keys are encrypted at rest using src/lib/crypto.ts.
 * Environment variable OPENROUTER_API_KEY takes priority over DB storage.
 */

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { decryptField, encryptField } from '@/lib/crypto';

export const OPENROUTER_CONFIG_KEY = 'advisor.openrouter.v1';
export const DECISION_JOURNAL_KEY = 'advisor.decisionJournal.v1';
export const CLASSIFICATIONS_KEY = 'advisor.classifications.v1';
export const USAGE_LEDGER_KEY = 'advisor.usage.v1';

export const DEFAULT_OPENROUTER_MODEL = 'anthropic/claude-fable-5.2';
export const DEFAULT_CRITIC_MODEL = 'openai/gpt-6.2-astra';
export const DEFAULT_MONTHLY_SPEND_CAP_GBP = 5.0;
export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
export const DEFAULT_OLLAMA_MODEL = 'llama3.1:8b';

export const AdvisorProviderSchema = z.enum(['openrouter', 'ollama']);
export type AdvisorProvider = z.infer<typeof AdvisorProviderSchema>;

export const SUGGESTED_OPENROUTER_MODELS = [
  { id: 'anthropic/claude-fable-5.2', label: 'Anthropic: Claude Fable 5.2 (anthropic/claude-fable-5.2)' },
  { id: 'openai/gpt-6.2-astra', label: 'OpenAI: GPT-6.2 Astra (openai/gpt-6.2-astra)' },
  { id: 'openai/gpt-6.2-sol', label: 'OpenAI: GPT-6.2 Sol (openai/gpt-6.2-sol)' },
  { id: 'google/gemini-4-neon', label: 'Google: Gemini 4 Neon (google/gemini-4-neon)' },
  { id: 'google/gemini-4-carbon', label: 'Google: Gemini 4 Carbon (google/gemini-4-carbon)' },
  { id: 'qwen/qwen4-max', label: 'Qwen: Qwen4 Max (qwen/qwen4-max)' },
] as const;

export const SUGGESTED_OLLAMA_MODELS = [
  { id: 'llama3.1:8b', label: 'Llama 3.1 8B (Fast Local)' },
  { id: 'qwen2.5:14b', label: 'Qwen 2.5 14B (Strong Reasoning)' },
  { id: 'deepseek-r1:14b', label: 'DeepSeek R1 14B' },
  { id: 'mistral:7b', label: 'Mistral 7B' },
  { id: 'gemma3:12b', label: 'Gemma 3 12B' },
] as const;

export const InvestmentClassificationSchema = z.enum([
  'CORE',
  'GROWTH',
  'TACTICAL',
  'SPECULATIVE',
]);
export type InvestmentClassification = z.infer<typeof InvestmentClassificationSchema>;

export const AdvisorDecisionSchema = z.enum([
  'BUY',
  'WAIT',
  'HOLD',
  'REDUCE',
  'SELL',
  'AVOID',
]);
export type AdvisorDecision = z.infer<typeof AdvisorDecisionSchema>;

export const DecisionJournalEntrySchema = z.object({
  id: z.string().min(1),
  createdAt: z.string().min(1),
  ticker: z.string().trim().min(1).max(20).transform((s) => s.toUpperCase()),
  name: z.string().trim().max(120).default(''),
  classification: InvestmentClassificationSchema,
  decision: AdvisorDecisionSchema,
  score: z.number().min(0).max(100).nullable().optional(),
  marketRegime: z.enum(['BULLISH', 'NEUTRAL', 'BEARISH']).default('NEUTRAL'),
  thesis: z.string().trim().min(1).max(3000),
  evidence: z.string().trim().max(3000).default(''),
  entryPrice: z.number().positive().nullable().optional(),
  stopLoss: z.number().positive().nullable().optional(),
  targetPrice: z.number().positive().nullable().optional(),
  positionSizeGbp: z.number().nonnegative().nullable().optional(),
  currency: z.string().trim().max(10).default('GBP'),
  expectedOutcome: z.string().trim().max(1000).default(''),
  risks: z.string().trim().max(1500).default(''),
  actualOutcome: z.string().trim().max(1500).default(''),
  netReturnGbp: z.number().nullable().optional(),
  lessons: z.string().trim().max(2000).default(''),
  reviewedAt: z.string().nullable().optional(),
});

export type DecisionJournalEntry = z.infer<typeof DecisionJournalEntrySchema>;

const StoredOpenRouterSchema = z.object({
  provider: AdvisorProviderSchema.default('openrouter'),
  encryptedApiKey: z.string().optional(),
  model: z.string().trim().min(1).default(DEFAULT_OPENROUTER_MODEL),
  criticModel: z.string().trim().min(1).default(DEFAULT_CRITIC_MODEL),
  monthlySpendCapGbp: z.number().min(0.5).max(500).default(DEFAULT_MONTHLY_SPEND_CAP_GBP),
  ollamaBaseUrl: z.string().trim().min(1).default(DEFAULT_OLLAMA_BASE_URL),
  ollamaModel: z.string().trim().min(1).default(DEFAULT_OLLAMA_MODEL),
  updatedAt: z.string().optional(),
});

export interface OpenRouterConfigPublic {
  provider: AdvisorProvider;
  configured: boolean;
  openRouterConfigured: boolean;
  source: 'env' | 'database' | 'none';
  maskedKey: string | null;
  model: string;
  criticModel: string;
  monthlySpendCapGbp: number;
  ollamaBaseUrl: string;
  ollamaModel: string;
  activeModel: string;
  updatedAt: string | null;
}

export interface MonthlyUsageSummary {
  monthKey: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  estimatedCostGbp: number;
  monthlySpendCapGbp: number;
  overCap: boolean;
}

export interface OpenRouterConfigResolved extends OpenRouterConfigPublic {
  apiKey: string | null;
}

export function maskSecret(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

async function readSettingJson<T>(key: string): Promise<T | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

async function writeSettingJson(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  await prisma.appSetting.upsert({
    where: { key },
    update: { value: serialized },
    create: { key, value: serialized },
  });
}

export async function getOpenRouterConfig(): Promise<OpenRouterConfigResolved> {
  const envKey = process.env.OPENROUTER_API_KEY?.trim() || '';
  const envModel = process.env.OPENROUTER_MODEL?.trim() || '';
  const envOllamaUrl = process.env.OLLAMA_BASE_URL?.trim() || '';
  const envOllamaModel = process.env.OLLAMA_MODEL?.trim() || '';

  const storedRaw = await readSettingJson<unknown>(OPENROUTER_CONFIG_KEY);
  const parsed = StoredOpenRouterSchema.safeParse(storedRaw);
  const stored = parsed.success ? parsed.data : null;

  let dbKey: string | null = null;
  if (stored?.encryptedApiKey) {
    try {
      dbKey = decryptField(stored.encryptedApiKey).trim() || null;
    } catch {
      dbKey = null;
    }
  }

  const provider: AdvisorProvider = stored?.provider ?? 'openrouter';
  const apiKey = envKey || dbKey || null;
  const source: 'env' | 'database' | 'none' = envKey
    ? 'env'
    : dbKey
      ? 'database'
      : 'none';
  const model = stored?.model || envModel || DEFAULT_OPENROUTER_MODEL;
  const criticModel =
    stored?.criticModel ||
    (model.startsWith('openai/') ? DEFAULT_OPENROUTER_MODEL : DEFAULT_CRITIC_MODEL);
  const monthlySpendCapGbp = stored?.monthlySpendCapGbp ?? DEFAULT_MONTHLY_SPEND_CAP_GBP;
  const ollamaBaseUrl = (stored?.ollamaBaseUrl || envOllamaUrl || DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, '');
  const ollamaModel = stored?.ollamaModel || envOllamaModel || DEFAULT_OLLAMA_MODEL;
  const openRouterConfigured = Boolean(apiKey);
  const configured = provider === 'ollama' ? Boolean(ollamaBaseUrl && ollamaModel) : openRouterConfigured;
  const activeModel = provider === 'ollama' ? ollamaModel : model;

  return {
    provider,
    configured,
    openRouterConfigured,
    source,
    maskedKey: maskSecret(apiKey),
    model,
    criticModel,
    monthlySpendCapGbp,
    ollamaBaseUrl,
    ollamaModel,
    activeModel,
    updatedAt: stored?.updatedAt ?? null,
    apiKey,
  };
}

export async function saveOpenRouterConfig(input: {
  provider?: AdvisorProvider;
  apiKey?: string | null;
  clearApiKey?: boolean;
  model?: string;
  criticModel?: string;
  monthlySpendCapGbp?: number;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
}): Promise<OpenRouterConfigPublic> {
  const existingRaw = await readSettingJson<unknown>(OPENROUTER_CONFIG_KEY);
  const existingParsed = StoredOpenRouterSchema.safeParse(existingRaw);
  const existing = existingParsed.success
    ? existingParsed.data
    : {
        provider: 'openrouter' as AdvisorProvider,
        model: DEFAULT_OPENROUTER_MODEL,
        criticModel: DEFAULT_CRITIC_MODEL,
        monthlySpendCapGbp: DEFAULT_MONTHLY_SPEND_CAP_GBP,
        ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL,
        ollamaModel: DEFAULT_OLLAMA_MODEL,
      };

  let encryptedApiKey = existing.encryptedApiKey;
  if (input.clearApiKey) {
    encryptedApiKey = undefined;
  } else if (input.apiKey && input.apiKey.trim().length > 0) {
    encryptedApiKey = encryptField(input.apiKey.trim());
  }

  const next = {
    provider: input.provider ?? existing.provider ?? 'openrouter',
    encryptedApiKey,
    model: input.model?.trim() || existing.model || DEFAULT_OPENROUTER_MODEL,
    criticModel: input.criticModel?.trim() || existing.criticModel || DEFAULT_CRITIC_MODEL,
    monthlySpendCapGbp:
      input.monthlySpendCapGbp != null && Number.isFinite(input.monthlySpendCapGbp)
        ? Math.max(0.5, Math.min(500, input.monthlySpendCapGbp))
        : (existing.monthlySpendCapGbp ?? DEFAULT_MONTHLY_SPEND_CAP_GBP),
    ollamaBaseUrl: (input.ollamaBaseUrl?.trim() || existing.ollamaBaseUrl || DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, ''),
    ollamaModel: input.ollamaModel?.trim() || existing.ollamaModel || DEFAULT_OLLAMA_MODEL,
    updatedAt: new Date().toISOString(),
  };

  await writeSettingJson(OPENROUTER_CONFIG_KEY, next);
  const resolved = await getOpenRouterConfig();
  return {
    provider: resolved.provider,
    configured: resolved.configured,
    openRouterConfigured: resolved.openRouterConfigured,
    source: resolved.source,
    maskedKey: resolved.maskedKey,
    model: resolved.model,
    criticModel: resolved.criticModel,
    monthlySpendCapGbp: resolved.monthlySpendCapGbp,
    ollamaBaseUrl: resolved.ollamaBaseUrl,
    ollamaModel: resolved.ollamaModel,
    activeModel: resolved.activeModel,
    updatedAt: resolved.updatedAt,
  };
}

const USD_TO_GBP_FALLBACK = 0.79;

interface StoredMonthUsage {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
}

export async function recordAdvisorUsage(input: {
  provider: AdvisorProvider;
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: number | null;
  webSearch?: boolean;
}): Promise<void> {
  const monthKey = new Date().toISOString().slice(0, 7);
  const raw = (await readSettingJson<Record<string, StoredMonthUsage>>(USAGE_LEDGER_KEY)) || {};
  const cur: StoredMonthUsage = raw[monthKey] ?? {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCostUsd: 0,
  };
  const pTok = input.promptTokens ?? 0;
  const cTok = input.completionTokens ?? 0;
  // Ollama is local ($0); OpenRouter uses reported usage.cost or conservative blended estimate ($3/1M in, $15/1M out + $0.004 web)
  const inferredCostUsd =
    input.provider === 'ollama'
      ? 0
      : input.costUsd != null && Number.isFinite(input.costUsd) && input.costUsd >= 0
        ? input.costUsd
        : (pTok * 3 + cTok * 15) / 1_000_000 + (input.webSearch ? 0.004 : 0);

  raw[monthKey] = {
    calls: cur.calls + 1,
    promptTokens: cur.promptTokens + pTok,
    completionTokens: cur.completionTokens + cTok,
    estimatedCostUsd: Math.round((cur.estimatedCostUsd + inferredCostUsd) * 100000) / 100000,
  };
  await writeSettingJson(USAGE_LEDGER_KEY, raw);
}

export async function getMonthlyUsageSummary(): Promise<MonthlyUsageSummary> {
  const monthKey = new Date().toISOString().slice(0, 7);
  const [raw, config] = await Promise.all([
    readSettingJson<Record<string, StoredMonthUsage>>(USAGE_LEDGER_KEY),
    getOpenRouterConfig(),
  ]);
  const cur = raw?.[monthKey] ?? {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCostUsd: 0,
  };
  const estimatedCostGbp = Math.round(cur.estimatedCostUsd * USD_TO_GBP_FALLBACK * 1000) / 1000;
  return {
    monthKey,
    calls: cur.calls,
    promptTokens: cur.promptTokens,
    completionTokens: cur.completionTokens,
    estimatedCostUsd: Math.round(cur.estimatedCostUsd * 10000) / 10000,
    estimatedCostGbp,
    monthlySpendCapGbp: config.monthlySpendCapGbp,
    overCap: estimatedCostGbp >= config.monthlySpendCapGbp,
  };
}

export async function listDecisionJournal(): Promise<DecisionJournalEntry[]> {
  const raw = await readSettingJson<unknown>(DECISION_JOURNAL_KEY);
  if (!Array.isArray(raw)) return [];
  const entries: DecisionJournalEntry[] = [];
  for (const item of raw) {
    const parsed = DecisionJournalEntrySchema.safeParse(item);
    if (parsed.success) entries.push(parsed.data);
  }
  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addDecisionJournalEntry(
  input: Omit<z.input<typeof DecisionJournalEntrySchema>, 'id' | 'createdAt'>
): Promise<DecisionJournalEntry> {
  const entry = DecisionJournalEntrySchema.parse({
    ...input,
    id: `dj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  });
  const current = await listDecisionJournal();
  const next = [entry, ...current].slice(0, 500);
  await writeSettingJson(DECISION_JOURNAL_KEY, next);
  return entry;
}

export async function updateDecisionJournalEntry(
  id: string,
  patch: Partial<Pick<DecisionJournalEntry, 'actualOutcome' | 'netReturnGbp' | 'lessons' | 'decision' | 'classification' | 'thesis' | 'reviewedAt'>>
): Promise<DecisionJournalEntry | null> {
  const current = await listDecisionJournal();
  const idx = current.findIndex((e) => e.id === id);
  if (idx === -1) return null;
  const merged = DecisionJournalEntrySchema.parse({
    ...current[idx],
    ...patch,
    reviewedAt: patch.reviewedAt ?? new Date().toISOString(),
  });
  current[idx] = merged;
  await writeSettingJson(DECISION_JOURNAL_KEY, current);
  return merged;
}

export async function deleteDecisionJournalEntry(id: string): Promise<boolean> {
  const current = await listDecisionJournal();
  const next = current.filter((e) => e.id !== id);
  if (next.length === current.length) return false;
  await writeSettingJson(DECISION_JOURNAL_KEY, next);
  return true;
}

export async function getPositionClassifications(): Promise<Record<string, InvestmentClassification>> {
  const raw = await readSettingJson<unknown>(CLASSIFICATIONS_KEY);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, InvestmentClassification> = {};
  for (const [ticker, cls] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = InvestmentClassificationSchema.safeParse(cls);
    if (parsed.success) {
      result[ticker.toUpperCase()] = parsed.data;
    }
  }
  return result;
}

export async function setPositionClassification(
  ticker: string,
  classification: InvestmentClassification
): Promise<Record<string, InvestmentClassification>> {
  const current = await getPositionClassifications();
  current[ticker.trim().toUpperCase()] = InvestmentClassificationSchema.parse(classification);
  await writeSettingJson(CLASSIFICATIONS_KEY, current);
  return current;
}
