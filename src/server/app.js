// New files are private by default; the service also runs with UMask=0077.
process.umask(0o077);

import express from 'express';
import session from 'express-session';
import path from 'path';
import fs from 'fs';
import { createRequire } from 'module';
import config from './config/server.config.js';

const require = createRequire(import.meta.url);

// Import middleware
import { securityHeaders } from './middleware/security.middleware.js';
import { errorHandler, staticFileErrorHandler } from './middleware/error.middleware.js';

// Import routes
import authRoutes from './api/routes/auth.js';
import commandRoutes from './api/routes/commands.js';
import logRoutes from './api/routes/logs.js';
import healthRoutes from './api/routes/health.js';
import infrastructureRoutes from './api/routes/infrastructure.js';
import inventoryRoutes from './api/routes/inventory.js';
import hwStateRoutes from './api/routes/hwState.js';
import reportsRoutes from './api/routes/reports.js';
import zabbixRoutes from './api/routes/zabbix.js';

const distPath = config.static.path;

const app = express();

// Only trust forwarded headers when explicitly deployed behind a proxy.
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY));
}

// Configure session store (default MemoryStore unless overridden)
let sessionStore;
let sessionStoreDir = config.session?.store?.dir || path.join(process.cwd(), 'data');
let sessionStoreDb = config.session?.store?.db || 'sessions.sqlite';
if (config.session?.store?.type === 'sqlite') {
  try {
    const connectSqlite3 = require('connect-sqlite3');
    const SQLiteStore = connectSqlite3(session);
    const storeDir = sessionStoreDir;
    const storeDb = sessionStoreDb;
    const storeTable = config.session.store.table || 'sessions';

    // Ensure the directory exists for the SQLite DB
    fs.mkdirSync(storeDir, { recursive: true });

    sessionStore = new SQLiteStore({
      dir: storeDir,
      db: storeDb,
      table: storeTable
    });

    // Sessions are credentials: keep the SQLite file private.
    try {
      fs.chmodSync(path.join(storeDir, storeDb), 0o600);
    } catch {
      // created lazily on first write
    }
  } catch (error) {
    console.error('Session store setup failed:', error?.message || error);
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Session store unavailable at ${path.join(sessionStoreDir, sessionStoreDb)}: ${error.message}`);
    }
    console.warn('Falling back to MemoryStore (development only)');
  }
}

// Add session middleware before other middleware
const sessionConfig = { ...config.session };
delete sessionConfig.store;
if (sessionStore) {
  sessionConfig.store = sessionStore;
}
if (!sessionConfig.secret || sessionConfig.secret.length < 32 || sessionConfig.secret.startsWith('replace-with')) {
  throw new Error('SESSION_SECRET must be at least 32 random characters (see .env.example)');
}
app.use(session(sessionConfig));

// Apply security headers
app.use(securityHeaders);

// Parse JSON requests
// Reject cross-origin state-changing requests. Requests without an Origin
// header (CLI, curl, TUI) keep working; browsers always send one.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  const origin = req.get('origin');
  if (!origin) {
    return next();
  }

  try {
    const originUrl = new URL(origin);
    const isDevOrigin = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(originUrl.hostname);
    if (originUrl.host === req.get('host') || isDevOrigin) {
      return next();
    }
  } catch {
    // fall through to rejection
  }

  return res.status(403).json({ error: 'Cross-origin request rejected' });
});

app.use(express.json());

// Error handling for static files
app.use(staticFileErrorHandler);

// Serve static files with proper error handling
app.use(express.static(distPath, {
  ...config.static.options,
  setHeaders: (res, filePath) => {
    const normalizedPath = filePath.replace(/\\/g, '/');

    // Never cache HTML shell to avoid stale bundle references after deploys.
    if (normalizedPath.endsWith('/index.html') || normalizedPath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }

    // Fingerprinted assets are safe to cache aggressively.
    if (normalizedPath.includes('/assets/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }

    // Set proper MIME types for JavaScript files
    if (filePath.endsWith('.js')) {
      res.setHeader('Content-Type', 'application/javascript; charset=UTF-8');
    } else if (filePath.endsWith('.mjs')) {
      res.setHeader('Content-Type', 'application/javascript; charset=UTF-8');
    }
  }
}));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api', infrastructureRoutes);
app.use('/api', inventoryRoutes);
app.use('/api', hwStateRoutes);
app.use('/api', commandRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/health', healthRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/zabbix', zabbixRoutes);

// Add catch-all route AFTER static files
app.get('*', (req, res, next) => {
  // Don't serve index.html for API routes or actual files
  if (req.url.startsWith('/api') || req.url.includes('.')) {
    return next();
  }
  res.sendFile(path.join(distPath, 'index.html'));
});

// Global error handler
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use(errorHandler);

export default app; 
