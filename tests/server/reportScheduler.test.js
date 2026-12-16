import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReportScheduler } from '../../src/server/utils/reportScheduler.js';

describe('createReportScheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once on start and stops the interval', async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => {});
    const scheduler = createReportScheduler('Test', refresh);

    scheduler.start({ enabled: true, scheduleEnabled: true, scheduleIntervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).toHaveBeenCalledTimes(2);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('starts an enabled power schedule with a generator', () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const scheduler = createReportScheduler('Power', refresh);
    scheduler.start({ enabled: true, canRefresh: true, scheduleEnabled: true, scheduleIntervalMs: 900000 });
    expect(refresh).toHaveBeenCalledOnce();
    scheduler.stop();
  });

  it('never starts a collector when serving read-only files', () => {
    const refresh = vi.fn();
    const scheduler = createReportScheduler('Test', refresh);
    scheduler.start({ enabled: true, canRefresh: false, scheduleEnabled: true, scheduleIntervalMs: 1000 });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does nothing when disabled', () => {
    const refresh = vi.fn();
    const scheduler = createReportScheduler('Test', refresh);
    scheduler.start({ enabled: false, scheduleEnabled: true, scheduleIntervalMs: 1000 });
    expect(refresh).not.toHaveBeenCalled();
  });
});
