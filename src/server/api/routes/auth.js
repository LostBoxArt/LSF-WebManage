import express from 'express';
import authService from '../../services/auth.service.js';
import { localAdmin } from '../../../config/localAuth.js';

const router = express.Router();

// Simple per-IP + username throttle: 10 failed attempts per 15 minutes.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginAttempts = new Map();

const loginAttemptKey = (req, username) => `${req.ip || 'unknown'}|${String(username || '').toLowerCase()}`;
const ipAttemptKey = (req) => `ip:${req.ip || 'unknown'}`;

const entryActive = (entry) => Boolean(entry) && entry.expiresAt > Date.now();

const isLoginThrottled = (req, username) => {
  const perUser = loginAttempts.get(loginAttemptKey(req, username));
  const perIp = loginAttempts.get(ipAttemptKey(req));
  return (entryActive(perUser) && perUser.count >= LOGIN_MAX_ATTEMPTS)
    || (entryActive(perIp) && perIp.count >= LOGIN_MAX_ATTEMPTS * 3);
};

const recordFailedLogin = (req, username) => {
  for (const key of [loginAttemptKey(req, username), ipAttemptKey(req)]) {
    recordAttempt(key);
  }
};

const recordAttempt = (key) => {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.expiresAt <= now) {
    loginAttempts.set(key, { count: 1, expiresAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }

  // Hard cap: drop the oldest entries when the map grows.
  if (loginAttempts.size > 5000) {
    const oldest = [...loginAttempts.entries()]
      .sort((a, b) => a[1].expiresAt - b[1].expiresAt)
      .slice(0, 1000);
    for (const [oldKey] of oldest) loginAttempts.delete(oldKey);
  }
};

const clearLoginAttempts = (req, username) => {
  loginAttempts.delete(loginAttemptKey(req, username));
  loginAttempts.delete(ipAttemptKey(req));
};

/**
 * Login endpoint
 * POST /api/auth/login
 */
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  if (isLoginThrottled(req, username)) {
    return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
  }

  try {
    // Check for local admin credentials first
    if (await authService.verifyLocalAdmin(username, password)) {
      clearLoginAttempts(req, username);
      await authService.createSession(req, username, true);
      return res.json({ success: true, message: 'Local admin login successful' });
    }

    // If the login attempt was for the configured local admin username and it failed,
    // do not proceed to LDAP check for this specific username.
    if (localAdmin.isLocalAdminUsername(username)) {
      console.warn('Local admin login attempt failed.');
      recordFailedLogin(req, username);
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    
    // If not local admin (or local admin login failed for a different username), try LDAP authentication
    if (await authService.verifyLdap(username, password)) {
      clearLoginAttempts(req, username);
      await authService.createSession(req, username, false);
      return res.json({ success: true, username: username, isLocalAdmin: false });
    }
    
    // If neither authentication method worked, return error
    recordFailedLogin(req, username);
    return res.status(401).json({ error: 'Invalid credentials' });
  } catch (error) {
    console.error('Authentication error:', error);
    recordFailedLogin(req, username);
    return res.status(401).json({ error: 'Invalid credentials' });
  }
});

/**
 * Logout endpoint
 * POST /api/auth/logout
 */
router.post('/logout', (req, res) => {
  authService.destroySession(req);
  res.clearCookie('connect.sid');
  res.json({ success: true });
});

/**
 * Check authentication status endpoint
 * GET /api/auth/check
 */
router.get('/check', (req, res) => {
  if (authService.isAuthenticated(req)) {
    const user = authService.getCurrentUser(req);
    return res.json({ 
      authenticated: true, 
      username: user.username,
      isLocalAdmin: user.isLocalAdmin
    });
  }
  
  res.json({ authenticated: false });
});

export default router; 
