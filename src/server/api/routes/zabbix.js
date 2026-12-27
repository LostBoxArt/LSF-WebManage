/**
 * Zabbix Integration API Routes
 * External API endpoints for Zabbix monitoring system integration
 */

import express from 'express';
import dns from 'dns/promises';
import config from '../../config/server.config.js';
import { requireApiKey, rateLimitApiKey } from '../../middleware/apiKey.middleware.js';
import { requireLocalAdmin } from '../../middleware/auth.middleware.js';
import hostMonitoringManager from '../../utils/hostMonitoringManager.js';
import { monitoringConflict } from '../../utils/monitoringPolicy.js';
import { logAction, logInfo, logError, logWarn } from '../../utils/logger.js';
import zabbixKeyStore from '../../utils/zabbixKeyStore.js';

const router = express.Router();

/**
 * POST /api/zabbix/keys
 * Generate a new API key for Zabbix integration (local admin only)
 *
 * Request Body:
 * {
 *   "label": "zabbix-monitor",          // Optional label for identification
 *   "expiresAt": "2026-12-31T00:00:00.000Z" // Optional expiration ISO string
 * }
 */
router.post('/keys', requireLocalAdmin, (req, res) => {
  const { label, expiresAt } = req.body || {};

  if (expiresAt) {
    const parsed = new Date(expiresAt).getTime();
    if (Number.isNaN(parsed)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid "expiresAt" value. Must be a valid ISO date string.'
      });
    }
  }

  const createdBy = req.tuiUser?.username || req.session?.user?.username || 'unknown';
  const { key, record } = zabbixKeyStore.createKey({ label, createdBy, expiresAt });

  return res.status(201).json({
    success: true,
    key,
    keyInfo: record
  });
});

/**
 * GET /api/zabbix/keys
 * List existing API keys (masked) for Zabbix integration (local admin only)
 */
router.get('/keys', requireLocalAdmin, (req, res) => {
  return res.status(200).json({
    success: true,
    keys: zabbixKeyStore.listKeys()
  });
});

/**
 * DELETE /api/zabbix/keys/:id
 * Revoke an API key (local admin only)
 */
router.delete('/keys/:id', requireLocalAdmin, (req, res) => {
  const record = zabbixKeyStore.revokeKey(req.params.id);
  if (!record) {
    return res.status(404).json({ error: 'Key not found' });
  }
  return res.json({ success: true, key: record });
});

/**
 * POST /api/zabbix/monitor
 * Trigger host monitoring from Zabbix
 * 
 * Request Body:
 * {
 *   "host": "node001",                    // Required: hostname to monitor
 *   "reason": "Zabbix alert: ...",      // Required: reason for monitoring
 *   "reboot": true,                     // Optional: enable reboot (defaults to Tower setting)
 *   "reopen": true,                     // Optional: reopen after reboot (default: true)
 *   "user": "zabbix"                    // Optional: user attribution (default: "zabbix")
 * }
 * 
 * Response:
 * {
 *   "success": true,
 *   "message": "...",
 *   "sessionId": "monitor_...",
 *   "host": "node001",
 *   "status": "monitoring_started"
 * }
 */
router.post('/monitor', requireApiKey, rateLimitApiKey, async (req, res) => {
  const startTime = Date.now();
  
  try {
    // Validate request body
    const { host, reason, reboot, reopen, user } = req.body || {};

    if (!host || typeof host !== 'string') {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Missing or invalid "host" field. Must be a string.'
      });
    }

    if (typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Missing or invalid "reason" field. Must be a string.'
      });
    }

    if ([reboot, reopen].some(value => value !== undefined && typeof value !== 'boolean')) {
      return res.status(400).json({ error: 'Bad Request', message: 'reboot and reopen must be JSON booleans' });
    }
    const shouldReboot = reboot ?? config.zabbix.defaultSettings.reboot;
    if (shouldReboot && !config.tower.enabled) {
      return res.status(503).json({ error: 'Tower reboot is disabled. Use reboot=false for drain-only monitoring.' });
    }
    const shouldReopen = reopen ?? config.zabbix.defaultSettings.reopen;
    const userName = user || config.zabbix.defaultSettings.user;

    if (!shouldReboot && reopen !== undefined && shouldReopen) {
      logWarn(`Zabbix API: Reopen flag ignored because reboot is disabled for host ${host}`);
    }

    // Optional: only allow calls from the host itself
    if (config.zabbix.requireHostSelf) {
      const requestIp = (req.ip || '').replace('::ffff:', '');
      const hostDomain = config.cluster?.hostDomain || '';
      const hostCandidates = host.includes('.') || !hostDomain
        ? [host]
        : [host, `${host}.${hostDomain}`];

      let resolvedIps = [];
      try {
        const lookups = await Promise.all(
          hostCandidates.map(async candidate => {
            const results = await dns.lookup(candidate, { all: true });
            return results.map(result => result.address);
          })
        );
        resolvedIps = Array.from(new Set(lookups.flat()));
      } catch (resolveError) {
        return res.status(400).json({
          error: 'Bad Request',
          message: `Unable to resolve host ${host} for self-check`
        });
      }

      if (!resolvedIps.includes(requestIp)) {
        logWarn(`Zabbix API: Rejected non-self request for host ${host} from ${requestIp}`);
        return res.status(403).json({
          error: 'Forbidden',
          message: `Request must originate from host ${host}`
        });
      }
    }

    logInfo(`Zabbix API: Monitoring request for host ${host} by ${userName}. Reason: ${reason}. Reboot: ${shouldReboot}. Reopen: ${shouldReopen}`);

    let schedulerHost = host;
    const rejectConflict = () => {
      const current = hostMonitoringManager.getSession(schedulerHost);
      const message = monitoringConflict(current, shouldReboot, shouldReopen);
      if (!message) return false;
      res.status(409).json({ error: 'Conflict', message, host, status: current.status });
      return true;
    };
    if (rejectConflict()) return;

    const { adminCloseHost, getHostStatus } = await import('../../utils/lsfCommands.js');
    let currentStatus;
    try {
      const snapshot = await getHostStatus(host);
      schedulerHost = snapshot.hostname;
      currentStatus = snapshot.status;
      if (!currentStatus) throw new Error('Missing LSF host status');
    } catch (statusError) {
      logError(`Zabbix API: Failed to check status for ${host}:`, statusError);
      logAction(host, 'monitor_status_check_failed', userName, `ERROR - ${statusError.message}`);
      return res.status(503).json({
        error: 'Service Unavailable',
        message: `Unable to verify ${host}. Check LSF before retrying.`,
        host,
        status: 'failed'
      });
    }

    // Another drain can reach the reboot phase while the LSF lookup is pending.
    if (rejectConflict()) return;
    try {
      if (currentStatus === 'closed_Adm') {
        logInfo(`Zabbix API: Host ${host} already closed (closed_Adm) - preserving existing comment`);
        logAction(host, 'close_hosts', userName, 'INFO - Host already closed (closed_Adm); preserving existing comment');
      } else {
        await adminCloseHost(schedulerHost, reason, userName);
        logInfo(`Zabbix API: Host ${host} closed successfully`);
        logAction(host, 'close_hosts', userName, `SUCCESS - Closed for monitoring via Zabbix API. Reason: ${reason}`);
      }
    } catch (closeError) {
      logError(`Zabbix API: Failed to close host ${host}:`, closeError);
      logAction(host, 'close_hosts', userName, `ERROR - Failed to close: ${closeError.message}`);
      
      return res.status(500).json({
        error: 'Internal Server Error',
        message: `Failed to close host ${host}: ${closeError.message}`,
        host,
        status: 'failed'
      });
    }

    // Step 2: Start monitoring
    try {
      const sessionId = hostMonitoringManager.startMonitoring(
        schedulerHost,
        userName,
        reason,
        shouldReboot,
        true,
        { openAfterReboot: shouldReopen }
      );
      
      logInfo(`Zabbix API: Monitoring started for host ${host}. Session ID: ${sessionId}`);
      logAction(host, 'monitor_host', userName, `SUCCESS - Monitoring started via Zabbix API (Session: ${sessionId})`);

      const duration = Date.now() - startTime;
      
      return res.status(200).json({
        success: true,
        message: `Monitoring started for host ${host}${shouldReboot ? ' with reboot enabled' : ''}`,
        sessionId,
        host,
        status: 'monitoring_started',
        reboot: shouldReboot,
        reopen: shouldReopen,
        duration_ms: duration
      });
      
    } catch (monitorError) {
      logError(`Zabbix API: Failed to start monitoring for ${host}:`, monitorError);
      logAction(host, 'monitor_host', userName, `ERROR - Failed to start monitoring: ${monitorError.message}`);
      
      // A pre-existing closure or a concurrent reboot may still require this host to stay closed.
      if (rejectConflict()) return;
      return res.status(500).json({
        error: 'Internal Server Error',
        message: `Failed to start monitoring for ${host}. No reopen was requested. Check LSF and Tower before retrying.`,
        host,
        status: 'failed'
      });
    }

  } catch (error) {
    logError('Zabbix API: Unexpected error in /monitor endpoint:', error);
    
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'An unexpected error occurred',
      details: 'See server logs'
    });
  }
});

/**
 * GET /api/zabbix/status/:host
 * Get monitoring status for a specific host
 * 
 * Response:
 * {
 *   "success": true,
 *   "host": "node001",
 *   "monitoring": {
 *     "active": true,
 *     "sessionId": "monitor_...",
 *     "startTime": "...",
 *     "lastCheckTime": "...",
 *     "jobCount": 5,
 *     "status": "active"
 *   }
 * }
 */
router.get('/status/:host', requireApiKey, async (req, res) => {
  try {
    const { host } = req.params;

    if (!host) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Host parameter is required'
      });
    }

    const session = hostMonitoringManager.getSession(host);

    if (!session) {
      return res.status(200).json({
        success: true,
        host,
        monitoring: {
          active: false,
          message: `No active monitoring session for host ${host}`
        }
      });
    }

    return res.status(200).json({
      success: true,
      host,
      monitoring: {
        active: session.status === 'active',
        sessionId: session.id,
        startTime: session.startTime,
        lastCheckTime: session.lastCheckTime,
        jobCount: session.jobCount,
        status: session.status,
        shouldReboot: session.shouldReboot,
        shouldReopen: session.shouldOpen,
        user: session.user,
        reason: session.reason
      }
    });

  } catch (error) {
    logError('Zabbix API: Error in /status endpoint:', error);
    
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to retrieve monitoring status',
      details: 'See server logs'
    });
  }
});

/**
 * GET /api/zabbix/health
 * Health check endpoint for Zabbix integration
 * 
 * Response:
 * {
 *   "success": true,
 *   "service": "zabbix-integration",
 *   "status": "operational",
 *   "timestamp": "...",
 *   "stats": { ... }
 * }
 */
router.get('/health', requireApiKey, async (req, res) => {
  try {
    const stats = hostMonitoringManager.getStats();
    
    return res.status(200).json({
      success: true,
      service: 'zabbix-integration',
      status: 'operational',
      timestamp: new Date().toISOString(),
      stats: {
        activeSessions: stats.active,
        completedSessions: stats.completed,
        failedSessions: stats.failed,
        totalSessions: stats.total
      }
    });
  } catch (error) {
    logError('Zabbix API: Error in /health endpoint:', error);
    
    return res.status(500).json({
      success: false,
      service: 'zabbix-integration',
      status: 'error',
      timestamp: new Date().toISOString(),
      error: error.message
    });
  }
});

export default router;
