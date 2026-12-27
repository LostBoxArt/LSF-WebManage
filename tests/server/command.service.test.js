import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  startMonitoringMock,
  getSessionMock,
  getHostStatusMock,
  adminOpenHostMock,
  adminCloseHostMock,
  getAllHostsStatusMock,
  getGpuHostsMock,
  getUserJobStatsMock
} = vi.hoisted(() => ({
  startMonitoringMock: vi.fn(),
  getSessionMock: vi.fn(),
  getHostStatusMock: vi.fn(),
  adminOpenHostMock: vi.fn(),
  adminCloseHostMock: vi.fn(),
  getAllHostsStatusMock: vi.fn(),
  getGpuHostsMock: vi.fn(),
  getUserJobStatsMock: vi.fn()
}));

vi.mock('../../src/server/utils/shell.js', () => ({
  executeShellCommand: vi.fn()
}));

vi.mock('../../src/server/utils/logger.js', () => ({
  logAction: vi.fn(),
  logDebug: vi.fn(),
  logInfo: vi.fn(),
  logError: vi.fn()
}));

vi.mock('../../src/server/config/server.config.js', () => ({
  default: {
    logs: {
      actionsToLog: ['open_hosts', 'close_hosts', 'monitor_host']
    },
    tower: {}
  }
}));

vi.mock('../../src/server/utils/jobUsageStorage.js', () => ({
  appendJobUsageSnapshot: vi.fn()
}));

vi.mock('../../src/server/utils/hostUsageStorage.js', () => ({
  appendHostUsageSnapshot: vi.fn()
}));

vi.mock('../../src/server/utils/labCache.js', () => ({
  updateLabCache: vi.fn(),
  shouldDoDailyLabCacheUpdate: vi.fn(async () => false)
}));

vi.mock('../../src/server/utils/hostMonitoringManager.js', () => ({
  default: {
    getSession: getSessionMock,
    startMonitoring: startMonitoringMock
  }
}));

vi.mock('../../src/server/utils/lsfCommands.js', () => ({
  getHostStatus: getHostStatusMock,
  getAllHostsStatus: getAllHostsStatusMock,
  getGpuHosts: getGpuHostsMock,
  getUserJobStats: getUserJobStatsMock,
  adminOpenHost: adminOpenHostMock,
  adminCloseHost: adminCloseHostMock
}));

import { logAction } from '../../src/server/utils/logger.js';
import { CommandService } from '../../src/server/services/command.service.js';

describe('CommandService structured monitor action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionMock.mockReturnValue(null);
  });

  it('uses the scheduler identity and drains only once for aliases in the same request', async () => {
    getHostStatusMock.mockResolvedValue({ hostname: 'node001', status: 'ok' });
    await new CommandService().executeCommand({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: { hosts: ['NODE001.example.org', 'node001'], reason: 'maintenance' }
    }, 'ops');
    expect(adminCloseHostMock).toHaveBeenCalledOnce();
    expect(adminCloseHostMock).toHaveBeenCalledWith('node001', 'maintenance', 'ops');
    expect(startMonitoringMock).toHaveBeenCalledOnce();
    expect(startMonitoringMock.mock.calls[0][0]).toBe('node001');
  });

  it('skips a rebooting host without blocking other hosts in a batch', async () => {
    getSessionMock.mockImplementation(host => host === 'node001' ? { status: 'rebooting' } : null);
    getHostStatusMock.mockImplementation(async hostname => ({ hostname, status: 'ok' }));
    const output = await new CommandService().executeCommand({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: { hosts: ['node001', 'node002'], reason: 'maintenance' }
    }, 'alice');

    expect(adminCloseHostMock).toHaveBeenCalledOnce();
    expect(adminCloseHostMock).toHaveBeenCalledWith('node002', 'maintenance', 'alice');
    expect(startMonitoringMock).toHaveBeenCalledOnce();
    expect(startMonitoringMock.mock.calls[0][0]).toBe('node002');
    expect(output).toMatch(/node001: .*reboot/i);
  });

  it('closes open hosts and starts monitoring via structured payload', async () => {
    getHostStatusMock.mockResolvedValue({ hostname: 'node001', status: 'ok' });
    adminCloseHostMock.mockResolvedValue('closed');
    startMonitoringMock.mockReturnValue('session-id');

    const service = new CommandService();
    const output = await service.executeCommand({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: {
        hosts: ['node001'],
        username: 'alice',
        reason: 'Driver update',
        reboot: true,
        openAfterReboot: false
      }
    }, 'alice');

    expect(adminCloseHostMock).toHaveBeenCalledWith('node001', 'Driver update', 'alice');
    expect(startMonitoringMock).toHaveBeenCalledWith('node001', 'alice', 'Driver update', true, true, { openAfterReboot: false });
    expect(output).toContain('Monitoring initiated for host(s): node001 (with reboot enabled; host will remain closed after reboot).');
    expect(logAction).toHaveBeenCalledWith('node001', 'monitor_host', 'alice', expect.stringContaining('SUCCESS - Host closed for monitoring'));
  });

  it('starts monitoring already-closed hosts without closing again', async () => {
    getHostStatusMock.mockResolvedValue({ hostname: 'node002', status: 'closed_Adm' });
    startMonitoringMock.mockReturnValue('session-id');

    const service = new CommandService();
    await service.executeCommand({
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: {
        hosts: ['node002'],
        username: 'alice',
        reason: 'Maintenance',
        reboot: false
      }
    }, 'alice');

    expect(adminCloseHostMock).not.toHaveBeenCalled();
    expect(startMonitoringMock).toHaveBeenCalledWith('node002', 'alice', 'Maintenance', false, true, { openAfterReboot: true });
    expect(logAction).toHaveBeenCalledWith('node002', 'monitor_host', 'alice', expect.stringContaining('INFO - Host already closed'));
  });
});
