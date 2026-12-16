import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/config/localAuth.js', () => ({
  localAdmin: {
    verify: vi.fn()
  }
}));

vi.mock('../../src/server/utils/shell.js', () => ({
  executeShellCommand: vi.fn()
}));

vi.mock('child_process', () => ({
  spawn: vi.fn()
}));

import { localAdmin } from '../../src/config/localAuth.js';
import { executeShellCommand } from '../../src/server/utils/shell.js';
import { spawn } from 'child_process';
import { AuthService } from '../../src/server/services/auth.service.js';

describe('AuthService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('verifyLocalAdmin delegates to local admin verifier', async () => {
    localAdmin.verify.mockResolvedValue(true);
    const service = new AuthService();

    const result = await service.verifyLocalAdmin('admin', 'pw');

    expect(result).toBe(true);
    expect(localAdmin.verify).toHaveBeenCalledWith('admin', 'pw');
  });

  it('verifyLdap performs user and group checks then secure auth', async () => {
    executeShellCommand
      .mockResolvedValueOnce('passwd entry')
      .mockResolvedValueOnce('users admins staff\n');

    const service = new AuthService();
    const secureAuthSpy = vi.spyOn(service, 'authenticateSecurely').mockResolvedValue(true);

    const result = await service.verifyLdap('alice', 'pw');

    expect(result).toBe(true);
    expect(executeShellCommand).toHaveBeenNthCalledWith(1, 'getent passwd alice');
    expect(executeShellCommand).toHaveBeenNthCalledWith(2, 'id -Gn alice');
    expect(secureAuthSpy).toHaveBeenCalledWith('alice', 'pw');
  });

  it('requires an exact group name even with hyphenated site groups', async () => {
    executeShellCommand.mockResolvedValueOnce('passwd entry').mockResolvedValueOnce('users lab-admins');
    const service = new AuthService();
    const authenticate = vi.spyOn(service, 'authenticateSecurely').mockResolvedValue(true);
    expect(await service.verifyLdap('alice', 'pw')).toBe(false);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('verifyLdap returns false when group check fails', async () => {
    executeShellCommand
      .mockResolvedValueOnce('passwd entry')
      .mockRejectedValueOnce(new Error('not in group'));

    const service = new AuthService();
    const secureAuthSpy = vi.spyOn(service, 'authenticateSecurely').mockResolvedValue(true);

    const result = await service.verifyLdap('bob', 'pw');

    expect(result).toBe(false);
    expect(secureAuthSpy).not.toHaveBeenCalled();
  });

  it('verifyLdap rejects invalid usernames before shelling out', async () => {
    const service = new AuthService();

    const result = await service.verifyLdap('bad user', 'pw');

    expect(result).toBe(false);
    expect(executeShellCommand).not.toHaveBeenCalled();
  });

  it('authenticateSecurely resolves true when su exits with code 0', async () => {
    const stdin = { write: vi.fn(), end: vi.fn() };

    spawn.mockImplementation(() => {
      const handlers = {};
      const proc = {
        stdin,
        on: vi.fn((event, cb) => {
          handlers[event] = cb;
          return proc;
        })
      };

      queueMicrotask(() => handlers.close?.(0));
      return proc;
    });

    const service = new AuthService();
    const result = await service.authenticateSecurely('alice', 'pw');

    expect(result).toBe(true);
    expect(stdin.write).toHaveBeenCalledWith('pw\n');
    expect(stdin.end).toHaveBeenCalled();
  });

  it('authenticateSecurely resolves false when su exits non-zero', async () => {
    const stdin = { write: vi.fn(), end: vi.fn() };

    spawn.mockImplementation(() => {
      const handlers = {};
      const proc = {
        stdin,
        on: vi.fn((event, cb) => {
          handlers[event] = cb;
          return proc;
        })
      };

      queueMicrotask(() => handlers.close?.(1));
      return proc;
    });

    const service = new AuthService();
    const result = await service.authenticateSecurely('alice', 'bad');

    expect(result).toBe(false);
  });

  it('createSession rotates the session id, stores user context and saves', async () => {
    const save = vi.fn((cb) => cb && cb());
    const regenerate = vi.fn((cb) => cb && cb());
    const req = { session: { save, regenerate } };
    const service = new AuthService();

    await service.createSession(req, 'alice', false);

    expect(regenerate).toHaveBeenCalledOnce();
    expect(req.session.user).toEqual({ username: 'alice', isLocalAdmin: false });
    expect(save).toHaveBeenCalledOnce();
  });

  it('destroySession safely destroys active session', () => {
    const destroy = vi.fn();
    const req = { session: { destroy } };
    const service = new AuthService();

    service.destroySession(req);

    expect(destroy).toHaveBeenCalledOnce();
  });
});
