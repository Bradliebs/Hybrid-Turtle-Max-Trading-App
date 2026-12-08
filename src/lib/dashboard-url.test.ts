import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DASHBOARD_PORT_FILE, DEFAULT_DASHBOARD_PORT, getDashboardBaseUrl, getDashboardPort } from './dashboard-url';

describe('dashboard-url', () => {
  let dir: string;
  const savedEnv = process.env.DASHBOARD_PORT;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-port-'));
    delete process.env.DASHBOARD_PORT;
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (savedEnv === undefined) delete process.env.DASHBOARD_PORT;
    else process.env.DASHBOARD_PORT = savedEnv;
  });

  it('defaults to 3005 when start.bat has not recorded a port', () => {
    expect(getDashboardPort(dir)).toBe(DEFAULT_DASHBOARD_PORT);
    expect(getDashboardBaseUrl(dir)).toBe('http://localhost:3005');
  });

  it('uses the fallback port start.bat recorded (cmd echo adds CRLF)', () => {
    fs.writeFileSync(path.join(dir, DASHBOARD_PORT_FILE), '3007\r\n');
    expect(getDashboardBaseUrl(dir)).toBe('http://localhost:3007');
  });

  it('ignores a corrupt port file', () => {
    fs.writeFileSync(path.join(dir, DASHBOARD_PORT_FILE), 'ECHO is off.\r\n');
    expect(getDashboardPort(dir)).toBe(DEFAULT_DASHBOARD_PORT);
  });

  it('lets DASHBOARD_PORT override the recorded port', () => {
    fs.writeFileSync(path.join(dir, DASHBOARD_PORT_FILE), '3007');
    process.env.DASHBOARD_PORT = '3010';
    expect(getDashboardPort(dir)).toBe(3010);
  });
});
