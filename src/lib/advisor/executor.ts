/**
 * Shared deterministic Trading 212 execution engine for both 2-click manual
 * confirmation (/api/advisor/execute) and rule-bound AI Autopilot cycles.
 *
 * Enforces hard safety rails before touching the broker:
 *   - Explicit confirmation or authorized Autopilot flag
 *   - Cash-capped unleveraged buys (0.01-share floored)
 *   - Hard 2.0% max planned risk per trade
 *   - Monotonic protective stops (never widens downward)
 *   - ExecutionLog + Decision Journal + Telegram receipt
 */

import prisma from '@/lib/prisma';
import { ensureDefaultUser } from '@/lib/default-user';
import { Trading212Client, mapT212Position } from '@/lib/trading212';
import { getCredentialsForAccount } from '@/lib/trading212-dual';
import { getFXRate } from '@/lib/market-data';
import { sendAlert } from '@/lib/alert-service';
import { isExchangeOpenForBuy, validateProposalSafety, type TradeProposal } from './trade-proposal';
import { addDecisionJournalEntry } from './store';
import { clearAdvisorT212Cache, fetchVerifiedTickerSnapshot } from './market-context';

export interface AdvisorExecutionReceipt {
  action: string;
  environment: string;
  accountType: string;
  ticker: string;
  t212Ticker: string;
  orderId: number | null;
  stopOrderId: number | null;
  cancelledStopIds: number[];
  shares: number;
  stopPrice: number | null;
  statusMessage: string;
  source: 'manual_confirm' | 'autopilot';
}

function resolveTickerCandidates(ticker: string): string[] {
  const up = ticker.trim().toUpperCase();
  const base = up.replace(/\.L$/, '');
  const list = [up];
  if (up.endsWith('.L')) {
    list.push(`${base}l_EQ`, `${base}_UK_EQ`, `${base}_EQ`);
  } else {
    list.push(`${up}_US_EQ`, `${up}_EQ`, `${up}l_EQ`);
  }
  return Array.from(new Set(list));
}

export async function executeAdvisorProposal(params: {
  proposal: TradeProposal;
  confirmed: boolean;
  source: 'manual_confirm' | 'autopilot';
  sendTelegram?: boolean;
}): Promise<{ ok: true; receipt: AdvisorExecutionReceipt } | { ok: false; code: string; status: number; error: string }> {
  const { proposal, confirmed, source, sendTelegram = true } = params;
  const userId = await ensureDefaultUser();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      t212Environment: true,
      t212ApiKey: true,
      t212ApiSecret: true,
      t212Connected: true,
      t212IsaApiKey: true,
      t212IsaApiSecret: true,
      t212IsaConnected: true,
    },
  });
  if (!user) {
    return { ok: false, code: 'USER_NOT_FOUND', status: 404, error: 'User account not found.' };
  }

  const creds = getCredentialsForAccount(user, proposal.accountType);
  if (!creds) {
    return {
      ok: false,
      code: 'BROKER_NOT_CONNECTED',
      status: 400,
      error: `Trading 212 ${proposal.accountType.toUpperCase()} account is not connected. Add credentials in /settings first.`,
    };
  }

  const client = new Trading212Client(creds.apiKey, creds.apiSecret, creds.environment);
  const [summary, positions, pendingOrders] = await Promise.all([
    client.getAccountSummary(),
    client.getPositions(),
    client.getPendingOrders(),
  ]);

  const mappedPositions = positions.map((p) => mapT212Position(p, proposal.accountType));
  const candidates = proposal.t212Ticker
    ? [proposal.t212Ticker, ...resolveTickerCandidates(proposal.ticker)]
    : resolveTickerCandidates(proposal.ticker);

  let resolvedT212Ticker: string | null = null;
  const matchedPos = mappedPositions.find(
    (p) =>
      candidates.includes(p.fullTicker) ||
      p.ticker.toUpperCase() === proposal.ticker.replace(/\.L$/, '') ||
      `${p.ticker.slice(0, -1).toUpperCase()}.L` === proposal.ticker
  );

  if (matchedPos) {
    resolvedT212Ticker = matchedPos.fullTicker;
  } else if (proposal.t212Ticker) {
    resolvedT212Ticker = proposal.t212Ticker;
  } else {
    const dbStock = await prisma.stock.findFirst({
      where: {
        OR: [
          { ticker: proposal.ticker },
          { ticker: proposal.ticker.replace(/\.L$/, '') },
          { yahooTicker: proposal.ticker },
        ],
      },
      select: { t212Ticker: true },
    });
    if (dbStock?.t212Ticker) {
      resolvedT212Ticker = dbStock.t212Ticker;
    } else {
      const instruments = await client.getInstruments();
      const found = instruments.find(
        (inst) =>
          candidates.includes(inst.ticker) ||
          inst.shortName?.toUpperCase() === proposal.ticker.replace(/\.L$/, '')
      );
      if (found) resolvedT212Ticker = found.ticker;
    }
  }

  if (!resolvedT212Ticker) {
    return {
      ok: false,
      code: 'INSTRUMENT_NOT_RESOLVED',
      status: 400,
      error: `Could not resolve Trading 212 ticker for ${proposal.ticker}. Specify exact t212Ticker (e.g. VWRPl_EQ or BABl_EQ).`,
    };
  }

  const existingStops = pendingOrders.filter(
    (o) =>
      o.ticker === resolvedT212Ticker &&
      (o.type === 'STOP' || o.type === 'STOP_LIMIT') &&
      o.stopPrice != null &&
      o.stopPrice > 0
  );
  const highestExistingStop =
    existingStops.length > 0
      ? Math.max(...existingStops.map((o) => Number(o.stopPrice)))
      : null;

  let currentPriceNative = matchedPos?.currentPrice ?? 0;
  let priceScaleToGbp = 1;
  const currencyRaw = (matchedPos?.currency || '').trim();
  const totalEquityGbp = summary.totalValue || 0;
  const availableCashGbp = summary.cash?.availableToTrade ?? 0;

  if (matchedPos) {
    const rawNotional = matchedPos.shares * matchedPos.entryPrice;
    const isPence =
      currencyRaw.toUpperCase() === 'GBX' ||
      currencyRaw === 'GBp' ||
      (/l_EQ$/.test(resolvedT212Ticker) && totalEquityGbp > 0 && rawNotional > totalEquityGbp * 1.5);
    const inferredCurr =
      currencyRaw ||
      (isPence ? 'GBX' : /_US_EQ$/.test(resolvedT212Ticker) ? 'USD' : 'GBP');
    if (isPence) {
      priceScaleToGbp = 0.01;
    } else if (inferredCurr.toUpperCase() !== 'GBP') {
      priceScaleToGbp = await getFXRate(inferredCurr.toUpperCase(), 'GBP').catch(() => 1);
    } else {
      priceScaleToGbp = 1;
    }
  } else {
    const yahooSnap = await fetchVerifiedTickerSnapshot(proposal.ticker);
    if (yahooSnap) {
      currentPriceNative = yahooSnap.price;
      if (yahooSnap.currency.toUpperCase() !== 'GBP') {
        priceScaleToGbp = await getFXRate(yahooSnap.currency.toUpperCase(), 'GBP').catch(() => 1);
      } else {
        priceScaleToGbp = 1;
      }
    }
  }

  if (source === 'autopilot' && proposal.action === 'BUY') {
    const marketHours = isExchangeOpenForBuy(proposal.ticker, resolvedT212Ticker);
    if (!marketHours.open) {
      return {
        ok: false,
        code: 'MARKET_CLOSED_FOR_AUTOPILOT_BUY',
        status: 400,
        error: `${marketHours.reason} Order skipped safely to prevent unprotected off-hours fills.`,
      };
    }
  }

  const safety = validateProposalSafety({
    proposal,
    confirmed,
    totalEquityGbp,
    availableCashGbp,
    currentPriceNative,
    priceScaleToGbp,
    heldShares: matchedPos?.shares ?? 0,
    existingStopPrice: highestExistingStop,
  });

  if (!safety.ok) {
    return {
      ok: false,
      code: 'SAFETY_GATE_BLOCKED',
      status: 400,
      error: safety.errors.join(' '),
    };
  }

  const receipt: AdvisorExecutionReceipt = {
    action: proposal.action,
    environment: creds.environment,
    accountType: proposal.accountType,
    ticker: proposal.ticker,
    t212Ticker: resolvedT212Ticker,
    orderId: null,
    stopOrderId: null,
    cancelledStopIds: [],
    shares: safety.computedShares,
    stopPrice: proposal.stopPrice ?? null,
    statusMessage: '',
    source,
  };

  if (proposal.action === 'BUY') {
    const buyOrder = await client.placeMarketOrder({
      ticker: resolvedT212Ticker,
      quantity: safety.computedShares,
    });
    receipt.orderId = buyOrder.id;
    receipt.statusMessage = `Market BUY placed (Order #${buyOrder.id}) for ${safety.computedShares} shares of ${resolvedT212Ticker}.`;

    if (proposal.stopPrice != null) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const stopOrder = await client.placeStopOrder({
          ticker: resolvedT212Ticker,
          quantity: -safety.computedShares,
          stopPrice: proposal.stopPrice,
          timeValidity: 'GOOD_TILL_CANCEL',
        });
        receipt.stopOrderId = stopOrder.id;
        receipt.statusMessage += ` Protective GTC stop placed (Order #${stopOrder.id}) @ ${proposal.stopPrice}.`;
      } catch (stopErr) {
        const stopMsg = stopErr instanceof Error ? stopErr.message : 'Stop order failed';
        receipt.statusMessage += ` WARNING: BUY submitted, but protective stop failed (${stopMsg}) — set stop manually immediately.`;
      }
    }
  } else if (proposal.action === 'SELL') {
    const cancelledForRollback: Array<{ quantity: number; stopPrice: number }> = [];
    for (const st of existingStops) {
      await client.cancelOrder(st.id);
      receipt.cancelledStopIds.push(st.id);
      if (st.stopPrice != null && st.stopPrice > 0) {
        cancelledForRollback.push({
          quantity: st.quantity ? -Math.abs(st.quantity) : -safety.computedShares,
          stopPrice: Number(st.stopPrice),
        });
      }
    }
    try {
      const sellOrder = await client.placeMarketOrder({
        ticker: resolvedT212Ticker,
        quantity: -safety.computedShares,
      });
      receipt.orderId = sellOrder.id;
      receipt.statusMessage = `Market SELL placed (Order #${sellOrder.id}) for ${safety.computedShares} shares of ${resolvedT212Ticker}.`;
    } catch (sellErr) {
      // Rollback: immediately restore any cancelled protective stop so the position is never left naked
      let restoredMsg = 'No prior stop existed.';
      if (cancelledForRollback.length > 0) {
        const lastStop = cancelledForRollback[cancelledForRollback.length - 1];
        try {
          const restored = await client.placeStopOrder({
            ticker: resolvedT212Ticker,
            quantity: lastStop.quantity,
            stopPrice: lastStop.stopPrice,
            timeValidity: 'GOOD_TILL_CANCEL',
          });
          restoredMsg = `Prior GTC stop RESTORED (Order #${restored.id} @ ${lastStop.stopPrice}).`;
        } catch (restoreErr) {
          const rMsg = restoreErr instanceof Error ? restoreErr.message : String(restoreErr);
          restoredMsg = `CRITICAL: Failed to restore prior stop @ ${lastStop.stopPrice} (${rMsg}) — re-set stop manually immediately!`;
        }
      }
      const sellMsg = sellErr instanceof Error ? sellErr.message : String(sellErr);
      await sendAlert({
        type: 'FAILED_ORDER',
        title: `SELL Failed — ${proposal.ticker}`,
        message: `Market SELL failed (${sellMsg}). ${restoredMsg}`,
        priority: 'CRITICAL',
      });
      return {
        ok: false,
        code: 'SELL_FAILED_STOP_ROLLED_BACK',
        status: 502,
        error: `Market SELL failed (${sellMsg}). ${restoredMsg}`,
      };
    }
  } else if (proposal.action === 'SET_STOP') {
    for (const st of existingStops) {
      await client.cancelOrder(st.id);
      receipt.cancelledStopIds.push(st.id);
    }
    const stopOrder = await client.placeStopOrder({
      ticker: resolvedT212Ticker,
      quantity: -safety.computedShares,
      stopPrice: proposal.stopPrice!,
      timeValidity: 'GOOD_TILL_CANCEL',
    });
    receipt.stopOrderId = stopOrder.id;
    receipt.statusMessage = `GTC protective STOP placed (Order #${stopOrder.id}) for ${safety.computedShares} shares of ${resolvedT212Ticker} @ ${proposal.stopPrice}.`;
  }

  await prisma.executionLog.create({
    data: {
      ticker: proposal.ticker,
      phase: `${source === 'autopilot' ? 'AUTOPILOT' : 'ADVISOR'}_${proposal.action}`,
      orderId: String(receipt.orderId ?? receipt.stopOrderId ?? ''),
      requestBody: JSON.stringify(proposal),
      responseStatus: 200,
      responseBody: JSON.stringify(receipt),
      stopPrice: proposal.stopPrice ?? null,
      quantity: safety.computedShares,
      accountType: proposal.accountType,
    },
  });

  await addDecisionJournalEntry({
    ticker: proposal.ticker,
    classification: proposal.classification,
    decision: proposal.action === 'BUY' ? 'BUY' : proposal.action === 'SELL' ? 'SELL' : 'HOLD',
    score: proposal.score ?? null,
    thesis: `[${source === 'autopilot' ? 'Autopilot' : 'Confirmed'} · T212 ${creds.environment.toUpperCase()} ${proposal.accountType.toUpperCase()}] ${receipt.statusMessage}\n\nThesis: ${proposal.thesis}`,
    risks: proposal.risks || '',
    stopLoss: proposal.stopPrice ?? null,
    targetPrice: proposal.targetPrice ?? null,
    positionSizeGbp: proposal.amountGbp ?? null,
  });

  clearAdvisorT212Cache();

  if (sendTelegram) {
    await sendAlert({
      type: proposal.action === 'SELL' ? 'POSITION_CLOSED' : 'SYSTEM',
      title: `${source === 'autopilot' ? 'Autopilot' : 'Advisor'} ${proposal.action} — ${proposal.ticker} (${creds.environment.toUpperCase()} ${proposal.accountType.toUpperCase()})`,
      message: `${receipt.statusMessage}\n\nClassification: ${proposal.classification}\nThesis: ${proposal.thesis.slice(0, 300)}`,
      priority: receipt.statusMessage.includes('WARNING:') ? 'WARNING' : 'INFO',
      data: receipt as unknown as Record<string, unknown>,
    });
  }

  return { ok: true, receipt };
}
