import { describe, expect, it } from 'vitest';
import { parseGpfsHealthOutput } from '../../src/lib/operations';

describe('parseGpfsHealthOutput', () => {
  it('counts degraded components and reasons from mmhealth output', () => {
    const output = [
      'Node name:      node001.example.org',
      'Node status:    DEGRADED',
      'Status Change:  9 days ago',
      '',
      'Component      Status        Status Change     Reasons & Notices',
      '---------------------------------------------------------------------------------------',
      'GPFS           DEGRADED      9 days ago        cluster_connections_down(192.0.2.20)',
      'NETWORK        HEALTHY       36 days ago       -',
      'FILESYSTEM     DEGRADED      13 days ago       no_disk_space_inode(gpfs_home)',
      'PERFMON        HEALTHY       36 days ago       -',
      'THRESHOLD      HEALTHY       36 days ago       -'
    ].join('\n');

    const parsed = parseGpfsHealthOutput(output);

    expect(parsed.totalNodes).toBe(1);
    expect(parsed.degradedNodes).toBe(1);
    expect(parsed.degradedComponents).toBe(2);
    expect(parsed.nodes[0]?.components).toEqual([
      {
        component: 'GPFS',
        status: 'DEGRADED',
        reason: 'cluster_connections_down(192.0.2.20)'
      },
      {
        component: 'NETWORK',
        status: 'HEALTHY',
        reason: '-'
      },
      {
        component: 'FILESYSTEM',
        status: 'DEGRADED',
        reason: 'no_disk_space_inode(gpfs_home)'
      },
      {
        component: 'PERFMON',
        status: 'HEALTHY',
        reason: '-'
      },
      {
        component: 'THRESHOLD',
        status: 'HEALTHY',
        reason: '-'
      }
    ]);
    expect(parsed.topReasons).toEqual([
      { reason: 'cluster_connections_down(192.0.2.20)', count: 1 },
      { reason: 'no_disk_space_inode(gpfs_home)', count: 1 }
    ]);
  });
});
