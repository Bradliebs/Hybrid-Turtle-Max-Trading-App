/**
 * Verified live market-data & portfolio context builder for the OpenRouter advisor.
 * Fetches public Yahoo Finance v8 daily bars with strict GBp/GBP/USD currency
 * detection and positive-volume filtering so the LLM never invents prices.
 */

import YahooFinance from 'yahoo-finance2';
import prisma from '@/lib/prisma';
import { ensureDefaultUser } from '@/lib/default-user';
import { getFXRate } from '@/lib/market-data';
import {
  DualT212Client,
  getCredentialsForAccount,
  type DualAccountResult,
} from '@/lib/trading212-dual';
import { Trading212Client, mapT212Position } from '@/lib/trading212';
import {
  getPositionClassifications,
  listDecisionJournal,
  type DecisionJournalEntry,
  type InvestmentClassification,
} from './store';

export interface TickerFundamentals {
  trailingPE: number | null;
  forwardPE: number | null;
  revenueGrowthPct: number | null;
  profitMarginPct: number | null;
  returnOnEquityPct: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  nextEarningsDate: string | null;
}

export interface VerifiedTickerSnapshot {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  asOfDate: string;
  price: number;
  priceDisplay: string;
  sma200: number | null;
  aboveSma200: boolean | null;
  atr14: number | null;
  low10: number | null;
  low20: number | null;
  return1mPct: number | null;
  return6mPct: number | null;
  return12mPct: number | null;
  fxHazardWarning: string | null;
  fundamentals?: TickerFundamentals | null;
}

export interface AdvisorPortfolioPosition {
  id: string;
  ticker: string;
  fullTicker?: string;
  name: string;
  shares: number;
  entryPrice: number;
  currentPrice: number | null;
  currentStop: number | null;
  currency: string;
  accountType: string;
  source: 'trading212' | 'database';
  classification: InvestmentClassification;
  investedGbp: number | null;
  estimatedValueGbp: number;
  profitLossGbp: number | null;
  profitLossPct: number | null;
}

export interface AdvisorLiveContext {
  fetchedAtUtc: string;
  brokerSyncSource: 'live_t212' | 'database_fallback';
  brokerSyncNote: string | null;
  account: {
    equityGbp: number;
    isaCashGbp: number | null;
    isaInvestedGbp: number | null;
    isaUnrealisedPlGbp: number | null;
    isaTotalValueGbp: number | null;
    isaConnected: boolean;
    investTotalValueGbp: number | null;
    operatingMode: string;
    riskProfile: string;
    t212Environment: string;
  };
  positions: AdvisorPortfolioPosition[];
  marketRegime: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  benchmarks: VerifiedTickerSnapshot[];
  requestedTickers: VerifiedTickerSnapshot[];
  recentJournal: DecisionJournalEntry[];
}

// Short in-memory cache for read-only Trading 212 fetches to respect T212 rate limits
const T212_CACHE_TTL_MS = 45_000;
let t212LiveCache: {
  fetchedAtMs: number;
  userId: string;
  result: DualAccountResult;
  stopsByTicker: Record<string, number>;
} | null = null;

export function clearAdvisorT212Cache(): void {
  t212LiveCache = null;
}

const yahooFundamentalsClient = new YahooFinance({ suppressNotices: ['yahooSurvey'] });
const FUNDAMENTALS_TTL_MS = 60 * 60 * 1000;
const fundamentalsCache = new Map<string, { expiresAt: number; data: TickerFundamentals | null }>();

function numOrNull(v: unknown, mult = 1): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * mult * 100) / 100 : null;
}

export async function fetchTickerFundamentals(rawSymbol: string): Promise<TickerFundamentals | null> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9.^=-]{1,16}$/.test(symbol)) return null;

  const cached = fundamentalsCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  try {
    const qs = await Promise.race([
      yahooFundamentalsClient.quoteSummary(symbol, {
        modules: ['financialData', 'summaryDetail', 'defaultKeyStatistics', 'calendarEvents'],
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_500)),
    ]);

    if (!qs) {
      fundamentalsCache.set(symbol, { expiresAt: Date.now() + 10 * 60_000, data: null });
      return null;
    }

    const fd = (qs.financialData ?? {}) as Record<string, unknown>;
    const sd = (qs.summaryDetail ?? {}) as Record<string, unknown>;
    const ks = (qs.defaultKeyStatistics ?? {}) as Record<string, unknown>;
    const ce = (qs.calendarEvents ?? {}) as { earnings?: { earningsDate?: Array<Date | string | number> } };

    let nextEarningsDate: string | null = null;
    const rawDates = ce.earnings?.earningsDate;
    if (Array.isArray(rawDates) && rawDates.length > 0 && rawDates[0]) {
      const d = new Date(rawDates[0]);
      if (!Number.isNaN(d.getTime())) nextEarningsDate = d.toISOString().slice(0, 10);
    }

    const data: TickerFundamentals = {
      trailingPE: numOrNull(sd.trailingPE),
      forwardPE: numOrNull(sd.forwardPE ?? ks.forwardPE),
      revenueGrowthPct: numOrNull(fd.revenueGrowth, 100),
      profitMarginPct: numOrNull(fd.profitMargins, 100),
      returnOnEquityPct: numOrNull(fd.returnOnEquity, 100),
      debtToEquity: numOrNull(fd.debtToEquity),
      dividendYieldPct: numOrNull(sd.dividendYield, 100),
      nextEarningsDate,
    };

    const hasAny = Object.values(data).some((v) => v !== null);
    const out = hasAny ? data : null;
    fundamentalsCache.set(symbol, { expiresAt: Date.now() + FUNDAMENTALS_TTL_MS, data: out });
    return out;
  } catch {
    fundamentalsCache.set(symbol, { expiresAt: Date.now() + 10 * 60_000, data: null });
    return null;
  }
}

export const CORE_BENCHMARK_SYMBOLS = [
  'VWRL.L',
  'VUSA.L',
  'IWFV.L',
  'IWFM.L',
  'IWFQ.L',
  'MINV.L',
  'VHYL.L',
  'SGLN.L',
  'IGLT.L',
  'SPY',
] as const;

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        longName?: string;
        shortName?: string;
        exchangeName?: string;
        currency?: string;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

export async function fetchVerifiedTickerSnapshot(
  rawSymbol: string,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedTickerSnapshot | null> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9.^=-]{1,16}$/.test(symbol)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2y`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as YahooChartResponse;
    const result = data.chart?.result?.[0];
    if (!result?.timestamp?.length) return null;

    const meta = result.meta ?? {};
    const currency = meta.currency || 'UNKNOWN';
    const scale = currency === 'GBp' ? 0.01 : 1;
    const displayCurrency = currency === 'GBp' ? 'GBP' : currency;

    const highsRaw = result.indicators?.quote?.[0]?.high ?? [];
    const lowsRaw = result.indicators?.quote?.[0]?.low ?? [];
    const closesRaw = result.indicators?.quote?.[0]?.close ?? [];
    const volumesRaw = result.indicators?.quote?.[0]?.volume ?? [];

    const clean: Array<{ date: string; high: number; low: number; close: number }> = [];
    for (let i = 0; i < result.timestamp.length; i += 1) {
      const c = closesRaw[i];
      const v = volumesRaw[i];
      if (c == null || !Number.isFinite(c) || c <= 0) continue;
      // Filter synthetic zero-volume LSE NAV glitch prints
      if (symbol.endsWith('.L') && (v == null || v <= 0)) continue;
      const hVal = highsRaw[i];
      const lVal = lowsRaw[i];
      const cScaled = c * scale;
      const hScaled = hVal != null && Number.isFinite(hVal) && hVal > 0 ? Math.max(hVal * scale, cScaled) : cScaled;
      const lScaled = lVal != null && Number.isFinite(lVal) && lVal > 0 ? Math.min(lVal * scale, cScaled) : cScaled;
      const date = new Date(result.timestamp[i] * 1000).toISOString().slice(0, 10);
      clean.push({ date, high: hScaled, low: lScaled, close: cScaled });
    }
    if (clean.length === 0) return null;

    const last = clean[clean.length - 1];
    const sma200 =
      clean.length >= 200
        ? clean.slice(-200).reduce((sum, b) => sum + b.close, 0) / 200
        : null;

    let atr14: number | null = null;
    if (clean.length >= 15) {
      const recent = clean.slice(-15);
      let trSum = 0;
      for (let i = 1; i < recent.length; i += 1) {
        const cur = recent[i];
        const prevC = recent[i - 1].close;
        const tr = Math.max(
          cur.high - cur.low,
          Math.abs(cur.high - prevC),
          Math.abs(cur.low - prevC)
        );
        trSum += tr;
      }
      atr14 = Math.round((trSum / 14) * 10000) / 10000;
    }
    const low10 =
      clean.length >= 10
        ? Math.round(Math.min(...clean.slice(-10).map((b) => b.low)) * 10000) / 10000
        : null;
    const low20 =
      clean.length >= 20
        ? Math.round(Math.min(...clean.slice(-20).map((b) => b.low)) * 10000) / 10000
        : null;

    const pctFrom = (lookback: number): number | null => {
      if (clean.length <= lookback) return null;
      const base = clean[clean.length - 1 - lookback].close;
      if (base <= 0) return null;
      return Math.round(((last.close / base - 1) * 100) * 100) / 100;
    };

    const fxHazardWarning =
      symbol.endsWith('.L') && currency === 'USD'
        ? 'LSE listing quotes in USD (incurs Trading 212 0.15%/side FX fee)'
        : displayCurrency !== 'GBP'
          ? `Non-GBP instrument (${displayCurrency}): incurs 0.15%/side Trading 212 FX fee`
          : null;

    const prefix = displayCurrency === 'GBP' ? '£' : displayCurrency === 'USD' ? '$' : `${displayCurrency} `;

    return {
      symbol: meta.symbol || symbol,
      name: meta.longName || meta.shortName || symbol,
      exchange: meta.exchangeName || 'Unknown',
      currency: displayCurrency,
      asOfDate: last.date,
      price: Math.round(last.close * 10000) / 10000,
      priceDisplay: `${prefix}${last.close.toFixed(2)}`,
      sma200: sma200 != null ? Math.round(sma200 * 10000) / 10000 : null,
      aboveSma200: sma200 != null ? last.close > sma200 : null,
      atr14,
      low10,
      low20,
      return1mPct: pctFrom(21),
      return6mPct: pctFrom(126),
      return12mPct: pctFrom(252),
      fxHazardWarning,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function classifyMarketRegimeFromBenchmarks(
  benchmarks: readonly VerifiedTickerSnapshot[]
): 'BULLISH' | 'NEUTRAL' | 'BEARISH' {
  const spy = benchmarks.find((b) => b.symbol === 'SPY');
  const vwrl = benchmarks.find((b) => b.symbol === 'VWRL.L');
  const flags = [spy?.aboveSma200, vwrl?.aboveSma200].filter((v): v is boolean => v !== null && v !== undefined);
  if (flags.length === 0) return 'NEUTRAL';
  if (flags.every(Boolean)) return 'BULLISH';
  if (flags.every((v) => !v)) return 'BEARISH';
  return 'NEUTRAL';
}

export async function buildAdvisorLiveContext(options?: {
  extraTickers?: string[];
  includeBenchmarks?: boolean;
  forceBrokerRefresh?: boolean;
}): Promise<AdvisorLiveContext> {
  const userId = await ensureDefaultUser();
  const [user, openPositions, classifications, journal] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        equity: true,
        operatingMode: true,
        riskProfile: true,
        t212Environment: true,
        t212ApiKey: true,
        t212ApiSecret: true,
        t212Connected: true,
        t212TotalValue: true,
        t212Cash: true,
        t212Invested: true,
        t212UnrealisedPL: true,
        t212IsaApiKey: true,
        t212IsaApiSecret: true,
        t212IsaCash: true,
        t212IsaInvested: true,
        t212IsaUnrealisedPL: true,
        t212IsaTotalValue: true,
        t212IsaConnected: true,
      },
    }),
    prisma.position.findMany({
      where: { userId, status: 'OPEN' },
      include: { stock: true },
      orderBy: { entryDate: 'desc' },
    }),
    getPositionClassifications(),
    listDecisionJournal(),
  ]);

  let brokerSyncSource: 'live_t212' | 'database_fallback' = 'database_fallback';
  let brokerSyncNote: string | null = null;
  let liveT212: DualAccountResult | null = null;
  let stopsByTicker: Record<string, number> = {};

  if (user) {
    const investCreds = getCredentialsForAccount(user, 'invest');
    const isaCreds = getCredentialsForAccount(user, 'isa');
    if (investCreds || isaCreds) {
      const nowMs = Date.now();
      if (
        !options?.forceBrokerRefresh &&
        t212LiveCache &&
        t212LiveCache.userId === userId &&
        nowMs - t212LiveCache.fetchedAtMs < T212_CACHE_TTL_MS
      ) {
        liveT212 = t212LiveCache.result;
        stopsByTicker = t212LiveCache.stopsByTicker;
      } else {
        try {
          const dualClient = new DualT212Client(investCreds, isaCreds);
          liveT212 = await dualClient.fetchBothAccounts();
          const stopMap: Record<string, number> = {};
          const fetchStops = async (acct: 'isa' | 'invest', creds: typeof isaCreds) => {
            if (!creds) return;
            try {
              const c = new Trading212Client(creds.apiKey, creds.apiSecret, creds.environment);
              const pending = await c.getPendingOrders();
              for (const o of pending) {
                if ((o.type === 'STOP' || o.type === 'STOP_LIMIT') && o.stopPrice && o.stopPrice > 0) {
                  const key = `${acct}:${o.ticker}`;
                  stopMap[key] = Math.max(stopMap[key] ?? 0, Number(o.stopPrice));
                }
              }
            } catch {
              // Non-fatal: keep positions even if pending orders endpoint is rate-limited
            }
          };
          await Promise.all([fetchStops('isa', isaCreds), fetchStops('invest', investCreds)]);
          stopsByTicker = stopMap;
          t212LiveCache = { fetchedAtMs: nowMs, userId, result: liveT212, stopsByTicker };
        } catch (err) {
          brokerSyncNote = err instanceof Error ? err.message : 'Live Trading 212 fetch failed';
        }
      }
    }
  }

  const livePositions: AdvisorPortfolioPosition[] = [];
  if (liveT212) {
    // Pre-fetch USD->GBP FX rate once if any position is non-GBP
    const fxRates: Record<string, number> = { GBP: 1, GBX: 0.01, GBPX: 0.01 };
    const getRateToGbp = async (curr: string): Promise<number> => {
      const up = curr.toUpperCase();
      if (up in fxRates) return fxRates[up];
      try {
        const rate = await getFXRate(up, 'GBP');
        if (Number.isFinite(rate) && rate > 0) {
          fxRates[up] = rate;
          return rate;
        }
      } catch {
        // Fallback to 1 if FX lookup fails
      }
      return 1;
    };

    const addAccountPositions = async (accountType: 'isa' | 'invest', data: DualAccountResult['isa']) => {
      if (!data?.positionsFetched) return;
      for (const raw of data.positions) {
        const mapped = mapT212Position(raw, accountType);
        const rawTicker = mapped.ticker || mapped.fullTicker || 'UNKNOWN';
        const normalizedTicker = /^[A-Z0-9]{2,6}l$/.test(rawTicker)
          ? `${rawTicker.slice(0, -1)}.L`
          : rawTicker.toUpperCase();
        const isEtfName = /\b(ETF|UCITS|ALL-WORLD|S&P|WORLD|GOLD|GILT|INDEX)\b/i.test(mapped.name || '');
        const currencyStr = (mapped.currency || '').trim();
        const rawNotional = mapped.shares * mapped.entryPrice;
        const accountTotalRef = data.summary?.totalValue || 0;
        const looksLikeLsePence =
          currencyStr.toUpperCase() === 'GBX' ||
          currencyStr === 'GBp' ||
          (/l_EQ$/.test(mapped.fullTicker || '') &&
            accountTotalRef > 0 &&
            rawNotional > accountTotalRef * 1.5);
        const inferredCurrency =
          currencyStr ||
          (looksLikeLsePence
            ? 'GBX'
            : /_US_EQ$/.test(mapped.fullTicker || '')
              ? 'USD'
              : 'GBP');
        const pxScale = looksLikeLsePence
          ? 0.01
          : inferredCurrency.toUpperCase() === 'GBP'
            ? 1
            : await getRateToGbp(inferredCurrency);

        const computedInvestedGbp = mapped.shares * mapped.entryPrice * pxScale;
        const computedValueGbp = mapped.shares * mapped.currentPrice * pxScale;
        const computedPlGbp = computedValueGbp - computedInvestedGbp;

        const valueGbp =
          mapped.currentValue > 0
            ? mapped.currentValue
            : mapped.valueInAccountCurrency > 0
              ? mapped.valueInAccountCurrency
              : computedValueGbp;
        const investedGbp = mapped.investedValue > 0 ? mapped.investedValue : computedInvestedGbp;
        const plGbp =
          mapped.currentValue > 0 && Number.isFinite(mapped.profitLoss)
            ? mapped.profitLoss
            : computedPlGbp;
        const plPct =
          investedGbp > 0 && Number.isFinite(plGbp)
            ? Math.round((plGbp / investedGbp) * 10000) / 100
            : Number.isFinite(mapped.profitLossPercent)
              ? Math.round(mapped.profitLossPercent * 100) / 100
              : null;

        livePositions.push({
          id: `t212_${accountType}_${mapped.fullTicker || normalizedTicker}`,
          ticker: normalizedTicker,
          fullTicker: mapped.fullTicker,
          name: mapped.name || normalizedTicker,
          shares: mapped.shares,
          entryPrice: mapped.entryPrice,
          currentPrice: mapped.currentPrice,
          currentStop: stopsByTicker[`${accountType}:${mapped.fullTicker}`] ?? null,
          currency: inferredCurrency,
          accountType,
          source: 'trading212',
          classification:
            classifications[normalizedTicker] ??
            classifications[rawTicker.toUpperCase()] ??
            classifications[(mapped.fullTicker || '').toUpperCase()] ??
            (isEtfName ? 'CORE' : 'GROWTH'),
          investedGbp: Math.round(investedGbp * 100) / 100,
          estimatedValueGbp: Math.round(valueGbp * 100) / 100,
          profitLossGbp: Math.round(plGbp * 100) / 100,
          profitLossPct: plPct,
        });
      }
    };

    if (liveT212.isa?.positionsFetched || liveT212.invest?.positionsFetched) {
      brokerSyncSource = 'live_t212';
      await addAccountPositions('isa', liveT212.isa);
      await addAccountPositions('invest', liveT212.invest);
    }
    const errs = [liveT212.errors.isa, liveT212.errors.invest].filter(Boolean);
    if (errs.length > 0) {
      brokerSyncNote = errs.join('; ');
    }
  }

  const dbPositions: AdvisorPortfolioPosition[] = openPositions.map((p) => {
    const ticker = p.stock.ticker.toUpperCase();
    const isPence = (p.stock.currency || '').toUpperCase() === 'GBX' || ticker.endsWith('.L');
    const unitScale = isPence && p.entryPrice > 500 ? 0.01 : 1;
    return {
      id: p.id,
      ticker,
      name: p.stock.name,
      shares: p.shares,
      entryPrice: p.entryPrice,
      currentPrice: null,
      currentStop: p.currentStop,
      currency: p.stock.currency || 'GBP',
      accountType: p.accountType || 'isa',
      source: 'database',
      classification: classifications[ticker] ?? (p.stock.sleeve === 'ETF' ? 'CORE' : 'TACTICAL'),
      investedGbp: null,
      estimatedValueGbp: Math.round(p.shares * p.entryPrice * unitScale * 100) / 100,
      profitLossGbp: null,
      profitLossPct: null,
    };
  });

  const positions = brokerSyncSource === 'live_t212' ? livePositions : dbPositions;

  const isaSummary = liveT212?.isa?.summary;
  const investSummary = liveT212?.invest?.summary;
  const isaCashGbp = isaSummary?.cash ?? user?.t212IsaCash ?? null;
  const isaInvestedGbp = isaSummary?.investmentsCost ?? user?.t212IsaInvested ?? null;
  const isaUnrealisedPlGbp = isaSummary?.unrealizedPL ?? user?.t212IsaUnrealisedPL ?? null;
  const isaTotalValueGbp = isaSummary?.totalValue ?? user?.t212IsaTotalValue ?? null;
  const investTotalValueGbp = investSummary?.totalValue ?? user?.t212TotalValue ?? null;

  const liveCombinedEquity =
    (isaTotalValueGbp ?? 0) + (investTotalValueGbp ?? 0);
  const equityGbp =
    liveCombinedEquity > 0 ? Math.round(liveCombinedEquity * 100) / 100 : (user?.equity ?? 0);

  const benchmarkSymbols = options?.includeBenchmarks === false ? [] : [...CORE_BENCHMARK_SYMBOLS];
  const heldTickers = positions.map((p) => p.ticker);
  const extraClean = Array.from(
    new Set(
      [...(options?.extraTickers ?? []), ...(options?.includeBenchmarks !== false ? heldTickers : [])]
        .map((t) => t.trim().toUpperCase())
        .filter((t) => t.length > 0)
        .slice(0, 8)
    )
  );

  const [benchmarkResults, extraResults, fundResults] = await Promise.all([
    Promise.all(benchmarkSymbols.map((s) => fetchVerifiedTickerSnapshot(s))),
    Promise.all(extraClean.map((s) => fetchVerifiedTickerSnapshot(s))),
    Promise.all(extraClean.map((s) => fetchTickerFundamentals(s))),
  ]);

  const benchmarks = benchmarkResults.filter((b): b is VerifiedTickerSnapshot => b !== null);
  const requestedTickers: VerifiedTickerSnapshot[] = [];
  for (let i = 0; i < extraResults.length; i += 1) {
    const snap = extraResults[i];
    if (snap) {
      requestedTickers.push({ ...snap, fundamentals: fundResults[i] ?? null });
    }
  }
  const marketRegime = classifyMarketRegimeFromBenchmarks(benchmarks);

  return {
    fetchedAtUtc: new Date().toISOString(),
    brokerSyncSource,
    brokerSyncNote,
    account: {
      equityGbp,
      isaCashGbp,
      isaInvestedGbp,
      isaUnrealisedPlGbp,
      isaTotalValueGbp,
      isaConnected: Boolean(liveT212?.isa || user?.t212IsaConnected),
      investTotalValueGbp,
      operatingMode: user?.operatingMode ?? 'CAPITAL_PRESERVATION',
      riskProfile: user?.riskProfile ?? 'SMALL_ACCOUNT',
      t212Environment: user?.t212Environment ?? 'demo',
    },
    positions,
    marketRegime,
    benchmarks,
    requestedTickers,
    recentJournal: journal.slice(0, 12),
  };
}

export function formatLiveContextForPrompt(ctx: AdvisorLiveContext): string {
  const lines: string[] = [
    `LIVE VERIFIED CONTEXT (fetched ${ctx.fetchedAtUtc} — do NOT invent any figures outside this snapshot or verified sources):`,
    '',
    '### Account & Safety State (Trading 212 UK)',
    `- Data Source: ${ctx.brokerSyncSource === 'live_t212' ? 'LIVE Trading 212 API (verified)' : 'Database fallback'}${ctx.brokerSyncNote ? ` (${ctx.brokerSyncNote})` : ''}`,
    `- Total Account Value: £${ctx.account.equityGbp.toFixed(2)}`,
    `- ISA Total Value: ${ctx.account.isaTotalValueGbp != null ? `£${ctx.account.isaTotalValueGbp.toFixed(2)}` : 'not synced yet'} | ISA Free Cash: ${ctx.account.isaCashGbp != null ? `£${ctx.account.isaCashGbp.toFixed(2)}` : 'unknown'} | ISA Invested Cost: ${ctx.account.isaInvestedGbp != null ? `£${ctx.account.isaInvestedGbp.toFixed(2)}` : 'unknown'} | ISA Unrealised P&L: ${ctx.account.isaUnrealisedPlGbp != null ? `${ctx.account.isaUnrealisedPlGbp >= 0 ? '+' : ''}£${ctx.account.isaUnrealisedPlGbp.toFixed(2)}` : 'unknown'}`,
    `- Legacy Breakout Scanner Mode: ${ctx.account.operatingMode} (separate legacy scanner; does NOT restrict AI Portfolio Autopilot)`,
    `- Execution Rule: Follow active AI Portfolio Autopilot policy or user confirmation; never claim an order is executed unless verified.`,
    '',
    `### Open Holdings (${ctx.positions.length})`,
  ];

  if (ctx.positions.length === 0) {
    lines.push('- Currently 0 open holdings reported.');
  } else {
    for (const p of ctx.positions) {
      const plText =
        p.profitLossGbp != null
          ? `, P&L ${p.profitLossGbp >= 0 ? '+' : ''}£${p.profitLossGbp.toFixed(2)}${p.profitLossPct != null ? ` (${p.profitLossPct >= 0 ? '+' : ''}${p.profitLossPct.toFixed(2)}%)` : ''}`
          : '';
      const curPxText = p.currentPrice != null ? `, current ${p.currentPrice}` : '';
      const stopText = p.currentStop != null ? `, active broker stop ${p.currentStop}` : ', NO active broker stop';
      lines.push(
        `- ${p.ticker} (${p.name}) [T212: ${p.fullTicker || p.ticker}, ${p.classification}, ${p.accountType.toUpperCase()}]: ${p.shares} shares, avg entry ${p.entryPrice} ${p.currency}${curPxText}${stopText}, value £${p.estimatedValueGbp.toFixed(2)}${plText}`
      );
    }
  }

  lines.push('', `### Verified Market Regime & Benchmarks (${ctx.marketRegime})`);
  for (const b of ctx.benchmarks) {
    const smaText = b.sma200 != null ? `SMA200 ${b.sma200.toFixed(2)} (${b.aboveSma200 ? 'ABOVE' : 'BELOW'})` : 'SMA200 n/a';
    const r6 = b.return6mPct != null ? `6m ${b.return6mPct >= 0 ? '+' : ''}${b.return6mPct}%` : '6m n/a';
    const r12 = b.return12mPct != null ? `12m ${b.return12mPct >= 0 ? '+' : ''}${b.return12mPct}%` : '12m n/a';
    lines.push(`- ${b.symbol} (${b.name}): ${b.priceDisplay} ${b.currency} as of ${b.asOfDate} | ${smaText} | ${r6} | ${r12}${b.fxHazardWarning ? ` | NOTE: ${b.fxHazardWarning}` : ''}`);
  }

  if (ctx.requestedTickers.length > 0) {
    lines.push('', '### Verified Requested Ticker Lookups (includes verified daily ATR14 & swing support)');
    for (const t of ctx.requestedTickers) {
      const smaText = t.sma200 != null ? `SMA200 ${t.sma200.toFixed(2)} (${t.aboveSma200 ? 'ABOVE' : 'BELOW'})` : 'SMA200 n/a';
      const supportText = [
        t.atr14 != null ? `ATR14 ${t.atr14.toFixed(2)}` : null,
        t.low10 != null ? `10d Low ${t.low10.toFixed(2)}` : null,
        t.low20 != null ? `20d Swing Support ${t.low20.toFixed(2)}` : null,
      ]
        .filter(Boolean)
        .join(' | ');
      const r1 = t.return1mPct != null ? `1m ${t.return1mPct >= 0 ? '+' : ''}${t.return1mPct}%` : '1m n/a';
      const r6 = t.return6mPct != null ? `6m ${t.return6mPct >= 0 ? '+' : ''}${t.return6mPct}%` : '6m n/a';
      const r12 = t.return12mPct != null ? `12m ${t.return12mPct >= 0 ? '+' : ''}${t.return12mPct}%` : '12m n/a';
      const f = t.fundamentals;
      const fundParts = f
        ? [
            f.trailingPE != null ? `P/E ${f.trailingPE}` : null,
            f.forwardPE != null ? `Fwd P/E ${f.forwardPE}` : null,
            f.revenueGrowthPct != null ? `RevGr ${f.revenueGrowthPct >= 0 ? '+' : ''}${f.revenueGrowthPct}%` : null,
            f.profitMarginPct != null ? `Margin ${f.profitMarginPct}%` : null,
            f.returnOnEquityPct != null ? `ROE ${f.returnOnEquityPct}%` : null,
            f.debtToEquity != null ? `D/E ${f.debtToEquity}` : null,
            f.dividendYieldPct != null ? `Yield ${f.dividendYieldPct}%` : null,
            f.nextEarningsDate ? `Next Earnings ${f.nextEarningsDate}` : null,
          ]
            .filter(Boolean)
            .join(', ')
        : '';
      lines.push(
        `- ${t.symbol} (${t.name}, ${t.exchange}): ${t.priceDisplay} ${t.currency} as of ${t.asOfDate} | ${smaText}${supportText ? ` | ${supportText}` : ''} | ${r1} | ${r6} | ${r12}${fundParts ? ` | Fundamentals: ${fundParts}` : ''}${t.fxHazardWarning ? ` | ${t.fxHazardWarning}` : ''}`
      );
    }
  }

  lines.push('', `### Recent Decision Journal Entries (${ctx.recentJournal.length})`);
  if (ctx.recentJournal.length === 0) {
    lines.push('- No Decision Journal entries logged yet.');
  } else {
    for (const j of ctx.recentJournal) {
      lines.push(
        `- [${j.createdAt.slice(0, 10)}] ${j.ticker} (${j.classification}) -> ${j.decision}${j.score != null ? ` (${j.score}/100)` : ''}: ${j.thesis.slice(0, 160)}${j.lessons ? ` | Lesson: ${j.lessons.slice(0, 120)}` : ''}`
      );
    }
  }

  return lines.join('\n');
}
