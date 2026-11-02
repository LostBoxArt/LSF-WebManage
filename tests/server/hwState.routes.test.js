import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const STATE_PAYLOAD = {
  enabled: true,
  available: true,
  generatedAt: '2026-01-15T06:56:58Z',
  hostSource: 'manage',
  vendors: { hpe: { ok: true, error: null, count: 2 } },
  summary: {
    total: 2, ok: 1, warning: 0, critical: 1, offline: 0, unknown: 0, unmanaged: 0, attention: 1
  },
  hosts: [
    { hostname: 'node001', vendor: 'Dell', health: 'ok' },
    { hostname: 'node002', vendor: 'Dell', health: 'critical' }
  ],
  error: null
};

const buildApp = async ({
  enabled = true,
  getHwState = vi.fn(async () => STATE_PAYLOAD),
  getHwStateForHost = vi.fn(async () => ({
    available: true, found: true, generatedAt: null, host: STATE_PAYLOAD.hosts[0], error: null
  })),
  refreshHwStateReport = vi.fn(async () => undefined),
  clearHwStateCache = vi.fn()
} = {}) => {
  vi.resetModules();

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (req, _res, next) => {
      req.session = { user: { username: 'session-user', isLocalAdmin: true } };
      next();
    }
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      hardware: {
        enabled,
        reportDir: '/tmp/hw-state',
        generatorScript: '/tmp/hw_state_report.py',
        generatorTimeoutMs: 1000,
        cacheTtlMs: 60000
      }
    }
  }));

  vi.doMock('../../src/server/utils/hwStateStore.js', () => ({
    getHwState, getHwStateForHost, clearHwStateCache
  }));

  vi.doMock('../../src/server/utils/hwStateRefresh.js', () => ({ refreshHwStateReport }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn(), logDebug: vi.fn()
  }));

  const { default: router } = await import('../../src/server/api/routes/hwState.js');
  const app = express();
  app.use(express.json());
  app.use('/api', router);

  return { app, getHwState, getHwStateForHost, refreshHwStateReport, clearHwStateCache };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /api/hw-state', () => {
  it('returns the hardware state payload', async () => {
    const { app } = await buildApp();

    const response = await request(app).get('/api/hw-state').expect(200);

    expect(response.body.available).toBe(true);
    expect(response.body.summary.attention).toBe(1);
    expect(response.body.hosts).toHaveLength(2);
  });

  it('returns a disabled payload without touching the store when disabled', async () => {
    const { app, getHwState } = await buildApp({ enabled: false });

    const response = await request(app).get('/api/hw-state').expect(200);

    expect(response.body.enabled).toBe(false);
    expect(response.body.available).toBe(false);
    expect(response.body.hosts).toEqual([]);
    expect(getHwState).not.toHaveBeenCalled();
  });

  it('degrades to a 500 payload when the store throws', async () => {
    const { app } = await buildApp({
      getHwState: vi.fn(async () => {
        throw new Error('disk exploded');
      })
    });

    const response = await request(app).get('/api/hw-state').expect(500);

    expect(response.body.available).toBe(false);
    expect(response.body.error).toMatch(/lookup failed/i);
    // The underlying error message must not leak to the client.
    expect(JSON.stringify(response.body)).not.toMatch(/disk exploded/);
  });
});

describe('GET /api/hw-state/:hostname', () => {
  it('returns a single host', async () => {
    const { app, getHwStateForHost } = await buildApp();

    const response = await request(app).get('/api/hw-state/node001').expect(200);

    expect(response.body.enabled).toBe(true);
    expect(response.body.found).toBe(true);
    expect(response.body.host.hostname).toBe('node001');
    expect(getHwStateForHost).toHaveBeenCalledWith('node001', expect.objectContaining({
      reportDir: '/tmp/hw-state'
    }));
  });

  it('returns a disabled payload when the feature is off', async () => {
    const { app } = await buildApp({ enabled: false });

    const response = await request(app).get('/api/hw-state/node001').expect(200);

    expect(response.body.enabled).toBe(false);
    expect(response.body.host).toBeNull();
  });
});

describe('POST /api/hw-state/refresh', () => {
  it('runs the collector, clears the cache and returns fresh state', async () => {
    const { app, refreshHwStateReport, clearHwStateCache, getHwState } = await buildApp();

    const response = await request(app).post('/api/hw-state/refresh').expect(200);

    expect(refreshHwStateReport).toHaveBeenCalledWith(expect.objectContaining({
      scriptPath: '/tmp/hw_state_report.py',
      reportDir: '/tmp/hw-state'
    }));
    expect(clearHwStateCache).toHaveBeenCalledWith('/tmp/hw-state');
    expect(getHwState).toHaveBeenCalledWith(expect.objectContaining({ force: true }));
    expect(response.body.success).toBe(true);
  });

  it('returns 503 when hardware collection is disabled', async () => {
    const { app, refreshHwStateReport } = await buildApp({ enabled: false });

    const response = await request(app).post('/api/hw-state/refresh').expect(503);

    expect(response.body.success).toBe(false);
    expect(refreshHwStateReport).not.toHaveBeenCalled();
  });

  it('returns 500 when the collector fails', async () => {
    const { app } = await buildApp({
      refreshHwStateReport: vi.fn(async () => {
        throw new Error('vendor unreachable');
      })
    });

    const response = await request(app).post('/api/hw-state/refresh').expect(500);

    expect(response.body.success).toBe(false);
    expect(JSON.stringify(response.body)).not.toMatch(/vendor unreachable/);
  });
});
