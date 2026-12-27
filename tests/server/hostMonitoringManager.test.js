import { EventEmitter } from 'events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const GLOBAL_KEY = '__HOST_MONITORING_MANAGER_SINGLETON__';

const buildHttpsRequestMock = (responseBody, statusCode = 200) =>
  vi.fn((_url, _options, callback) => {
    const req = new EventEmitter();
    req.write = vi.fn();
    req.destroy = vi.fn();
    req.end = vi.fn(() => {
      const res = new EventEmitter();
      res.statusCode = statusCode;
      callback(res);
      queueMicrotask(() => {
        res.emit('data', JSON.stringify(responseBody));
        res.emit('end');
      });
    });
    return req;
  });

const buildModule = async (towerResponse) => {
  vi.resetModules();
  delete global[GLOBAL_KEY];

  const httpsRequestMock = buildHttpsRequestMock(towerResponse);
  const sendNotificationMock = vi.fn();

  vi.doMock('fs', () => ({
    default: {
      existsSync: vi.fn(() => false),
      readFileSync: vi.fn(() => ''),
      writeFileSync: vi.fn(),
      renameSync: vi.fn(),
      mkdirSync: vi.fn()
    }
  }));

  vi.doMock('https', () => ({
    default: {
      request: httpsRequestMock
    }
  }));

  vi.doMock('../../src/server/utils/shell.js', () => ({
    executeShellCommand: vi.fn()
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    log: vi.fn(),
    logInfo: vi.fn(),
    logDebug: vi.fn(),
    logWarn: vi.fn(),
    logError: vi.fn()
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      tower: {
        enabled: true,
        baseUrl: 'https://tower.example.test',
        token: 'tower-token',
        timeout: 5000,
        lsfInitializationDelay: 60000
      }
    }
  }));

  vi.doMock('../../src/server/utils/notificationService.js', () => ({
    default: {
      sendNotification: sendNotificationMock
    }
  }));

  vi.doMock('../../src/server/utils/notificationConstants.js', () => ({
    NOTIFICATION_TYPES: {
      ACTION: 'ACTION',
      INFO: 'INFO'
    },
    NOTIFICATION_PRIORITIES: {
      HIGH: 'HIGH',
      LOW: 'LOW'
    }
  }));

  vi.doMock('../../src/server/utils/lsfCommands.js', () => ({
    getHostStatus: vi.fn(async () => ({ hostname: 'node001', status: 'closed_Adm', running: 0 })),
    isHostOnline: vi.fn(async () => true),
    adminOpenHost: vi.fn(async () => 'Host <node001> is opened')
  }));

  const mod = await import('../../src/server/utils/hostMonitoringManager.js');
  mod.default.stopMasterLoop();

  return {
    ...mod,
    ...await import('../../src/server/utils/lsfCommands.js'),
    httpsRequestMock,
    sendNotificationMock
  };
};

afterEach(() => {
  delete global[GLOBAL_KEY];
});

describe('HostMonitoringManager Tower reconciliation', () => {
  it('treats short, qualified and mixed-case names as one drain', async () => {
    const { default: manager } = await buildModule({});
    const id = manager.startMonitoring('Node001', 'ops', 'first', true);
    expect(manager.getSession('node001.example.org')?.id).toBe(id);
    expect(() => manager.startMonitoring('node001.example.org', 'ops', 'conflict', false, true))
      .toThrow(/different/i);
    const next = manager.startMonitoring('node001.example.org', 'ops', 'retry', true, true);
    expect(manager.getSession('NODE001')?.id).toBe(next);
    expect(manager.getActiveSessions()).toHaveLength(1);
    manager.getSession('NODE001').status = 'rebooting';
    expect(() => manager.startMonitoring('node001', 'ops', 'retry', true, true)).toThrow(/reboot/i);
    manager.stopMonitoring('NODE001');
    expect(manager.getActiveSessions()).toHaveLength(0);
  });

  it('keeps different qualified hosts separate and rejects an ambiguous short name', async () => {
    const { default: manager } = await buildModule({});
    manager.startMonitoring('node001.east.example', 'ops', 'one');
    manager.startMonitoring('node001.west.example', 'ops', 'two');
    expect(() => manager.startMonitoring('node001', 'ops', 'retry', false, true)).toThrow(/ambiguous/i);
    expect(() => manager.stopMonitoring('node001')).toThrow(/ambiguous/i);
    expect(manager.getActiveSessions()).toHaveLength(2);
  });

  it('prevents conflicting legacy sessions from running on restart and preserves history', async () => {
    const { HostMonitoringManager, MonitoringSession, getHostStatus, httpsRequestMock } = await buildModule({});
    const fs = (await import('fs')).default;
    const first = new MonitoringSession('node001', 'ops', 'a', true);
    const other = new MonitoringSession('NODE001.example.org', 'ops', 'b', true);
    const prior = new MonitoringSession('node002', 'ops', 'prior');
    prior.status = 'completed';
    fs.existsSync.mockReturnValue(true);
    fs.readFileSync.mockImplementation(file => JSON.stringify(file.includes('history')
      ? { sessions: [prior] } : { sessions: { [first.host]: first, [other.host]: other } }));
    const manager = new HostMonitoringManager();
    manager.stopMasterLoop();
    expect(manager.getActiveSessions()).toHaveLength(0);
    expect(manager.sessionHistory.get(first.id)?.status).toBe('failed');
    expect(manager.sessionHistory.get(other.id)?.status).toBe('failed');
    expect(manager.sessionHistory.get(prior.id)?.status).toBe('completed');
    expect(getHostStatus).not.toHaveBeenCalled();
    expect(httpsRequestMock).not.toHaveBeenCalled();
  });

  it('cancels a session instead of recording it as completed', async () => {
    const { HostMonitoringManager } = await buildModule({});
    const manager = new HostMonitoringManager();
    manager.stopMasterLoop();
    manager.startMonitoring('node001', 'alice', 'Cancelled maintenance');

    manager.stopMonitoring('node001');

    expect(manager.getSession('node001')).toBeUndefined();
    expect(manager.getStats().recent[0]).toMatchObject({ host: 'node001', status: 'cancelled' });
  });

  it('keeps rebooting sessions active while Tower job is still pending', async () => {
    const { HostMonitoringManager, MonitoringSession, httpsRequestMock } = await buildModule({
      id: 1,
      status: 'pending',
      started: null,
      finished: null,
      elapsed: 0,
      job_explanation: 'waiting for workflowjob-1 to finish'
    });

    const manager = new HostMonitoringManager();
    manager.stopMasterLoop();

    const session = new MonitoringSession('node001', 'alice', 'Batch', true, true);
    session.status = 'rebooting';
    session.jobCount = 0;
    session.towerJobId = 1;
    manager.sessions.set(session.host, session);

    await manager.reconcileRebootSession(session);

    expect(httpsRequestMock).toHaveBeenCalledTimes(1);
    expect(session.status).toBe('rebooting');
    expect(session.towerStatus).toBe('pending');
    expect(session.reopenAt).toBeNull();
    expect(manager.getSession('node001')).toBe(session);
  });

  it('schedules reopen when Tower reports success and callback is missing', async () => {
    const finishedAt = new Date().toISOString();
    const { HostMonitoringManager, MonitoringSession, httpsRequestMock } = await buildModule({
      id: 2,
      status: 'successful',
      started: new Date(Date.now() - 120000).toISOString(),
      finished: finishedAt,
      elapsed: 243,
      job_explanation: ''
    });

    const manager = new HostMonitoringManager();
    manager.stopMasterLoop();

    const session = new MonitoringSession('node002', 'operator', 'Batch', true, true);
    session.status = 'rebooting';
    session.jobCount = 0;
    session.towerJobId = 2;
    manager.sessions.set(session.host, session);

    await manager.reconcileRebootSession(session);

    expect(httpsRequestMock).toHaveBeenCalledTimes(1);
    expect(session.towerStatus).toBe('successful');
    expect(session.towerElapsed).toBe(243);
    expect(session.reopenAt).toBeGreaterThan(Date.now());
    expect(manager.getSession('node002')).toBe(session);
  });

  it('finalizes successful reboot sessions immediately when reopen is disabled', async () => {
    const { HostMonitoringManager, MonitoringSession, sendNotificationMock } = await buildModule({
      id: 3,
      status: 'successful',
      started: new Date(Date.now() - 120000).toISOString(),
      finished: new Date().toISOString(),
      elapsed: 188,
      job_explanation: ''
    });

    const manager = new HostMonitoringManager();
    manager.stopMasterLoop();

    const session = new MonitoringSession('node003', 'ops', 'Maintenance', true, false);
    session.status = 'rebooting';
    session.jobCount = 0;
    session.towerJobId = 3;
    manager.sessions.set(session.host, session);

    await manager.reconcileRebootSession(session);

    expect(sendNotificationMock).toHaveBeenCalled();
    expect(manager.getSession('node003')).toBeUndefined();
    expect(Array.from(manager.sessionHistory.values()).at(-1)?.status).toBe('completed');
  });
});

describe('maintenance session ownership', () => {
  const setup = async (job = {}) => {
    const deps = await buildModule(job);
    const manager = deps.default;
    manager.startMonitoring('node001', 'operator', 'maintenance', true);
    const session = manager.getSession('node001');
    deps.getHostStatus.mockResolvedValue({ hostname: session.host, status: 'closed_Adm', running: 0 });
    return { ...deps, manager, session };
  };

  it.each(['cancel', 'replace'])('ignores an LSF result after %s', async action => {
    const { manager, session, httpsRequestMock } = await setup({ id: 15 });
    const check = manager.checkHostStatus(session);
    if (action === 'cancel') manager.stopMonitoring(session.host);
    else manager.startMonitoring(session.host, 'other', 'replacement', true, true);
    await check;
    expect(httpsRequestMock).not.toHaveBeenCalled();
    expect(session.status).toBe('cancelled');
  });

  it('does not submit a reboot when the session expires during the check', async () => {
    const { manager, session, httpsRequestMock } = await setup({ id: 15 });
    const check = manager.checkHostStatus(session);
    session.startTime = new Date(0);
    await check;
    expect(httpsRequestMock).not.toHaveBeenCalled();
  });

  it.each(['ok', 'unavail', 'closed_LIM'])('does not reboot a host in state %s', async status => {
    const { manager, session, getHostStatus, httpsRequestMock } = await setup({ id: 15 });
    getHostStatus.mockResolvedValue({ status, running: 0 });
    await manager.runMonitoringCycle();
    expect(httpsRequestMock).not.toHaveBeenCalled();
    expect(session.status).toBe('active');
    expect(session.errorCount).toBe(1);
  });

  it('submits one job on a confirmed closed, drained host and rejects replacement', async () => {
    const { manager, session, httpsRequestMock } = await setup({ id: 15 });
    await manager.checkHostStatus(session);
    expect(httpsRequestMock).toHaveBeenCalledOnce();
    expect(session.towerJobId).toBe(15);
    expect(() => manager.startMonitoring(session.host, 'other', 'again', true, true)).toThrow(/reboot/i);
    expect(manager.getSession(session.host)).toBe(session);
  });

  it.each([[false, true], [true, false]])('rejects conflicting active plans (%s, %s)', async (reboot, reopen) => {
    const { manager, session } = await setup();
    expect(() => manager.startMonitoring(session.host, 'other', 'different plan', reboot, true, { openAfterReboot: reopen }))
      .toThrow(/reboot/i);
    expect(manager.getSession(session.host)).toBe(session);
  });

  it('keeps a newer session when the prior Tower submission fails late', async () => {
    const { manager, session } = await setup();
    vi.spyOn(manager, 'executeReboot').mockRejectedValue(new Error('late failure'));
    const submission = manager.completeMonitoring(session);
    manager.stopMonitoring(session.host);
    const next = manager.startMonitoring(session.host, 'other', 'different maintenance');
    await submission;
    expect(manager.getSession(session.host)?.id).toBe(next);
    expect(session.status).toBe('cancelled');
  });

  it('ignores a late controller result after cancellation', async () => {
    const { manager, session, adminOpenHost } = await setup({ id: 15, status: 'successful', finished: new Date(0).toISOString() });
    Object.assign(session, { status: 'rebooting', towerJobId: 15 });
    adminOpenHost.mockRejectedValue(new Error('unexpected open'));
    const pending = manager.reconcileRebootSession(session);
    manager.stopMonitoring(session.host);
    await pending;
    expect(adminOpenHost).not.toHaveBeenCalled();
    expect(session.reopenAt).toBeNull();
  });

  it('does not trust a successful result for a different job', async () => {
    const { manager, session } = await setup({ id: 16, status: 'successful' });
    Object.assign(session, { status: 'rebooting', towerJobId: 15 });
    await manager.runMonitoringCycle();
    expect(session.reopenAt).toBeNull();
  });

  it('reopens once after the delay and a second successful controller check', async () => {
    const { manager, session, httpsRequestMock, adminOpenHost, getHostStatus } =
      await setup({ id: 15, status: 'successful', finished: new Date().toISOString() });
    Object.assign(session, { status: 'rebooting', towerJobId: 15 });
    getHostStatus.mockResolvedValue({ status: 'ok', running: 0 });
    vi.useFakeTimers();
    try {
      await manager.runMonitoringCycle();
      expect(adminOpenHost).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(61000);
      const cycle = manager.runMonitoringCycle();
      await vi.advanceTimersByTimeAsync(11000);
      await cycle;
      expect(httpsRequestMock).toHaveBeenCalledTimes(2);
      expect(adminOpenHost).toHaveBeenCalledOnce();
      expect(session.status).toBe('completed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('rechecks a due reopen against Tower before acting on a saved deadline', async () => {
    const { manager, session, adminOpenHost } = await setup({ id: 15, status: 'failed' });
    Object.assign(session, { status: 'rebooting', towerJobId: 15, reopenAt: Date.now() - 100 });
    adminOpenHost.mockRejectedValue(new Error('unexpected open'));
    await manager.runMonitoringCycle();
    expect(adminOpenHost).not.toHaveBeenCalled();
    expect(session.status).toBe('failed');
  });

  it.each([['ok', 'completed'], ['closed_Full', 'completed'], ['unavail', 'failed'], [undefined, 'failed']])(
    'verifies status %s after reopening', async (status, outcome) => {
      const { manager, session, adminOpenHost, getHostStatus } = await setup();
      Object.assign(session, { status: 'rebooting', towerJobId: 15, towerStatus: 'successful', reopenAt: Date.now() - 100 });
      getHostStatus.mockResolvedValue({ status, running: 0 });
      vi.useFakeTimers();
      try {
        const reopen = manager.processReopen(session);
        await vi.advanceTimersByTimeAsync(31000);
        await reopen;
        expect(adminOpenHost).toHaveBeenCalledOnce();
        expect(session.status).toBe(outcome);
      } finally {
        vi.useRealTimers();
      }
    }
  );
});
