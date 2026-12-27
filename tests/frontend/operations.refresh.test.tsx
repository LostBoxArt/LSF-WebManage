// @vitest-environment jsdom

import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OperationsConsole from '../../src/components/operations/OperationsConsole';
import { useOperationsConsoleData } from '../../src/hooks/useOperationsConsoleData';
import { coreFeatures } from '../../src/lib/features';

const { executeCommand } = vi.hoisted(() => ({ executeCommand: vi.fn() }));
vi.mock('../../src/lib/api', () => ({ executeCommand }));
vi.mock('../../src/hooks/useCommandExecution', () => ({
  useCommandExecution: () => ({ execute: vi.fn(), clearOutput: vi.fn() })
}));
vi.mock('../../src/components/Header/Header', () => ({ Header: () => null }));
vi.mock('../../src/components/CommandMenu/CommandMenu', () => ({ CommandMenu: () => null }));
vi.mock('../../src/components/Reports', () => ({ default: () => null }));

const useConsole = () => useOperationsConsoleData(false);
const host = { hostname: 'node001', status: 'ok', runningJobs: 0, maxJobs: 16, utilization: 0 };
const queue = { queue_name: 'batch', run: 2, pend: 0, max: 16, utilization: 12 };
let feeds: Record<string, unknown>;
const failed = new Set<string>();

beforeEach(() => {
  window.sessionStorage.clear();
  failed.clear();
  executeCommand.mockReset().mockResolvedValue('');
  feeds = {
    '/api/check-hosts': [],
    '/api/closed-hosts': { hosts: [] },
    '/api/host-monitoring': { sessions: [] },
    '/api/check-queues': [queue],
    '/api/logs/history': [],
    '/api/reports/info': { success: true },
    '/api/infrastructure/summary': { enabled: false, available: false },
    '/api/host-jobs/node001': { jobs: [] },
    '/api/inventory-context/node001': { enabled: false }
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (failed.has(url)) return { ok: false, status: 503, json: async () => ({ error: 'offline' }) };
    return { ok: true, json: async () => feeds[url] };
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('operations refresh', () => {
  it('fetches each enabled source once on mount, including valid empty results', async () => {
    const { result } = renderHook(useConsole);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => url);
    expect(urls.filter(url => url === '/api/check-hosts')).toHaveLength(1);
    expect(urls).not.toContain('/api/infrastructure/summary');
    expect(result.current.error).toBeNull();
    expect(result.current.lastUpdated).toBeTruthy();
  });

  it('keeps independent results without calling an incomplete refresh current', async () => {
    failed.add('/api/check-hosts');
    const { result } = renderHook(useConsole);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.queues).toEqual([queue]);
    expect(result.current.lastUpdated).toBeNull();
    expect(result.current.error).toMatch(/hosts unavailable/i);
  });

  it('retains the last good data on failure and clears it on a valid empty response', async () => {
    feeds['/api/check-hosts'] = [host];
    const { result } = renderHook(useConsole);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const lastGood = result.current.lastUpdated;
    failed.add('/api/check-hosts');
    feeds['/api/check-queues'] = [];
    await act(async () => result.current.refreshData({ silent: true }));
    expect(result.current.hosts).toEqual([host]);
    expect(result.current.queues).toEqual([]);
    expect(result.current.lastUpdated).toBe(lastGood);
    expect(result.current.error).toMatch(/hosts stale/i);

    failed.clear();
    feeds['/api/check-hosts'] = [];
    await act(async () => result.current.refreshData());
    expect(result.current.error).toBeNull();
    expect(result.current.hosts).toEqual([]);
  });

  it('does not let an old closure override newer scheduler data', async () => {
    feeds['/api/check-hosts'] = [host];
    feeds['/api/closed-hosts'] = { hosts: [{ hostname: host.hostname, status: 'closed_Adm' }] };
    const { result } = renderHook(useConsole);
    await waitFor(() => expect(result.current.hostRows[0]?.rawStatus).toBe('closed_Adm'));
    failed.add('/api/closed-hosts');
    feeds['/api/check-hosts'] = [{ ...host, status: 'unavail' }];
    await act(async () => result.current.refreshData());
    expect(result.current.error).toMatch(/closed hosts stale/i);
    expect(result.current.hostRows[0].isUnavailable).toBe(true);
  });

  it('distinguishes unavailable monitoring from a valid empty session list', async () => {
    window.sessionStorage.setItem('ops-active-section', 'monitoring');
    failed.add('/api/host-monitoring');
    render(<OperationsConsole username="admin" onLogout={vi.fn()} />);
    await screen.findByRole('alert');
    expect(screen.queryByText('No active sessions')).toBeNull();
    expect(screen.getByText('Monitoring status unavailable')).toBeTruthy();
  });

  it('handles malformed host data as unavailable without discarding queue metrics', async () => {
    feeds['/api/check-hosts'] = null;
    const { result } = renderHook(useConsole);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toMatch(/hosts unavailable/i);
    expect(result.current.queues).toEqual([queue]);
  });

  it('does not report healthy hosts or zero priority issues when the host lookup fails', async () => {
    failed.add('/api/check-hosts');
    render(<OperationsConsole username="admin" onLogout={vi.fn()} />);
    await screen.findByText('Priority Issues');
    expect(screen.queryByText('No priority issues')).toBeNull();
    expect(screen.queryByRole('button', { name: /Unavailable 0/ })).toBeNull();
    expect(screen.getByText('batch')).toBeTruthy();
  });

  it('does not automatically repeat a failed GPFS check', async () => {
    executeCommand.mockRejectedValueOnce(new Error('Storage query failed'));
    render(<OperationsConsole features={{ ...coreFeatures, gpfs: true }} username="admin" onLogout={vi.fn()} />);
    await screen.findByText('Priority Issues');
    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('No priority issues')).toBeNull();
  });
});
