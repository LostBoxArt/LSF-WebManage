import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../src/server/utils/shell.js', () => ({
  executeShellCommand: vi.fn(async () => 'No unavailable hosts found.')
}));
vi.mock('../../src/server/config/server.config.js', () => ({ default: {} }));
vi.mock('../../src/server/utils/notificationService.js', () => ({
  default: { sendNotification: vi.fn() }, NOTIFICATION_TYPES: {}, NOTIFICATION_PRIORITIES: {}
}));
vi.mock('fs', () => ({
  default: { existsSync: () => false, mkdirSync: vi.fn(), writeFileSync: vi.fn(), renameSync: vi.fn() }
}));

import { getMonitoringStatus, startHostMonitoring, stopHostMonitoring } from '../../src/server/utils/hostMonitor.js';
import { executeShellCommand } from '../../src/server/utils/shell.js';

afterEach(() => {
  stopHostMonitoring();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it.each([[undefined, 300000], [1, 300000], [900000, 900000], [Number.MAX_SAFE_INTEGER, 86400000]])(
  'reports the effective availability interval for %s in milliseconds', async (requested, effective) => {
    vi.useFakeTimers();
    expect(startHostMonitoring(requested)).toBe(true);
    expect(startHostMonitoring(120000)).toBe(false);
    expect(getMonitoringStatus()).toMatchObject({ active: true, interval: effective });
    await vi.advanceTimersByTimeAsync(effective - 1);
    expect(executeShellCommand).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(executeShellCommand).toHaveBeenCalledTimes(2);
    expect(getMonitoringStatus().lastUnavailableHosts).toEqual([]);
    expect(stopHostMonitoring()).toBe(true);
    expect(getMonitoringStatus()).toMatchObject({ active: false, interval: 0 });
  }
);
