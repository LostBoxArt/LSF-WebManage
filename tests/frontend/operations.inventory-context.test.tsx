// @vitest-environment jsdom

import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHostRows } from '../../src/lib/operations';
import type { HostStatusRecord } from '../../src/types/operations';
import { coreFeatures } from '../../src/lib/features';
import OperationsConsole from '../../src/components/operations/OperationsConsole';

const mockRefreshData = vi.fn(async () => undefined);
const mockRefreshGpfs = vi.fn(async () => null);

vi.mock('../../src/hooks/useOperationsConsoleData', () => ({
  useOperationsConsoleData: () => {
    const hosts: HostStatusRecord[] = [
      {
        hostname: 'node001',
        status: 'closed_Adm',
        jobLU: '',
        maxJobs: 52,
        runningJobs: 0,
        utilization: 0,
        additionalInfo: ''
      }
    ];

    return {
      hosts,
      closedHosts: [
        {
          hostname: 'node001',
          status: 'closed_Adm',
          running_jobs: 0,
          reason: 'Maintenance',
          is_monitored: false,
          monitoring_status: null,
          monitoring_session: null
        }
      ],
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
      reportsInfo: null,
      hostRows: buildHostRows(hosts, [
        {
          hostname: 'node001',
          status: 'closed_Adm',
          running_jobs: 0,
          reason: 'Maintenance',
          is_monitored: false,
          monitoring_status: null,
          monitoring_session: null
        }
      ], [], []),
      gpfsHealth: null,
      gpfsError: null,
      gpfsLoading: false,
      isLoading: false,
      isRefreshing: false,
      error: null,
      lastUpdated: '2026-04-09T10:00:00.000Z',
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

describe('operations inventory context', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem('ops-active-section', 'hosts');
    mockRefreshData.mockClear();
    mockRefreshGpfs.mockClear();
  });

  it('shows inventory asset context and inventory deep link for the selected host', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/host-jobs/')) {
          return {
            ok: true,
            json: async () => ({ hostname: 'node001', jobs: [], count: 0 })
          };
        }

        if (url.includes('/api/inventory-context/')) {
          return {
            ok: true,
            json: async () => ({
              enabled: true,
              available: true,
              found: true,
              linkUrl: 'https://inventory.example.org/?hostname=node001&focus_host=node001&lifecycle=all',
              error: null,
              context: {
                queryHostname: 'node001',
                hostname: 'node001.example.org',
                shortHostname: 'node001',
                hostClass: 'Physical',
                status: 'OK',
                statusSource: 'ping',
                lastSeen: '2026-04-09T08:00:00Z',
                archived: false,
                archiveReason: null,
                archiveNotes: null,
                archivedAt: null,
                removalDate: null,
                removedBy: null,
                archiveSource: null,
                manufacturer: 'Dell',
                modelName: 'PowerEdge C6520',
                serialNumber: 'SN0000000',
                rack: 'R01',
                rackPlace: 'U-41',
                dcimChassis: 'CHASSIS 001',
                roomName: 'Data Center A',
                cageName: 'Rack A',
                installDate: '2024-01-01',
                updatedAt: '2026-04-09T08:05:00Z'
              }
            })
          };
        }

        throw new Error(`Unhandled fetch: ${url}`);
      })
    );

    render(<OperationsConsole features={{ ...coreFeatures, inventory: true }} username="admin" onLogout={() => undefined} />);

    await waitFor(() => {
      expect(screen.getByText('Asset context')).toBeTruthy();
      expect(screen.getByRole('link', { name: /Open in Inventory/i })).toBeTruthy();
      expect(screen.getByRole('link', { name: /Open BMC/i }).getAttribute('href')).toBe(
        'https://node001-ilo.example.org'
      );
      expect(screen.getByText('R01 · U-41')).toBeTruthy();
      expect(screen.getByText('Dell · PowerEdge C6520')).toBeTruthy();
      expect(screen.getByText('SN0000000')).toBeTruthy();
    });
  });
});
