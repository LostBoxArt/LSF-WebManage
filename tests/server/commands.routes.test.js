import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const { queryBjobsMock } = vi.hoisted(() => ({
  queryBjobsMock: vi.fn(async (options = {}) => {
    const records = [
      {
        JOBID: '101',
        USER: 'alice',
        STAT: 'RUN',
        QUEUE: 'gpu',
        JOB_NAME: 'exact-host',
        START_TIME: '2026-03-06 10:00',
        EXEC_HOST: 'node004*4'
      },
      {
        JOBID: '102',
        USER: 'bob',
        STAT: 'RUN',
        QUEUE: 'gpu',
        JOB_NAME: 'substring-host',
        START_TIME: '2026-03-06 10:05',
        EXEC_HOST: 'node0041*4'
      }
    ];

    if (options.host === 'node004') {
      return { RECORDS: [records[0]] };
    }

    if (options.host === 'node0041') {
      return { RECORDS: [records[1]] };
    }

    return { RECORDS: records };
  })
}));

const buildCommandsApp = async (enabled = true) => {
  vi.resetModules();
  queryBjobsMock.mockClear();

  const executeCommandMock = vi.fn(async (commandOrPayload) => {
    if (commandOrPayload === 'check_closed_hosts') {
      return [
        'Host: node004, Status: closed_Adm, Running Jobs: 1, Reason: GPU update',
        'Host: node005, Status: closed_Adm, Running Jobs: 0, Reason: Maintenance'
      ].join('\n');
    }
    return 'ok';
  });
  const checkGpuStatusMock = vi.fn(async () => [{ host: 'node004', gpus: [] }]);
  const checkHostsStatusMock = vi.fn(async () => [{ hostname: 'node004', runningJobs: 1 }]);
  const startHostMonitoringMock = vi.fn(() => true);
  const stopHostMonitoringMock = vi.fn(() => true);
  const getMonitoringStatusMock = vi.fn(() => ({ active: true }));
  const getAllQueuesStatusMock = vi.fn(async () => [{ queue_name: 'gpu' }]);
  const refreshPowerUsageReportMock = vi.fn(async () => {});
  const getLatestPowerUsageMock = vi.fn(async () => ({
    sourceFile: '/tmp/all_vendor_power_cpu_report_20260219_101700.csv',
    generatedAt: '20260219_101700',
    hosts: [
      { hostname: 'node001', power_w: 312.0 },
      { hostname: 'node002', power_w: 316.0 }
    ]
  }));

  const hostMonitoringManagerMock = {
    getActiveSessions: vi.fn(() => [{
      id: 'monitor-1',
      host: 'node004',
      user: 'session-user',
      reason: 'GPU update',
      shouldReboot: false,
      shouldOpen: true,
      startTime: '2026-03-26T08:00:00.000Z',
      lastCheckTime: '2026-03-26T08:05:00.000Z',
      status: 'active',
      jobCount: 1,
      errorCount: 0,
      towerJobId: null,
      towerElapsed: null,
      reopenAt: null
    }]),
    stopMonitoring: vi.fn(),
    getSession: vi.fn(),
    getStats: vi.fn(() => ({ active: 1, completed: 0, failed: 0, total: 1, recent: [] })),
    getStatus: vi.fn(() => ({
      active: 1,
      running: true,
      checkInterval: 60000,
      stats: {
        active: 1,
        completed: 0,
        failed: 0,
        timeout: 0,
        total: 1,
        recent: [{
          id: 'monitor-1',
          host: 'node004',
          user: 'session-user',
          reason: 'GPU update',
          shouldReboot: false,
          shouldOpen: true,
          startTime: '2026-03-26T08:00:00.000Z',
          lastCheckTime: '2026-03-26T08:05:00.000Z',
          status: 'active',
          jobCount: 1,
          errorCount: 0,
          towerJobId: null,
          towerElapsed: null,
          reopenAt: null
        }]
      }
    }))
  };

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (req, _res, next) => {
      if (req.headers['x-client-type'] === 'tui') {
        req.isTrustedTui = true;
      }
      req.session = req.session || { user: { username: 'session-user', isLocalAdmin: true } };
      if (!req.session.user) {
        req.session.user = { username: 'session-user', isLocalAdmin: true };
      }
      next();
    }
  }));

  vi.doMock('../../src/server/middleware/apiKey.middleware.js', () => ({
    requireApiKey: (req, res, next) => {
      if (req.headers['x-api-key'] === 'valid-key') {
        return next();
      }
      return res.status(403).json({ error: 'Forbidden', message: 'Invalid API key' });
    },
    rateLimitApiKey: (_req, _res, next) => next()
  }));

  vi.doMock('../../src/server/services/command.service.js', () => ({
    default: {
      executeCommand: executeCommandMock,
      checkGpuStatus: checkGpuStatusMock,
      checkHostsStatus: checkHostsStatusMock
    }
  }));

  vi.doMock('../../src/server/utils/hostMonitor.js', () => ({
    startHostMonitoring: startHostMonitoringMock,
    stopHostMonitoring: stopHostMonitoringMock,
    getMonitoringStatus: getMonitoringStatusMock
  }));

  vi.doMock('../../src/server/utils/hostMonitoringManager.js', () => ({
    default: hostMonitoringManagerMock
  }));

  vi.doMock('../../src/server/utils/lsfCommands.js', () => ({
    queryBjobs: queryBjobsMock,
    getAllQueuesStatus: getAllQueuesStatusMock
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logAction: vi.fn(),
    logDebug: vi.fn(),
    logError: vi.fn(),
    logWarn: vi.fn()
  }));

  vi.doMock('../../src/server/utils/shell.js', () => ({
    executeShellCommand: vi.fn(async () => 'requeued')
  }));

  vi.doMock('../../src/server/utils/powerUsageStore.js', () => ({
    getLatestPowerUsage: getLatestPowerUsageMock,
    normalizePowerUsageHostname: (host) => String(host || '').trim().toLowerCase().split('.')[0].replace(/-ilo$/, '')
  }));

  vi.doMock('../../src/server/utils/powerUsageRefresh.js', () => ({
    refreshPowerUsageReport: refreshPowerUsageReportMock
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      tower: { enabled },
      gpuEnabled: enabled,
      gpfsEnabled: enabled,
      powerUsage: {
        enabled,
        canRefresh: enabled,
        reportDir: '/tmp/power-reports',
        generatorScript: '/tmp/power-generator.py',
        generatorTimeoutMs: 120000
      }
    }
  }));

  const { default: commandsRouter } = await import('../../src/server/api/routes/commands.js');

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user: { username: 'session-user', isLocalAdmin: true } };
    next();
  });
  app.use('/api', commandsRouter);

  return {
    app,
    executeCommandMock,
    checkGpuStatusMock,
    startHostMonitoringMock,
    hostMonitoringManagerMock,
    getAllQueuesStatusMock,
    getLatestPowerUsageMock,
    refreshPowerUsageReportMock
  };
};

const buildCommandsAppUnauthenticated = async (enabled = true) => {
  vi.resetModules();

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (_req, res) => res.status(401).json({ error: 'Authentication required' })
  }));

  vi.doMock('../../src/server/middleware/apiKey.middleware.js', () => ({
    requireApiKey: (req, res, next) => {
      if (req.headers['x-api-key'] === 'valid-key') {
        return next();
      }
      return res.status(403).json({ error: 'Forbidden', message: 'Invalid API key' });
    },
    rateLimitApiKey: (_req, _res, next) => next()
  }));

  vi.doMock('../../src/server/services/command.service.js', () => ({
    default: {
      executeCommand: vi.fn(async () => 'ok'),
      checkGpuStatus: vi.fn(async () => []),
      checkHostsStatus: vi.fn(async () => [])
    }
  }));

  vi.doMock('../../src/server/utils/hostMonitor.js', () => ({
    startHostMonitoring: vi.fn(() => true),
    stopHostMonitoring: vi.fn(() => true),
    getMonitoringStatus: vi.fn(() => ({ active: false }))
  }));

  vi.doMock('../../src/server/utils/hostMonitoringManager.js', () => ({
    default: {
      getActiveSessions: vi.fn(() => []),
      stopMonitoring: vi.fn(),
      getSession: vi.fn(),
      getStats: vi.fn(() => ({ active: 0, completed: 0, failed: 0, total: 0, recent: [] })),
      getStatus: vi.fn(() => ({
        active: 0,
        running: false,
        checkInterval: 60000,
        stats: { active: 0, completed: 0, failed: 0, timeout: 0, total: 0, recent: [] }
      }))
    }
  }));

  vi.doMock('../../src/server/utils/lsfCommands.js', () => ({
    queryBjobs: vi.fn(async () => ({ RECORDS: [] })),
    getAllQueuesStatus: vi.fn(async () => [])
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logAction: vi.fn(),
    logDebug: vi.fn(),
    logError: vi.fn(),
    logWarn: vi.fn()
  }));

  vi.doMock('../../src/server/utils/shell.js', () => ({
    executeShellCommand: vi.fn(async () => 'ok')
  }));

  vi.doMock('../../src/server/utils/powerUsageStore.js', () => ({
    getLatestPowerUsage: vi.fn(async () => ({
      sourceFile: '/tmp/all_vendor_power_cpu_report_20260219_101700.csv',
      generatedAt: '20260219_101700',
      hosts: [{ hostname: 'node001', power_w: 312.0 }]
    })),
    normalizePowerUsageHostname: (host) => String(host || '').trim().toLowerCase().split('.')[0].replace(/-ilo$/, '')
  }));

  vi.doMock('../../src/server/utils/powerUsageRefresh.js', () => ({
    refreshPowerUsageReport: vi.fn(async () => {})
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      tower: { enabled },
      gpuEnabled: enabled,
      gpfsEnabled: enabled,
      powerUsage: {
        enabled,
        canRefresh: enabled,
        reportDir: '/tmp/power-reports',
        generatorScript: '/tmp/power-generator.py',
        generatorTimeoutMs: 120000
      }
    }
  }));

  const { default: commandsRouter } = await import('../../src/server/api/routes/commands.js');

  const app = express();
  app.use(express.json());
  app.use('/api', commandsRouter);

  return { app };
};

describe('commands routes', () => {
  it('rejects invalid /execute payloads', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).post('/api/execute').send({ foo: 'bar' });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Invalid request payload');
  });

  it('rejects structured payloads with missing payload object', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).post('/api/execute').send({ actionType: 'OPEN_HOSTS_STRUCTURED' });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Invalid payload structure');
  });

  it('blocks disabled integrations before dispatch or a maintenance close', async () => {
    const { app, executeCommandMock, checkGpuStatusMock, getLatestPowerUsageMock, refreshPowerUsageReportMock } =
      await buildCommandsApp(false);
    await request(app).get('/api/check-gpu').expect(503);
    await request(app).post('/api/execute').send({ command: 'manage_gpfs show_health' }).expect(503);
    await request(app).post('/api/execute').send({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: { hosts: ['node001'], reason: 'maintenance', reboot: true }
    }).expect(503);
    await request(app).get('/api/power-usage').expect(503);
    await request(app).get('/api/power-usage/node001').expect(503);
    await request(app).post('/api/power-usage/node001/refresh').expect(503);
    for (const mock of [executeCommandMock, checkGpuStatusMock, getLatestPowerUsageMock, refreshPowerUsageReportMock]) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it('uses the authenticated identity for structured commands', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();

    const payload = {
      actionType: 'OPEN_HOSTS_STRUCTURED',
      payload: {
        hosts: ['node003'],
        username: 'tui-user'
      }
    };

    const response = await request(app)
      .post('/api/execute')
      .set('x-client-type', 'tui')
      .send(payload);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(executeCommandMock).toHaveBeenCalledWith(payload, 'session-user');
  });

  it('blocks disabled integrations before dispatch or a maintenance close', async () => {
    const { app, executeCommandMock, checkGpuStatusMock, getLatestPowerUsageMock, refreshPowerUsageReportMock } =
      await buildCommandsApp(false);
    await request(app).get('/api/check-gpu').expect(503);
    await request(app).post('/api/execute').send({ command: 'manage_gpfs show_health' }).expect(503);
    await request(app).post('/api/execute').send({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: { hosts: ['node001'], reason: 'maintenance', reboot: true }
    }).expect(503);
    await request(app).get('/api/power-usage').expect(503);
    await request(app).get('/api/power-usage/node001').expect(503);
    await request(app).post('/api/power-usage/node001/refresh').expect(503);
    for (const mock of [executeCommandMock, checkGpuStatusMock, getLatestPowerUsageMock, refreshPowerUsageReportMock]) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it('uses the authenticated identity for structured monitor commands', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();

    const payload = {
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: {
        hosts: ['node003'],
        username: 'monitor-user',
        reason: 'Testing',
        reboot: true,
        openAfterReboot: false
      }
    };

    const response = await request(app)
      .post('/api/execute')
      .set('x-client-type', 'tui')
      .send(payload);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(executeCommandMock).toHaveBeenCalledWith(payload, 'session-user');
  });

  it('rejects legacy commands with shell metacharacters', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();

    for (const command of ['check_gpu; id', 'open_hosts ; id', 'check_jobs -u all; id', 'check_closed_hosts --sort jobs && id', 'echo hello']) {
      const response = await request(app)
        .post('/api/execute')
        .send({ command });

      expect(response.status).toBe(400);
    }

    expect(executeCommandMock).not.toHaveBeenCalled();
  });

  it('accepts the documented legacy commands', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();

    for (const command of ['check_unavailable_hosts', 'check_jobs -u alice', 'check_closed_hosts --sort name', 'manage_gpfs show_health node001']) {
      const response = await request(app)
        .post('/api/execute')
        .send({ command });

      expect(response.status).toBe(200);
    }

    expect(executeCommandMock).toHaveBeenCalledTimes(4);
  });

  it('validates GPFS action values for string commands', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app)
      .post('/api/execute')
      .send({ command: 'manage_gpfs bad_action node003' });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Unknown GPFS action');
  });

  it('returns GPU data from /check-gpu', async () => {
    const { app, checkGpuStatusMock } = await buildCommandsApp();
    const response = await request(app).get('/api/check-gpu');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([{ host: 'node004', gpus: [] }]);
    expect(checkGpuStatusMock).toHaveBeenCalledOnce();
  });

  it('rejects empty hosts or a blank reason as invalid input', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();
    for (const [actionType, payload] of [
      ['OPEN_HOSTS_STRUCTURED', { hosts: [] }],
      ['CLOSE_HOSTS_STRUCTURED', { hosts: ['node001'] }],
      ['MONITOR_HOST_STRUCTURED', { hosts: ['node001'], reason: '  ' }]
    ]) {
      await request(app).post('/api/execute').send({ actionType, payload }).expect(400);
    }
    expect(executeCommandMock).not.toHaveBeenCalled();
  });

  it('gives recovery guidance for failed monitor requests without exposing server details', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();
    executeCommandMock.mockRejectedValueOnce(new Error('backend details'));
    const response = await request(app).post('/api/execute').send({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: { hosts: ['node001'], reason: 'inspect' }
    }).expect(500);
    expect(response.body.error).toContain('Check LSF');
    expect(response.body.error).not.toContain('backend details');
  });

  it('rejects a string reboot flag without dispatching a host change', async () => {
    const { app, executeCommandMock } = await buildCommandsApp();
    await request(app).post('/api/execute').send({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: { hosts: ['node001'], reason: 'inspect', reboot: 'false' }
    }).expect(400);
    expect(executeCommandMock).not.toHaveBeenCalled();
  });

  it('returns latest power usage list from /power-usage', async () => {
    const { app, getLatestPowerUsageMock } = await buildCommandsApp();
    const response = await request(app).get('/api/power-usage');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      generated_at: '20260219_101700',
      source_file: '/tmp/all_vendor_power_cpu_report_20260219_101700.csv',
      count: 2,
      hosts: [
        { hostname: 'node001', power_w: 312.0 },
        { hostname: 'node002', power_w: 316.0 }
      ]
    });
    expect(getLatestPowerUsageMock).toHaveBeenCalledWith({ reportDir: '/tmp/power-reports' });
  });

  it('returns power usage for one normalized host from /power-usage/:hostname', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).get('/api/power-usage/NODE001-ilo.example.test');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      generated_at: '20260219_101700',
      source_file: '/tmp/all_vendor_power_cpu_report_20260219_101700.csv',
      refreshed: false,
      hostname: 'node001',
      power_w: 312.0
    });
  });

  it('supports live refresh for /power-usage/:hostname when requested', async () => {
    const { app, refreshPowerUsageReportMock } = await buildCommandsApp();

    const response = await request(app).post('/api/power-usage/node001/refresh');

    expect(response.status).toBe(200);
    expect(response.body.refreshed).toBe(true);
    expect(refreshPowerUsageReportMock).toHaveBeenCalledWith({
      scriptPath: '/tmp/power-generator.py',
      reportDir: '/tmp/power-reports',
      timeoutMs: 120000,
      host: 'node001'
    });
  });

  it('returns 404 from /power-usage when no report file exists', async () => {
    const { app, getLatestPowerUsageMock } = await buildCommandsApp();
    getLatestPowerUsageMock.mockResolvedValueOnce({ sourceFile: null, generatedAt: null, hosts: [] });

    const response = await request(app).get('/api/power-usage');

    expect(response.status).toBe(404);
    expect(response.body.error).toContain('No power usage report found');
  });

  it('returns 404 from /power-usage/:hostname when host is missing', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).get('/api/power-usage/node006');

    expect(response.status).toBe(404);
    expect(response.body.error).toContain('Host node006 not found');
  });

  it('returns 500 from /power-usage when report parsing fails', async () => {
    const { app, getLatestPowerUsageMock } = await buildCommandsApp();
    getLatestPowerUsageMock.mockRejectedValueOnce(new Error('Power report has invalid header. Expected host,power_w'));

    const response = await request(app).get('/api/power-usage');

    expect(response.status).toBe(500);
    expect(response.body.error).toBe('Request failed');
  });

  it('returns 500 from /power-usage/:hostname when live refresh fails', async () => {
    const { app, refreshPowerUsageReportMock } = await buildCommandsApp();
    refreshPowerUsageReportMock.mockRejectedValueOnce(new Error('generator failed'));

    const response = await request(app).post('/api/power-usage/node001/refresh');

    expect(response.status).toBe(500);
    expect(response.body.error).toBe('Request failed');
  });

  it('blocks unauthenticated access to /power-usage', async () => {
    const { app } = await buildCommandsAppUnauthenticated();
    const response = await request(app).get('/api/power-usage');

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Authentication required');
  });

  it('allows API-key access to /power-usage without session auth', async () => {
    const { app } = await buildCommandsAppUnauthenticated();
    const response = await request(app)
      .get('/api/power-usage')
      .set('x-api-key', 'valid-key');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.count).toBe(1);
  });

  it('rejects invalid API key for /power-usage', async () => {
    const { app } = await buildCommandsAppUnauthenticated();
    const response = await request(app)
      .get('/api/power-usage')
      .set('x-api-key', 'bad-key');

    expect(response.status).toBe(403);
    expect(response.body.error).toBe('Forbidden');
  });

  it('starts host monitoring with minute-to-ms conversion', async () => {
    const { app, startHostMonitoringMock } = await buildCommandsApp();
    const response = await request(app)
      .post('/api/host-monitoring/start')
      .send({ interval: 10 });

    expect(response.status).toBe(200);
    expect(startHostMonitoringMock).toHaveBeenCalledWith(600000);
    expect(response.body).toEqual({
      success: true,
      message: 'Host monitoring started'
    });
  });

  it.each([undefined, { id: 'replacement' }])('does not cancel a missing or replaced session (%j)', async (current) => {
    const { app, hostMonitoringManagerMock } = await buildCommandsApp();
    hostMonitoringManagerMock.getSession.mockReturnValue(current);
    await request(app).post('/api/stop-host-monitoring')
      .send({ hostname: 'node001', sessionId: 'original' }).expect(409);
    expect(hostMonitoringManagerMock.stopMonitoring).not.toHaveBeenCalled();
  });

  it('cancels the session selected in the console', async () => {
    const { app, hostMonitoringManagerMock } = await buildCommandsApp();
    hostMonitoringManagerMock.getSession.mockReturnValue({ id: 'original' });
    await request(app).post('/api/stop-host-monitoring')
      .send({ hostname: 'node001', sessionId: 'original' }).expect(200);
    expect(hostMonitoringManagerMock.stopMonitoring).toHaveBeenCalledWith('node001');
  });

  it('cancels monitoring for one host', async () => {
    const { app, hostMonitoringManagerMock } = await buildCommandsApp();
    const response = await request(app)
      .post('/api/stop-host-monitoring')
      .send({ hostname: 'node004' });

    expect(response.status).toBe(200);
    expect(hostMonitoringManagerMock.stopMonitoring).toHaveBeenCalledWith('node004');
    expect(response.body).toEqual({ success: true, message: 'Monitoring cancelled for host node004' });
  });

  it('returns queue status data from /check-queues', async () => {
    const { app, getAllQueuesStatusMock } = await buildCommandsApp();
    const response = await request(app).get('/api/check-queues');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([{ queue_name: 'gpu' }]);
    expect(getAllQueuesStatusMock).toHaveBeenCalledOnce();
  });

  it('returns monitoring overview with manager sessions and stats', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).get('/api/host-monitoring');

    expect(response.status).toBe(200);
    expect(response.body.active).toBe(true);
    expect(response.body.availabilityMonitor).toEqual({ active: true });
    expect(response.body.monitoringManager).toMatchObject({
      active: 1,
      running: true,
      checkInterval: 60000
    });
    expect(response.body.sessions).toEqual([
      expect.objectContaining({
        id: 'monitor-1',
        host: 'node004',
        status: 'active'
      })
    ]);
    expect(response.body.monitoringManager.stats.recent).toHaveLength(1);
  });

  it('returns closed hosts enriched with monitoring metadata', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).get('/api/closed-hosts');

    expect(response.status).toBe(200);
    expect(response.body.hosts).toHaveLength(2);
    expect(response.body.hosts[0]).toMatchObject({
      hostname: 'node004',
      is_monitored: true,
      monitoring_status: 'active',
      monitoring_session: {
        id: 'monitor-1',
        host: 'node004',
        status: 'active'
      }
    });
    expect(response.body.hosts[1]).toMatchObject({
      hostname: 'node005',
      is_monitored: false,
      monitoring_status: null,
      monitoring_session: null
    });
  });

  it('matches host jobs exactly instead of by substring', async () => {
    const { app } = await buildCommandsApp();
    const response = await request(app).get('/api/host-jobs/node004');

    expect(response.status).toBe(200);
    expect(response.body.count).toBe(1);
    expect(queryBjobsMock).toHaveBeenCalledWith(expect.objectContaining({
      host: 'node004',
      state: 'run'
    }));
    expect(response.body.jobs).toEqual([
      expect.objectContaining({
        jobid: '101',
        job_name: 'exact-host'
      })
    ]);
  });
});
