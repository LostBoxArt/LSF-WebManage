// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GpfsHealthSummary, MonitoringSessionRecord } from '../../src/types/operations';
import { coreFeatures } from '../../src/lib/features';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

const executeMock = vi.fn(async () => '');
const mockRefreshData = vi.fn(async () => undefined);
const mockRefreshGpfs = vi.fn(async () => null);

const viewState = vi.hoisted(() => ({
  gpfsLoading: false,
  sessions: [] as MonitoringSessionRecord[]
}));

const gpfsHealth: GpfsHealthSummary = {
  totalNodes: 1,
  degradedNodes: 1,
  degradedComponents: 1,
  topReasons: [{ reason: 'cluster_connections_down(192.0.2.20)', count: 1 }],
  nodes: [
    {
      nodeName: 'node001',
      nodeStatus: 'DEGRADED',
      components: [{ component: 'GPFS', status: 'DEGRADED', reason: 'cluster_connections_down(192.0.2.20)' }]
    }
  ],
  rawOutput: '',
  generatedAt: '2026-03-26T13:00:00.000Z'
};

vi.mock('../../src/hooks/useOperationsConsoleData', () => ({
  useOperationsConsoleData: () => ({
    hosts: [],
    closedHosts: [],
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
        active: viewState.sessions.length,
        running: false,
        checkInterval: 300000,
        stats: {
          active: viewState.sessions.length,
          completed: 0,
          failed: 0,
          timeout: 0,
          total: viewState.sessions.length,
          recent: []
        }
      },
      sessions: viewState.sessions
    },
    queues: [],
    history: [],
    reportsInfo: {
      monitoring: { active: false, interval: '15 minutes', nextCapture: 'soon' },
      storage: { currentFile: { exists: true, modified: '2026-03-26T13:00:00.000Z' }, directory: { fileCount: 1, totalSize: 10, path: '/tmp' } },
      reports: { total_reports: 1, weekly_count: 1, monthly_count: 0 },
      labCache: { exists: true, lastUpdated: '2026-03-26T13:00:00.000Z', needsUpdate: false, nextUpdateWindow: 'later' },
      timestamp: '2026-03-26T13:00:00.000Z',
      success: true
    },
    hostRows: [],
    gpfsHealth,
    gpfsError: null,
    gpfsLoading: viewState.gpfsLoading,
    isLoading: false,
    isRefreshing: false,
    error: null,
    lastUpdated: '2026-03-26T13:00:00.000Z',
    refreshData: mockRefreshData,
    refreshGpfs: mockRefreshGpfs
  })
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

describe('operations feedback states', () => {
  beforeEach(() => {
    executeMock.mockReset();
    executeMock.mockResolvedValue('');
    mockRefreshData.mockClear();
    mockRefreshGpfs.mockClear();
    viewState.gpfsLoading = false;
    viewState.sessions = [];
    window.sessionStorage.clear();
  });

  it('disables GPFS review until required inputs are complete', () => {
    window.sessionStorage.setItem('ops-active-section', 'gpfs');

    render(<OperationsConsole features={{ ...coreFeatures, gpfs: true }} username="admin" onLogout={() => undefined} />);

    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'resolve_event' } });

    const reviewButton = screen.getByRole('button', { name: 'Complete required fields' }) as HTMLButtonElement;
    expect(reviewButton.disabled).toBe(true);
    expect(screen.getByText('Select a GPFS event before continuing.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Event'), { target: { value: 'cluster_connections_down' } });

    const readyButton = screen.getByRole('button', { name: 'Review action' }) as HTMLButtonElement;
    expect(readyButton.disabled).toBe(false);
  });

  it('shows pending state while stopping a monitoring session', async () => {
    window.sessionStorage.setItem('ops-active-section', 'monitoring');
    viewState.sessions = [
      {
        id: 'monitor-1',
        host: 'node001',
        user: 'admin',
        reason: 'maintenance',
        shouldReboot: false,
        shouldOpen: false,
        startTime: '2026-03-26T13:00:00.000Z',
        lastCheckTime: '2026-03-26T13:10:00.000Z',
        status: 'active',
        jobCount: 1,
        errorCount: 0,
        towerJobId: null,
        towerElapsed: null,
        reopenAt: null
      }
    ];

    let resolveStop: (value: { message: string }) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Promise((resolve) => {
          resolveStop = (payload) =>
            resolve({
              ok: true,
              json: async () => payload
            });
        })
      )
    );

    render(<OperationsConsole features={{ ...coreFeatures, gpfs: true }} username="admin" onLogout={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stopping…' })).toBeTruthy();
    });

    expect((screen.getByRole('button', { name: 'Stopping…' }) as HTMLButtonElement).disabled).toBe(true);

    const { host: hostname, id: sessionId } = viewState.sessions[0];
    expect(fetch).toHaveBeenCalledWith('/api/stop-host-monitoring', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ hostname, sessionId })
    }));

    resolveStop({ message: 'Stopped' });

    await waitFor(() => {
      expect(mockRefreshData).toHaveBeenCalled();
    });
  });
});
