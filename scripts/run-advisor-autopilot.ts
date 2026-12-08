/**
 * Standalone CLI runner for the rule-bound AI Portfolio Autopilot.
 * Can be invoked manually (`npm run advisor:autopilot`) or scheduled via
 * Windows Task Scheduler (e.g. evening 20:30 UK).
 *
 * Flags:
 *   --dry-run   Force simulation mode (evaluates rules & logs without placing orders)
 */

import 'dotenv/config';
import { runAdvisorAutopilotCycle } from '../src/lib/advisor/autopilot';

async function main() {
  const forceDryRun = process.argv.includes('--dry-run');
  console.log(`[advisor-autopilot] Starting cycle (forceDryRun=${forceDryRun})...`);
  const record = await runAdvisorAutopilotCycle({
    dryRun: forceDryRun ? true : undefined,
  });
  console.log(
    `[advisor-autopilot] Completed (${record.id}) | mode=${record.mode} | dryRun=${record.dryRun} | regime=${record.marketRegime} | equity=£${record.equityGbp.toFixed(2)} | outcomes=${record.outcomes.length}`
  );
  for (const o of record.outcomes) {
    console.log(`  - [${o.status}] ${o.proposal.action} ${o.proposal.ticker}: ${o.reason}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[advisor-autopilot] Failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
