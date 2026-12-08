'use client';

import { useState, useEffect, useCallback } from 'react';
import Navbar from '@/components/shared/Navbar';
import AdvisorMarkdown from '@/components/advisor/AdvisorMarkdown';
import type {
  AdvisorDecision,
  DecisionJournalEntry,
  InvestmentClassification,
} from '@/lib/advisor/store';
import { BookOpen, Plus, Trash2, CheckCircle2, X, Sparkles, Loader2 } from 'lucide-react';

export default function AdvisorJournalPage() {
  const [entries, setEntries] = useState<DecisionJournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [reviewEntry, setReviewEntry] = useState<DecisionJournalEntry | null>(null);
  const [autopsyLoading, setAutopsyLoading] = useState(false);
  const [autopsyError, setAutopsyError] = useState<string | null>(null);
  const [autopsyResult, setAutopsyResult] = useState<{
    model: string;
    autopsy: string;
    entriesAnalyzed: number;
  } | null>(null);

  // Create form state
  const [ticker, setTicker] = useState('');
  const [name, setName] = useState('');
  const [classification, setClassification] = useState<InvestmentClassification>('CORE');
  const [decision, setDecision] = useState<AdvisorDecision>('BUY');
  const [score, setScore] = useState('');
  const [marketRegime, setMarketRegime] = useState<'BULLISH' | 'NEUTRAL' | 'BEARISH'>('NEUTRAL');
  const [thesis, setThesis] = useState('');
  const [risks, setRisks] = useState('');
  const [positionSizeGbp, setPositionSizeGbp] = useState('');

  // Review form state
  const [actualOutcome, setActualOutcome] = useState('');
  const [netReturnGbp, setNetReturnGbp] = useState('');
  const [lessons, setLessons] = useState('');

  const loadJournal = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/advisor/journal', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setEntries(data.entries);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJournal();
  }, [loadJournal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/advisor/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker,
        name,
        classification,
        decision,
        score: score ? Number(score) : null,
        marketRegime,
        thesis,
        risks,
        positionSizeGbp: positionSizeGbp ? Number(positionSizeGbp) : null,
      }),
    });
    if (res.ok) {
      setShowCreate(false);
      setTicker('');
      setName('');
      setThesis('');
      setRisks('');
      setScore('');
      setPositionSizeGbp('');
      await loadJournal();
    }
  };

  const openReview = (entry: DecisionJournalEntry) => {
    setReviewEntry(entry);
    setActualOutcome(entry.actualOutcome || '');
    setNetReturnGbp(entry.netReturnGbp != null ? String(entry.netReturnGbp) : '');
    setLessons(entry.lessons || '');
  };

  const handleReviewSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewEntry) return;
    const res = await fetch('/api/advisor/journal', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: reviewEntry.id,
        actualOutcome,
        netReturnGbp: netReturnGbp !== '' ? Number(netReturnGbp) : null,
        lessons,
      }),
    });
    if (res.ok) {
      setReviewEntry(null);
      await loadJournal();
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/advisor/journal?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadJournal();
  };

  const runAutopsy = async () => {
    setAutopsyLoading(true);
    setAutopsyError(null);
    try {
      const res = await fetch('/api/advisor/journal/autopsy', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setAutopsyResult({
          model: data.model,
          autopsy: data.autopsy,
          entriesAnalyzed: data.entriesAnalyzed,
        });
      } else {
        setAutopsyError(data?.error?.message || 'Autopsy failed.');
      }
    } catch {
      setAutopsyError('Network error running Decision Journal Autopsy.');
    } finally {
      setAutopsyLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-emerald-400" />
              Persistent Decision Journal
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Evaluate decision quality separately from financial outcomes. Automatically shared with your OpenRouter analyst on &ldquo;What have we learnt?&rdquo;.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={autopsyLoading || entries.length === 0}
              onClick={runAutopsy}
              className="px-3.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {autopsyLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Run AI Journal Autopsy
            </button>
            <button
              onClick={() => setShowCreate(true)}
              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Log Decision
            </button>
          </div>
        </div>

        {autopsyError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {autopsyError}
          </div>
        )}

        {autopsyResult && (
          <section className="rounded-xl border border-amber-500/35 bg-navy-900/85 p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-amber-200 flex items-center gap-2">
                <Sparkles className="w-4 h-4" />
                Decision Journal Autopsy ({autopsyResult.entriesAnalyzed} entries · {autopsyResult.model})
              </div>
              <button onClick={() => setAutopsyResult(null)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <AdvisorMarkdown content={autopsyResult.autopsy} className="text-xs" />
          </section>
        )}

        {loading ? (
          <div className="rounded-xl border border-border/60 bg-navy-900/70 p-8 text-center text-xs text-muted-foreground">
            Loading journal...
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-xl border border-border/60 bg-navy-900/70 p-10 text-center space-y-2">
            <div className="text-sm font-medium">No decisions recorded yet</div>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Log your thesis, 100-point score, risks, and later review outcomes here so the system compounds real lessons instead of repeating old mistakes.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {entries.map((entry) => (
              <article key={entry.id} className="rounded-xl border border-border/70 bg-navy-900/70 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-sm">{entry.ticker}</span>
                    {entry.name && <span className="text-xs text-muted-foreground">{entry.name}</span>}
                    <span className="text-[11px] px-2 py-0.5 rounded bg-navy-800 border border-border/60">
                      {entry.classification}
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {entry.decision}
                    </span>
                    {entry.score != null && (
                      <span className="text-[11px] font-mono text-amber-300">Score: {entry.score}/100</span>
                    )}
                    <span className="text-[11px] text-muted-foreground">{entry.createdAt.slice(0, 10)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openReview(entry)}
                      className="text-xs px-2.5 py-1 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Review Outcome
                    </button>
                    <button
                      onClick={() => handleDelete(entry.id)}
                      className="text-xs p-1.5 rounded text-muted-foreground hover:text-rose-400"
                      title="Delete entry"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">{entry.thesis}</p>

                {entry.risks && (
                  <div className="text-xs text-amber-200/90">
                    <strong>Risks / Invalidation:</strong> {entry.risks}
                  </div>
                )}

                {(entry.actualOutcome || entry.lessons || entry.netReturnGbp != null) && (
                  <div className="pt-2 border-t border-border/50 text-xs space-y-1 text-muted-foreground">
                    {entry.netReturnGbp != null && (
                      <div>
                        <strong>Net Return:</strong>{' '}
                        <span className={entry.netReturnGbp >= 0 ? 'text-emerald-400 font-mono' : 'text-rose-400 font-mono'}>
                          {entry.netReturnGbp >= 0 ? '+' : ''}£{entry.netReturnGbp.toFixed(2)}
                        </span>
                      </div>
                    )}
                    {entry.actualOutcome && <div><strong>Outcome:</strong> {entry.actualOutcome}</div>}
                    {entry.lessons && <div><strong>Lesson:</strong> {entry.lessons}</div>}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </main>

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-navy-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">New Decision Journal Entry</h2>
              <button onClick={() => setShowCreate(false)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-muted-foreground">Ticker *</label>
                  <input required value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder="IWFV.L" className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm font-mono" />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Name</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="iShares World Value" className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] text-muted-foreground">Classification</label>
                  <select value={classification} onChange={(e) => setClassification(e.target.value as InvestmentClassification)} className="w-full mt-1 px-2 py-1.5 rounded bg-navy-800 border border-border text-xs">
                    <option value="CORE">CORE</option>
                    <option value="GROWTH">GROWTH</option>
                    <option value="TACTICAL">TACTICAL</option>
                    <option value="SPECULATIVE">SPECULATIVE</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Decision</label>
                  <select value={decision} onChange={(e) => setDecision(e.target.value as AdvisorDecision)} className="w-full mt-1 px-2 py-1.5 rounded bg-navy-800 border border-border text-xs">
                    <option value="BUY">BUY</option>
                    <option value="WAIT">WAIT</option>
                    <option value="HOLD">HOLD</option>
                    <option value="REDUCE">REDUCE</option>
                    <option value="SELL">SELL</option>
                    <option value="AVOID">AVOID</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Regime</label>
                  <select value={marketRegime} onChange={(e) => setMarketRegime(e.target.value as 'BULLISH' | 'NEUTRAL' | 'BEARISH')} className="w-full mt-1 px-2 py-1.5 rounded bg-navy-800 border border-border text-xs">
                    <option value="BULLISH">BULLISH</option>
                    <option value="NEUTRAL">NEUTRAL</option>
                    <option value="BEARISH">BEARISH</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-muted-foreground">Score (0–100)</label>
                  <input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm" />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Position Size (£)</label>
                  <input type="number" step="0.01" min={0} value={positionSizeGbp} onChange={(e) => setPositionSizeGbp(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm" />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">Investment Thesis &amp; Evidence *</label>
                <textarea required rows={3} value={thesis} onChange={(e) => setThesis(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">Risks / What Would Invalidate This</label>
                <input value={risks} onChange={(e) => setRisks(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded border border-border text-xs">Cancel</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Outcome Modal */}
      {reviewEntry && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-navy-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Review Outcome — {reviewEntry.ticker}</h2>
              <button onClick={() => setReviewEntry(null)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleReviewSave} className="space-y-3">
              <div>
                <label className="text-[11px] text-muted-foreground">Net Return (£ GBP, optional)</label>
                <input type="number" step="0.01" value={netReturnGbp} onChange={(e) => setNetReturnGbp(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-sm" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">What Actually Happened?</label>
                <textarea rows={3} value={actualOutcome} onChange={(e) => setActualOutcome(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">Lessons Learned (Skill vs Luck, What to Keep/Change)</label>
                <textarea rows={3} value={lessons} onChange={(e) => setLessons(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 rounded bg-navy-800 border border-border text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setReviewEntry(null)} className="px-3 py-1.5 rounded border border-border text-xs">Cancel</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">Save Review</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
