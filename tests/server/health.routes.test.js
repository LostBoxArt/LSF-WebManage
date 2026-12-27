import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildHealthApp = async ({ logsAccessible = true, lsfHealthy = true } = {}) => {
  vi.resetModules();

  const accessMock = vi.fn(async () => {
    if (!logsAccessible) {
      throw new Error('no logs dir');
    }
  });

  const executeShellCommandMock = vi.fn(async () => {
    if (!lsfHealthy) {
      throw new Error('lsf down');
    }
    return 'node001 ok';
  });

  vi.doMock('fs/promises', () => ({
    default: {
      access: accessMock
    }
  }));

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (_req, _res, next) => next()
  }));

  vi.doMock('../../src/server/utils/shell.js', () => ({
    executeShellCommand: executeShellCommandMock
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      logs: {
        directory: '/tmp/lsf-webmanage'
      },
      webhook: {
        enabled: false
      },
      email: {
        enabled: false
      },
      tower: {
        enabled: true,
        callbackToken: 'test-only',
        lsfInitializationDelay: 1000
      }
    }
  }));

  vi.doMock('../../src/server/utils/notificationService.js', () => ({
    default: {
      getNotificationStats: vi.fn(() => ({ sent: 3, failed: 0 }))
    }
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logAction: vi.fn(async () => undefined),
    logDebug: vi.fn(),
    logError: vi.fn(),
    logWarn: vi.fn(),
    logInfo: vi.fn()
  }));

  vi.doMock('../../src/server/utils/hostMonitoringManager.js', () => ({
    default: {
      getSession: vi.fn(() => null),
      saveState: vi.fn(),
      scheduleReopen: vi.fn(() => false),
      sendCompletionNotification: vi.fn(async () => undefined),
      finalizeSession: vi.fn()
    }
  }));

  const { default: healthRouter } = await import('../../src/server/api/routes/health.js');

  const app = express();
  app.use(express.json());
  app.use('/api/health', healthRouter);

  const { default: manager } = await import('../../src/server/utils/hostMonitoringManager.js');
  return { app, manager, accessMock, executeShellCommandMock };
};

describe('health routes', () => {
  it.each([15, 14, undefined])('acknowledges callback %s without authorizing a reopen', async id => {
    const { app, manager } = await buildHealthApp();
    const session = { status: 'rebooting', towerJobId: 15, towerStatus: 'running', shouldOpen: true };
    manager.getSession.mockReturnValue(session);
    await request(app).post('/api/health/tower/callback').set('x-callback-token', 'test-only')
      .send({ host: 'node001', rebooted: true, changed: true, failed: false, tower_JOBID: id }).expect(200);
    expect(session.towerJobId).toBe(15);
    expect(session.towerStatus).toBe('running');
    expect(manager.scheduleReopen).not.toHaveBeenCalled();
    expect(manager.finalizeSession).not.toHaveBeenCalled();
    expect(Boolean(session.towerCallbackReceivedAt)).toBe(id === 15);
  });

  it('returns service health on /', async () => {
    const { app } = await buildHealthApp();
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.version).toBe((await import('../../package.json')).default.version);
    expect(response.body).toHaveProperty('uptime');
    expect(response.body).toHaveProperty('timestamp');
  });

  it('returns ready when logs and lsf checks pass', async () => {
    const { app } = await buildHealthApp({ logsAccessible: true, lsfHealthy: true });
    const response = await request(app).get('/api/health/ready');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ready');
    expect(response.body.checks).toEqual({
      logsDir: true,
      lsf: true,
      notifications: true
    });
  });

  it('returns degraded when dependencies fail', async () => {
    const { app } = await buildHealthApp({ logsAccessible: false, lsfHealthy: false });
    const response = await request(app).get('/api/health/ready');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.checks.logsDir).toBe(false);
    expect(response.body.checks.lsf).toBe(false);
  });

  it('returns notification channel status', async () => {
    const { app } = await buildHealthApp();
    const response = await request(app).get('/api/health/notifications');

    expect(response.status).toBe(200);
    expect(response.body.channels).toEqual({
      webhook: false,
      email: false
    });
    expect(response.body.stats).toEqual({ sent: 3, failed: 0 });
  });
});
