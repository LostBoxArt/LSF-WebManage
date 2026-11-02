import { describe, expect, it } from 'vitest';
import { buildHostRows, filterHostsByPreset } from '../../src/lib/operations';
import type { ClosedHostRecord, HostStatusRecord, MonitoringSessionRecord } from '../../src/types/operations';

describe('operations attention filtering', () => {
  it('limits host attention to LIM closures and unavailable hosts', () => {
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
        hostname: 'node003',
        status: 'closed_Full',
        jobLU: '',
        maxJobs: 52,
        runningJobs: 52,
        utilization: 100,
        additionalInfo: ''
      },
      {
        hostname: 'node004',
        status: 'closed_Busy',
        jobLU: '',
        maxJobs: 52,
        runningJobs: 18,
        utilization: 68,
        additionalInfo: ''
      },
      {
        hostname: 'node005',
        status: 'unavail',
        jobLU: '',
        maxJobs: 52,
        runningJobs: 0,
        utilization: 0,
        additionalInfo: ''
      },
      {
        hostname: 'node002',
        status: 'closed_LIM',
        jobLU: '',
        maxJobs: 52,
        runningJobs: 0,
        utilization: 0,
        additionalInfo: ''
      }
    ];

    const closedHosts: ClosedHostRecord[] = [
      {
        hostname: 'node002',
        status: 'closed_LIM',
        running_jobs: 0,
        reason: 'Scheduler limit reached',
        is_monitored: false,
        monitoring_status: null,
        monitoring_session: null
      }
    ];

    const rows = buildHostRows(hosts, closedHosts, [], []);
    const attentionHosts = filterHostsByPreset(rows, 'attention').map((row) => row.hostname);
    const fullHost = rows.find((row) => row.hostname === 'node003');
    const openHosts = filterHostsByPreset(rows, 'open').map((row) => row.hostname);
    const freeHosts = filterHostsByPreset(rows, 'free').map((row) => row.hostname);
    const busyHosts = filterHostsByPreset(rows, 'busy').map((row) => row.hostname);
    const fullHosts = filterHostsByPreset(rows, 'full').map((row) => row.hostname);
    const unavailableHosts = filterHostsByPreset(rows, 'unavailable').map((row) => row.hostname);

    expect(attentionHosts).toContain('node002');
    expect(attentionHosts).toContain('node005');
    expect(attentionHosts).not.toContain('node003');
    expect(attentionHosts).not.toContain('node004');
    expect(attentionHosts).not.toContain('node001');
    expect(openHosts).toEqual(['node001']);
    expect(freeHosts).toEqual(['node001']);
    expect(busyHosts).toEqual(['node004']);
    expect(fullHosts).toEqual(['node003']);
    expect(unavailableHosts).toEqual(['node005']);
    expect(fullHost?.recommendation).toBe('Working normally');
  });

  it('does not surface plain monitoring sessions in host attention', () => {
    const hosts: HostStatusRecord[] = [
      {
        hostname: 'node001',
        status: 'ok',
        jobLU: '',
        maxJobs: 52,
        runningJobs: 0,
        utilization: 0,
        additionalInfo: ''
      }
    ];

    const sessions: MonitoringSessionRecord[] = [
      {
        id: 'monitor-1',
        host: 'node001',
        user: 'admin',
        reason: 'Verification',
        shouldReboot: false,
        shouldOpen: true,
        startTime: '2026-03-26T13:00:00.000Z',
        lastCheckTime: '2026-03-26T13:00:00.000Z',
        status: 'active',
        jobCount: null,
        errorCount: 0,
        towerJobId: null,
        towerElapsed: null,
        reopenAt: null
      }
    ];

    const rows = buildHostRows(hosts, [], [], sessions);
    const attentionHosts = filterHostsByPreset(rows, 'attention').map((row) => row.hostname);

    expect(attentionHosts).toEqual([]);
  });
});
