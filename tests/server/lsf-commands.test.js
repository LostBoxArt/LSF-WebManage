import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/server/utils/shell.js', () => ({
  executeShellCommand: vi.fn()
}));

vi.mock('../../src/server/utils/logger.js', () => ({
  logDebug: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn()
}));

import { executeShellCommand } from '../../src/server/utils/shell.js';
import {
  adminCloseHost,
  adminOpenHost,
  getAllHostsStatus,
  getAllQueuesStatus,
  getGpuHosts,
  getHostStatus,
  queryBhosts,
  queryBjobs
} from '../../src/server/utils/lsfCommands.js';

describe('lsfCommands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([['hosts', getAllHostsStatus], ['queues', getAllQueuesStatus]])(
    'distinguishes missing %s data from a valid empty list', async (_name, query) => {
      executeShellCommand.mockResolvedValue('{}');
      await expect(query()).rejects.toThrow(/RECORDS/);
      executeShellCommand.mockResolvedValue('{"RECORDS":[]}');
      await expect(query()).resolves.toEqual([]);
    }
  );

  it('builds and parses bhosts JSON queries', async () => {
    executeShellCommand.mockResolvedValue(
      JSON.stringify({
        RECORDS: [{ HOST_NAME: 'node001', RUN: '1' }]
      })
    );

    const result = await queryBhosts({
      hosts: ['node001', 'node002'],
      fields: ['HOST_NAME', 'RUN'],
      resourceReq: 'status==ok',
      useJson: true
    });

    expect(executeShellCommand).toHaveBeenCalledWith(
      `bhosts -R "status==ok" -o "HOST_NAME RUN" -json 'node001' 'node002'`
    );
    expect(result.RECORDS[0].HOST_NAME).toBe('node001');
  });

  it('supports detailed text mode queries', async () => {
    executeShellCommand.mockResolvedValue('HOST: node001 ...');

    const result = await queryBhosts({
      hosts: 'node001',
      detailed: true,
      gpu: true
    });

    expect(executeShellCommand).toHaveBeenCalledWith('bhosts -l -gpu node001');
    expect(result).toContain('HOST: node001');
  });

  it('builds bjobs JSON queries with an execution-host filter', async () => {
    executeShellCommand.mockResolvedValue(
      JSON.stringify({
        RECORDS: [{ JOBID: '101', EXEC_HOST: 'node001*4' }]
      })
    );

    const result = await queryBjobs({
      fields: ['jobid', 'exec_host'],
      user: 'all',
      host: 'node001',
      state: 'run',
      useJson: true
    });

    expect(executeShellCommand).toHaveBeenCalledWith(
      `bjobs -u 'all' -m 'node001' -r -o "jobid exec_host" -json`
    );
    expect(result.RECORDS[0].JOBID).toBe('101');
  });

  it.each([undefined, null, '-', '', '0?', -1, '1.5', [0], '9007199254740992'])(
    'rejects invalid maintenance RUN counts (%j)', async (RUN) => {
      executeShellCommand.mockResolvedValue(JSON.stringify({ RECORDS: [{ HOST_NAME: 'node003', RUN }] }));
      await expect(getHostStatus('node003')).rejects.toThrow('invalid RUN');
    }
  );

  it('requires a single matching LSF host before accepting a zero count', async () => {
    const row = { HOST_NAME: 'node003', RUN: '0', STATUS: 'closed_Adm' };
    executeShellCommand.mockResolvedValue(JSON.stringify({ RECORDS: [row, row] }));
    await expect(getHostStatus('node003')).rejects.toThrow();
    executeShellCommand.mockResolvedValue(JSON.stringify({ RECORDS: [row] }));
    await expect(getHostStatus('node002')).rejects.toThrow();
    await expect(getHostStatus('all')).rejects.toThrow();
    await expect(getHostStatus('node003.example.org')).resolves.toMatchObject({ running: 0 });
  });

  it('maps RUN and MAX fields when getting host status', async () => {
    executeShellCommand.mockResolvedValue(
      JSON.stringify({
        RECORDS: [
          {
            HOST_NAME: 'node003',
            STATUS: 'closed_Adm',
            RUN: '4',
            MAX: '8',
            NJOBS: '9'
          }
        ]
      })
    );

    const status = await getHostStatus('node003');

    expect(status).toEqual({
      hostname: 'node003',
      status: 'closed_Adm',
      running: 4,
      max: 8,
      njobs: 9,
      utilization: 50
    });
  });

  it('parses GPU host output and enriches with host-level metrics', async () => {
    executeShellCommand
      .mockResolvedValueOnce(
        [
          'node004 ok 0 model 0 0 0 1 0 0 nvidia',
          'node004 ok 1 model 0 0 0 0 0 0 nvidia',
          'node005 ok 0 model 0 0 0 0 0 0 nvidia'
        ].join('\n')
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          RECORDS: [
            {
              HOST_NAME: 'node004',
              STATUS: 'ok',
              RUN: '3',
              MAX: '10',
              NGPUS: '2',
              NGPUS_ALLOC: '1'
            },
            {
              HOST_NAME: 'node005',
              STATUS: 'ok',
              RUN: '0',
              MAX: '10',
              NGPUS: '1',
              NGPUS_ALLOC: '0'
            }
          ]
        })
      );

    const hosts = await getGpuHosts();

    expect(hosts).toHaveLength(2);
    expect(hosts[0]).toMatchObject({
      hostname: 'node004',
      ngpus: 2,
      ngpus_alloc: 1,
      running: 3,
      max: 10
    });
    expect(hosts[1]).toMatchObject({
      hostname: 'node005',
      ngpus: 1,
      ngpus_alloc: 0
    });
  });

  it('calculates queue utilization percentages', async () => {
    executeShellCommand.mockResolvedValue(
      JSON.stringify({
        RECORDS: [
          {
            QUEUE_NAME: 'gpu',
            STATUS: 'Open:Active',
            PRIORITY: '43',
            MAX: '80',
            NJOBS: '65',
            PEND: '15',
            RUN: '50',
            SUSP: '0',
            PJOBS: '0'
          }
        ]
      })
    );

    const queues = await getAllQueuesStatus();

    expect(queues).toHaveLength(1);
    expect(queues[0]).toMatchObject({
      queue_name: 'gpu',
      run: 50,
      max: 80,
      utilization: 62.5
    });
  });

  it('quotes hostnames and comments for admin open/close commands', async () => {
    executeShellCommand.mockResolvedValue('ok');

    await adminOpenHost(['node001', 'node002'], 'done');
    await adminCloseHost('node003', 'GPU "driver" update', 'alice');

    expect(executeShellCommand).toHaveBeenNthCalledWith(1, "badmin hopen -C 'done' 'node001' 'node002'");
    expect(executeShellCommand).toHaveBeenNthCalledWith(2, "badmin hclose -C 'GPU \"driver\" update (Executed by: alice)' 'node003'");
  });
});
