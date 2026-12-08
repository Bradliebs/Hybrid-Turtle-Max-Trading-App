'use client';

import type { InvestmentScorecard } from '@/lib/advisor/scorecard';

const CATEGORY_META: Array<{
  key: keyof InvestmentScorecard['categories'];
  label: string;
  max: number;
}> = [
  { key: 'businessQuality', label: 'Business Quality', max: 20 },
  { key: 'valuation', label: 'Valuation', max: 15 },
  { key: 'earningsGrowth', label: 'Earnings & Growth', max: 15 },
  { key: 'technicalStrength', label: 'Technicals', max: 15 },
  { key: 'catalysts', label: 'Catalysts', max: 10 },
  { key: 'marketConditions', label: 'Market Regime', max: 10 },
  { key: 'riskReward', label: 'Risk / Reward', max: 15 },
];

export default function ScorecardCard({ scorecard }: { scorecard: InvestmentScorecard }) {
  const total = scorecard.computedTotal;
  const scoreColor =
    total >= 85
      ? 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15'
      : total >= 75
        ? 'text-sky-300 border-sky-500/40 bg-sky-500/15'
        : total >= 65
          ? 'text-amber-300 border-amber-500/40 bg-amber-500/15'
          : 'text-rose-300 border-rose-500/40 bg-rose-500/15';

  const bandLabel =
    scorecard.band === 'HIGH_PRIORITY'
      ? 'High-Priority Candidate'
      : scorecard.band === 'POTENTIAL'
        ? 'Potential Opportunity'
        : scorecard.band === 'WATCHLIST'
          ? 'Watchlist'
          : 'Avoid';

  return (
    <div className="rounded-xl border border-border/70 bg-navy-900/85 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono font-bold text-sm text-foreground">{scorecard.ticker}</span>
          {scorecard.name && (
            <span className="text-xs text-muted-foreground truncate max-w-[200px]">
              {scorecard.name}
            </span>
          )}
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-navy-800 border border-border/60">
            {scorecard.classification}
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            {scorecard.decision}
          </span>
        </div>
        <div className={`px-2.5 py-0.5 rounded-full text-xs font-bold border tabular-nums ${scoreColor}`}>
          {total} / 100 · {bandLabel}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
        {CATEGORY_META.map(({ key, label, max }) => {
          const val = scorecard.categories[key];
          const pct = Math.max(0, Math.min(100, (val / max) * 100));
          const barColor =
            pct >= 75 ? 'bg-emerald-400' : pct >= 55 ? 'bg-sky-400' : pct >= 40 ? 'bg-amber-400' : 'bg-rose-400';
          return (
            <div key={key} className="space-y-0.5">
              <div className="flex justify-between text-[11px] tabular-nums">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-mono text-foreground">
                  {val}/{max}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-navy-800 overflow-hidden">
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {scorecard.summary && (
        <p className="text-xs text-muted-foreground pt-1 border-t border-border/40">
          {scorecard.summary}
        </p>
      )}
    </div>
  );
}
