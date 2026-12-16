import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildZabbixApp = async ({ tower = true, requireHostSelf = false, resolvedIps = ['127.0.0.1'] } = {}) => {
  vi.resetModules();

  const startMonitoringMock = vi.fn(() => 'monitor_test_123');
  const getSessionMock = vi.fn(() => null);
  const getStatsMock = vi.fn(() => ({ active: 2, completed: 5, failed: 1, total: 8 }));
  const adminCloseHostMock = vi.fn(async () => 'closed');
  const getHostStatusMock = vi.fn(async () => ({ status: 'ok' }));
  const adminOpenHostMock = vi.fn(async () => 'opened');
  const createKeyMock = vi.fn(() => ({
    key: 'generated-key',
    record: { id: 'key-1', label: 'zabbix-prod' }
  }));
  const listKeysMock = vi.fn(() => [{ id: 'key-1', key: 'abcd...1234' }]);
  const dnsLookupMock = vi.fn(async () => resolvedIps.map((address) => ({ address, family: 4 })));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      tower: { enabled: tower },
      zabbix: {
        enabled: true,
        apiKey: 'legacy-key',
        requireHostSelf,
        defaultSettings: {
          reboot: true,
          reopen: true,
          user: 'zabbix'
        }
      }
    }
  }));

  vi.doMock('dns/promises', () => ({
    default: {
      lookup: dnsLookupMock
    }
  }));

  vi.doMock('../../src/server/middleware/apiKey.middleware.js', () => ({
    requireApiKey: (_req, _res, next) => next(),
    rateLimitApiKey: (_req, _res, next) => next()
  }));

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireLocalAdmin: (_req, _res, next) => next()
  }));

  vi.doMock('../../src/server/utils/hostMonitoringManager.js', () => ({
    default: {
      startMonitoring: startMonitoringMock,
      getSession: getSessionMock,
      getStats: getStatsMock
    }
  }));

  vi.doMock('../../src/server/utils/lsfCommands.js', () => ({
    adminCloseHost: adminCloseHostMock,
    getHostStatus: getHostStatusMock,
    adminOpenHost: adminOpenHostMock
  }));

  vi.doMock('../../src/server/utils/zabbixKeyStore.js', () => ({
    default: {
      createKey: createKeyMock,
      listKeys: listKeysMock,
      revokeKey: vi.fn((id) => (id === 'key-1' ? { id } : null))
    }
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logAction: vi.fn(),
    logInfo: vi.fn(),
    logError: vi.fn(),
    logWarn: vi.fn()
  }));

  vi.doMock('../../src/server/utils/shell.js', () => ({
    executeShellCommand: vi.fn(async () => '')
  }));

  const { default: zabbixRouter } = await import('../../src/server/api/routes/zabbix.js');

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: { username: 'admin', isLocalAdmin: true } };
    next();
  });
  app.use('/api/zabbix', zabbixRouter);

  return {
    app,
    adminCloseHostMock,
    startMonitoringMock,
    dnsLookupMock,
    createKeyMock
  };
};

describe('zabbix routes', () => {
  it('validates expiresAt when creating keys', async () => {
    const { app, createKeyMock } = await buildZabbixApp();
    const response = await request(app)
      .post('/api/zabbix/keys')
      .send({ label: 'zabbix-prod', expiresAt: 'invalid-date' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Bad Request');
    expect(createKeyMock).not.toHaveBeenCalled();
  });

  it('returns inactive monitoring status when no session exists', async () => {
    const { app } = await buildZabbixApp();
    const response = await request(app).get('/api/zabbix/status/node001');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      host: 'node001',
      monitoring: {
        active: false,
        message: 'No active monitoring session for host node001'
      }
    });
  });

  it('returns zabbix integration health stats', async () => {
    const { app } = await buildZabbixApp();
    const response = await request(app).get('/api/zabbix/health');

    expect(response.status).toBe(200);
    expect(response.body.service).toBe('zabbix-integration');
    expect(response.body.stats).toEqual({
      activeSessions: 2,
      completedSessions: 5,
      failedSessions: 1,
      totalSessions: 8
    });
  });

  it('rejects monitor requests without host', async () => {
    const { app } = await buildZabbixApp();
    const response = await request(app)
      .post('/api/zabbix/monitor')
      .send({ reason: 'alert' });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('host');
  });

  it('does not close a host when a requested reboot is unavailable', async () => {
    const { app, adminCloseHostMock, startMonitoringMock } = await buildZabbixApp({ tower: false });
    await request(app).post('/api/zabbix/monitor')
      .send({ host: 'node001', reason: 'alert', reboot: true }).expect(503);
    expect(adminCloseHostMock).not.toHaveBeenCalled();
    expect(startMonitoringMock).not.toHaveBeenCalled();
  });

  it.each(['reboot', 'reopen'])('rejects a string %s flag before starting maintenance', async (field) => {
    const { app, startMonitoringMock } = await buildZabbixApp({ requireHostSelf: false });
    await request(app).post('/api/zabbix/monitor')
      .send({ host: 'node001', reason: 'alert', [field]: 'false' }).expect(400);
    expect(startMonitoringMock).not.toHaveBeenCalled();
  });

  it('rejects monitor requests without reason', async () => {
    const { app } = await buildZabbixApp();
    const response = await request(app)
      .post('/api/zabbix/monitor')
      .send({ host: 'node001' });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('reason');
  });

  it('enforces host self-request validation when enabled', async () => {
    const { app, dnsLookupMock } = await buildZabbixApp({
      requireHostSelf: true,
      resolvedIps: ['10.10.10.10']
    });

    const response = await request(app)
      .post('/api/zabbix/monitor')
      .send({ host: 'node001', reason: 'alert' });

    expect(dnsLookupMock).toHaveBeenCalled();
    expect(response.status).toBe(403);
    expect(response.body.message).toContain('must originate from host');
  });

  it('starts monitoring and returns session metadata on success', async () => {
    const { app, startMonitoringMock } = await buildZabbixApp({
      requireHostSelf: false
    });

    const response = await request(app)
      .post('/api/zabbix/monitor')
      .send({ host: 'node001', reason: 'alert from zabbix' });

    expect(response.status).toBe(200);
    expect(startMonitoringMock).toHaveBeenCalledWith(
      'node001',
      'zabbix',
      'alert from zabbix',
      true,
      true,
      { openAfterReboot: true }
    );
    expect(response.body).toMatchObject({
      success: true,
      host: 'node001',
      status: 'monitoring_started',
      sessionId: 'monitor_test_123',
      reboot: true,
      reopen: true
    });
  });

  it('revokes a key through DELETE /keys/:id', async () => {
    const { app } = await buildZabbixApp();

    const ok = await request(app).delete('/api/zabbix/keys/key-1');
    const missing = await request(app).delete('/api/zabbix/keys/nope');

    expect(ok.status).toBe(200);
    expect(ok.body.success).toBe(true);
    expect(missing.status).toBe(404);
  });
});
