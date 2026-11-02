import { describe, expect, it, vi } from 'vitest';
import { securityHeaders } from '../../src/server/middleware/security.middleware.js';
import securityConfig from '../../src/server/config/security.config.js';

describe('securityHeaders middleware', () => {
  it('sets CSP and X-Content-Type-Options headers and removes X-Powered-By', () => {
    const setHeader = vi.fn();
    const removeHeader = vi.fn();
    const next = vi.fn();

    const req = {};
    const res = { setHeader, removeHeader };

    securityHeaders(req, res, next);

    expect(setHeader).toHaveBeenCalledWith(
      'Content-Security-Policy',
      securityConfig.contentSecurityPolicy.replace(/\s+/g, ' ').trim()
    );
    expect(setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(removeHeader).toHaveBeenCalledWith('X-Powered-By');
    expect(next).toHaveBeenCalledOnce();
  });
});
