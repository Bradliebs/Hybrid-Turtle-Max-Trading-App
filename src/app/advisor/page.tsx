'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import Navbar from '@/components/shared/Navbar';
import AdvisorMarkdown from '@/components/advisor/AdvisorMarkdown';
import ScorecardCard from '@/components/advisor/ScorecardCard';
import { OPERATING_COMMANDS } from '@/lib/advisor/system-prompt';
import type { AdvisorLiveContext, VerifiedTickerSnapshot } from '@/lib/advisor/market-context';
import type {
  AdvisorDecision,
  AdvisorProvider,
  InvestmentClassification,
  MonthlyUsageSummary,
} from '@/lib/advisor/store';
import type { TradeProposal } from '@/lib/advisor/trade-proposal';
import type { InvestmentScorecard } from '@/lib/advisor/scorecard';
import type { OpenRouterCitation } from '@/lib/advisor/openrouter-client';
import type { AutopilotMode } from '@/lib/advisor/autopilot';
import {
  Send,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  BookOpen,
  Settings,
  Search,
  Loader2,
  X,
  CheckCircle2,
  Zap,
  Globe,
  Scale,
  Bell,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  groundedAtUtc?: string;
  verifiedTickers?: VerifiedTickerSnapshot[];
  proposals?: TradeProposal[];
  scorecards?: InvestmentScorecard[];
  citations?: OpenRouterCitation[];
  webSearchUsed?: boolean;
  committee?: {
    analystModel: string;
    analystContent: string;
    criticModel: string;
    criticContent: string;
  };
}

interface OpenRouterSummary {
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
  suggestedModels?: Array<{ id: string; label: string }>;
  suggestedOllamaModels?: Array<{ id: string; label: string }>;
}

export default function AdvisorPage() {
  const [context, setContext] = useState<AdvisorLiveContext | null>(null);
  const [openRouter, setOpenRouter] = useState<OpenRouterSummary | null>(null);
  const [monthlyUsage, setMonthlyUsage] = useState<MonthlyUsageSummary | null>(null);
  const [autopilotMode, setAutopilotMode] = useState<AutopilotMode | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<AdvisorProvider>('openrouter');
  const [selectedModel, setSelectedModel] = useState('');
  const [webSearch, setWebSearch] = useState(false);
  const [committeeRunning, setCommitteeRunning] = useState(false);
  const [briefingRunning, setBriefingRunning] = useState(false);
  const [liveOrModels, setLiveOrModels] = useState<Array<{ id: string; label: string }>>([]);
  const [liveOllamaModels, setLiveOllamaModels] = useState<Array<{ id: string; label: string }>>([]);
  const [loadingContext, setLoadingContext] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [tickerInput, setTickerInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [executingKey, setExecutingKey] = useState<string | null>(null);
  const [armedKey, setArmedKey] = useState<string | null>(null);
  const [receiptsByKey, setReceiptsByKey] = useState<Record<string, { ok: boolean; text: string }>>({});

  // Quick-log journal modal state
  const [journalModalOpen, setJournalModalOpen] = useState(false);
  const [jTicker, setJTicker] = useState('');
  const [jClassification, setJClassification] = useState<InvestmentClassification>('CORE');
  const [jDecision, setJDecision] = useState<AdvisorDecision>('WAIT');
  const [jScore, setJScore] = useState('');
  const [jThesis, setJThesis] = useState('');
  const [jRisks, setJRisks] = useState('');
  const [jSaving, setJSaving] = useState(false);
  const [jBanner, setJBanner] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const loadContext = useCallback(async (forceRefresh = false) => {
    setLoadingContext(true);
    try {
      const res = await fetch(`/api/advisor/context${forceRefresh ? '?refresh=true' : ''}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setContext(data.context);
        setOpenRouter(data.openRouter);
        if (data.monthlyUsage) setMonthlyUsage(data.monthlyUsage);
        setSelectedProvider((prev) => prev || data.openRouter.provider || 'openrouter');
        setSelectedModel((prev) => prev || data.openRouter.activeModel || data.openRouter.model);
      } else {
        setError(data?.error?.message || 'Failed to load live portfolio context.');
      }
    } catch {
      setError('Could not reach /api/advisor/context.');
    } finally {
      setLoadingContext(false);
    }
  }, []);

  useEffect(() => {
    loadContext();
    fetch('/api/advisor/settings?listModels=openrouter', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.models)) setLiveOrModels(d.models);
      })
      .catch(() => {});
    fetch('/api/advisor/settings?listModels=ollama', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.models)) setLiveOllamaModels(d.models);
      })
      .catch(() => {});
    fetch('/api/advisor/autopilot', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.config?.mode) setAutopilotMode(d.config.mode);
      })
      .catch(() => {});
  }, [loadContext]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    setError(null);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    const tickers = tickerInput
      .split(/[,\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 6);

    try {
      const res = await fetch('/api/advisor/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          tickers: tickers.length > 0 ? tickers : undefined,
          providerOverride: selectedProvider,
          modelOverride: selectedModel.trim() || undefined,
          webSearch: selectedProvider === 'openrouter' && webSearch,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data?.error?.message || 'OpenRouter request failed.');
      } else {
        if (data.monthlyUsage) setMonthlyUsage(data.monthlyUsage);
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: data.reply,
            model: data.model,
            groundedAtUtc: data.groundedAtUtc,
            verifiedTickers: data.verifiedTickers,
            proposals: Array.isArray(data.proposals) ? data.proposals : [],
            scorecards: Array.isArray(data.scorecards) ? data.scorecards : [],
            citations: Array.isArray(data.citations) ? data.citations : [],
            webSearchUsed: Boolean(data.webSearchUsed),
          },
        ]);
      }
    } catch {
      setError('Network error while calling AI provider.');
    } finally {
      setSending(false);
    }
  };

  const runCommitteeReview = async () => {
    const promptText =
      input.trim() ||
      (tickerInput.trim()
        ? `Evaluate ${tickerInput.trim().toUpperCase()} for my UK Trading 212 ISA: score it out of 100, assess valuation/catalysts/FX drag, and decide BUY, WAIT, or AVOID.`
        : 'Review my current Trading 212 ISA portfolio, active stops, and cash. Should we adjust any stops or allocate cash?');
    if (sending || committeeRunning) return;
    setError(null);
    setCommitteeRunning(true);

    const tickers = tickerInput
      .split(/[,\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 6);

    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', content: `[2-Model Committee Review] ${promptText}` },
    ]);
    setInput('');

    try {
      const res = await fetch('/api/advisor/committee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          tickers: tickers.length > 0 ? tickers : undefined,
          providerOverride: selectedProvider,
          analystModel: selectedModel.trim() || undefined,
          webSearch: selectedProvider === 'openrouter' && webSearch,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data?.error?.message || 'Committee review failed.');
      } else {
        if (data.monthlyUsage) setMonthlyUsage(data.monthlyUsage);
        setMessages((prev) => [
          ...prev,
          {
            id: `c_${Date.now()}`,
            role: 'assistant',
            content: data.critic.content,
            model: `${data.analyst.model} vs ${data.critic.model}`,
            groundedAtUtc: data.groundedAtUtc,
            verifiedTickers: data.verifiedTickers,
            proposals: Array.isArray(data.proposals) ? data.proposals : [],
            scorecards: Array.isArray(data.scorecards) ? data.scorecards : [],
            citations: Array.isArray(data.analyst?.citations) ? data.analyst.citations : [],
            webSearchUsed: Boolean(data.webSearchUsed),
            committee: {
              analystModel: data.analyst.model,
              analystContent: data.analyst.content,
              criticModel: data.critic.model,
              criticContent: data.critic.content,
            },
          },
        ]);
      }
    } catch {
      setError('Network error running Investment Committee.');
    } finally {
      setCommitteeRunning(false);
    }
  };

  const sendTelegramBriefing = async (mode: 'evening' | 'weekly') => {
    if (briefingRunning) return;
    setBriefingRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/advisor/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, sendTelegram: true }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (data.monthlyUsage) setMonthlyUsage(data.monthlyUsage);
        setJBanner(
          `${mode === 'weekly' ? 'Weekly' : 'Evening'} AI Briefing sent to Telegram (${data.model}).`
        );
        setTimeout(() => setJBanner(null), 6000);
        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            role: 'assistant',
            content: data.briefing,
            model: `${data.model} · Telegram ${mode} briefing`,
            groundedAtUtc: data.groundedAtUtc,
            proposals: Array.isArray(data.proposals) ? data.proposals : [],
          },
        ]);
      } else {
        setError(data?.error?.message || 'Briefing failed.');
      }
    } catch {
      setError('Network error sending Telegram briefing.');
    } finally {
      setBriefingRunning(false);
    }
  };

  const executeProposal = async (key: string, proposal: TradeProposal) => {
    setExecutingKey(key);
    setError(null);
    try {
      const res = await fetch('/api/advisor/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true, proposal }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setReceiptsByKey((prev) => ({
          ...prev,
          [key]: { ok: true, text: data.receipt.statusMessage },
        }));
        setArmedKey(null);
        await loadContext(true);
      } else {
        setReceiptsByKey((prev) => ({
          ...prev,
          [key]: { ok: false, text: data?.error?.message || 'Order execution blocked or failed.' },
        }));
      }
    } catch {
      setReceiptsByKey((prev) => ({
        ...prev,
        [key]: { ok: false, text: 'Network error while submitting order to Trading 212.' },
      }));
    } finally {
      setExecutingKey(null);
    }
  };

  const openLogFromMessage = (msg: ChatMessage) => {
    setJTicker(tickerInput.split(/[,\s]+/).filter(Boolean)[0]?.toUpperCase() || '');
    setJThesis(msg.content.slice(0, 1200));
    setJRisks('');
    setJScore('');
    setJDecision('WAIT');
    setJClassification('CORE');
    setJournalModalOpen(true);
  };

  const saveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jTicker.trim() || !jThesis.trim()) return;
    setJSaving(true);
    try {
      const res = await fetch('/api/advisor/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: jTicker.trim().toUpperCase(),
          classification: jClassification,
          decision: jDecision,
          score: jScore ? Number(jScore) : null,
          marketRegime: context?.marketRegime ?? 'NEUTRAL',
          thesis: jThesis.trim(),
          risks: jRisks.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setJournalModalOpen(false);
        setJBanner(`Saved ${data.entry.ticker} (${data.entry.decision}) to Decision Journal.`);
        setTimeout(() => setJBanner(null), 5000);
        loadContext();
      } else {
        setError(data?.error?.message || 'Failed to save journal entry.');
      }
    } finally {
      setJSaving(false);
    }
  };

  const regimeColor =
    context?.marketRegime === 'BULLISH'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : context?.marketRegime === 'BEARISH'
        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
        : 'bg-amber-500/15 text-amber-300 border-amber-500/30';

  const canSendNow =
    selectedProvider === 'ollama'
      ? Boolean(selectedModel.trim() || openRouter?.ollamaModel)
      : Boolean(openRouter?.openRouterConfigured);

  const inlineModelOptions =
    selectedProvider === 'ollama'
      ? (liveOllamaModels.length > 0 ? liveOllamaModels : openRouter?.suggestedOllamaModels ?? [])
      : (liveOrModels.length > 0 ? liveOrModels : openRouter?.suggestedModels ?? []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Top Context & Safety Strip */}
        <section className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border/70 bg-navy-900/70 p-4">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Account Equity (GBP)</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {context ? `£${context.account.equityGbp.toFixed(2)}` : '—'}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {context
                ? `${context.positions.length} holding${context.positions.length === 1 ? '' : 's'} · Cash ${context.account.isaCashGbp != null ? `£${context.account.isaCashGbp.toFixed(2)}` : '—'} · ${context.brokerSyncSource === 'live_t212' ? 'Live T212 ISA' : 'DB Cache'}`
                : 'Loading live state...'}
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-navy-900/70 p-4">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Market Regime</div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${regimeColor}`}>
                {context?.marketRegime ?? 'CHECKING'}
              </span>
              <button
                onClick={() => loadContext(true)}
                disabled={loadingContext}
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                title="Refresh verified prices and portfolio state"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingContext ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <div className="mt-1.5 text-xs text-muted-foreground truncate">
              {context?.benchmarks
                .filter((b) => b.symbol === 'VWRL.L' || b.symbol === 'SPY')
                .map((b) => `${b.symbol}: ${b.priceDisplay}`)
                .join(' · ') || 'Fetching verified benchmarks...'}
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-navy-900/70 p-4">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">AI Analyst Provider</div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  canSendNow ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span className="text-sm font-medium truncate">
                {selectedProvider === 'ollama'
                  ? `Ollama · ${selectedModel || openRouter?.ollamaModel || 'llama3.1:8b'}`
                  : openRouter?.openRouterConfigured
                    ? `OpenRouter · ${selectedModel || openRouter.model}`
                    : 'OpenRouter Key Needed'}
              </span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {selectedProvider === 'ollama' ? (
                <span>Local server: {openRouter?.ollamaBaseUrl || 'http://127.0.0.1:11434'}</span>
              ) : openRouter?.openRouterConfigured ? (
                <span>Key source: {openRouter.source} ({openRouter.maskedKey})</span>
              ) : (
                <Link href="/advisor/settings" className="text-emerald-400 hover:underline inline-flex items-center gap-1">
                  <Settings className="w-3 h-3" /> Configure OpenRouter or switch to Ollama
                </Link>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-4">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" /> Execution Guard
            </div>
            <div className="mt-1 text-sm font-semibold text-foreground">
              {autopilotMode === 'FULL_AUTOPILOT'
                ? 'AI Autopilot ON — trades within your rules'
                : autopilotMode === 'STOPS_ONLY'
                  ? 'AI Autopilot: stops only — you confirm buys/sells'
                  : 'Advisory Only — You Confirm Orders'}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              Autopilot: <Link href="/advisor/settings" className="font-mono text-emerald-300 hover:underline">{autopilotMode ?? '…'}</Link>
              <span className="ml-2">· Legacy scanner: <span className="font-mono">{context?.account.operatingMode ?? 'CAPITAL_PRESERVATION'}</span></span>
              {monthlyUsage && (
                <span className={`ml-2 font-mono ${monthlyUsage.overCap ? 'text-rose-400' : 'text-muted-foreground'}`}>
                  · AI {monthlyUsage.monthKey}: £{monthlyUsage.estimatedCostGbp.toFixed(2)}/£{monthlyUsage.monthlySpendCapGbp.toFixed(0)} ({monthlyUsage.calls} calls)
                </span>
              )}
            </div>
          </div>
        </section>

        {!loadingContext && !canSendNow && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Add your <strong>OpenRouter API key</strong> in Settings (or switch to <strong>Ollama Local</strong> right in the bar below) to activate live research and portfolio advice.
              </span>
            </div>
            <Link
              href="/advisor/settings"
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs font-semibold text-amber-100"
            >
              Open Settings
            </Link>
          </div>
        )}

        {jBanner && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
            {jBanner}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200 flex items-center justify-between">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="text-rose-300 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Workspace Grid: Left Command Rail + Right Analyst Chat */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Command Rail */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="rounded-xl border border-border/70 bg-navy-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-tight flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  Operating Commands
                </h2>
                <span className="text-[11px] text-muted-foreground">Section 17</span>
              </div>
              <div className="space-y-1.5">
                {OPERATING_COMMANDS.map((cmd) => (
                  <button
                    key={cmd.id}
                    disabled={sending || committeeRunning || !canSendNow}
                    onClick={() => sendPrompt(cmd.prompt)}
                    className="w-full text-left px-3 py-2.5 rounded-lg border border-border/50 bg-navy-800/50 hover:bg-navy-800 hover:border-emerald-500/40 transition-all disabled:opacity-50"
                  >
                    <div className="text-xs font-semibold text-foreground">{cmd.label}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{cmd.description}</div>
                  </button>
                ))}
              </div>
              <div className="pt-2 border-t border-border/50 flex gap-2">
                <button
                  type="button"
                  disabled={briefingRunning || !canSendNow}
                  onClick={() => sendTelegramBriefing('evening')}
                  className="flex-1 px-2.5 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-[11px] font-semibold text-emerald-200 inline-flex items-center justify-center gap-1"
                >
                  <Bell className="w-3.5 h-3.5" />
                  Evening Telegram
                </button>
                <button
                  type="button"
                  disabled={briefingRunning || !canSendNow}
                  onClick={() => sendTelegramBriefing('weekly')}
                  className="flex-1 px-2.5 py-2 rounded-lg border border-border/60 bg-navy-800/60 hover:bg-navy-800 disabled:opacity-50 text-[11px] font-semibold text-foreground inline-flex items-center justify-center gap-1"
                >
                  <Bell className="w-3.5 h-3.5" />
                  Weekly Telegram
                </button>
              </div>
            </div>

            {/* Verified GBP Benchmarks Quick Table */}
            <div className="rounded-xl border border-border/70 bg-navy-900/70 p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Verified GBP Core & Factor ETFs
                </h3>
                <span className="text-[10px] text-emerald-400 font-mono">0% FX</span>
              </div>
              <div className="space-y-1.5 text-xs tabular-nums">
                {(context?.benchmarks ?? [])
                  .filter((b) => b.currency === 'GBP')
                  .slice(0, 7)
                  .map((b) => (
                    <div key={b.symbol} className="flex items-center justify-between py-1 border-b border-border/30 last:border-0">
                      <span className="font-mono font-medium text-foreground">{b.symbol}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-muted-foreground">{b.priceDisplay}</span>
                        <span className={b.aboveSma200 ? 'text-emerald-400' : 'text-rose-400'}>
                          {b.aboveSma200 ? '>200d' : '<200d'}
                        </span>
                        <span className={(b.return6mPct ?? 0) >= 0 ? 'text-emerald-400 w-14 text-right' : 'text-rose-400 w-14 text-right'}>
                          {b.return6mPct != null ? `${b.return6mPct >= 0 ? '+' : ''}${b.return6mPct.toFixed(1)}%` : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </aside>

          {/* Analyst Conversation */}
          <section className="lg:col-span-8 flex flex-col rounded-xl border border-border/70 bg-navy-900/70 min-h-[640px]">
            <div className="px-4 py-3 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-sm font-semibold">Intelligent Investing &amp; Trading Analyst</h1>
                <p className="text-xs text-muted-foreground">
                  Grounded with your live GBP portfolio, verified Yahoo Finance prices, and Decision Journal.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="AI Provider"
                  value={selectedProvider}
                  onChange={(e) => {
                    const nextProv = e.target.value as AdvisorProvider;
                    setSelectedProvider(nextProv);
                    setSelectedModel(
                      nextProv === 'ollama'
                        ? openRouter?.ollamaModel || 'llama3.1:8b'
                        : openRouter?.model || 'anthropic/claude-sonnet-4'
                    );
                  }}
                  className="px-2 py-1.5 text-xs rounded-lg bg-navy-800 border border-border/60 text-foreground"
                >
                  <option value="openrouter">OpenRouter</option>
                  <option value="ollama">Ollama (Local)</option>
                </select>
                <select
                  aria-label="Quick Model"
                  value={inlineModelOptions.some((m) => m.id === selectedModel) ? selectedModel : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') setSelectedModel(e.target.value);
                  }}
                  className="px-2 py-1.5 text-xs rounded-lg bg-navy-800 border border-border/60 text-foreground max-w-[180px]"
                >
                  {inlineModelOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.id}</option>
                  ))}
                  <option value="__custom__">{selectedModel || 'Custom model...'}</option>
                </select>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={tickerInput}
                    onChange={(e) => setTickerInput(e.target.value)}
                    placeholder="Verify tickers (e.g. VWRL.L, MSFT)"
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-navy-800 border border-border/60 text-foreground placeholder:text-muted-foreground w-48 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>
                {selectedProvider === 'openrouter' && (
                  <button
                    type="button"
                    onClick={() => setWebSearch((w) => !w)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 transition-all ${
                      webSearch
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-navy-800 text-muted-foreground border-border/60 hover:text-foreground'
                    }`}
                    title="Enable OpenRouter :online live web research for latest earnings, news & RNS filings"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Web {webSearch ? 'ON' : 'OFF'}
                  </button>
                )}
                {messages.length > 0 && (
                  <button
                    onClick={() => setMessages([])}
                    className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded border border-border/50"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-14 px-6">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mb-3">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  </div>
                  <h2 className="text-base font-semibold">Ready for disciplined, evidence-first investing</h2>
                  <p className="text-xs text-muted-foreground max-w-md mt-1.5 leading-relaxed">
                    Click any Operating Command on the left or ask a question below. Add comma-separated tickers above (e.g.{' '}
                    <code className="font-mono text-emerald-300">VWRL.L, IWFV.L, IWFM.L</code>) to inject live verified quotes, 200-day trends, and FX fee warnings before the model responds.
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-4 ${
                      msg.role === 'user'
                        ? 'bg-primary/15 border border-primary/30 ml-8'
                        : 'bg-navy-800/80 border border-border/60 mr-4'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {msg.role === 'user' ? 'You' : `Analyst · ${msg.model || openRouter?.model || 'OpenRouter'}`}
                      </span>
                      {msg.role === 'assistant' && (
                        <button
                          onClick={() => openLogFromMessage(msg)}
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30"
                        >
                          <BookOpen className="w-3 h-3" /> Log to Journal
                        </button>
                      )}
                    </div>
                    {msg.committee ? (
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 my-1">
                        <div className="rounded-lg border border-emerald-500/30 bg-navy-900/70 p-3">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 mb-1.5">
                            Lead Analyst ({msg.committee.analystModel})
                          </div>
                          <AdvisorMarkdown content={msg.committee.analystContent} className="text-xs" />
                        </div>
                        <div className="rounded-lg border border-amber-500/30 bg-navy-900/70 p-3">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1.5">
                            Devil&apos;s Advocate ({msg.committee.criticModel})
                          </div>
                          <AdvisorMarkdown content={msg.committee.criticContent} className="text-xs" />
                        </div>
                      </div>
                    ) : msg.role === 'assistant' ? (
                      <AdvisorMarkdown content={msg.content} className="text-sm" />
                    ) : (
                      <div className="text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground/95">
                        {msg.content}
                      </div>
                    )}

                    {msg.scorecards && msg.scorecards.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {msg.scorecards.map((sc, sIdx) => (
                          <ScorecardCard key={`${msg.id}_sc_${sIdx}`} scorecard={sc} />
                        ))}
                      </div>
                    )}

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-border/40 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold mr-1">
                          Sources:
                        </span>
                        {msg.citations.slice(0, 6).map((c, cIdx) => (
                          <a
                            key={cIdx}
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 hover:underline truncate max-w-[220px]"
                          >
                            {c.title}
                          </a>
                        ))}
                      </div>
                    )}
                    {msg.proposals && msg.proposals.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-emerald-500/30 space-y-2.5">
                        {msg.proposals.map((prop, idx) => {
                          const pKey = `${msg.id}_${idx}`;
                          const receipt = receiptsByKey[pKey];
                          const isArmed = armedKey === pKey;
                          const isRunning = executingKey === pKey;
                          const envLabel = (context?.account.t212Environment || 'demo').toUpperCase();
                          return (
                            <div
                              key={pKey}
                              className="rounded-xl border border-emerald-500/40 bg-navy-900/90 p-3.5 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    <Zap className="w-3 h-3" /> {prop.action}
                                  </span>
                                  <span className="font-mono font-semibold text-sm">{prop.ticker}</span>
                                  {prop.t212Ticker && (
                                    <span className="text-[11px] font-mono text-muted-foreground">({prop.t212Ticker})</span>
                                  )}
                                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-navy-800 border border-border/60">
                                    {prop.classification}
                                  </span>
                                  <span
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                      envLabel === 'LIVE'
                                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                        : 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                                    }`}
                                  >
                                    T212 {envLabel} {prop.accountType.toUpperCase()}
                                  </span>
                                </div>
                                <div className="text-xs font-mono text-muted-foreground">
                                  {prop.amountGbp != null && `£${prop.amountGbp.toFixed(2)} `}
                                  {prop.shares != null && `${prop.shares} sh `}
                                  {prop.sellAll && 'ALL shares '}
                                  {prop.stopPrice != null && `· Stop @ ${prop.stopPrice}`}
                                </div>
                              </div>
                              <p className="text-xs text-muted-foreground">{prop.thesis}</p>

                              {receipt ? (
                                <div
                                  className={`rounded-lg px-3 py-2 text-xs flex items-center gap-2 ${
                                    receipt.ok
                                      ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30'
                                      : 'bg-rose-500/15 text-rose-200 border border-rose-500/30'
                                  }`}
                                >
                                  {receipt.ok ? (
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  ) : (
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                  )}
                                  <span>{receipt.text}</span>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {!isArmed ? (
                                    <button
                                      type="button"
                                      onClick={() => setArmedKey(pKey)}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                                    >
                                      Review &amp; Execute on Trading 212
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isRunning}
                                        onClick={() => executeProposal(pKey, prop)}
                                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                                      >
                                        {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                        Confirm {prop.action} on {envLabel} {prop.accountType.toUpperCase()}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isRunning}
                                        onClick={() => setArmedKey(null)}
                                        className="px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground"
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {msg.verifiedTickers && msg.verifiedTickers.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-border/40 flex flex-wrap gap-1.5">
                        {msg.verifiedTickers.map((t) => (
                          <span
                            key={t.symbol}
                            className="text-[11px] font-mono px-2 py-0.5 rounded bg-navy-900 border border-border/50 text-muted-foreground"
                          >
                            {t.symbol} {t.priceDisplay} ({t.asOfDate})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}

              {(sending || committeeRunning || briefingRunning) && (
                <div className="rounded-xl p-4 bg-navy-800/60 border border-border/50 mr-4 flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>
                    {committeeRunning
                      ? 'Running 2-Model Investment Committee (Lead Analyst + Devil’s Advocate)...'
                      : briefingRunning
                        ? 'Building live portfolio briefing and sending to Telegram...'
                        : webSearch
                          ? 'Grounding live GBP portfolio, Yahoo fundamentals & OpenRouter Web Search...'
                          : 'Grounding live GBP portfolio, fundamentals & querying AI analyst...'}
                  </span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(input);
              }}
              className="p-3 border-t border-border/60 flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendPrompt(input);
                  }
                }}
                placeholder="Ask your investment analyst... (Shift+Enter for new line)"
                className="flex-1 resize-none rounded-lg bg-navy-800 border border-border/60 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-emerald-500/50"
              />
              <button
                type="button"
                onClick={runCommitteeReview}
                disabled={sending || committeeRunning || !canSendNow}
                className="px-3 py-2.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                title="Run 2 distinct models: Lead Analyst (Bull/Base) vs Devil's Advocate (Bear/Risk)"
              >
                <Scale className="w-4 h-4" /> Committee
              </button>
              <button
                type="submit"
                disabled={sending || committeeRunning || !input.trim() || !canSendNow}
                className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Send className="w-4 h-4" /> Send
              </button>
            </form>
          </section>
        </div>
      </main>

      {/* Log to Decision Journal Modal */}
      {journalModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-navy-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Log to Decision Journal</h3>
              <button onClick={() => setJournalModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveJournal} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] text-muted-foreground">Ticker *</label>
                  <input
                    required
                    value={jTicker}
                    onChange={(e) => setJTicker(e.target.value)}
                    placeholder="VWRL.L"
                    className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Classification</label>
                  <select
                    value={jClassification}
                    onChange={(e) => setJClassification(e.target.value as InvestmentClassification)}
                    className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm"
                  >
                    <option value="CORE">CORE</option>
                    <option value="GROWTH">GROWTH</option>
                    <option value="TACTICAL">TACTICAL</option>
                    <option value="SPECULATIVE">SPECULATIVE</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Decision</label>
                  <select
                    value={jDecision}
                    onChange={(e) => setJDecision(e.target.value as AdvisorDecision)}
                    className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm"
                  >
                    <option value="BUY">BUY</option>
                    <option value="WAIT">WAIT</option>
                    <option value="HOLD">HOLD</option>
                    <option value="REDUCE">REDUCE</option>
                    <option value="SELL">SELL</option>
                    <option value="AVOID">AVOID</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">100-Point Scorecard (optional)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={jScore}
                  onChange={(e) => setJScore(e.target.value)}
                  placeholder="e.g. 82"
                  className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">Thesis &amp; Supporting Evidence *</label>
                <textarea
                  required
                  rows={4}
                  value={jThesis}
                  onChange={(e) => setJThesis(e.target.value)}
                  className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">Key Risks / Invalidation</label>
                <input
                  value={jRisks}
                  onChange={(e) => setJRisks(e.target.value)}
                  placeholder="What would prove us wrong?"
                  className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setJournalModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={jSaving}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  {jSaving ? 'Saving...' : 'Save Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
