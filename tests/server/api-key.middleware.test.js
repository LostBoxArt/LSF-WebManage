import { describe, expect, it, vi } from 'vitest';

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

const importMiddleware = async ({ enabled = true, validKey = true } = {}) => {
  vi.resetModules();

  const isValidKey = vi.fn(() => validKey);

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      zabbix: {
        enabled,
        apiKey: 'legacy-key'
      }
    }
  }));

  vi.doMock('../../src/server/utils/zabbixKeyStore.js', () => ({
    default: {
      isValidKey
    }
  }));

  vi.doMock('../../src/server/utils/logger.js', () => ({
    logWarn: vi.fn(),
    logError: vi.fn()
  }));

  const module = await import('../../src/server/middleware/apiKey.middleware.js');

  return {
    requireApiKey: module.requireApiKey,
    rateLimitApiKey: module.rateLimitApiKey,
    isValidKey
  };
};

describe('apiKey middleware', () => {
  it('returns 503 when zabbix integration is disabled', async () => {
    const { requireApiKey } = await importMiddleware({ enabled: false });
    const req = { headers: {}, ip: '127.0.0.1' };
    const res = makeRes();
    const next = vi.fn();

    requireApiKey(req, res, next);

    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe('Service unavailable');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when api key header is missing', async () => {
    const { requireApiKey } = await importMiddleware();
    const req = { headers: {}, ip: '127.0.0.1' };
    const res = makeRes();
    const next = vi.fn();

    requireApiKey(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe('Unauthorized');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 403 when api key is invalid', async () => {
    const { requireApiKey, isValidKey } = await importMiddleware({ validKey: false });
    const req = { headers: { 'x-api-key': 'bad-key' }, ip: '127.0.0.1' };
    const res = makeRes();
    const next = vi.fn();

    requireApiKey(req, res, next);

    expect(isValidKey).toHaveBeenCalledWith('bad-key', 'legacy-key');
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe('Forbidden');
    expect(next).not.toHaveBeenCalled();
  });

  it('accepts valid api key', async () => {
    const { requireApiKey } = await importMiddleware({ validKey: true });
    const req = { headers: { 'x-api-key': 'good-key' }, ip: '127.0.0.1' };
    const res = makeRes();
    const next = vi.fn();

    requireApiKey(req, res, next);

    expect(next).toHaveBeenCalledOnce();
  });

  it('enforces per-key rate limiting', async () => {
    const { rateLimitApiKey } = await importMiddleware();
    const next = vi.fn();

    for (let i = 0; i < 100; i++) {
      const req = { headers: { 'x-api-key': 'k1' }, ip: '127.0.0.1' };
      const res = makeRes();
      rateLimitApiKey(req, res, next);
      expect(res.statusCode).toBe(200);
    }

    const req = { headers: { 'x-api-key': 'k1' }, ip: '127.0.0.1' };
    const res = makeRes();
    rateLimitApiKey(req, res, next);

    expect(res.statusCode).toBe(429);
    expect(res.body.error).toBe('Too Many Requests');
  });
});
