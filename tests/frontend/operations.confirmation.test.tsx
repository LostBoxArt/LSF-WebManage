// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GpfsHealthSummary } from '../../src/types/operations';
import { coreFeatures } from '../../src/lib/features';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

const executeMock = vi.fn(async () => '');
const mockRefreshData = vi.fn(async () => undefined);
const mockRefreshGpfs = vi.fn(async () => null);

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
    hostRows: [],
    gpfsHealth,
    gpfsError: null,
    gpfsLoading: false,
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

describe('operations confirmation modal', () => {
  beforeEach(() => {
    executeMock.mockReset();
    executeMock.mockResolvedValue('');
    mockRefreshData.mockClear();
    mockRefreshGpfs.mockClear();
    window.sessionStorage.clear();
    window.sessionStorage.setItem('ops-active-section', 'gpfs');
    vi.stubGlobal('fetch', vi.fn());
  });

  it('shows submit progress while a GPFS action is running', async () => {
    let resolveCommand: (value: string) => void = () => undefined;
    executeMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveCommand = resolve;
        })
    );

    render(<OperationsConsole features={{ ...coreFeatures, gpfs: true }} username="admin" onLogout={() => undefined} />);

    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'resolve_event' } });
    fireEvent.change(screen.getByLabelText('Event'), { target: { value: 'cluster_connections_down' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review action' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm action' }));

    await waitFor(() => {
      expect(screen.getByText('Resolving GPFS event `cluster_connections_down`…')).toBeTruthy();
    });

    const submitButton = screen.getByRole('button', { name: 'Submitting…' }) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);

    resolveCommand('');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
