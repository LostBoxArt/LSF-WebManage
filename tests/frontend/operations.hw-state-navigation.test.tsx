// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildHostRows } from '../../src/lib/operations';
import type { HostStatusRecord } from '../../src/types/operations';
import { coreFeatures } from '../../src/lib/features';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

// vi.hoisted so the mock factories below (which are hoisted above module scope)
// can safely reference these.
const { HOSTS } = vi.hoisted(() => ({
  HOSTS: [
    { hostname: 'node001', status: 'ok', jobLU: '', maxJobs: 52, runningJobs: 10, utilization: 19, additionalInfo: '' },
    { hostname: 'node002', status: 'ok', jobLU: '', maxJobs: 52, runningJobs: 0, utilization: 0, additionalInfo: '' },
    { hostname: 'node003', status: 'closed_Full', jobLU: '', maxJobs: 8, runningJobs: 8, utilization: 100, additionalInfo: '' }
  ] as HostStatusRecord[]
}));

vi.mock('../../src/hooks/useOperationsConsoleData', () => {
  // Built once inside the factory: returning a fresh object (or fresh vi.fn
  // callbacks) on every call changes dependency identities each render and
  // drives the console's effects into an infinite update loop.
  const state = {
    hosts: HOSTS,
    closedHosts: [],
    monitoring: {
      active: false,
      interval: 300000,
      lastUnavailableCount: 0,
      lastUnavailableHosts: [],
      availabilityMonitor: {
        active: false, interval: 300000, lastUnavailableCount: 0, lastUnavailableHosts: []
      },
      monitoringManager: {
        active: 0,
        running: false,
        checkInterval: 300000,
        stats: { active: 0, completed: 0, failed: 0, timeout: 0, total: 0, recent: [] }
      },
      sessions: []
    },
    queues: [],
    history: [],
    reportsInfo: null,
    hostRows: buildHostRows(HOSTS, [], [], []),
    gpfsHealth: null,
    gpfsError: null,
    gpfsLoading: false,
    isLoading: false,
    isRefreshing: false,
    error: null,
    lastUpdated: '2026-01-15T10:00:00.000Z',
    refreshData: vi.fn(async () => undefined),
    refreshGpfs: vi.fn(async () => null)
  };

  return { useOperationsConsoleData: () => state };
});

vi.mock('../../src/hooks/useHwStateData', () => {
  // Defined inside the factory: vi.mock is hoisted above module scope.
  const hwHost = (hostname: string, health: 'ok' | 'critical' | 'warning') => ({
    hostname,
    vendor: 'Dell',
    health,
    healthDetail: null,
    powerState: 'on' as const,
    access: 'online' as const,
    model: 'PowerEdge C6520',
    serial: `SN-${hostname}`,
    manufacturer: 'Dell EMC',
    rack: 'R01',
    rackPlace: 'U-41',
    room: 'Data Center A',
    bmcAddress: '10.0.0.1',
    bmcUrl: 'https://10.0.0.1',
    lastSeen: null,
    lsfStatus: 'ok',
    lsfRunningJobs: 0,
    lsfMaxJobs: 8
  });

  const hosts = [hwHost('node001', 'ok'), hwHost('node002', 'critical'), hwHost('node003', 'warning')];
  const state = {
    data: {
      enabled: true,
      available: true,
      generatedAt: '2026-01-15T10:00:00.000Z',
      hostSource: 'manage',
      vendors: {},
      summary: {
        total: 3, ok: 1, warning: 1, critical: 1, offline: 0, unknown: 0, unmanaged: 0, attention: 2
      },
      hosts,
      error: null
    },
    hosts,
    summary: {
      total: 3, ok: 1, warning: 1, critical: 1, offline: 0, unknown: 0, unmanaged: 0, attention: 2
    },
    isLoading: false,
    isRefreshing: false,
    error: null,
    lastUpdated: null,
    refresh: vi.fn(async () => undefined),
    collectNow: vi.fn(async () => undefined)
  };
  return { useHwStateData: () => state, default: () => state };
});

vi.mock('../../src/hooks/useCommandExecution', () => ({
  useCommandExecution: () => ({
    execute: vi.fn(async () => ''),
    output: '',
    isLoading: false,
    error: null,
    clearOutput: vi.fn()
  })
}));

vi.mock('../../src/components/Header/Header', () => ({ Header: () => <div>header</div> }));
vi.mock('../../src/components/CommandMenu/CommandMenu', () => ({ CommandMenu: () => null }));
vi.mock('../../src/components/Reports', () => ({ default: () => <div>reports</div> }));

const hostsTable = () => {
  const heading = screen.getByText('Host Workspace');
  return heading.closest('section')!.querySelector('table')!;
};

beforeEach(() => {
  window.sessionStorage.clear();
  window.sessionStorage.setItem('ops-active-section', 'hwState');

  // The host detail pane fetches inventory context and host jobs; without a stub
  // those requests hang the render loop.
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('/api/host-jobs/')) {
        return { ok: true, json: async () => ({ hostname: 'node002', jobs: [], count: 0 }) } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          enabled: false, available: false, found: false, context: null, error: null, linkUrl: null
        })
      } as Response;
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HW State -> Hosts navigation', () => {
  it.each(['hwState', 'gpfs'])('ignores a saved %s tab when disabled', (section) => {
    window.sessionStorage.setItem('ops-active-section', section);
    render(<OperationsConsole username="tester" onLogout={vi.fn()} />);
    expect(screen.getByText('Priority Issues')).toBeTruthy();
    expect(screen.queryByText('GPFS')).toBeNull();
    expect(screen.queryByText('HW State')).toBeNull();
    expect(screen.queryByText('Infrastructure Signals')).toBeNull();
  });

  it('switches to the Hosts section when a host is clicked', async () => {
    render(<OperationsConsole features={{ ...coreFeatures, hardware: true, hardwareRefresh: true }} username="tester" onLogout={vi.fn()} />);

    // Starts on HW State.
    expect(screen.getByRole('button', { name: 'node002' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'node002' }));

    await waitFor(() => expect(screen.getByText('Host Workspace')).toBeTruthy());
    expect(screen.queryByText('Asset context')).toBeNull();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/inventory-context/'), expect.anything());
  });

  it('narrows the Hosts table to the clicked host and checks it', async () => {
    render(<OperationsConsole features={{ ...coreFeatures, hardware: true, hardwareRefresh: true }} username="tester" onLogout={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'node002' }));

    await waitFor(() => {
      const rows = within(hostsTable()).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].textContent).toContain('node002');
    });

    const checkbox = screen.getByLabelText('Select node002') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    // Bulk actions become available because the host is selected.
    expect(screen.getByText('1 host selected')).toBeTruthy();
  });

  it('opens the host detail pane for the clicked host', async () => {
    render(<OperationsConsole features={{ ...coreFeatures, hardware: true, hardwareRefresh: true }} username="tester" onLogout={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'node003' }));

    await waitFor(() => {
      const row = within(hostsTable()).getAllByRole('row')[1];
      expect(row.className).toContain('is-selected');
      expect(row.textContent).toContain('node003');
    });
  });

  it('clears any active preset filter so the host cannot be hidden', async () => {
    render(<OperationsConsole features={{ ...coreFeatures, hardware: true, hardwareRefresh: true }} username="tester" onLogout={vi.fn()} />);

    // node003 is closed_Full; navigating to it must not leave a conflicting preset.
    fireEvent.click(screen.getByRole('button', { name: 'node003' }));

    await waitFor(() => expect(screen.getByText('Host Workspace')).toBeTruthy());
    expect(screen.queryByText('Asset context')).toBeNull();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/inventory-context/'), expect.anything());

    const allPreset = screen.getByRole('button', { name: 'All hosts' });
    expect(allPreset.className).toContain('is-active');
  });
});
