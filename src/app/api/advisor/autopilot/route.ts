export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-response';
import {
  AutopilotConfigSchema,
  getAutopilotConfig,
  listAutopilotRuns,
  runAdvisorAutopilotCycle,
  saveAutopilotConfig,
} from '@/lib/advisor/autopilot';

const patchConfigSchema = AutopilotConfigSchema.partial();

const runCycleSchema = z.object({
  dryRun: z.boolean().optional(),
  focusPrompt: z.string().trim().max(2000).optional(),
});

export async function GET() {
  try {
    const [config, runs] = await Promise.all([getAutopilotConfig(), listAutopilotRuns()]);
    return NextResponse.json({ ok: true, config, runs });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load autopilot state';
    return apiError(500, 'AUTOPILOT_LOAD_ERROR', message);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = patchConfigSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_AUTOPILOT_CONFIG', parsed.error.issues[0]?.message || 'Invalid autopilot config');
    }
    const config = await saveAutopilotConfig(parsed.data);
    return NextResponse.json({ ok: true, config });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save autopilot settings';
    return apiError(500, 'AUTOPILOT_SAVE_ERROR', message);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = runCycleSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, 'INVALID_AUTOPILOT_RUN', 'Invalid autopilot run parameters');
    }

    const run = await runAdvisorAutopilotCycle({
      dryRun: parsed.data.dryRun,
      focusPrompt: parsed.data.focusPrompt,
    });
    const runs = await listAutopilotRuns();
    return NextResponse.json({ ok: true, run, runs });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Autopilot cycle failed';
    return apiError(502, 'AUTOPILOT_RUN_ERROR', message);
  }
}
