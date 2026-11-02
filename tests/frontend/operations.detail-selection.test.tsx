// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHostRows } from '../../src/lib/operations';
import type { HostStatusRecord } from '../../src/types/operations';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

const mockRefreshData = vi.fn(async () => undefined);
const mockRefreshGpfs = vi.fn(async () => null);

const hosts: HostStatusRecord[] = [
  {
    hostname: 'node001',
    status: 'ok',
    jobLU: '',
    maxJobs: 52,
    runningJobs: 0,
    utilization: 0,
    additionalInfo: ''
  },
  {
    hostname: 'node002',
    status: 'unavail',
    jobLU: '',
    maxJobs: 52,
    runningJobs: 0,
    utilization: 0,
    additionalInfo: ''
  }
];

const hostRows = buildHostRows(hosts, [], [], []);

const monitoring = {
  active: false,
  interval: 300000,
  lastUnavailableCount: 1,
  lastUnavailableHosts: ['node002'],
  availabilityMonitor: {
    active: false,
    interval: 0,
    lastUnavailableCount: 1,
    lastUnavailableHosts: ['node002']
  },
  monitoringManager: {
    active: 0,
    running: false,
    checkInterval: 300000,
    stats: {
      active: 0,
      completed: 0,
      failed: 0,
      timeout: 0,
      total: 0,
      recent: []
    }
  },
  sessions: []
};

const reportsInfo = {
  monitoring: { active: false, interval: '15 minutes', nextCapture: 'soon' },
  storage: { currentFile: { exists: true, modified: '2026-03-26T13:00:00.000Z' }, directory: { fileCount: 1, totalSize: 1024, path: '/tmp' } },
  reports: { total_reports: 1, weekly_count: 1, monthly_count: 0 },
  labCache: { exists: true, lastUpdated: '2026-03-26T13:00:00.000Z', needsUpdate: false, nextUpdateWindow: 'later' },
  timestamp: '2026-03-26T13:00:00.000Z'
};

vi.mock('../../src/hooks/useOperationsConsoleData', () => ({
  useOperationsConsoleData: () => {
    return {
      hosts,
      closedHosts: [],
      monitoring,
      queues: [],
      history: [],
      reportsInfo,
      hostRows,
      gpfsHealth: null,
      gpfsError: null,
      gpfsLoading: false,
      isLoading: false,
      isRefreshing: false,
      error: null,
      lastUpdated: '2026-03-26T13:00:00.000Z',
      refreshData: mockRefreshData,
      refreshGpfs: mockRefreshGpfs
    };
  }
}));

vi.mock('../../src/hooks/useCommandExecution', () => ({
  useCommandExecution: () => ({
    execute: vi.fn(async () => ''),
    output: '',
    isLoading: false,
    error: null,
    clearOutput: vi.fn()
  })
}));

vi.mock('../../src/components/Header/Header', () => ({
  Header: () => <div>header</div>
}));

vi.mock('../../src/components/CommandMenu/CommandMenu', () => ({
  CommandMenu: () => null
}));

vi.mock('../../src/components/Reports', () => ({
  default: () => <div>reports</div>
}));

describe('operations detail selection', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem('ops-active-section', 'hosts');
    mockRefreshData.mockClear();
    mockRefreshGpfs.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/api/host-jobs/node002')) {
          return {
            ok: true,
            json: async () => ({ hostname: 'node002', jobs: [], count: 0 })
          };
        }

        return {
          ok: true,
          json: async () => ({ hostname: 'node001', jobs: [], count: 0 })
        };
      })
    );
  });

  it('keeps host detail aligned with the current filtered result', async () => {
    render(<OperationsConsole username="admin" onLogout={() => undefined} />);

    expect(screen.getAllByText('node001').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Unavailable' }));

    const hostDetailPanel = screen.getByText('Host Detail').closest('.ops-panel');
    expect(hostDetailPanel).toBeTruthy();

    await waitFor(() => {
      expect(within(hostDetailPanel as HTMLElement).getByText('node002')).toBeTruthy();
    });
    expect(within(hostDetailPanel as HTMLElement).getByText('Investigate host availability')).toBeTruthy();
    expect(within(hostDetailPanel as HTMLElement).queryByText('Idle and open')).toBeNull();
  });
});
