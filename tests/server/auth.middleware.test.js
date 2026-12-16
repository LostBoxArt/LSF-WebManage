import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/server/config/server.config.js', () => ({
  default: {
    tui: { clientToken: 'test-tui-token' }
  }
}));

vi.mock('../../src/server/services/auth.service.js', () => ({
  default: {
    isAuthenticated: vi.fn()
  }
}));

import authService from '../../src/server/services/auth.service.js';
import { requireAuth, requireLocalAdmin } from '../../src/server/middleware/auth.middleware.js';

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
};

describe('auth middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requireAuth rejects unauthenticated non-TUI requests', () => {
    authService.isAuthenticated.mockReturnValue(false);
    const req = { headers: {}, session: {} };
    const res = makeRes();
    const next = vi.fn();

    requireAuth(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Authentication required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('requireAuth rejects TUI requests without the shared token', () => {
    const req = { headers: { 'x-client-type': 'tui' }, session: {} };
    const res = makeRes();
    const next = vi.fn();

    requireAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('requireAuth rejects TUI requests with a wrong token', () => {
    const req = {
      headers: { 'x-client-type': 'tui', 'x-client-token': 'wrong-token-123' },
      session: {}
    };
    const res = makeRes();
    const next = vi.fn();

    requireAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('requireAuth allows TUI requests carrying the shared token', () => {
    const req = {
      headers: { 'x-client-type': 'tui', 'x-client-token': 'test-tui-token' },
      session: {}
    };
    const res = makeRes();
    const next = vi.fn();

    requireAuth(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.session.user).toBeUndefined();
    expect(req.tuiUser).toEqual({ username: 'tui', isLocalAdmin: true });
  });

  it('requireLocalAdmin rejects authenticated non-admin users', () => {
    authService.isAuthenticated.mockReturnValue(true);
    const req = { headers: {}, session: { user: { username: 'ops', isLocalAdmin: false } } };
    const res = makeRes();
    const next = vi.fn();

    requireLocalAdmin(req, res, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Local admin privileges required' });
    expect(next).not.toHaveBeenCalled();
  });

  it('requireLocalAdmin allows authenticated local admins', () => {
    authService.isAuthenticated.mockReturnValue(true);
    const req = { headers: {}, session: { user: { username: 'admin', isLocalAdmin: true } } };
    const res = makeRes();
    const next = vi.fn();

    requireLocalAdmin(req, res, next);

    expect(next).toHaveBeenCalledOnce();
  });
});
