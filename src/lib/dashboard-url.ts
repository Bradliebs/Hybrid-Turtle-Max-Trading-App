/**
 * DEPENDENCIES
 * Consumed by: src/cron/watchdog.ts, src/cron/watchdog-recovery.ts,
 *              scripts/smoke-buy-flow.ts, scripts/sanity-live.ts
 * Consumes: fs, path
 * Risk-sensitive: NO — monitoring only
 * Notes: start.bat may serve the dashboard on 3005 or a fallback port
 *        (3006–3015) and records the chosen port in `.dashboard-port`.
 *        Monitors must probe that port, not the legacy 3000.
 */
import fs from 'fs';
import path from 'path';

export const DEFAULT_DASHBOARD_PORT = 3005;
export const DASHBOARD_PORT_FILE = '.dashboard-port';

export function getDashboardPort(rootDir: string = process.cwd()): number {
  const fromEnv = Number(process.env.DASHBOARD_PORT);
  if (Number.isInteger(fromEnv) && fromEnv > 0 && fromEnv < 65536) return fromEnv;
  try {
    const raw = fs.readFileSync(path.join(rootDir, DASHBOARD_PORT_FILE), 'utf8').trim();
    const port = Number(raw);
    if (Number.isInteger(port) && port > 0 && port < 65536) return port;
  } catch {
    // No port file yet (dashboard never started via start.bat) — use the default.
  }
  return DEFAULT_DASHBOARD_PORT;
}

export function getDashboardBaseUrl(rootDir?: string): string {
  return `http://localhost:${getDashboardPort(rootDir)}`;
}
