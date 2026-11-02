// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { executeCommand } from '../../src/server/api.ts';

describe('frontend API client', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends legacy string commands as { command } payload', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ output: 'ok' })
    });

    const output = await executeCommand('check_closed_hosts');

    expect(output).toBe('ok');
    expect(fetch).toHaveBeenCalledWith('/api/execute', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ command: 'check_closed_hosts' })
    }));
  });

  it('sends structured payloads unchanged', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ output: 'done' })
    });

    const payload = {
      actionType: 'OPEN_HOSTS_STRUCTURED',
      payload: {
        hosts: ['node001'],
        username: 'qa'
      }
    };

    const output = await executeCommand(payload);

    expect(output).toBe('done');
    expect(fetch).toHaveBeenCalledWith('/api/execute', expect.objectContaining({
      body: JSON.stringify(payload)
    }));
  });

  it('throws server-provided error messages on non-OK responses', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Execution failed' })
    });

    await expect(executeCommand('check_host node001')).rejects.toThrow('Execution failed');
  });

  it('falls back to HTTP status errors for non-JSON error bodies', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error('not json');
      }
    });

    await expect(executeCommand('check_host node001')).rejects.toThrow(
      'HTTP error! Status: 502'
    );
  });
});
