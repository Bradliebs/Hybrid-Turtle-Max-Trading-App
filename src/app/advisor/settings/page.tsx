'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Navbar from '@/components/shared/Navbar';
import AutopilotPanel from '@/components/advisor/AutopilotPanel';
import { INTELLIGENT_INVESTING_SYSTEM_PROMPT } from '@/lib/advisor/system-prompt';
import type { AdvisorProvider } from '@/lib/advisor/store';
import {
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  Shield,
  ExternalLink,
  Loader2,
  RefreshCw,
  Server,
  Cloud,
} from 'lucide-react';

interface SettingsConfig {
  provider: AdvisorProvider;
  configured: boolean;
  openRouterConfigured: boolean;
  source: 'env' | 'database' | 'none';
  maskedKey: string | null;
  model: string;
  criticModel?: string;
  monthlySpendCapGbp?: number;
  ollamaBaseUrl: string;
  ollamaModel: string;
  activeModel: string;
  updatedAt: string | null;
  telegramConfigured?: boolean;
}

interface ModelOption {
  id: string;
  label: string;
}

export default function AdvisorSettingsPage() {
  const [config, setConfig] = useState<SettingsConfig | null>(null);
  const [provider, setProvider] = useState<AdvisorProvider>('openrouter');
  const [suggestedModels, setSuggestedModels] = useState<ModelOption[]>([]);
  const [suggestedOllamaModels, setSuggestedOllamaModels] = useState<ModelOption[]>([]);
  const [liveOpenRouterModels, setLiveOpenRouterModels] = useState<ModelOption[]>([]);
  const [liveOllamaModels, setLiveOllamaModels] = useState<ModelOption[]>([]);
  const [orModelFilter, setOrModelFilter] = useState('');

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('anthropic/claude-fable-5.2');
  const [criticModelInput, setCriticModelInput] = useState('openai/gpt-6.2-astra');
  const [spendCapInput, setSpendCapInput] = useState('5');
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('llama3.1:8b');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [loadingOrModels, setLoadingOrModels] = useState(false);
  const [loadingOllamaModels, setLoadingOllamaModels] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);

  const loadSettings = useCallback(async () => {
    const res = await fetch('/api/advisor/settings', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok && data.ok) {
      setConfig(data.config);
      setProvider(data.config.provider || 'openrouter');
      setModelInput(data.config.model);
      if (data.config.criticModel) setCriticModelInput(data.config.criticModel);
      if (data.config.monthlySpendCapGbp != null) setSpendCapInput(String(data.config.monthlySpendCapGbp));
      setOllamaBaseUrl(data.config.ollamaBaseUrl || 'http://127.0.0.1:11434');
      setOllamaModel(data.config.ollamaModel || 'llama3.1:8b');
      setSuggestedModels(data.suggestedModels || []);
      setSuggestedOllamaModels(data.suggestedOllamaModels || []);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    // Auto-fetch live OpenRouter model catalog on mount so newest models are immediately selectable
    (async () => {
      setLoadingOrModels(true);
      try {
        const res = await fetch('/api/advisor/settings?listModels=openrouter', { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data.ok && Array.isArray(data.models) && data.models.length > 0) {
          setLiveOpenRouterModels(data.models);
        }
      } catch {
        // Fallback to suggestedModels silently if offline
      } finally {
        setLoadingOrModels(false);
      }
    })();
  }, [loadSettings]);

  const openRouterModelOptions = useMemo(() => {
    const base = liveOpenRouterModels.length > 0 ? liveOpenRouterModels : suggestedModels;
    const q = orModelFilter.trim().toLowerCase();
    if (!q) return base;
    return base.filter((m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q));
  }, [liveOpenRouterModels, suggestedModels, orModelFilter]);

  const ollamaModelOptions = useMemo(
    () => (liveOllamaModels.length > 0 ? liveOllamaModels : suggestedOllamaModels),
    [liveOllamaModels, suggestedOllamaModels]
  );

  const fetchLiveOpenRouterCatalog = async () => {
    setLoadingOrModels(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/advisor/settings?listModels=openrouter', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setLiveOpenRouterModels(data.models || []);
        setStatusMsg({ kind: 'ok', text: `Loaded ${(data.models || []).length} live models from OpenRouter.` });
      } else {
        setStatusMsg({ kind: 'err', text: data?.error?.message || 'Failed to fetch OpenRouter models.' });
      }
    } finally {
      setLoadingOrModels(false);
    }
  };

  const detectLocalOllamaModels = async () => {
    setLoadingOllamaModels(true);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/advisor/settings?listModels=ollama&ollamaBaseUrl=${encodeURIComponent(ollamaBaseUrl.trim())}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        const found: ModelOption[] = data.models || [];
        setLiveOllamaModels(found);
        if (found.length > 0 && !found.some((m) => m.id === ollamaModel)) {
          setOllamaModel(found[0].id);
        }
        setStatusMsg({
          kind: 'ok',
          text:
            found.length > 0
              ? `Detected ${found.length} local Ollama model(s) at ${ollamaBaseUrl}.`
              : `Connected to Ollama at ${ollamaBaseUrl}, but no models are pulled yet (run e.g. "ollama pull llama3.1:8b").`,
        });
      } else {
        setStatusMsg({ kind: 'err', text: data?.error?.message || 'Could not reach local Ollama server.' });
      }
    } finally {
      setLoadingOllamaModels(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload: {
        provider: AdvisorProvider;
        apiKey?: string;
        model: string;
        criticModel: string;
        monthlySpendCapGbp: number;
        ollamaBaseUrl: string;
        ollamaModel: string;
      } = {
        provider,
        model: modelInput.trim(),
        criticModel: criticModelInput.trim(),
        monthlySpendCapGbp: Number(spendCapInput) || 5,
        ollamaBaseUrl: ollamaBaseUrl.trim(),
        ollamaModel: ollamaModel.trim(),
      };
      if (apiKeyInput.trim()) payload.apiKey = apiKeyInput.trim();
      const res = await fetch('/api/advisor/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setConfig(data.config);
        setApiKeyInput('');
        setStatusMsg({
          kind: 'ok',
          text: `Saved settings — active provider: ${data.config.provider === 'ollama' ? `Ollama (${data.config.ollamaModel})` : `OpenRouter (${data.config.model})`}.`,
        });
      } else {
        setStatusMsg({ kind: 'err', text: data?.error?.message || 'Failed to save settings.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/advisor/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          provider,
          model: modelInput.trim(),
          ollamaBaseUrl: ollamaBaseUrl.trim(),
          ollamaModel: ollamaModel.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setStatusMsg({ kind: 'ok', text: `Connected to ${data.provider} (${data.model}): ${data.reply}` });
      } else {
        setStatusMsg({ kind: 'err', text: data?.error?.message || 'Provider connection test failed.' });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTelegram(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/advisor/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_telegram' }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setStatusMsg({ kind: 'ok', text: data.reply });
      } else {
        setStatusMsg({ kind: 'err', text: data?.error?.message || 'Telegram test failed.' });
      }
    } finally {
      setTestingTelegram(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">AI Provider &amp; Advisor Settings</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Run the Intelligent Investing &amp; Trading analyst using <strong>OpenRouter (Cloud)</strong> or <strong>Ollama (Local, private &amp; zero API cost)</strong>.
          </p>
        </div>

        {statusMsg && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-center gap-2 ${
              statusMsg.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {statusMsg.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="rounded-xl border border-border/70 bg-navy-900/70 p-5 space-y-5">
          {/* Provider Toggle */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active AI Provider
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setProvider('openrouter')}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                  provider === 'openrouter'
                    ? 'border-emerald-500/60 bg-emerald-500/10'
                    : 'border-border/60 bg-navy-800/40 hover:bg-navy-800'
                }`}
              >
                <Cloud className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold">OpenRouter (Cloud)</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Pick from Claude, GPT-4.1, Gemini, DeepSeek, or any OpenRouter model slug.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('ollama')}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                  provider === 'ollama'
                    ? 'border-emerald-500/60 bg-emerald-500/10'
                    : 'border-border/60 bg-navy-800/40 hover:bg-navy-800'
                }`}
              >
                <Server className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold">Ollama (Local)</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Run locally on your machine with zero API fees and no API key required.
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* OpenRouter Config */}
          <div className={`space-y-3 pt-3 border-t border-border/50 ${provider !== 'openrouter' ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                OpenRouter Settings
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {config?.openRouterConfigured
                    ? `Key: ${config.source} (${config.maskedKey})`
                    : 'No key saved'}
                </span>
                <button
                  type="button"
                  onClick={fetchLiveOpenRouterCatalog}
                  disabled={loadingOrModels}
                  className="text-xs text-emerald-400 hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingOrModels ? 'animate-spin' : ''}`} />
                  Fetch All OpenRouter Models
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground">
                OpenRouter API Key {config?.source === 'env' && '(overridden by OPENROUTER_API_KEY in .env)'}
              </label>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={config?.openRouterConfigured ? 'Enter new key to replace saved key' : 'sk-or-v1-...'}
                className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm font-mono"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground">
                Search OpenRouter Models ({liveOpenRouterModels.length > 0 ? `${liveOpenRouterModels.length} live models, newest first` : 'loading live catalog...'})
              </label>
              <input
                type="text"
                value={orModelFilter}
                onChange={(e) => setOrModelFilter(e.target.value)}
                placeholder="Search e.g. claude, gpt-6, gemini-4, qwen, deepseek, free..."
                className="w-full mt-1 px-3 py-1.5 rounded-lg bg-navy-800 border border-border text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground">
                  Pick OpenRouter Model ({openRouterModelOptions.length} options)
                </label>
                <select
                  value={openRouterModelOptions.some((m) => m.id === modelInput) ? modelInput : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') setModelInput(e.target.value);
                  }}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm"
                >
                  {openRouterModelOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                  <option value="__custom__">Custom OpenRouter model slug...</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">OpenRouter Model Slug</label>
                <input
                  required={provider === 'openrouter'}
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  placeholder="anthropic/claude-fable-5.2"
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-xs text-muted-foreground">
                  Committee Devil&apos;s Advocate Model (Different Family)
                </label>
                <input
                  value={criticModelInput}
                  onChange={(e) => setCriticModelInput(e.target.value)}
                  placeholder="openai/gpt-6.2-astra"
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm font-mono"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">
                  Monthly AI Spend Warning Cap (£ GBP)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="500"
                  value={spendCapInput}
                  onChange={(e) => setSpendCapInput(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm font-mono"
                />
              </div>
            </div>
          </div>

          {/* Ollama Config */}
          <div className={`space-y-3 pt-3 border-t border-border/50 ${provider !== 'ollama' ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Server className="w-4 h-4 text-emerald-400" />
                Ollama Local Settings
              </h2>
              <button
                type="button"
                onClick={detectLocalOllamaModels}
                disabled={loadingOllamaModels}
                className="text-xs text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${loadingOllamaModels ? 'animate-spin' : ''}`} />
                Detect Installed Local Models
              </button>
            </div>

            <div>
              <label className="text-xs text-muted-foreground">Ollama Base URL</label>
              <input
                type="url"
                required={provider === 'ollama'}
                value={ollamaBaseUrl}
                onChange={(e) => setOllamaBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:11434"
                className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground">
                  Pick Ollama Model ({liveOllamaModels.length > 0 ? `${liveOllamaModels.length} detected` : 'suggested'})
                </label>
                <select
                  value={ollamaModelOptions.some((m) => m.id === ollamaModel) ? ollamaModel : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') setOllamaModel(e.target.value);
                  }}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm"
                >
                  {ollamaModelOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                  <option value="__custom__">Custom local model tag...</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Ollama Model Tag</label>
                <input
                  required={provider === 'ollama'}
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  placeholder="llama3.1:8b"
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm font-mono"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || (provider === 'openrouter' && !config?.openRouterConfigured)}
              className="px-4 py-2 rounded-lg border border-border bg-navy-800 hover:bg-navy-700 disabled:opacity-40 text-xs font-medium inline-flex items-center gap-1.5"
            >
              {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Test {provider === 'ollama' ? 'Ollama' : 'OpenRouter'} Connection
            </button>
          </div>
        </form>

        {/* Rule-Bound AI Portfolio Autopilot */}
        <AutopilotPanel />

        {/* Trading 212 & Safety Boundaries */}
        <section className="rounded-xl border border-border/70 bg-navy-900/70 p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            Broker Sync &amp; Execution Safety
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            The AI advisor is strictly <strong>advisory-only</strong>: it reads your verified GBP cash, positions, and market regimes, but cannot place, modify, or cancel Trading 212 orders without you. Existing background safety infrastructure (broker sync, database backups, health monitoring, Telegram alerts, and <code className="font-mono">CAPITAL_PRESERVATION</code> buy lock) remains intact.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={handleTestTelegram}
              disabled={testingTelegram}
              className="px-3 py-1.5 rounded-lg border border-border bg-navy-800 hover:bg-navy-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              {testingTelegram && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Send Test Telegram ({config?.telegramConfigured ? 'Configured' : 'Check /settings'})
            </button>
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline"
            >
              Manage Trading 212 &amp; Telegram Credentials (/settings)
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* System Instructions Viewer */}
        <section className="rounded-xl border border-border/70 bg-navy-900/70 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Active Analyst System Instructions</h2>
            <button
              onClick={() => setShowPrompt(!showPrompt)}
              className="text-xs text-emerald-400 hover:underline"
            >
              {showPrompt ? 'Hide instructions' : 'View instructions'}
            </button>
          </div>
          {showPrompt && (
            <pre className="text-[11px] text-muted-foreground bg-navy-800/80 border border-border/50 rounded-lg p-3 overflow-x-auto max-h-96 whitespace-pre-wrap">
              {INTELLIGENT_INVESTING_SYSTEM_PROMPT}
            </pre>
          )}
        </section>
      </main>
    </div>
  );
}
