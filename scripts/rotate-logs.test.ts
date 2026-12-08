import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rotateLogs } from './rotate-logs.mjs';

describe('rotateLogs', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rotate-logs-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('rotates only oversized .log files and replaces the previous generation', () => {
    fs.writeFileSync(path.join(dir, 'big.log'), 'x'.repeat(20));
    fs.writeFileSync(path.join(dir, 'big.log.1'), 'old');
    fs.writeFileSync(path.join(dir, 'small.log'), 'x'.repeat(5));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x'.repeat(50));

    const results = rotateLogs({ dir, maxBytes: 10 });

    expect(results).toEqual([expect.objectContaining({ name: 'big.log', status: 'ROTATED' })]);
    expect(fs.existsSync(path.join(dir, 'big.log'))).toBe(false);
    expect(fs.readFileSync(path.join(dir, 'big.log.1'), 'utf8')).toHaveLength(20);
    expect(fs.existsSync(path.join(dir, 'small.log'))).toBe(true);
  });
});
