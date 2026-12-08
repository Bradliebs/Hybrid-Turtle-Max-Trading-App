'use client';

import { useState, useEffect, useCallback } from 'react';
import AdvisorMarkdown from './AdvisorMarkdown';
import type { AutopilotConfig, AutopilotMode, AutopilotRunRecord } from '@/lib/advisor/autopilot';
import {
  Bot,
  ShieldCheck,
  Play,
  FlaskConical,
  Loader2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

export default function AutopilotPanel({
  compact = false,
  onCycleComplete,
}: {
  compact?: boolean;
  onCycleComplete?: () => void;
}) {
  const [config, setConfig] = useState<AutopilotConfig | null>(null);
  const [runs, setRuns] = useState<AutopilotRunRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<'dry' | 'live' | null>(null);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/advisor/autopilot', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok && data.ok) {
      setConfig(data.config);
      setRuns(data.runs || []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateField = <K extends keyof AutopilotConfig>(key: K, value: AutopilotConfig[K]) => {
    setConfig((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const saveConfig = async (override?: Partial<AutopilotConfig>) => {
    if (!config) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/advisor/autopilot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, ...override }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setConfig(data.config);
        setBanner({ kind: 'ok', text: `Saved Autopilot rules — Mode: ${data.config.mode}.` });
      } else {
        setBanner({ kind: 'err', text: data?.error?.message || 'Failed to save Autopilot rules.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const triggerCycle = async (dryRun: boolean) => {
    setRunning(dryRun ? 'dry' : 'live');
    setBanner(null);
    try {
      const res = await fetch('/api/advisor/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setRuns(data.runs || []);
        const execCount = (data.run?.outcomes || []).filter(
          (o: { status: string }) => o.status === 'EXECUTED'
        ).length;
        setBanner({
          kind: 'ok',
          text: dryRun
            ? `Dry run finished (${data.run.outcomes.length} proposal(s) evaluated, 0 live orders sent).`
            : `Autopilot cycle complete (${execCount} order(s) executed on Trading 212, Telegram summary sent).`,
        });
        onCycleComplete?.();
      } else {
        setBanner({ kind: 'err', text: data?.error?.message || 'Autopilot cycle failed.' });
      }
    } catch {
      setBanner({ kind: 'err', text: 'Network error running Autopilot cycle.' });
    } finally {
      setRunning(null);
    }
  };

  if (!config) {
    return (
      <div className="rounded-xl border border-border/70 bg-navy-900/70 p-4 text-xs text-muted-foreground">
        Loading AI Portfolio Autopilot rules...
      </div>
    );
  }

  const modeBadge =
    config.mode === 'FULL_AUTOPILOT'
      ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
      : config.mode === 'STOPS_ONLY'
        ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';

  const latestRun = runs[0] ?? null;

  return (
    <section className="rounded-xl border border-emerald-500/30 bg-navy-900/80 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Bot className="w-4 h-4 text-emerald-400" />
            AI Portfolio Autopilot (Rule-Bound)
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Lets the AI model manage stops and trades automatically <strong>only</strong> inside your hard server-side safety rails (monotonic stops, 0 leverage, 2% max risk, score gate, optional 2-model Critic veto).
          </p>
        </div>
        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${modeBadge}`}>
          {config.mode}
        </span>
      </div>

      {banner && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
            banner.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Mode Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {(
          [
            {
              id: 'ADVISORY' as AutopilotMode,
              title: 'Advisory Only',
              desc: 'Evaluates & alerts via Telegram. Never places orders automatically.',
            },
            {
              id: 'STOPS_ONLY' as AutopilotMode,
              title: 'Stops Autopilot',
              desc: 'Auto-places & ratchets GTC stops on non-CORE holdings; BUY/SELL stay manual.',
            },
            {
              id: 'FULL_AUTOPILOT' as AutopilotMode,
              title: 'Full Autopilot',
              desc: 'Auto-executes SET_STOP, SELL & BUY strictly inside your hard caps below.',
            },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => updateField('mode', opt.id)}
            className={`p-3 rounded-xl border text-left transition-all ${
              config.mode === opt.id
                ? 'border-emerald-500/60 bg-emerald-500/10'
                : 'border-border/60 bg-navy-800/40 hover:bg-navy-800'
            }`}
          >
            <div className="text-xs font-semibold text-foreground">{opt.title}</div>
            <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{opt.desc}</div>
          </button>
        ))}
      </div>

      {/* Hard Guardrail Controls */}
      {!compact && (
        <div className="space-y-3 pt-2 border-t border-border/50">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] text-muted-foreground">Max Orders / Cycle</label>
              <input
                type="number"
                min={1}
                max={5}
                value={config.maxOrdersPerCycle}
                onChange={(e) => updateField('maxOrdersPerCycle', Number(e.target.value) || 1)}
                className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-navy-800 border border-border text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">Max BUY Budget / Cycle (£)</label>
              <input
                type="number"
                min={5}
                max={5000}
                step={5}
                value={config.maxBuyGbpPerCycle}
                onChange={(e) => updateField('maxBuyGbpPerCycle', Number(e.target.value) || 25)}
                className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-navy-800 border border-border text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">Min Scorecard for BUY (/100)</label>
              <input
                type="number"
                min={65}
                max={95}
                value={config.minBuyScore}
                onChange={(e) => updateField('minBuyScore', Number(e.target.value) || 75)}
                className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-navy-800 border border-border text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-muted-foreground">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.requireCriticApproval}
                onChange={(e) => updateField('requireCriticApproval', e.target.checked)}
              />
              Require 2nd-Model Devil&apos;s Advocate approval before any auto BUY/SELL
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.blockBuysInBearishRegime}
                onChange={(e) => updateField('blockBuysInBearishRegime', e.target.checked)}
              />
              Block autonomous BUYs during BEARISH market regime
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.useWebSearch}
                onChange={(e) => updateField('useWebSearch', e.target.checked)}
              />
              Enable OpenRouter :online web research during Autopilot cycles
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.notifyTelegram}
                onChange={(e) => updateField('notifyTelegram', e.target.checked)}
              />
              Send Telegram summary after every Autopilot cycle
            </label>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
        <button
          type="button"
          disabled={saving}
          onClick={() => saveConfig()}
          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Autopilot Rules'}
        </button>

        <button
          type="button"
          disabled={running !== null}
          onClick={() => triggerCycle(true)}
          className="px-3.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          {running === 'dry' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FlaskConical className="w-3.5 h-3.5" />}
          Dry Run (Simulate)
        </button>

        <button
          type="button"
          disabled={running !== null || config.mode === 'ADVISORY'}
          onClick={() => triggerCycle(false)}
          className="px-3.5 py-1.5 rounded-lg border border-rose-500/40 bg-rose-600/80 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          title={
            config.mode === 'ADVISORY'
              ? 'Switch mode to STOPS_ONLY or FULL_AUTOPILOT and click Save to enable live runs'
              : `Run live ${config.mode} cycle now`
          }
        >
          {running === 'live' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          Run Live {config.mode === 'STOPS_ONLY' ? 'Stops' : 'Autopilot'} Cycle
        </button>

        <span className="text-[11px] text-muted-foreground ml-auto font-mono">
          CLI / Cron: npm run advisor:autopilot
        </span>
      </div>

      {/* Latest Run Output */}
      {latestRun && (
        <div className="rounded-lg border border-border/60 bg-navy-800/60 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground">
              Last Run: {latestRun.ranAtUtc.slice(0, 16).replace('T', ' ')} UTC ·{' '}
              {latestRun.dryRun ? 'DRY RUN' : latestRun.mode} · {latestRun.marketRegime}
            </span>
            <span className="font-mono">
              {latestRun.analystModel}
              {latestRun.criticModel ? ` + Critic ${latestRun.criticModel}` : ''}
            </span>
          </div>

          {latestRun.outcomes.length === 0 ? (
            <div className="text-xs text-muted-foreground">No orders proposed — stayed patient.</div>
          ) : (
            <div className="space-y-1.5">
              {latestRun.outcomes.map((o, idx) => (
                <div
                  key={idx}
                  className="text-xs rounded px-2.5 py-1.5 bg-navy-900/80 border border-border/50 flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="font-mono">
                    <strong>[{o.status}]</strong> {o.proposal.action} {o.proposal.ticker}
                    {o.proposal.stopPrice != null ? ` @ ${o.proposal.stopPrice}` : ''}
                  </span>
                  <span className="text-muted-foreground">{o.reason}</span>
                </div>
              ))}
            </div>
          )}

          {!compact && (
            <details className="pt-1">
              <summary className="text-[11px] text-emerald-400 cursor-pointer hover:underline">
                View full Autopilot analyst reasoning
              </summary>
              <div className="mt-2 pt-2 border-t border-border/40 max-h-72 overflow-y-auto">
                <AdvisorMarkdown content={latestRun.summary} className="text-xs" />
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
