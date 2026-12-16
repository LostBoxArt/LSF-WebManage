// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHostRows } from '../../src/lib/operations';
import type { ClosedHostRecord, HostStatusRecord } from '../../src/types/operations';
import { coreFeatures } from '../../src/lib/features';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

const executeMock = vi.fn(async () => '');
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
    status: 'closed_Adm',
    jobLU: '',
    maxJobs: 52,
    runningJobs: 0,
    utilization: 0,
    additionalInfo: ''
  },
  {
    hostname: 'node003',
    status: 'closed_Adm',
    jobLU: '',
    maxJobs: 52,
    runningJobs: 1,
    utilization: 2,
    additionalInfo: ''
  }
];
const closedHosts: ClosedHostRecord[] = [
  {
    hostname: 'node002',
    status: 'closed_Adm',
    running_jobs: 0,
    reason: 'GPU maintenance',
    is_monitored: false,
    monitoring_status: null,
    monitoring_session: null
  },
  {
    hostname: 'node003',
    status: 'closed_Adm',
    running_jobs: 1,
    reason: 'GPU maintenance',
    is_monitored: true,
    monitoring_status: 'active',
    monitoring_session: {
      id: 'monitor-node003',
      host: 'node003',
      user: 'admin',
      reason: 'GPU maintenance',
      shouldReboot: false,
      shouldOpen: true,
      startTime: '2026-03-26T13:00:00.000Z',
      lastCheckTime: '2026-03-26T13:00:00.000Z',
      status: 'active',
      jobCount: 1,
      errorCount: 0,
      towerJobId: null,
      towerElapsed: null,
      reopenAt: null
    }
  }
];
const hostRows = buildHostRows(hosts, closedHosts, [], []);

vi.mock('../../src/hooks/useOperationsConsoleData', () => ({
  useOperationsConsoleData: () => {
    return {
      hosts,
      closedHosts,
      monitoring: {
        active: false,
        interval: 300000,
        lastUnavailableCount: 0,
        lastUnavailableHosts: [],
        availabilityMonitor: {
          active: false,
          interval: 300000,
          lastUnavailableCount: 0,
          lastUnavailableHosts: []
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
      },
      queues: [],
      history: [],
      reportsInfo: {
        monitoring: { active: false, interval: '15 minutes', nextCapture: 'soon' },
        storage: { currentFile: { exists: true, modified: '2026-03-26T13:00:00.000Z' }, directory: { fileCount: 1 } },
        reports: { total_reports: 1, weekly_count: 1, monthly_count: 0 },
        labCache: { exists: true, lastUpdated: '2026-03-26T13:00:00.000Z', needsUpdate: false, nextUpdateWindow: 'later' },
        timestamp: '2026-03-26T13:00:00.000Z'
      },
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
    execute: executeMock,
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

describe('operations quick actions', () => {
  beforeEach(() => {
    executeMock.mockReset();
    executeMock.mockResolvedValue('');
    window.sessionStorage.clear();
    window.sessionStorage.setItem('ops-active-section', 'hosts');
    mockRefreshData.mockClear();
    mockRefreshGpfs.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ hostname: 'node001', jobs: [], count: 0 })
      }))
    );
  });

  it('starts with no default destructive host action selected', () => {
    render(<OperationsConsole features={{ ...coreFeatures, tower: true }} username="admin" onLogout={() => undefined} />);

    expect(screen.getByText('Host Actions')).toBeTruthy();
    expect(screen.queryByLabelText('Reason')).toBeNull();

    const reviewButton = screen.getByRole('button', { name: 'Choose an action' }) as HTMLButtonElement;
    expect(reviewButton.disabled).toBe(true);
  });

  it('does not reuse a stale staged reason for quick monitor actions', () => {
    render(<OperationsConsole features={{ ...coreFeatures, tower: true }} username="admin" onLogout={() => undefined} />);

    expect(screen.getByText('Host Workspace')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All hosts' }));

    const hostActionsPanel = screen.getByText('Host Actions').closest('section');
    expect(hostActionsPanel).toBeTruthy();

    fireEvent.click(within(hostActionsPanel as HTMLElement).getByRole('button', { name: 'Monitor until empty' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'stale staged reason' } });
    fireEvent.change(screen.getByLabelText('Manual host list'), { target: { value: 'node001' } });

    fireEvent.click(screen.getAllByRole('button', { name: 'Monitor' })[0]);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Add a reason in Host Actions before reviewing this action.')).toBeTruthy();
    expect((screen.getByLabelText('Reason') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText('Manual host list') as HTMLTextAreaElement).value).toBe('node001');
  });

  it('shows fast close action for selected rows instead of forcing filtered bulk defaults', () => {
    render(<OperationsConsole features={{ ...coreFeatures, tower: true }} username="admin" onLogout={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'All hosts' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select node001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close selected' }));

    expect(screen.getByText('Add a reason in Host Actions before reviewing this action.')).toBeTruthy();
    expect(screen.getByLabelText('Reason')).toBeTruthy();
    expect(screen.getByText('1 host ready for action')).toBeTruthy();
  });

  it('allows row-level monitor actions to choose reboot and reopen behavior', async () => {
    render(<OperationsConsole features={{ ...coreFeatures, tower: true }} username="admin" onLogout={() => undefined} />);

    const hostRow = screen.getByText('node002').closest('tr');
    expect(hostRow).toBeTruthy();
    fireEvent.click(within(hostRow as HTMLElement).getByRole('button', { name: 'Monitor' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByLabelText('Request reboot after jobs drain')).toBeTruthy();
    expect(within(dialog).queryByLabelText('Reopen host after reboot completes')).toBeNull();

    fireEvent.click(within(dialog).getByLabelText('Request reboot after jobs drain'));
    const reopenCheckbox = within(dialog).getByLabelText('Reopen host after reboot completes') as HTMLInputElement;
    expect(reopenCheckbox.checked).toBe(true);
    fireEvent.click(reopenCheckbox);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm action' }));

    await waitFor(() => {
      expect(executeMock).toHaveBeenCalledWith({
        actionType: 'MONITOR_HOST_STRUCTURED',
        payload: {
          hosts: ['node002'],
          username: 'admin',
          reason: 'GPU maintenance',
          reboot: true,
          openAfterReboot: false
        }
      });
    });
  });

  it('cancels an active monitor from its host row', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url === '/api/stop-host-monitoring'
        ? { message: 'Monitoring cancelled for host node003' }
        : { hostname: 'node003', jobs: [], count: 0 }
    }));
    vi.stubGlobal('fetch', fetchMock);
    render(<OperationsConsole features={{ ...coreFeatures, tower: true }} username="admin" onLogout={() => undefined} />);

    const hostRow = screen.getByText('node003').closest('tr');
    expect(hostRow).toBeTruthy();
    fireEvent.click(within(hostRow as HTMLElement).getByRole('button', { name: 'Cancel monitor' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/stop-host-monitoring', expect.objectContaining({ method: 'POST' }));
      expect(mockRefreshData).toHaveBeenCalledOnce();
    });
  });
});
