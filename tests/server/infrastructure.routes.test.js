import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildInfrastructureApp = async (mockPayload) => {
  vi.resetModules();

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (req, _res, next) => {
      req.session = { user: { username: 'session-user', isLocalAdmin: true } };
      next();
    }
  }));

  vi.doMock('../../src/server/utils/infrastructureMetricsClient.js', () => ({
    getInfrastructureSummary: vi.fn(async () => mockPayload)
  }));

  const { default: infrastructureRouter } = await import('../../src/server/api/routes/infrastructure.js');

  const app = express();
  app.use('/api', infrastructureRouter);
  return app;
};

describe('infrastructure routes', () => {
  it('returns the infrastructure summary for authenticated requests', async () => {
    const app = await buildInfrastructureApp({
      enabled: true,
      available: true,
      partial: false,
      asOf: '2026-04-12T09:49:00.000Z',
      summary: {
        capacity: { totalNodes: 50, totalUsers: 120, activeUsers: 12, totalRamTb: 12.8, okProtocolNodes: 2 },
        jobs: { running: 340, pending: 25, suspended: 3 },
        utilization: { cpuPct: 61.5, gpuPct: 48.2, gpuMemPct: 55, gpuRequestedPct: 22 },
        queues: { sharedUsedSlots: 6, serviceUsedSlots: 2 },
        storage: { gpfsWaiters: 0, gpfsQuorumNodes: 2, gpfsManagerNodes: 1, isilonNodes: 3, isilonDownNodes: 0 },
        facility: { powerKw: 24 },
        availability: { open: 40, closedAdm: 0, closedBusy: 3, closedFull: 2, closedLim: 0, unavailable: 1, unreachable: 0 },
        trends: { gpfsClientLogEvents15m: 3 }
      },
      errors: [],
      source: {
        provider: 'grafana',
        orgId: 1
      }
    });

    const response = await request(app).get('/api/infrastructure/summary');

    expect(response.status).toBe(200);
    expect(response.body.enabled).toBe(true);
    expect(response.body.available).toBe(true);
    expect(response.body.summary.capacity.totalNodes).toBe(50);
    expect(response.body.summary.jobs.running).toBe(340);
    expect(response.body.summary.storage.gpfsWaiters).toBe(0);
    expect(response.body.summary.trends.gpfsClientLogEvents15m).toBe(3);
  });

  it('returns a non-blocking unavailable payload when the adapter reports failure', async () => {
    const app = await buildInfrastructureApp({
      enabled: true,
      available: false,
      partial: false,
      asOf: null,
      summary: null,
      errors: ['fetch failed'],
      source: {
        provider: 'grafana',
        orgId: 1
      }
    });

    const response = await request(app).get('/api/infrastructure/summary');

    expect(response.status).toBe(200);
    expect(response.body.enabled).toBe(true);
    expect(response.body.available).toBe(false);
    expect(response.body.summary).toBeNull();
    expect(response.body.errors[0]).toContain('fetch failed');
  });
});
