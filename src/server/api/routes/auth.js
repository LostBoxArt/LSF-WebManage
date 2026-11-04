import express from 'express';
import authService from '../../services/auth.service.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { localAdmin } from '../../../config/localAuth.js';

const router = express.Router();

// Simple per-IP + username throttle: 10 failed attempts per 15 minutes.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginAttempts = new Map();

const loginAttemptKey = (req, username) => `${req.ip || 'unknown'}|${String(username || '').toLowerCase()}`;

const isLoginThrottled = (req, username) => {
  const key = loginAttemptKey(req, username);
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_ATTEMPTS;
};

const recordFailedLogin = (req, username) => {
  const key = loginAttemptKey(req, username);
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.expiresAt <= now) {
    loginAttempts.set(key, { count: 1, expiresAt: now + LOGIN_WINDOW_MS });
    return;
  }
  entry.count += 1;

  // Bound the map so unique keys cannot grow memory forever.
  if (loginAttempts.size > 10000) {
    for (const [key, value] of loginAttempts) {
      if (value.expiresAt <= now) {
        loginAttempts.delete(key);
      }
    }
  }
};

const clearLoginAttempts = (req, username) => {
  loginAttempts.delete(loginAttemptKey(req, username));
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
