/**
 * OpenRouter API client for the Intelligent Investing & Trading advisor.
 * Fail-closed: never falls back to fake answers and never logs API keys.
 */

export interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OpenRouterCompletionRequest {
  apiKey: string;
  model: string;
  messages: OpenRouterMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  webSearch?: boolean;
}

export interface OpenRouterCitation {
  title: string;
  url: string;
}

export interface OpenRouterCompletionResult {
  content: string;
  model: string;
  citations?: OpenRouterCitation[];
  usage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    costUsd?: number | null;
  };
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export async function callOpenRouter(
  req: OpenRouterCompletionRequest,
  fetchImpl: typeof fetch = fetch
): Promise<OpenRouterCompletionResult> {
  if (!req.apiKey?.trim()) {
    throw new Error('OpenRouter API key is not configured. Add OPENROUTER_API_KEY in .env or Settings.');
  }
  if (!req.model?.trim()) {
    throw new Error('OpenRouter model is required.');
  }

  const controller = new AbortController();
  const timeoutMs = req.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const rawModel = req.model.trim();
    const effectiveModel =
      req.webSearch && !rawModel.endsWith(':online') && !rawModel.startsWith('perplexity/')
        ? `${rawModel}:online`
        : rawModel;

    const response = await fetchImpl(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${req.apiKey.trim()}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.NEXTAUTH_URL || 'http://127.0.0.1:3000',
        'X-Title': 'Intelligent Investing & Trading',
      },
      body: JSON.stringify({
        model: effectiveModel,
        messages: req.messages,
        temperature: req.temperature ?? 0.2,
        max_tokens: req.maxTokens ?? 4096,
        reasoning: { effort: 'low' },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = (await response.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) {
          detail = `HTTP ${response.status}: ${errJson.error.message}`;
        }
      } catch {
        // Ignore non-JSON error body
      }
      throw new Error(`OpenRouter request failed (${detail})`);
    }

    const payload = (await response.json()) as {
      model?: string;
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | Array<{ type?: string; text?: string }> | null;
          reasoning?: string | null;
          reasoning_content?: string | null;
          annotations?: Array<{
            type?: string;
            url_citation?: { url?: string; title?: string };
          }>;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
        cost?: number;
      };
    };

    const choice = payload.choices?.[0];
    const rawContent = choice?.message?.content;
    let content = '';
    if (typeof rawContent === 'string') {
      content = rawContent.trim();
    } else if (Array.isArray(rawContent)) {
      content = rawContent
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('\n')
        .trim();
    }

    if (!content) {
      const reasoningFallback = (
        choice?.message?.reasoning ||
        choice?.message?.reasoning_content ||
        ''
      ).trim();
      if (reasoningFallback) {
        content = `[Note: Model hit its reasoning token limit before writing a final answer — no trade-proposal card was generated. Retry or pick a faster model.]\n\n${reasoningFallback}`;
      }
    }

    if (!content) {
      const finishReason = choice?.finish_reason ? ` (finish_reason=${choice.finish_reason})` : '';
      throw new Error(
        `OpenRouter returned an empty response${finishReason}. Try a higher token budget or another model.`
      );
    }

    const citations: OpenRouterCitation[] = [];
    const seenUrls = new Set<string>();
    for (const ann of choice?.message?.annotations ?? []) {
      const url = ann?.url_citation?.url?.trim();
      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        citations.push({
          title: ann.url_citation?.title?.trim() || url,
          url,
        });
      }
    }

    return {
      content,
      model: payload.model || effectiveModel,
      citations: citations.length > 0 ? citations : undefined,
      usage: {
        promptTokens: payload.usage?.prompt_tokens ?? null,
        completionTokens: payload.usage?.completion_tokens ?? null,
        totalTokens: payload.usage?.total_tokens ?? null,
        costUsd: typeof payload.usage?.cost === 'number' ? payload.usage.cost : null,
      },
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`OpenRouter request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface OllamaCompletionRequest {
  baseUrl: string;
  model: string;
  messages: OpenRouterMessage[];
  temperature?: number;
  timeoutMs?: number;
}

export async function callOllama(
  req: OllamaCompletionRequest,
  fetchImpl: typeof fetch = fetch
): Promise<OpenRouterCompletionResult> {
  const cleanBase = req.baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) {
    throw new Error('Ollama base URL is required (e.g. http://127.0.0.1:11434).');
  }
  if (!req.model?.trim()) {
    throw new Error('Ollama model name is required (e.g. llama3.1:8b).');
  }

  const controller = new AbortController();
  const timeoutMs = req.timeoutMs ?? 120_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${cleanBase}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: req.model.trim(),
        messages: req.messages,
        stream: false,
        options: { temperature: req.temperature ?? 0.2 },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = (await response.json()) as { error?: string };
        if (errJson?.error) detail = `HTTP ${response.status}: ${errJson.error}`;
      } catch {
        // Ignore non-JSON error
      }
      throw new Error(`Ollama request failed (${detail})`);
    }

    const payload = (await response.json()) as {
      model?: string;
      message?: { content?: string | null; thinking?: string | null };
      prompt_eval_count?: number;
      eval_count?: number;
    };

    const content = (payload.message?.content || payload.message?.thinking || '').trim();
    if (!content) {
      throw new Error('Ollama returned an empty response.');
    }

    const promptTokens = payload.prompt_eval_count ?? null;
    const completionTokens = payload.eval_count ?? null;
    const totalTokens =
      promptTokens != null && completionTokens != null ? promptTokens + completionTokens : null;

    return {
      content,
      model: payload.model || req.model.trim(),
      usage: { promptTokens, completionTokens, totalTokens },
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Ollama request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface DiscoveredModel {
  id: string;
  label: string;
}

export async function fetchOllamaModels(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<DiscoveredModel[]> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl(`${cleanBase}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Ollama /api/tags failed (HTTP ${res.status})`);
    }
    const payload = (await res.json()) as { models?: Array<{ name?: string }> };
    return (payload.models ?? [])
      .map((m) => m.name?.trim())
      .filter((name): name is string => Boolean(name))
      .sort((a, b) => a.localeCompare(b))
      .map((id) => ({ id, label: id }));
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timed out connecting to local Ollama server.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOpenRouterModels(
  apiKey?: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<DiscoveredModel[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const headers: Record<string, string> = {};
    if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
    const res = await fetchImpl('https://openrouter.ai/api/v1/models', {
      method: 'GET',
      headers,
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`OpenRouter model list failed (HTTP ${res.status})`);
    }
    const payload = (await res.json()) as {
      data?: Array<{ id?: string; name?: string; created?: number }>;
    };
    return (payload.data ?? [])
      .filter(
        (m): m is { id: string; name?: string; created?: number } =>
          Boolean(m.id) && !m.id!.endsWith(':batch')
      )
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id))
      .map((m) => ({
        id: m.id,
        label: m.name ? `${m.name} (${m.id})` : m.id,
      }));
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timed out fetching OpenRouter models.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function callAdvisorModel(
  params: {
    provider: 'openrouter' | 'ollama';
    apiKey: string | null;
    openRouterModel: string;
    ollamaBaseUrl: string;
    ollamaModel: string;
    messages: OpenRouterMessage[];
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    webSearch?: boolean;
  },
  fetchImpl: typeof fetch = fetch
): Promise<OpenRouterCompletionResult> {
  if (params.provider === 'ollama') {
    return callOllama(
      {
        baseUrl: params.ollamaBaseUrl,
        model: params.ollamaModel,
        messages: params.messages,
        temperature: params.temperature,
        timeoutMs: params.timeoutMs,
      },
      fetchImpl
    );
  }
  return callOpenRouter(
    {
      apiKey: params.apiKey || '',
      model: params.openRouterModel,
      messages: params.messages,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      timeoutMs: params.timeoutMs,
      webSearch: params.webSearch,
    },
    fetchImpl
  );
}
