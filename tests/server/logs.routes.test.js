import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildLogsApp = async ({ entries, throwError = false } = {}) => {
  vi.resetModules();

  const getLastLogEntriesMock = vi.fn(async () => {
    if (throwError) {
      throw new Error('log read failed');
    }
    return entries || [];
  });

  vi.doMock('../../src/server/services/log.service.js', () => ({
    default: {
      getLastLogEntries: getLastLogEntriesMock,
      watchLogFile: vi.fn(() => ({ close: vi.fn() }))
    }
  }));

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (_req, _res, next) => next()
  }));

  const { default: logsRouter } = await import('../../src/server/api/routes/logs.js');

  const app = express();
  app.use('/api/logs', logsRouter);

  return { app, getLastLogEntriesMock };
};

describe('logs routes', () => {
  it('returns only ERROR entries in /errors', async () => {
    const now = new Date();
    const recent = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
    const old = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();

    const entries = [
      {
        timestamp: recent,
        host: 'node001',
        action: 'close_hosts',
        user: 'admin',
        result: 'ERROR - close failed'
      },
      {
        timestamp: recent,
        host: 'node002',
        action: 'open_hosts',
        user: 'admin',
        result: 'SUCCESS - opened'
      },
      {
        timestamp: old,
        host: 'node003',
        action: 'monitor_host',
        user: 'ops',
        result: 'ERROR - timeout'
      }
    ];

    const { app } = await buildLogsApp({ entries });
    const response = await request(app).get('/api/logs/errors?limit=10&hours=24');

    expect(response.status).toBe(200);
    expect(response.body.error_count).toBe(1);
    expect(response.body.errors).toHaveLength(1);
    expect(response.body.errors[0]).toMatchObject({
      host: 'node001',
      action: 'close_hosts',
      error: 'ERROR - close failed',
      severity: 'error'
    });
  });

  it('returns 500 when log service fails', async () => {
    const { app } = await buildLogsApp({ throwError: true });
    const response = await request(app).get('/api/logs/errors');

    expect(response.status).toBe(500);
    expect(response.body.error).toBe('Failed to get recent errors');
  });
});
