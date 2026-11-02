import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildAuthApp = async ({
  verifyLocalAdmin = false,
  verifyLdap = false,
  localAdminUsername = 'admin',
  extraLocalAdminUsernames = [],
  authenticated = false,
  currentUser = { username: 'admin', isLocalAdmin: true }
} = {}) => {
  vi.resetModules();

  const verifyLocalAdminMock = vi.fn().mockResolvedValue(verifyLocalAdmin);
  const verifyLdapMock = vi.fn().mockResolvedValue(verifyLdap);
  const createSessionMock = vi.fn((req, username, isLocalAdmin) => {
    req.session.user = { username, isLocalAdmin };
  });
  const destroySessionMock = vi.fn((req) => {
    req.session.user = null;
  });
  const isAuthenticatedMock = vi.fn(() => authenticated);
  const getCurrentUserMock = vi.fn(() => currentUser);

  vi.doMock('../../src/server/services/auth.service.js', () => ({
    default: {
      verifyLocalAdmin: verifyLocalAdminMock,
      verifyLdap: verifyLdapMock,
      createSession: createSessionMock,
      destroySession: destroySessionMock,
      isAuthenticated: isAuthenticatedMock,
      getCurrentUser: getCurrentUserMock
    }
  }));

  vi.doMock('../../src/config/localAuth.js', () => ({
    localAdmin: {
      username: localAdminUsername,
      isLocalAdminUsername: vi.fn((username) => [localAdminUsername, ...extraLocalAdminUsernames].includes(username))
    }
  }));

  const { default: authRouter } = await import('../../src/server/api/routes/auth.js');

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = {
      user: null,
      save(cb) {
        if (cb) cb();
      },
      destroy(cb) {
        if (cb) cb();
      }
    };
    next();
  });
  app.use('/api/auth', authRouter);

  return {
    app,
    verifyLocalAdminMock,
    verifyLdapMock,
    createSessionMock
  };
};

describe('auth routes', () => {
  it('returns 400 for missing credentials', async () => {
    const { app } = await buildAuthApp();
    const response = await request(app).post('/api/auth/login').send({ username: 'admin' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Username and password are required');
  });

  it('authenticates local admin first and creates a local-admin session', async () => {
    const { app, verifyLocalAdminMock, verifyLdapMock, createSessionMock } = await buildAuthApp({
      verifyLocalAdmin: true,
      verifyLdap: false
    });

    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'pw' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, message: 'Local admin login successful' });
    expect(verifyLocalAdminMock).toHaveBeenCalledWith('admin', 'pw');
    expect(verifyLdapMock).not.toHaveBeenCalled();
    expect(createSessionMock).toHaveBeenCalledWith(expect.any(Object), 'admin', true);
  });

  it('skips LDAP when local-admin username fails local-admin password check', async () => {
    const { app, verifyLdapMock } = await buildAuthApp({
      verifyLocalAdmin: false,
      verifyLdap: true,
      localAdminUsername: 'admin'
    });

    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong' });

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Invalid credentials');
    expect(verifyLdapMock).not.toHaveBeenCalled();
  });

  it('skips LDAP for configured extra local-admin usernames as well', async () => {
    const { app, verifyLdapMock } = await buildAuthApp({
      verifyLocalAdmin: false,
      verifyLdap: true,
      localAdminUsername: 'admin',
      extraLocalAdminUsernames: ['localdemo']
    });

    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'localdemo', password: 'wrong' });

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Invalid credentials');
    expect(verifyLdapMock).not.toHaveBeenCalled();
  });

  it('falls back to LDAP for non-local-admin users', async () => {
    const { app, verifyLdapMock, createSessionMock } = await buildAuthApp({
      verifyLocalAdmin: false,
      verifyLdap: true,
      localAdminUsername: 'admin'
    });

    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ops', password: 'pw' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, username: 'ops', isLocalAdmin: false });
    expect(verifyLdapMock).toHaveBeenCalledWith('ops', 'pw');
    expect(createSessionMock).toHaveBeenCalledWith(expect.any(Object), 'ops', false);
  });

  it('reports authentication status on /check', async () => {
    const { app } = await buildAuthApp({
      authenticated: true,
      currentUser: { username: 'qa', isLocalAdmin: false }
    });

    const response = await request(app).get('/api/auth/check');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      authenticated: true,
      username: 'qa',
      isLocalAdmin: false
    });
  });
});
