import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('child_process', () => ({
  exec: vi.fn()
}));

import { exec } from 'child_process';
import { executeShellCommand } from '../../src/server/utils/shell.js';

describe('executeShellCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps check_host_status to check.sh status script', async () => {
    exec.mockImplementation((cmd, _opts, cb) => cb(null, 'Host: node001', ''));

    const output = await executeShellCommand('check_host_status node001');

    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][0]).toContain("/bash/check.sh --status 'node001'");
    expect(output).toBe('Host: node001');
  });

  it('maps check_unavailable_hosts to bhosts grep command', async () => {
    exec.mockImplementation((cmd, _opts, cb) => cb(null, 'node002 unavail', ''));

    const output = await executeShellCommand('check_unavailable_hosts');

    expect(exec.mock.calls[0][0]).toBe('bhosts -w -noheader | grep unavail || echo "No unavailable hosts found"');
    expect(output).toContain('unavail');
  });

  it('normalizes unavailable output when no unavailable hosts are found', async () => {
    exec.mockImplementation((cmd, _opts, cb) => cb(null, 'random text', ''));

    const output = await executeShellCommand('check_unavailable_hosts');

    expect(output).toBe('No unavailable hosts found.');
  });

  it('maps GPFS resolve_event to mmhealth command', async () => {
    exec.mockImplementation((cmd, _opts, cb) => cb(null, 'resolved', ''));

    await executeShellCommand('manage_gpfs resolve_event 12345 node003');

    expect(exec.mock.calls[0][0]).toBe(
      "timeout --signal=TERM --kill-after=5s 30s sudo -n '/usr/lpp/mmfs/bin/mmhealth' event resolve '12345' -N 'node003' 2>&1"
    );
  });

  it('bounds GPFS commands and reports timeout clearly', async () => {
    exec.mockImplementation((cmd, options, cb) => {
      expect(options.timeout).toBe(40000);
      expect(options.killSignal).toBe('SIGTERM');
      cb(Object.assign(new Error('timed out'), { killed: true, signal: 'SIGTERM' }), '', '');
    });

    await expect(executeShellCommand('manage_gpfs show_health all')).rejects.toThrow(
      'GPFS command timed out after 30 seconds.'
    );
  });

  it('rejects invalid hostnames for host status commands', async () => {
    await expect(executeShellCommand('check_host_status node001;rm -rf /')).rejects.toThrow('Invalid hostname');
  });

  it('passes internal commands through untouched', async () => {
    exec.mockImplementation((cmd, _opts, cb) => cb(null, 'ok', ''));

    await executeShellCommand('bhosts -w -noheader | head -n 1');

    expect(exec.mock.calls[0][0]).toBe('bhosts -w -noheader | head -n 1');
  });

  it('rejects when shell execution fails', async () => {
    const error = new Error('boom');
    exec.mockImplementation((cmd, _opts, cb) => cb(error, '', ''));

    await expect(executeShellCommand('echo hello')).rejects.toThrow('boom');
  });

  it('validates the check_jobs username before interpolation', async () => {
    await expect(executeShellCommand('check_jobs -u $(id)')).rejects.toThrow('Invalid username');
  });

  it('rejects unexpected check_closed_hosts arguments', async () => {
    await expect(executeShellCommand('check_closed_hosts --sort jobs; id')).rejects.toThrow('Invalid check_closed_hosts arguments');
  });
});
