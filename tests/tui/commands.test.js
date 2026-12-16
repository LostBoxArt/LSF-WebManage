import { createRequire } from 'node:module';
import { expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { Command } = createRequire(new URL('../../TUI/package.json', import.meta.url))('commander');
const registerMonitor = require('../../TUI/src/commands/monitor.js');
const registerGpfs = require('../../TUI/src/commands/gpfs.js');

it('submits a drain once and only reads status while the host is active', async () => {
  vi.useFakeTimers();
  try {
    const execute = vi.fn()
      .mockResolvedValueOnce({ success: true, output: 'started' })
      .mockResolvedValueOnce({ success: true, data: { sessions: [{ host: 'node001', jobCount: 1 }] } })
      .mockResolvedValueOnce({ success: true, data: { sessions: [] } });
    const cli = new Command();
    registerMonitor(cli, execute, {});
    const watching = cli.parseAsync(['monitor-host', 'node001', '--user', 'ops', '--reason', 'test'], { from: 'user' });
    await vi.advanceTimersByTimeAsync(10000);
    await watching;
    expect(execute.mock.calls.map(([name]) => name)).toEqual([
      'monitor_host', 'host_monitoring_status', 'host_monitoring_status'
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it('requires explicit scope for a GPFS change and forwards the chosen nodes', async () => {
  const previous = process.exitCode;
  try {
    const execute = vi.fn().mockResolvedValue({ success: true, output: 'ok' });
    const cli = new Command();
    registerGpfs(cli, execute, {});
    await cli.parseAsync(['gpfs', 'start_gpfs'], { from: 'user' });
    expect(execute).not.toHaveBeenCalled();
    await cli.parseAsync(['gpfs', 'start_gpfs', '--nodes', 'node001,node002'], { from: 'user' });
    expect(execute.mock.calls[0][1]).toBe('start_gpfs node001,node002');
  } finally {
    process.exitCode = previous;
  }
});
