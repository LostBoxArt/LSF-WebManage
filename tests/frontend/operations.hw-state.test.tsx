// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import HwStateSection from '../../src/components/operations/HwStateSection';
import type { HwStatePayload } from '../../src/hooks/useHwStateData';

const buildPayload = (overrides: Partial<HwStatePayload> = {}): HwStatePayload => ({
  enabled: true,
  available: true,
  generatedAt: new Date().toISOString(),
  hostSource: 'manage',
  vendors: {
    hpe: { ok: true, error: null, count: 2 },
    dell: { ok: true, error: null, count: 1 },
    lenovo: { ok: true, error: null, count: 1 }
  },
  summary: {
    total: 4, ok: 1, warning: 1, critical: 1, offline: 0, unknown: 0, unmanaged: 1, attention: 2
  },
  hosts: [
    {
      hostname: 'node001',
      vendor: 'Dell',
      health: 'ok',
      healthDetail: 'OME status 1000',
      powerState: 'on',
      access: 'online',
      model: 'PowerEdge C6520',
      serial: 'SN0000000',
      manufacturer: 'Dell EMC',
      rack: 'R01',
      rackPlace: 'U-41',
      room: 'Data Center A',
      bmcAddress: '192.0.2.10',
      bmcUrl: 'https://192.0.2.10',
      lastSeen: null,
      lsfStatus: 'ok',
      lsfRunningJobs: 12,
      lsfMaxJobs: 48
    },
    {
      hostname: 'node002',
      vendor: 'Dell',
      health: 'critical',
      healthDetail: 'OME status 4000',
      powerState: 'on',
      access: 'online',
      model: 'PowerEdge C6420',
      serial: 'ABC123',
      manufacturer: 'Dell EMC',
      rack: 'R02',
      rackPlace: 'U-10',
      room: 'Data Center A',
      bmcAddress: '10.0.0.5',
      bmcUrl: 'https://10.0.0.5',
      lastSeen: null,
      lsfStatus: 'closed_Full',
      lsfRunningJobs: 48,
      lsfMaxJobs: 48
    },
    {
      hostname: 'node003',
      vendor: 'HPE',
      health: 'warning',
      healthDetail: 'NoProfileApplied',
      powerState: 'on',
      access: 'online',
      model: 'ProLiant XL675d Gen10 Plus',
      serial: 'HPE999',
      manufacturer: 'HP',
      rack: 'R03',
      rackPlace: 'U-20',
      room: 'Data Center A',
      bmcAddress: 'node003-ilo.example.org',
      bmcUrl: 'https://node003-ilo.example.org',
      lastSeen: null,
      lsfStatus: 'ok',
      lsfRunningJobs: 0,
      lsfMaxJobs: 8
    },
    {
      hostname: 'node004',
      vendor: null,
      health: 'unmanaged',
      healthDetail: 'Not reported by any vendor manager',
      powerState: 'unknown',
      access: 'unknown',
      model: 'ThinkSystem SR675 V3',
      serial: null,
      manufacturer: 'Lenovo',
      rack: null,
      rackPlace: null,
      room: null,
      bmcAddress: null,
      bmcUrl: null,
      lastSeen: null,
      lsfStatus: 'ok',
      lsfRunningJobs: 0,
      lsfMaxJobs: 8
    }
  ],
  error: null,
  ...overrides
});

const hookState = {
  data: buildPayload(),
  hosts: buildPayload().hosts,
  summary: buildPayload().summary,
  isLoading: false,
  isRefreshing: false,
  error: null as string | null,
  lastUpdated: null as string | null,
  refresh: vi.fn(async () => undefined),
  collectNow: vi.fn(async () => undefined)
};

vi.mock('../../src/hooks/useHwStateData', () => ({
  useHwStateData: () => hookState,
  default: () => hookState
}));

const applyPayload = (payload: HwStatePayload) => {
  hookState.data = payload;
  hookState.hosts = payload.hosts;
  hookState.summary = payload.summary;
};

const bodyRows = () => {
  const table = screen.getByRole('table');
  return within(table).getAllByRole('row').slice(1);
};

beforeEach(() => {
  applyPayload(buildPayload());
  hookState.isLoading = false;
  hookState.isRefreshing = false;
  hookState.error = null;
  hookState.collectNow.mockClear();
});

describe('HwStateSection', () => {
  it('renders the four summary metric cards', () => {
    render(<HwStateSection active />);

    // Scoped to the metric label so the "Healthy" health badge in the table
    // does not also match.
    const labels = Array.from(document.querySelectorAll('.ops-metric-label')).map((el) => el.textContent);
    expect(labels).toEqual(['Managed Hosts', 'Healthy', 'Needs Attention', 'Not Vendor-Managed']);

    const values = Array.from(document.querySelectorAll('.ops-metric-value')).map((el) => el.textContent);
    expect(values).toEqual(['4', '1', '2', '1']);
  });

  it('renders one row per host with vendor, model and rack', () => {
    render(<HwStateSection active />);

    expect(bodyRows()).toHaveLength(4);

    const criticalRow = screen.getByText('node002').closest('tr')!;
    expect(within(criticalRow).getByText('Critical')).toBeTruthy();
    expect(within(criticalRow).getByText('PowerEdge C6420')).toBeTruthy();
    expect(within(criticalRow).getByText('R02 / U-10')).toBeTruthy();
    expect(within(criticalRow).getByText('closed_Full')).toBeTruthy();
  });

  it('sorts by health severity by default, worst first', () => {
    render(<HwStateSection active />);

    const hostnames = bodyRows().map((row) => row.querySelector('td')!.textContent);
    expect(hostnames).toEqual(['node002', 'node003', 'node004', 'node001']);
  });

  it('links the access cell to the vendor-reported BMC address', () => {
    render(<HwStateSection active />);

    const hpeRow = screen.getByText('node003').closest('tr')!;
    const link = within(hpeRow).getByRole('link');
    expect(link.getAttribute('href')).toBe('https://node003-ilo.example.org');

    // A Dell host must use its real BMC IP, not a guessed "-ilo" hostname.
    const dellRow = screen.getByText('node001').closest('tr')!;
    expect(within(dellRow).getByRole('link').getAttribute('href')).toBe('https://192.0.2.10');
  });

  it('renders a plain badge when no BMC address is known', () => {
    render(<HwStateSection active />);

    const row = screen.getByText('node004').closest('tr')!;
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it('renders the hostname as plain text when no select handler is supplied', () => {
    render(<HwStateSection active />);

    const row = screen.getByText('node001').closest('tr')!;
    expect(within(row).queryByRole('button', { name: /node001/ })).toBeNull();
  });

  it('calls onSelectHost with the hostname when the host is clicked', () => {
    const onSelectHost = vi.fn();
    render(<HwStateSection active onSelectHost={onSelectHost} />);

    fireEvent.click(screen.getByRole('button', { name: 'node002' }));

    expect(onSelectHost).toHaveBeenCalledTimes(1);
    expect(onSelectHost).toHaveBeenCalledWith('node002');
  });

  it('keeps the BMC link separate from the host select action', () => {
    const onSelectHost = vi.fn();
    render(<HwStateSection active onSelectHost={onSelectHost} />);

    const row = screen.getByRole('button', { name: 'node003' }).closest('tr')!;
    fireEvent.click(within(row).getByRole('link'));

    expect(onSelectHost).not.toHaveBeenCalled();
  });

  it('filters to hosts needing attention', () => {
    render(<HwStateSection active />);

    fireEvent.click(screen.getByRole('button', { name: 'Needs attention' }));

    const hostnames = bodyRows().map((row) => row.querySelector('td')!.textContent);
    expect(hostnames).toEqual(['node002', 'node003']);
  });

  it('filters to unmanaged hosts', () => {
    render(<HwStateSection active />);

    fireEvent.click(screen.getByRole('button', { name: 'Unmanaged' }));

    const hostnames = bodyRows().map((row) => row.querySelector('td')!.textContent);
    expect(hostnames).toEqual(['node004']);
  });

  it('searches across hostname, model and serial', () => {
    render(<HwStateSection active />);

    fireEvent.change(screen.getByPlaceholderText(/search host, model, serial or rack/i), {
      target: { value: 'SN0000000' }
    });

    const hostnames = bodyRows().map((row) => row.querySelector('td')!.textContent);
    expect(hostnames).toEqual(['node001']);
  });

  it('shows an empty state when nothing matches', () => {
    render(<HwStateSection active />);

    fireEvent.change(screen.getByPlaceholderText(/search host, model, serial or rack/i), {
      target: { value: 'no-such-host' }
    });

    expect(screen.getByText('No matching hosts')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('triggers a vendor poll when Refresh is pressed', async () => {
    render(<HwStateSection active />);

    fireEvent.click(screen.getByRole('button', { name: /refresh/i }));

    await waitFor(() => expect(hookState.collectNow).toHaveBeenCalledTimes(1));
  });

  it('surfaces a banner when a vendor manager failed', () => {
    applyPayload(buildPayload({
      vendors: {
        hpe: { ok: true, error: null, count: 2 },
        lenovo: { ok: false, error: 'connection timed out', count: 0 }
      }
    }));

    render(<HwStateSection active />);

    expect(screen.getByText(/partial data/i).textContent).toMatch(/lenovo: connection timed out/);
  });

  it('shows a loading state while the first fetch is in flight', () => {
    hookState.isLoading = true;

    render(<HwStateSection active />);

    expect(screen.getByText('Loading hardware state…')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a disabled notice when the feature is off', () => {
    applyPayload(buildPayload({ enabled: false }));

    render(<HwStateSection active />);

    expect(screen.getByText('Hardware state collection is disabled')).toBeTruthy();
  });

  it('renders an error banner when the hook reports an error', () => {
    hookState.error = 'Hardware state lookup failed.';

    render(<HwStateSection active />);

    expect(screen.getByText('Hardware state lookup failed.')).toBeTruthy();
  });
});
