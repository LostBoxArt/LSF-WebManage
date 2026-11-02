import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SNAPSHOT = {
  version: 1,
  generated_at: '2026-01-15T06:56:58Z',
  host_source: 'manage',
  vendors: {
    hpe: { ok: true, error: null, count: 24 },
    dell: { ok: true, error: null, count: 20 },
    lenovo: { ok: true, error: null, count: 6 }
  },
  hosts: [
    {
      host: 'node002',
      vendor: 'Dell',
      health: 'ok',
      health_detail: 'OME status 1000',
      power_state: 'on',
      access: 'online',
      model: 'PowerEdge C6520',
      serial: 'SN0000000',
      manufacturer: 'Dell EMC',
      rack: 'R01',
      rack_place: 'U-41',
      room: 'Data Center A',
      bmc_address: '192.0.2.90',
      last_seen: '2026-01-15 03:30:08.566'
    },
    {
      host: 'node003',
      vendor: 'Dell',
      health: 'critical',
      health_detail: 'OME status 4000',
      power_state: 'on',
      access: 'online',
      model: 'PowerEdge C6420',
      serial: 'ABC123',
      bmc_address: 'https://10.0.0.5'
    },
    {
      host: 'node005',
      vendor: null,
      health: 'unmanaged',
      health_detail: 'Not reported by any vendor manager',
      power_state: 'unknown',
      access: 'unknown',
      model: 'ThinkSystem SR675 V3'
    },
    {
      host: 'node004',
      vendor: 'HPE',
      health: 'warning',
      power_state: 'on',
      access: 'online',
      bmc_address: 'node004-ilo.example.test'
    }
  ]
};

let tmpDir;

const loadStore = async ({ lsfHosts = [], lsfThrows = false } = {}) => {
  vi.resetModules();

  vi.doMock('../../src/server/utils/lsfCommands.js', () => ({
    getAllHostsStatus: vi.fn(async () => {
      if (lsfThrows) {
        throw new Error('bhosts: command not found');
      }
      return lsfHosts;
    })
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logError: vi.fn(),
    logWarn: vi.fn(),
    logInfo: vi.fn(),
    logDebug: vi.fn()
  }));

  return import('../../src/server/utils/hwStateStore.js');
};

const writeSnapshot = async (name, payload) => {
  await fs.writeFile(path.join(tmpDir, name), JSON.stringify(payload), 'utf8');
};

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hw-state-test-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('normalizeHwStateHostname', () => {
  it('shortens FQDNs and strips the -ilo BMC suffix', async () => {
    const { normalizeHwStateHostname } = await loadStore();

    expect(normalizeHwStateHostname('NODE002.example.test')).toBe('node002');
    expect(normalizeHwStateHostname('node002-ilo.example.test')).toBe('node002');
    expect(normalizeHwStateHostname('  node004-ilo  ')).toBe('node004');
    expect(normalizeHwStateHostname(null)).toBe('');
  });
});

describe('getHwState', () => {
  it('maps the newest snapshot into the API shape', async () => {
    const { getHwState } = await loadStore();
    await writeSnapshot('hw_state_20260115_060000.json', { ...SNAPSHOT, hosts: [] });
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.available).toBe(true);
    expect(state.generatedAt).toBe('2026-01-15T06:56:58Z');
    expect(state.hostSource).toBe('manage');
    // Newest file wins, so hosts come from the 065658 snapshot.
    expect(state.hosts).toHaveLength(4);

    const node002 = state.hosts.find((host) => host.hostname === 'node002');
    expect(node002).toMatchObject({
      vendor: 'Dell',
      health: 'ok',
      powerState: 'on',
      access: 'online',
      model: 'PowerEdge C6520',
      serial: 'SN0000000',
      rack: 'R01',
      rackPlace: 'U-41',
      bmcAddress: '192.0.2.90',
      bmcUrl: 'https://192.0.2.90'
    });
  });

  it('summarizes health counts and rolls warning/critical/offline into attention', async () => {
    const { getHwState } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.summary).toMatchObject({
      total: 4, ok: 1, warning: 1, critical: 1, unmanaged: 1, offline: 0, attention: 2
    });
  });

  it('preserves an absolute BMC URL and prefixes a bare address with https', async () => {
    const { getHwState } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.hosts.find((h) => h.hostname === 'node003').bmcUrl).toBe('https://10.0.0.5');
    expect(state.hosts.find((h) => h.hostname === 'node004').bmcUrl)
      .toBe('https://node004-ilo.example.test');
    expect(state.hosts.find((h) => h.hostname === 'node005').bmcUrl).toBeNull();
  });

  it('coerces unrecognised enum values to a safe default', async () => {
    const { getHwState } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', {
      ...SNAPSHOT,
      hosts: [{ host: 'node001', health: 'bogus', power_state: 'sideways', access: 'weird' }]
    });

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.hosts[0]).toMatchObject({
      health: 'unknown', powerState: 'unknown', access: 'unknown'
    });
  });

  it('attaches live LSF status when available', async () => {
    const { getHwState } = await loadStore({
      lsfHosts: [{ hostname: 'node002.example.test', status: 'ok', running: 12, max: 48 }]
    });
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });
    const node002 = state.hosts.find((host) => host.hostname === 'node002');

    expect(node002.lsfStatus).toBe('ok');
    expect(node002.lsfRunningJobs).toBe(12);
    expect(node002.lsfMaxJobs).toBe(48);
  });

  it('degrades without failing when LSF is unavailable', async () => {
    const { getHwState } = await loadStore({ lsfThrows: true });
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.available).toBe(true);
    expect(state.hosts.every((host) => host.lsfStatus === null)).toBe(true);
  });

  it('reports a degraded payload when no snapshot exists', async () => {
    const { getHwState } = await loadStore();

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.available).toBe(false);
    expect(state.hosts).toEqual([]);
    expect(state.error).toMatch(/no hardware state snapshot/i);
  });

  it('reports a degraded payload when the snapshot is malformed', async () => {
    const { getHwState } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', { version: 1 });

    const state = await getHwState({ reportDir: tmpDir, cacheTtlMs: 0 });

    expect(state.available).toBe(false);
    expect(state.error).toMatch(/malformed/i);
  });

  it('caches per report directory so another directory is never served stale data', async () => {
    const { getHwState } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const populated = await getHwState({ reportDir: tmpDir, cacheTtlMs: 60000 });
    expect(populated.available).toBe(true);

    const other = await getHwState({ reportDir: path.join(tmpDir, 'missing'), cacheTtlMs: 60000 });
    expect(other.available).toBe(false);

    const cached = await getHwState({ reportDir: tmpDir, cacheTtlMs: 60000 });
    expect(cached.summary.total).toBe(4);
  });
});

describe('getHwStateForHost', () => {
  it('finds a host by FQDN or -ilo alias', async () => {
    const { getHwStateForHost } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const byFqdn = await getHwStateForHost('node002.example.test', { reportDir: tmpDir, cacheTtlMs: 0 });
    expect(byFqdn.found).toBe(true);
    expect(byFqdn.host.model).toBe('PowerEdge C6520');

    const byIlo = await getHwStateForHost('node002-ilo', { reportDir: tmpDir, cacheTtlMs: 0 });
    expect(byIlo.found).toBe(true);
  });

  it('returns found=false for an unknown host', async () => {
    const { getHwStateForHost } = await loadStore();
    await writeSnapshot('hw_state_20260115_065658.json', SNAPSHOT);

    const result = await getHwStateForHost('nope', { reportDir: tmpDir, cacheTtlMs: 0 });

    expect(result.available).toBe(true);
    expect(result.found).toBe(false);
    expect(result.host).toBeNull();
  });

  it('rejects an invalid hostname', async () => {
    const { getHwStateForHost } = await loadStore();

    const result = await getHwStateForHost('   ', { reportDir: tmpDir, cacheTtlMs: 0 });

    expect(result.found).toBe(false);
    expect(result.error).toMatch(/invalid hostname/i);
  });
});
