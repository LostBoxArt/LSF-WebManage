// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InfrastructureSummaryResponse } from '../../src/types/operations';
import { coreFeatures } from '../../src/lib/features';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

const infrastructureSummary: InfrastructureSummaryResponse = {
  enabled: true,
  available: true,
  partial: false,
  asOf: '2026-04-12T09:49:00.000Z',
  summary: {
    capacity: {
      totalNodes: 50,
      totalUsers: 120,
      activeUsers: 12,
      totalRamTb: 12.8,
      okProtocolNodes: 2
    },
    jobs: {
      running: 340,
      pending: 25,
      suspended: 3
    },
    utilization: {
      cpuPct: 61.5,
      gpuPct: 48.2,
      gpuMemPct: 55,
      gpuRequestedPct: 22
    },
    queues: {
      sharedUsedSlots: 6,
      serviceUsedSlots: 2
    },
    storage: {
      gpfsWaiters: 0,
      gpfsQuorumNodes: 2,
      gpfsManagerNodes: 1,
      isilonNodes: 3,
      isilonDownNodes: 0
    },
    facility: {
      powerKw: 24
    },
    availability: {
      open: 40,
      closedAdm: 0,
      closedBusy: 3,
      closedFull: 2,
      closedLim: 0,
      unavailable: 1,
      unreachable: 0
    },
    trends: {
      gpfsClientLogEvents15m: 3
    }
  },
  errors: [],
  source: {
    provider: 'grafana',
    orgId: 1
  }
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
      storage: { currentFile: { exists: true, modified: '2026-04-12T09:49:00.000Z' }, directory: { fileCount: 1, totalSize: 10, path: '/tmp' } },
      reports: { total_reports: 1, weekly_count: 1, monthly_count: 0 },
      labCache: { exists: true, lastUpdated: '2026-04-12T09:49:00.000Z', needsUpdate: false, nextUpdateWindow: 'later' },
      timestamp: '2026-04-12T09:49:00.000Z',
      success: true
    },
    infrastructureSummary,
    hostRows: [],
    gpfsHealth: null,
    gpfsError: null,
    gpfsLoading: false,
    isLoading: false,
    isRefreshing: false,
    error: null,
    lastUpdated: '2026-04-12T09:49:00.000Z',
    refreshData: vi.fn(async () => undefined),
    refreshGpfs: vi.fn(async () => null)
  })
}));

vi.mock('../../src/hooks/useCommandExecution', () => ({
  useCommandExecution: () => ({
    execute: vi.fn(),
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

describe('operations infrastructure overview', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('renders compact infrastructure signals and opens the detail dialog', () => {
    window.sessionStorage.setItem('ops-active-section', 'overview');

    render(<OperationsConsole features={{ ...coreFeatures, grafana: true, gpfs: true }} username="admin" onLogout={() => undefined} />);

    expect(screen.getByText('Infrastructure Signals')).toBeTruthy();
    expect(screen.getByText('340')).toBeTruthy();
    expect(screen.getByText(/running jobs/i)).toBeTruthy();
    expect(screen.getByText('62%')).toBeTruthy();
    expect(screen.getByText(/CPU used/i)).toBeTruthy();
    expect(screen.getByText(/requested 22%/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));

    expect(screen.getAllByText('Infrastructure Signals').length).toBeGreaterThan(1);
    expect(screen.getByText('GPFS client log events (15m)')).toBeTruthy();
    expect(screen.getAllByText(/Total nodes/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText('50').length).toBeGreaterThan(0);
  });
});
