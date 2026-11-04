import crypto from 'crypto';
import authService from '../services/auth.service.js';
import config from '../config/server.config.js';

/**
 * TUI clients authenticate with a shared secret. The client-type header alone
 * must never grant privileges.
 */
const isTrustedTuiRequest = (req) => {
  if (req.headers['x-client-type'] !== 'tui') {
    return false;
  }

  const expected = config.tui?.clientToken;
  const provided = req.headers['x-client-token'];

  if (!expected || typeof provided !== 'string') {
    return false;
  }

  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
};

export const requireAuth = (req, res, next) => {
  if (isTrustedTuiRequest(req)) {
    req.isTrustedTui = true;
    req.session.user = { username: 'tui', isLocalAdmin: true };
    return next();
  }

  if (!authService.isAuthenticated(req)) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  next();
};

export const requireLocalAdmin = (req, res, next) => {
  if (isTrustedTuiRequest(req)) {
    req.session.user = { username: 'tui', isLocalAdmin: true };
    return next();
  }

  if (!authService.isAuthenticated(req) || !req.session.user.isLocalAdmin) {
    return res.status(403).json({ error: 'Local admin privileges required' });
  }

  next();
};
