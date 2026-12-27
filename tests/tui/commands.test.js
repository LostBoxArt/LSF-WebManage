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
    const watching = cli.parseAsync(['monitor-host', 'NODE001.example.org', '--user', 'ops', '--reason', 'test'], { from: 'user' });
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

it('renders monitoring status as a summary or parseable JSON without extra text', async () => {
  const { formatOutput } = require('../../TUI/src/formatter.js');
  const data = {
    availabilityMonitor: { active: true, interval: 300000, lastUnavailableCount: 2 },
    sessions: [{ host: 'node001', status: 'active', jobCount: 0 }]
  };
  expect(formatOutput(data)).toContain('Availability: active, every 5 min');
  expect(formatOutput(data)).toContain('Unavailable hosts: 2');
  expect(formatOutput(data)).toContain('node001  active  RUN 0');
  expect(formatOutput([{ hostname: 'node001' }], 'table')).toContain('node001');
  expect(formatOutput({ success: false, message: 'Already active' })).toBe('Already active');
  const execute = vi.fn(async (_name, _args, options) => ({ success: true, output: formatOutput(data, options.format) }));
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const cli = new Command();
    registerMonitor(cli, execute, {});
    await cli.parseAsync(['monitoring', 'status', '--format', 'json'], { from: 'user' });
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.parse(log.mock.calls[0][0])).toEqual(data);
  } finally {
    log.mockRestore();
  }
});
