export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-response';
import {
  AdvisorDecisionSchema,
  InvestmentClassificationSchema,
  addDecisionJournalEntry,
  deleteDecisionJournalEntry,
  getPositionClassifications,
  listDecisionJournal,
  setPositionClassification,
  updateDecisionJournalEntry,
} from '@/lib/advisor/store';

const createEntrySchema = z.object({
  ticker: z.string().trim().min(1).max(20),
  name: z.string().trim().max(120).optional(),
  classification: InvestmentClassificationSchema,
  decision: AdvisorDecisionSchema,
  score: z.number().min(0).max(100).nullable().optional(),
  marketRegime: z.enum(['BULLISH', 'NEUTRAL', 'BEARISH']).optional(),
  thesis: z.string().trim().min(1).max(3000),
  evidence: z.string().trim().max(3000).optional(),
  entryPrice: z.number().positive().nullable().optional(),
  stopLoss: z.number().positive().nullable().optional(),
  targetPrice: z.number().positive().nullable().optional(),
  positionSizeGbp: z.number().nonnegative().nullable().optional(),
  currency: z.string().trim().max(10).optional(),
  expectedOutcome: z.string().trim().max(1000).optional(),
  risks: z.string().trim().max(1500).optional(),
});

const patchEntrySchema = z.object({
  id: z.string().min(1),
  actualOutcome: z.string().trim().max(1500).optional(),
  netReturnGbp: z.number().nullable().optional(),
  lessons: z.string().trim().max(2000).optional(),
  decision: AdvisorDecisionSchema.optional(),
  classification: InvestmentClassificationSchema.optional(),
  thesis: z.string().trim().min(1).max(3000).optional(),
});

const classifyPositionSchema = z.object({
  ticker: z.string().trim().min(1).max(20),
  classification: InvestmentClassificationSchema,
});

export async function GET() {
  try {
    const [entries, classifications] = await Promise.all([
      listDecisionJournal(),
      getPositionClassifications(),
    ]);
    return NextResponse.json({ ok: true, entries, classifications });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load decision journal';
    return apiError(500, 'JOURNAL_LOAD_ERROR', message);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createEntrySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_JOURNAL_ENTRY', parsed.error.issues[0]?.message || 'Invalid journal entry');
    }
    const entry = await addDecisionJournalEntry(parsed.data);
    return NextResponse.json({ ok: true, entry }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create decision journal entry';
    return apiError(500, 'JOURNAL_CREATE_ERROR', message);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = patchEntrySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_JOURNAL_PATCH', parsed.error.issues[0]?.message || 'Invalid journal update');
    }
    const { id, ...patch } = parsed.data;
    const updated = await updateDecisionJournalEntry(id, patch);
    if (!updated) {
      return apiError(404, 'JOURNAL_ENTRY_NOT_FOUND', 'Decision journal entry not found');
    }
    return NextResponse.json({ ok: true, entry: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update decision journal entry';
    return apiError(500, 'JOURNAL_UPDATE_ERROR', message);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = classifyPositionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_CLASSIFICATION', parsed.error.issues[0]?.message || 'Invalid classification');
    }
    const classifications = await setPositionClassification(
      parsed.data.ticker,
      parsed.data.classification
    );
    return NextResponse.json({ ok: true, classifications });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save position classification';
    return apiError(500, 'CLASSIFICATION_SAVE_ERROR', message);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id')?.trim();
    if (!id) {
      return apiError(400, 'MISSING_ID', 'Query parameter id is required');
    }
    const deleted = await deleteDecisionJournalEntry(id);
    if (!deleted) {
      return apiError(404, 'JOURNAL_ENTRY_NOT_FOUND', 'Decision journal entry not found');
    }
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete decision journal entry';
    return apiError(500, 'JOURNAL_DELETE_ERROR', message);
  }
}
