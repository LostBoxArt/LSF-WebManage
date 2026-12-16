import { afterEach, describe, expect, it, vi } from 'vitest';

const loadLocalAdmin = async () => {
  vi.resetModules();
  const { localAdmin } = await import('../../src/config/localAuth.js');
  return localAdmin;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('localAdmin', () => {
  it('has no local admin when credentials are not configured', async () => {
    for (const name of ['LOCAL_ADMIN_USERNAME', 'LOCAL_ADMIN_PASSWORD_HASH', 'WEB_MANAGE_LOCAL_ADMIN_USERNAME', 'WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH']) {
      vi.stubEnv(name, '');
    }
    vi.stubEnv('LOCAL_ADMIN_EXTRA_USERS', '');

    const localAdmin = await loadLocalAdmin();

    expect(localAdmin.getPasswordHashes()).toEqual({});
    expect(localAdmin.isLocalAdminUsername('admin')).toBe(false);
    expect(await localAdmin.verify('admin', 'password')).toBe(false);
  });

  it('uses env credentials plus parsed extra users', async () => {
    vi.stubEnv('LOCAL_ADMIN_USERNAME', 'admin');
    vi.stubEnv('LOCAL_ADMIN_PASSWORD_HASH', 'admin-hash');
    vi.stubEnv('LOCAL_ADMIN_EXTRA_USERS', 'ops:ops-hash;broken');

    const localAdmin = await loadLocalAdmin();

    expect(localAdmin.getPasswordHashes()).toEqual({ admin: 'admin-hash', ops: 'ops-hash' });
    expect(localAdmin.isLocalAdminUsername('ops')).toBe(true);
    expect(localAdmin.isLocalAdminUsername('broken')).toBe(false);
  });

  it('still accepts the pre-alpha.4 variable names', async () => {
    vi.stubEnv('LOCAL_ADMIN_USERNAME', '');
    vi.stubEnv('LOCAL_ADMIN_PASSWORD_HASH', '');
    vi.stubEnv('WEB_MANAGE_LOCAL_ADMIN_USERNAME', 'admin');
    vi.stubEnv('WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH', 'old-hash');
    vi.stubEnv('LOCAL_ADMIN_EXTRA_USERS', '');

    const localAdmin = await loadLocalAdmin();

    expect(localAdmin.getPasswordHashes()).toEqual({ admin: 'old-hash' });
  });
});
