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
    httpsRequestMock,
    sendNotificationMock
  };
};

afterEach(() => {
  delete global[GLOBAL_KEY];
});

describe('HostMonitoringManager Tower reconciliation', () => {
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
