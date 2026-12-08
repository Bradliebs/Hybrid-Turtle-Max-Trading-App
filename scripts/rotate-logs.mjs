/**
 * DEPENDENCIES
 * Consumed by: nightly-task.bat
 * Consumes: fs, path
 * Risk-sensitive: NO — log housekeeping only
 * Notes: Keeps one previous generation (<name>.log.1) of any root *.log over
 *        the size limit. A log held open by a running job is skipped and
 *        retried on the next nightly run.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

export function rotateLogs({ dir = ROOT, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const results = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.log')) continue;
    const file = path.join(dir, name);
    let size;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) continue;
      size = stat.size;
    } catch {
      continue;
    }
    if (size <= maxBytes) continue;
    try {
      fs.rmSync(`${file}.1`, { force: true });
      fs.renameSync(file, `${file}.1`);
      results.push({ name, size, status: 'ROTATED' });
    } catch (err) {
      results.push({ name, size, status: 'SKIPPED', detail: err.code ?? err.message });
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  for (const r of rotateLogs()) {
    const mb = (r.size / 1024 / 1024).toFixed(1);
    console.log(`[rotate-logs] ${r.status} ${r.name} (${mb} MB)${r.detail ? ` - ${r.detail}` : ''}`);
  }
}
