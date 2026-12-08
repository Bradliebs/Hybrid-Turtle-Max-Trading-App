/**
 * Structured trade proposal schema, markdown extractor, and deterministic
 * pre-trade safety checks for 1-click confirmed Trading 212 execution.
 *
 * Enforces Section 10 & Section 13 of Intelligent Investing & Trading:
 *   - User retains final authority (explicit confirmation required)
 *   - No leverage / cash-capped buys
 *   - Hard 2.0% max planned risk per trade when stop is specified
 *   - Monotonic protective stops (never widen an existing stop downward)
 */

import { z } from 'zod';

const ProposalClassificationSchema = z.enum(['CORE', 'GROWTH', 'TACTICAL', 'SPECULATIVE']);

export const TradeProposalActionSchema = z.enum(['BUY', 'SELL', 'SET_STOP']);
export type TradeProposalAction = z.infer<typeof TradeProposalActionSchema>;

export const TradeProposalSchema = z.object({
  action: TradeProposalActionSchema,
  ticker: z.string().trim().min(1).max(24).transform((s) => s.toUpperCase()),
  t212Ticker: z.string().trim().min(1).max(32).optional(),
  accountType: z.enum(['isa', 'invest']).default('isa'),
  classification: ProposalClassificationSchema.default('TACTICAL'),
  amountGbp: z.number().positive().max(100_000).optional(),
  shares: z.number().positive().max(1_000_000).optional(),
  sellAll: z.boolean().optional(),
  stopPrice: z.number().positive().optional(),
  targetPrice: z.number().positive().optional(),
  score: z.number().min(0).max(100).optional(),
  thesis: z.string().trim().min(1).max(2000),
  risks: z.string().trim().max(1500).optional(),
});

export type TradeProposal = z.infer<typeof TradeProposalSchema>;

/**
 * Extract all valid ```trade-proposal ... ``` JSON blocks from an AI reply.
 */
export function extractTradeProposals(markdown: string): TradeProposal[] {
  const proposals: TradeProposal[] = [];
  const regex = /```trade-proposal\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(markdown)) !== null) {
    const rawBlock = match[1]?.trim();
    if (!rawBlock) continue;
    try {
      const parsedJson = JSON.parse(rawBlock);
      const items = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      for (const item of items) {
        const parsed = TradeProposalSchema.safeParse(item);
        if (parsed.success) {
          proposals.push(parsed.data);
        }
      }
    } catch {
      // Ignore malformed JSON blocks cleanly
    }
  }
  return proposals;
}

export interface SafetyValidationInput {
  proposal: TradeProposal;
  confirmed: boolean;
  totalEquityGbp: number;
  availableCashGbp: number;
  currentPriceNative: number;
  priceScaleToGbp: number;
  heldShares: number;
  existingStopPrice: number | null;
}

export interface SafetyValidationResult {
  ok: boolean;
  errors: string[];
  computedShares: number;
  plannedRiskGbp: number | null;
  plannedRiskPct: number | null;
}

export function floorT212Shares(rawShares: number): number {
  if (!Number.isFinite(rawShares) || rawShares <= 0) return 0;
  return Math.floor((rawShares + 1e-12) * 100) / 100;
}

export const MIN_STOP_DISTANCE_PCT = 1.5;

function getLocalClock(now: Date, timeZone: string): { weekday: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return { weekday, minutes: hour * 60 + minute };
}

/**
 * Check whether the primary exchange for a ticker is in regular trading hours
 * (excluding the first/last 5-minute auction windows).
 *   - UK / LSE (.L, l_EQ, _UK_EQ): Mon-Fri 08:05-16:25 Europe/London
 *   - US (_US_EQ or default):      Mon-Fri 09:35-15:55 America/New_York
 */
export function isExchangeOpenForBuy(
  ticker: string,
  t212Ticker?: string | null,
  now: Date = new Date()
): { open: boolean; exchange: 'LSE' | 'US'; reason: string } {
  const upTicker = ticker.trim().toUpperCase();
  const rawT212 = (t212Ticker || '').trim();
  const isLse = upTicker.endsWith('.L') || /l_EQ$|_UK_EQ$/i.test(rawT212);

  if (isLse) {
    const { weekday, minutes } = getLocalClock(now, 'Europe/London');
    const isWeekday = !['Sat', 'Sun'].includes(weekday);
    const inSession = minutes >= 8 * 60 + 5 && minutes <= 16 * 60 + 25;
    return {
      open: isWeekday && inSession,
      exchange: 'LSE',
      reason:
        isWeekday && inSession
          ? 'LSE regular session open (08:05–16:25 London).'
          : 'LSE regular session closed (autonomous BUY allowed Mon–Fri 08:05–16:25 London).',
    };
  }

  const { weekday, minutes } = getLocalClock(now, 'America/New_York');
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const inSession = minutes >= 9 * 60 + 35 && minutes <= 15 * 60 + 55;
  return {
    open: isWeekday && inSession,
    exchange: 'US',
    reason:
      isWeekday && inSession
        ? 'US regular session open (09:35–15:55 New York).'
        : 'US regular session closed (autonomous BUY allowed Mon–Fri 09:35–15:55 New York).',
  };
}

export function validateProposalSafety(input: SafetyValidationInput): SafetyValidationResult {
  const {
    proposal,
    confirmed,
    totalEquityGbp,
    availableCashGbp,
    currentPriceNative,
    priceScaleToGbp,
    heldShares,
    existingStopPrice,
  } = input;

  const errors: string[] = [];
  let computedShares = 0;
  let plannedRiskGbp: number | null = null;
  let plannedRiskPct: number | null = null;

  if (!confirmed) {
    errors.push('Explicit user confirmation is required before submitting any broker order.');
  }

  if (!Number.isFinite(currentPriceNative) || currentPriceNative <= 0) {
    errors.push('Unable to verify a positive current market price for this instrument.');
  }

  if (proposal.action === 'BUY') {
    if (!proposal.amountGbp && !proposal.shares) {
      errors.push('BUY proposal must specify either amountGbp or shares.');
    }
    const gbpPerShare = currentPriceNative * priceScaleToGbp;
    const requestedGbp = proposal.amountGbp ?? (proposal.shares ?? 0) * gbpPerShare;

    if (requestedGbp > availableCashGbp + 0.01) {
      errors.push(
        `Requested BUY (£${requestedGbp.toFixed(2)}) exceeds available cash (£${availableCashGbp.toFixed(2)}). No leverage/borrowing allowed.`
      );
    }

    computedShares = proposal.shares
      ? floorT212Shares(proposal.shares)
      : gbpPerShare > 0
        ? floorT212Shares(requestedGbp / gbpPerShare)
        : 0;

    if (computedShares < 0.01) {
      errors.push('Computed share quantity is below Trading 212 minimum (0.01 shares).');
    }

    if (proposal.classification === 'TACTICAL' && proposal.stopPrice == null) {
      errors.push('TACTICAL buys require a predefined protective stopPrice.');
    }

    if (proposal.stopPrice != null) {
      if (proposal.stopPrice >= currentPriceNative) {
        errors.push(
          `Stop price (${proposal.stopPrice}) must be strictly below current price (${currentPriceNative}).`
        );
      } else {
        const stopDistPct = ((currentPriceNative - proposal.stopPrice) / currentPriceNative) * 100;
        if (stopDistPct < MIN_STOP_DISTANCE_PCT) {
          errors.push(
            `Stop distance (${stopDistPct.toFixed(2)}%) is tighter than the ${MIN_STOP_DISTANCE_PCT}% anti-whipsaw minimum.`
          );
        }
        if (totalEquityGbp > 0) {
          plannedRiskGbp = Math.round(computedShares * (currentPriceNative - proposal.stopPrice) * priceScaleToGbp * 100) / 100;
          plannedRiskPct = Math.round((plannedRiskGbp / totalEquityGbp) * 10000) / 100;
          if (plannedRiskPct > 2.0) {
            errors.push(
              `Planned trade risk (${plannedRiskPct.toFixed(2)}% / £${plannedRiskGbp.toFixed(2)}) exceeds the 2.0% hard maximum.`
            );
          }
        }
      }
    }
  } else if (proposal.action === 'SELL') {
    if (heldShares <= 0) {
      errors.push(`No open shares of ${proposal.ticker} found in this account to sell.`);
    } else {
      computedShares = proposal.sellAll
        ? heldShares
        : floorT212Shares(Math.min(proposal.shares ?? heldShares, heldShares));
      if (computedShares <= 0) {
        errors.push('Sell quantity must be positive.');
      }
    }
  } else if (proposal.action === 'SET_STOP') {
    if (heldShares <= 0) {
      errors.push(`No open shares of ${proposal.ticker} found in this account to protect.`);
    }
    if (proposal.stopPrice == null || proposal.stopPrice <= 0) {
      errors.push('SET_STOP requires a positive stopPrice.');
    } else {
      if (currentPriceNative > 0 && proposal.stopPrice >= currentPriceNative) {
        errors.push(
          `Stop price (${proposal.stopPrice}) must be below current price (${currentPriceNative}).`
        );
      } else if (currentPriceNative > 0) {
        const stopDistPct = ((currentPriceNative - proposal.stopPrice) / currentPriceNative) * 100;
        if (stopDistPct < MIN_STOP_DISTANCE_PCT) {
          errors.push(
            `Stop distance (${stopDistPct.toFixed(2)}%) is tighter than the ${MIN_STOP_DISTANCE_PCT}% anti-whipsaw minimum.`
          );
        }
      }
      if (existingStopPrice != null && proposal.stopPrice < existingStopPrice - 1e-6) {
        errors.push(
          `Refused: new stop (${proposal.stopPrice}) is lower than existing protective stop (${existingStopPrice}). Stops may never be widened downward.`
        );
      }
    }
    computedShares = proposal.shares
      ? floorT212Shares(Math.min(proposal.shares, heldShares))
      : heldShares;
  }

  return {
    ok: errors.length === 0,
    errors,
    computedShares,
    plannedRiskGbp,
    plannedRiskPct,
  };
}
