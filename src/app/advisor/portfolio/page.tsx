'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Navbar from '@/components/shared/Navbar';
import AdvisorMarkdown from '@/components/advisor/AdvisorMarkdown';
import ScorecardCard from '@/components/advisor/ScorecardCard';
import AutopilotPanel from '@/components/advisor/AutopilotPanel';
import { calculateAdvisorPositionSize } from '@/lib/advisor/sizing';
import type { AdvisorLiveContext, AdvisorPortfolioPosition } from '@/lib/advisor/market-context';
import type { InvestmentClassification } from '@/lib/advisor/store';
import type { TradeProposal } from '@/lib/advisor/trade-proposal';
import type { InvestmentScorecard } from '@/lib/advisor/scorecard';
import {
  RefreshCw,
  Calculator,
  AlertTriangle,
  PieChart,
  Shield,
  Sparkles,
  Loader2,
  Zap,
  CheckCircle2,
} from 'lucide-react';

const TARGET_WEIGHTS: Record<'CORE' | 'GROWTH' | 'TACTICAL' | 'CASH', number> = {
  CORE: 60,
  GROWTH: 20,
  TACTICAL: 10,
  CASH: 10,
};

export default function AdvisorPortfolioPage() {
  const [context, setContext] = useState<AdvisorLiveContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [stopDrafts, setStopDrafts] = useState<Record<string, string>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Inline AI Agent Feedback state
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentReply, setAgentReply] = useState<{
    content: string;
    model: string;
    proposals: TradeProposal[];
    scorecards: InvestmentScorecard[];
  } | null>(null);
  const [armedIdx, setArmedIdx] = useState<number | null>(null);
  const [execIdx, setExecIdx] = useState<number | null>(null);
  const [execReceipts, setExecReceipts] = useState<Record<number, { ok: boolean; text: string }>>({});

  // Interactive GBP Position Sizing Calculator (Section 4 & 10)
  const [accountGbp, setAccountGbp] = useState('212');
  const [riskPct, setRiskPct] = useState('1.0');
  const [stopDistPct, setStopDistPct] = useState('5.0');
  const [targetGainPct, setTargetGainPct] = useState('10.0');
  const [isNonGbp, setIsNonGbp] = useState(false);

  const loadContext = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/advisor/context?benchmarks=false', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setContext(data.context);
        if (data.context.account.equityGbp > 0) {
          setAccountGbp(data.context.account.equityGbp.toFixed(2));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const handleBrokerSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await fetch('/api/advisor/context?benchmarks=false&refresh=true', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setContext(data.context);
        if (data.context.account.equityGbp > 0) {
          setAccountGbp(data.context.account.equityGbp.toFixed(2));
        }
        setSyncMsg(
          data.context.brokerSyncSource === 'live_t212'
            ? `Refreshed live Trading 212 ISA holdings (${data.context.positions.length} position${data.context.positions.length === 1 ? '' : 's'}, £${data.context.account.equityGbp.toFixed(2)} total).`
            : data.context.brokerSyncNote || 'Loaded cached database portfolio snapshot.'
        );
      } else {
        setSyncMsg(data?.error?.message || 'Could not refresh Trading 212 portfolio.');
      }
    } catch {
      setSyncMsg('Could not reach /api/advisor/context.');
    } finally {
      setSyncing(false);
    }
  };

  const handleClassify = async (ticker: string, classification: InvestmentClassification) => {
    await fetch('/api/advisor/journal', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker, classification }),
    });
    await loadContext();
  };

  const handleSetStop = async (pos: AdvisorPortfolioPosition) => {
    const rawStop = Number(stopDrafts[pos.id]);
    if (!Number.isFinite(rawStop) || rawStop <= 0) {
      setSyncMsg(`Enter a valid positive stop price for ${pos.ticker} (${pos.currency}).`);
      return;
    }
    setActionBusyId(pos.id);
    setSyncMsg(null);
    try {
      const res = await fetch('/api/advisor/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmed: true,
          proposal: {
            action: 'SET_STOP',
            ticker: pos.ticker,
            t212Ticker: pos.fullTicker,
            accountType: pos.accountType === 'invest' ? 'invest' : 'isa',
            classification: pos.classification,
            stopPrice: rawStop,
            thesis: `Protective GTC stop set from Portfolio panel for ${pos.ticker} @ ${rawStop} ${pos.currency}.`,
          },
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSyncMsg(data.receipt.statusMessage);
        setStopDrafts((prev) => ({ ...prev, [pos.id]: '' }));
        await handleBrokerSync();
      } else {
        setSyncMsg(data?.error?.message || 'Failed to place stop order.');
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const runAgentFeedback = async (promptText: string) => {
    setAgentLoading(true);
    setAgentError(null);
    setArmedIdx(null);
    setExecReceipts({});
    try {
      const heldTickers = (context?.positions ?? []).map((p) => p.ticker).slice(0, 6);
      const res = await fetch('/api/advisor/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: promptText }],
          tickers: heldTickers.length > 0 ? heldTickers : undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        const proposals: TradeProposal[] = Array.isArray(data.proposals) ? data.proposals : [];
        const scorecards: InvestmentScorecard[] = Array.isArray(data.scorecards) ? data.scorecards : [];
        setAgentReply({
          content: data.reply,
          model: data.model,
          proposals,
          scorecards,
        });
        // Auto-populate suggested SET_STOP prices into the Open Holdings inputs so "Set" lights up immediately
        if (proposals.length > 0 && context?.positions) {
          const nextDrafts: Record<string, string> = {};
          for (const prop of proposals) {
            if (prop.action === 'SET_STOP' && prop.stopPrice != null) {
              const matched = context.positions.find(
                (p) =>
                  p.ticker.toUpperCase() === prop.ticker.toUpperCase() ||
                  (prop.t212Ticker && p.fullTicker === prop.t212Ticker)
              );
              if (matched) {
                nextDrafts[matched.id] = String(prop.stopPrice);
              }
            }
          }
          if (Object.keys(nextDrafts).length > 0) {
            setStopDrafts((prev) => ({ ...prev, ...nextDrafts }));
          }
        }
      } else {
        setAgentError(data?.error?.message || 'Agent feedback request failed.');
      }
    } catch {
      setAgentError('Could not reach /api/advisor/chat.');
    } finally {
      setAgentLoading(false);
    }
  };

  const executeAgentProposal = async (idx: number, proposal: TradeProposal) => {
    setExecIdx(idx);
    try {
      const res = await fetch('/api/advisor/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true, proposal }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setExecReceipts((prev) => ({
          ...prev,
          [idx]: { ok: true, text: data.receipt.statusMessage },
        }));
        setArmedIdx(null);
        await handleBrokerSync();
      } else {
        setExecReceipts((prev) => ({
          ...prev,
          [idx]: { ok: false, text: data?.error?.message || 'Execution blocked or failed.' },
        }));
      }
    } catch {
      setExecReceipts((prev) => ({
        ...prev,
        [idx]: { ok: false, text: 'Network error submitting order to Trading 212.' },
      }));
    } finally {
      setExecIdx(null);
    }
  };

  const sizing = useMemo(() => {
    try {
      return calculateAdvisorPositionSize({
        accountValueGbp: Number(accountGbp),
        riskPercent: Number(riskPct),
        stopDistancePercent: Number(stopDistPct),
        targetGainPercent: targetGainPct ? Number(targetGainPct) : undefined,
        isNonGbpInstrument: isNonGbp,
      });
    } catch {
      return null;
    }
  }, [accountGbp, riskPct, stopDistPct, targetGainPct, isNonGbp]);

  const allocation = useMemo(() => {
    const totalEquity = context?.account.equityGbp || 0;
    const buckets: Record<'CORE' | 'GROWTH' | 'TACTICAL' | 'SPECULATIVE' | 'CASH', number> = {
      CORE: 0,
      GROWTH: 0,
      TACTICAL: 0,
      SPECULATIVE: 0,
      CASH: 0,
    };
    for (const p of context?.positions ?? []) {
      buckets[p.classification] += p.estimatedValueGbp;
    }
    const invested = buckets.CORE + buckets.GROWTH + buckets.TACTICAL + buckets.SPECULATIVE;
    buckets.CASH = Math.max(0, totalEquity - invested);
    const pct = (val: number) => (totalEquity > 0 ? (val / totalEquity) * 100 : 0);
    return { totalEquity, buckets, pct };
  }, [context]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Portfolio &amp; Risk Sizing</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              60/20/10/10 mature allocation guide (flexible for small accounts) and GBP risk-first position sizing.
            </p>
          </div>
          <button
            onClick={handleBrokerSync}
            disabled={syncing}
            className="px-3.5 py-2 rounded-lg border border-border bg-navy-800 hover:bg-navy-700 text-xs font-medium inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing Trading 212...' : 'Sync Trading 212'}
          </button>
        </div>

        {syncMsg && (
          <div className="rounded-lg border border-border bg-navy-800/80 px-4 py-2 text-xs text-muted-foreground">
            {syncMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Hybrid Allocation & Open Holdings */}
          <section className="lg:col-span-8 space-y-5">
            <div className="rounded-xl border border-border/70 bg-navy-900/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-emerald-400" />
                  Hybrid Allocation vs Mature Target
                </h2>
                <span className="text-xs font-mono text-muted-foreground">
                  Total: £{allocation.totalEquity.toFixed(2)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(['CORE', 'GROWTH', 'TACTICAL', 'CASH'] as const).map((bucket) => {
                  const val = allocation.buckets[bucket];
                  const curPct = allocation.pct(val);
                  const tgt = TARGET_WEIGHTS[bucket];
                  return (
                    <div key={bucket} className="rounded-lg border border-border/50 bg-navy-800/50 p-3">
                      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{bucket}</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums">{curPct.toFixed(1)}%</div>
                      <div className="text-[11px] text-muted-foreground tabular-nums">
                        £{val.toFixed(2)} · Target {tgt}%
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-border/70 bg-navy-900/70 overflow-hidden">
              <div className="px-5 py-3 border-b border-border/60 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Open Holdings</h2>
                <span className="text-xs text-muted-foreground">
                  {loading ? 'Loading...' : `${context?.positions.length ?? 0} position(s)`}
                </span>
              </div>

              {(context?.positions.length ?? 0) === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  No open positions recorded in the database. Cash is a valid position — or click{' '}
                  <strong>Sync Trading 212</strong> to import live ISA holdings.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Ticker</th>
                        <th>Classification</th>
                        <th>Shares</th>
                        <th>Avg / Current</th>
                        <th>Value (£)</th>
                        <th>P&amp;L (£)</th>
                        <th>Protective Stop</th>
                      </tr>
                    </thead>
                    <tbody>
                      {context?.positions.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <div className="font-mono font-semibold">{p.ticker}</div>
                            <div className="text-[11px] text-muted-foreground truncate max-w-[140px]">{p.name}</div>
                          </td>
                          <td>
                            <select
                              value={p.classification}
                              onChange={(e) => handleClassify(p.ticker, e.target.value as InvestmentClassification)}
                              className="px-2 py-1 rounded bg-navy-800 border border-border text-xs"
                            >
                              <option value="CORE">CORE</option>
                              <option value="GROWTH">GROWTH</option>
                              <option value="TACTICAL">TACTICAL</option>
                              <option value="SPECULATIVE">SPECULATIVE</option>
                            </select>
                          </td>
                          <td className="tabular-nums text-xs">{p.shares.toFixed(4)}</td>
                          <td className="tabular-nums text-xs">
                            <div>{p.entryPrice.toFixed(2)} {p.currency}</div>
                            <div className="text-muted-foreground">
                              {p.currentPrice != null ? `Now ${p.currentPrice.toFixed(2)}` : '—'}
                            </div>
                          </td>
                          <td className="tabular-nums font-medium">£{p.estimatedValueGbp.toFixed(2)}</td>
                          <td className={`tabular-nums font-medium text-xs ${(p.profitLossGbp ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {p.profitLossGbp != null
                              ? `${p.profitLossGbp >= 0 ? '+' : ''}£${p.profitLossGbp.toFixed(2)}${p.profitLossPct != null ? ` (${p.profitLossPct >= 0 ? '+' : ''}${p.profitLossPct.toFixed(1)}%)` : ''}`
                              : '—'}
                          </td>
                          <td>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="any"
                                value={stopDrafts[p.id] ?? ''}
                                onChange={(e) => setStopDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                placeholder={p.currentStop != null ? `${p.currentStop}` : p.currency}
                                className="w-20 px-1.5 py-1 rounded bg-navy-800 border border-border text-xs font-mono"
                              />
                              <button
                                type="button"
                                disabled={actionBusyId === p.id || !stopDrafts[p.id]}
                                onClick={() => handleSetStop(p)}
                                className="px-2 py-1 rounded bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                                title="Place/raise GTC stop order on Trading 212"
                              >
                                <Shield className="w-3 h-3" />
                                Set
                              </button>
                            </div>
                            {p.currentStop != null && (
                              <div className="text-[10px] text-emerald-400 mt-0.5 font-mono">
                                Active: {p.currentStop} {p.currency}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Inline AI Agent Feedback & Trade/Stop Recommendations */}
            <div className="rounded-xl border border-emerald-500/30 bg-navy-900/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    AI Agent Portfolio &amp; Stop-Loss Feedback
                  </h2>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Reviews your live holdings, active broker stops, cash allocation, and next stock/ETF ideas using your Intelligent Investing &amp; Trading instructions.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={agentLoading}
                    onClick={() =>
                      runAgentFeedback(
                        'Audit my live Trading 212 ISA holdings and active protective stops right now. Use the verified ATR14 and 10d/20d Swing Support levels provided in the live context. For any unprotected GROWTH or TACTICAL single stock (such as WRB), calculate a concrete protective stop price below current price and emit a ```trade-proposal``` JSON block with action "SET_STOP" so I can apply it to Trading 212 immediately. Keep CORE index ETFs (VWRP.L) stop-free and do not lower any existing stop (BAB.L).'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {agentLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Audit Holdings &amp; Stops
                  </button>
                  <button
                    type="button"
                    disabled={agentLoading}
                    onClick={() =>
                      runAgentFeedback(
                        'Review my current cash and 60/20/10/10 allocation. Should I keep cash, add to CORE GBP ETFs, or open a new position? Give specific GBP sizing respecting the 0.5%-1% tactical risk rule and 0% FX preference, with trade-proposal blocks only if an immediate BUY is warranted.'
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-xs"
                  >
                    Cash &amp; Next Stock
                  </button>
                  <button
                    type="button"
                    disabled={agentLoading}
                    onClick={() =>
                      runAgentFeedback(
                        'Challenge my current portfolio ruthlessly: highlight concentration, stop-loss placement risks, currency drag, and whether any holding should be trimmed or sold.'
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-navy-800 hover:bg-navy-700 disabled:opacity-50 text-xs"
                  >
                    Challenge Portfolio
                  </button>
                </div>
              </div>

              {agentError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {agentError}
                </div>
              )}

              {agentLoading && (
                <div className="rounded-lg border border-border/50 bg-navy-800/60 p-4 flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Evaluating live Trading 212 holdings, stops, and verified market trends...</span>
                </div>
              )}

              {agentReply && !agentLoading && (
                <div className="space-y-3">
                  <div className="text-[11px] font-mono text-muted-foreground">
                    Model: {agentReply.model}
                  </div>
                  <div className="rounded-lg bg-navy-800/70 border border-border/50 p-4 max-h-[460px] overflow-y-auto">
                    <AdvisorMarkdown content={agentReply.content} className="text-xs" />
                  </div>

                  {agentReply.scorecards.length > 0 && (
                    <div className="space-y-2">
                      {agentReply.scorecards.map((sc, sIdx) => (
                        <ScorecardCard key={sIdx} scorecard={sc} />
                      ))}
                    </div>
                  )}

                  {agentReply.proposals.length > 0 && (
                    <div className="space-y-2">
                      {agentReply.proposals.map((prop, idx) => {
                        const receipt = execReceipts[idx];
                        const isArmed = armedIdx === idx;
                        const isBusy = execIdx === idx;
                        const envLabel = (context?.account.t212Environment || 'demo').toUpperCase();
                        return (
                          <div
                            key={idx}
                            className="rounded-xl border border-emerald-500/40 bg-navy-800/90 p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                  <Zap className="w-3 h-3" /> {prop.action}
                                </span>
                                <span className="font-mono font-semibold text-xs">{prop.ticker}</span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-navy-900 border border-border/60">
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
                                <div className="flex items-center gap-2">
                                  {!isArmed ? (
                                    <button
                                      type="button"
                                      onClick={() => setArmedIdx(idx)}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                                    >
                                      Update Trading 212 ({prop.action})
                                    </button>
                                  ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => executeAgentProposal(idx, prop)}
                                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                                    >
                                      {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                      Confirm {prop.action} on {envLabel} {prop.accountType.toUpperCase()}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setArmedIdx(null)}
                                      className="px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground"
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
                </div>
              )}
            </div>

            <AutopilotPanel compact onCycleComplete={handleBrokerSync} />
          </section>

          {/* GBP Position Sizing Calculator */}
          <section className="lg:col-span-4">
            <div className="rounded-xl border border-border/70 bg-navy-900/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-emerald-400" />
                  GBP Position Sizing Calculator
                </h2>
                <span className="text-[11px] text-muted-foreground">0.5%–1.0% Normal Risk</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-muted-foreground">Account Value (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={accountGbp}
                    onChange={(e) => setAccountGbp(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Risk per Trade (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="5"
                    value={riskPct}
                    onChange={(e) => setRiskPct(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Stop Distance (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="50"
                    value={stopDistPct}
                    onChange={(e) => setStopDistPct(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Target Gain (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={targetGainPct}
                    onChange={(e) => setTargetGainPct(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-lg bg-navy-800 border border-border text-sm tabular-nums"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={isNonGbp}
                  onChange={(e) => setIsNonGbp(e.target.checked)}
                  className="rounded border-border"
                />
                Non-GBP listing (include Trading 212 0.30% round-trip FX cost estimate)
              </label>

              {sizing && (
                <div className="space-y-3 pt-2 border-t border-border/50">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-navy-800/70 p-3 border border-border/50">
                      <div className="text-[11px] text-muted-foreground">Planned Capital at Risk</div>
                      <div className="text-xl font-semibold text-amber-300 tabular-nums mt-0.5">
                        £{sizing.plannedRiskGbp.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-navy-800/70 p-3 border border-emerald-500/30">
                      <div className="text-[11px] text-muted-foreground">Position Size (Cash Capped)</div>
                      <div className="text-xl font-semibold text-emerald-300 tabular-nums mt-0.5">
                        £{sizing.positionSizeGbp.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                    <div className="rounded bg-navy-800/40 p-2.5">
                      <div className="text-muted-foreground">Exposure</div>
                      <div className="font-semibold mt-0.5">{sizing.portfolioExposurePct.toFixed(1)}%</div>
                    </div>
                    <div className="rounded bg-navy-800/40 p-2.5">
                      <div className="text-muted-foreground">Reward : Risk</div>
                      <div className="font-semibold mt-0.5">
                        {sizing.rewardToRiskRatio != null ? `${sizing.rewardToRiskRatio.toFixed(2)} : 1` : '—'}
                      </div>
                    </div>
                    <div className="rounded bg-navy-800/40 p-2.5">
                      <div className="text-muted-foreground">Est. FX Drag</div>
                      <div className="font-semibold mt-0.5">£{sizing.estimatedRoundTripFxCostGbp.toFixed(2)}</div>
                    </div>
                  </div>

                  {sizing.warnings.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-1">
                      {sizing.warnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-xs text-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-[11px] text-muted-foreground">
                    Illustrative sizing before bid-ask spread, slippage, and market gaps. Stops cannot guarantee exact fill prices.
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
