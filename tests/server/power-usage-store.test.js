import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';

import { getLatestPowerUsage, normalizePowerUsageHostname } from '../../src/server/utils/powerUsageStore.js';

const makeTempDir = async () => fs.mkdtemp(path.join(os.tmpdir(), 'wm-power-usage-'));

describe('powerUsageStore', () => {
  it('normalizes short hostnames from fqdn and ilo suffix', () => {
    expect(normalizePowerUsageHostname('NODE002-ilo.example.test')).toBe('node002');
    expect(normalizePowerUsageHostname('node005.example.test')).toBe('node005');
    expect(normalizePowerUsageHostname(' node006 ')).toBe('node006');
  });

  it('returns latest report data and deduplicates by normalized host', async () => {
    const dir = await makeTempDir();

    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_20260218_235959.csv'),
      'host,power_w\nnode001,111\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_20260219_101700.csv'),
      [
        'host,power_w',
        'NODE002-ilo.example.test,312.0',
        'node002.example.test,313.5',
        'node003,316'
      ].join('\n'),
      'utf8'
    );

    const result = await getLatestPowerUsage({ reportDir: dir });

    expect(result.generatedAt).toBe('20260219_101700');
    expect(path.basename(result.sourceFile)).toBe('all_vendor_power_cpu_report_20260219_101700.csv');
    expect(result.hosts).toEqual([
      { hostname: 'node002', power_w: 313.5 },
      { hostname: 'node003', power_w: 316 }
    ]);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it('returns empty result when directory has no matching report files', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'notes.txt'), 'not a report', 'utf8');

    const result = await getLatestPowerUsage({ reportDir: dir });

    expect(result).toEqual({
      sourceFile: null,
      generatedAt: null,
      hosts: []
    });

    await fs.rm(dir, { recursive: true, force: true });
  });

  it('loads latest host-specific report when host option is provided', async () => {
    const dir = await makeTempDir();

    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_20260219_101700.csv'),
      ['host,power_w', 'node002,310'].join('\n'),
      'utf8'
    );

    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_host_node002_20260219_101650.csv'),
      ['host,power_w', 'node002,399'].join('\n'),
      'utf8'
    );

    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_host_node002_20260219_101701.csv'),
      ['host,power_w', 'node002,401'].join('\n'),
      'utf8'
    );

    const result = await getLatestPowerUsage({ reportDir: dir, host: 'node002' });
    expect(result.generatedAt).toBe('20260219_101701');
    expect(result.hosts).toEqual([{ hostname: 'node002', power_w: 401 }]);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it('never reports a cached fleet reading as a fresh host measurement', async () => {
    const dir = await makeTempDir();

    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_20260219_101800.csv'),
      ['host,power_w', 'node007,2888'].join('\n'),
      'utf8'
    );

    const result = await getLatestPowerUsage({ reportDir: dir, host: 'node007' });
    expect(result.sourceFile).toBeNull();
    expect(result.hosts).toEqual([]);
    const cached = await getLatestPowerUsage({ reportDir: dir });
    expect(cached.hosts).toEqual([{ hostname: 'node007', power_w: 2888 }]);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it('throws clear error for invalid CSV header and keeps hosts with missing power as null', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_20260219_101700.csv'),
      [
        'hostname,power',
        'node002,312.0'
      ].join('\n'),
      'utf8'
    );

    await expect(getLatestPowerUsage({ reportDir: dir })).rejects.toThrow('Power report has invalid header. Expected host,power_w');

    await fs.writeFile(
      path.join(dir, 'all_vendor_power_cpu_report_20260219_101701.csv'),
      [
        'host,power_w',
        'node002,not-a-number',
        'node003,',
        'node004,330'
      ].join('\n'),
      'utf8'
    );

    const result = await getLatestPowerUsage({ reportDir: dir });
    expect(result.hosts).toEqual([
      { hostname: 'node002', power_w: null },
      { hostname: 'node003', power_w: null },
      { hostname: 'node004', power_w: 330 }
    ]);

    await fs.rm(dir, { recursive: true, force: true });
  });
});
