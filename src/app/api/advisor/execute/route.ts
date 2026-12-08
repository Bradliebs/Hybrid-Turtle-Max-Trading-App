export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-response';
import { Trading212Error } from '@/lib/trading212';
import { TradeProposalSchema } from '@/lib/advisor/trade-proposal';
import { executeAdvisorProposal } from '@/lib/advisor/executor';
import { sendAlert } from '@/lib/alert-service';

const executeRequestSchema = z.object({
  confirmed: z.literal(true),
  proposal: TradeProposalSchema,
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = executeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        400,
        'INVALID_EXECUTION_REQUEST',
        parsed.error.issues[0]?.message || 'Explicit confirmation and valid trade proposal are required.'
      );
    }

    const result = await executeAdvisorProposal({
      proposal: parsed.data.proposal,
      confirmed: parsed.data.confirmed,
      source: 'manual_confirm',
      sendTelegram: true,
    });

    if (!result.ok) {
      return apiError(result.status, result.code, result.error);
    }

    return NextResponse.json({ ok: true, receipt: result.receipt });
  } catch (err) {
    const message =
      err instanceof Trading212Error
        ? `Trading 212 API error (${err.statusCode}): ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Execution failed';
    await sendAlert({
      type: 'FAILED_ORDER',
      title: 'Advisor Execution Failed',
      message,
      priority: 'WARNING',
    });
    return apiError(502, 'ADVISOR_EXECUTE_FAILED', message);
  }
}
