import express from 'express';
import crypto from 'crypto';
import fs from 'fs/promises';
import { logAction } from '../../utils/logger.js';
import { logDebug, logError, logWarn, logInfo } from '../../utils/logger.js';
import config from '../../config/server.config.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import hostMonitoringManager from '../../utils/hostMonitoringManager.js';
import { executeShellCommand } from '../../utils/shell.js';
import notificationService from '../../utils/notificationService.js';

const router = express.Router();

/**
 * Health check endpoint
 * GET /api/health
 */
router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

/**
 * Readiness check endpoint
 * GET /api/health/ready
 */
let readyCache = { at: 0, checks: null };

router.get('/ready', async (req, res) => {
  const checks = {
    logsDir: false,
    lsf: false,
    notifications: true
  };

  // Cache the probe so anonymous callers cannot spawn bhosts on every request.
  if (readyCache.checks && Date.now() - readyCache.at < 10000) {
    return res.status(readyCache.checks.logsDir && readyCache.checks.lsf ? 200 : 503).json({
      status: readyCache.checks.logsDir && readyCache.checks.lsf ? 'ready' : 'degraded',
      checks: readyCache.checks,
      timestamp: new Date().toISOString()
    });
  }

  try {
    await fs.access(config.logs.directory);
    checks.logsDir = true;
  } catch {
    checks.logsDir = false;
  }

  try {
    const lsfCheck = await Promise.race([
      executeShellCommand('bhosts -w -noheader | head -n 1', { timeoutMs: 3000 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('LSF check timeout')), 3000))
    ]);
    checks.lsf = Boolean(lsfCheck);
  } catch {
    checks.lsf = false;
  }

  readyCache = { at: Date.now(), checks };

  const allOk = checks.logsDir && checks.lsf;

  res.status(allOk ? 200 : 503).json({
    status: allOk ? 'ready' : 'degraded',
    checks,
    timestamp: new Date().toISOString()
  });
});

/**
 * Notification system health endpoint
 * GET /api/health/notifications
 */
router.get('/notifications', requireAuth, (req, res) => {
  const stats = notificationService.getNotificationStats();
  res.json({
    status: 'ok',
    channels: {
      webhook: Boolean(config.webhook?.enabled),
      email: Boolean(config.email?.enabled)
    },
    stats,
    timestamp: new Date().toISOString()
  });
});

/**
 * Tower Automation callback endpoint (temporary location)
 * POST /api/health/tower/callback
 */
router.post('/tower/callback', (req, res, next) => {
  const expectedToken = config.tower?.callbackToken;
  const providedToken = typeof req.get('x-callback-token') === 'string' && req.get('x-callback-token')
    ? req.get('x-callback-token')
    : (typeof req.query.token === 'string' ? req.query.token : '');

  if (!config.tower?.enabled) {
    return res.status(503).json({ error: 'Tower integration is disabled' });
  }

  if (
    !expectedToken ||
    !providedToken ||
    providedToken.length !== expectedToken.length ||
    !crypto.timingSafeEqual(Buffer.from(providedToken), Buffer.from(expectedToken))
  ) {
    return res.status(401).json({ error: 'Unauthorized callback' });
  }

  next();
}, async (req, res) => {
  try {
    const callbackData = req.body;

    // Log the callback for debugging (file only, not console)
    logDebug('📡 Received Tower callback:', callbackData);

    // Extract relevant information from Tower's actual callback format
    const {
      host,
      changed,
      elapsed,
      rebooted,
      failed,
      tower_JOBID,  // Ansible callback format
      // Legacy format support
      id,
      workflow_job,
      extra_vars,
      status
    } = callbackData;

    // Determine the target host and job ID
    let targetHost = 'unknown';
    let workflowJobId = 'unknown';

    if (host) {
      // New Tower format
      const hostDomain = config.cluster?.hostDomain || '';
      targetHost = hostDomain && host.endsWith(`.${hostDomain}`)
        ? host.slice(0, -(hostDomain.length + 1))
        : host; // Clean hostname
      // We don't get job ID in the new format, that's OK
    } else if (extra_vars) {
      // Legacy format support
      let parsedExtraVars = {};
      try {
        if (typeof extra_vars === 'string') {
          parsedExtraVars = JSON.parse(extra_vars);
        } else {
          parsedExtraVars = extra_vars || {};
        }
        targetHost = parsedExtraVars.target_host || 'unknown';
      } catch (parseError) {
        logWarn('⚠️ Could not parse extra_vars:', extra_vars);
      }
    }

    workflowJobId = tower_JOBID || workflow_job || id || 'unknown';

    // Log the Tower workflow status based on actual callback format
    let logMessage = '';
    let logLevel = 'INFO';

    if (host && typeof rebooted !== 'undefined') {
      // New Tower callback format
      if (failed) {
        logMessage = `Tower reboot failed for host ${targetHost} (elapsed: ${elapsed}s)`;
        logLevel = 'ERROR';
      } else if (rebooted && changed) {
        logMessage = `Tower reboot completed successfully for host ${targetHost} (elapsed: ${elapsed}s)`;
        logLevel = 'SUCCESS';
      } else if (rebooted && !changed) {
        logMessage = `Tower reboot completed for host ${targetHost} but no changes detected (elapsed: ${elapsed}s)`;
        logLevel = 'WARN';
      } else {
        logMessage = `Tower callback received for host ${targetHost} - rebooted: ${rebooted}, changed: ${changed} (elapsed: ${elapsed}s)`;
        logLevel = 'INFO';
      }
    } else if (status) {
      // Legacy format support
      switch (status) {
        case 'pending':
          logMessage = `Tower workflow ${workflowJobId} is pending for host ${targetHost}`;
          break;
        case 'successful':
          logMessage = `Tower workflow ${workflowJobId} completed successfully for host ${targetHost}`;
          logLevel = 'SUCCESS';
          break;
        case 'failed':
          logMessage = `Tower workflow ${workflowJobId} failed for host ${targetHost}`;
          logLevel = 'ERROR';
          break;
        default:
          logMessage = `Tower workflow ${workflowJobId} status: ${status} for host ${targetHost}`;
      }
    } else {
      logMessage = `Tower callback received for host ${targetHost} with unknown format`;
      logLevel = 'WARN';
    }

    // Log to our system
    await logAction(
      targetHost,
      'tower_callback',
      'tower-system',
      `${logLevel} - ${logMessage}`
    );

    // Handle successful reboot callback
    if (host && rebooted && !failed) {
      const session = hostMonitoringManager.getSession(targetHost);

      if (session) {
        session.towerJobId = workflowJobId;
        session.towerStatus = 'successful';
        session.towerElapsed = typeof elapsed === 'number' ? elapsed : session.towerElapsed;
        session.towerFinishedAt = new Date().toISOString();
        session.towerLastCheckedAt = new Date().toISOString();
        session.towerCallbackReceivedAt = new Date().toISOString();
      }

      if (session && session.shouldOpen === false) {
        session.towerJobId = workflowJobId;
        session.towerElapsed = elapsed;
        await hostMonitoringManager.sendCompletionNotification(
          session,
          `completed. ${targetHost} was rebooted (Tower Job: ${workflowJobId}, reboot: ${elapsed}s) and remains closed (reopen disabled).`
        );
        hostMonitoringManager.finalizeSession(targetHost, 'completed');
        logInfo(`Reboot completed for ${targetHost}; reopen disabled, session finalized.`);
      } else {
        // Schedule the reopen operation via the monitoring manager (persists across restarts)
        const lsfDelay = config.tower.lsfInitializationDelay || (6 * 60 * 1000);
        const scheduled = hostMonitoringManager.scheduleReopen(targetHost, workflowJobId, elapsed, lsfDelay);

        if (scheduled) {
          logDebug(`🔄 Tower confirms ${targetHost} was rebooted successfully (Job: ${workflowJobId}, elapsed: ${elapsed}s). Reopen scheduled in ${lsfDelay / 1000}s.`);
        } else {
          logWarn(`⚠️ Could not schedule reopen for ${targetHost} - session not found`);
        }
      }

      // No intermediate message - the master loop will handle the reopen and send notification
    } else if (host && failed) {
      // Handle failed reboot callback
      await logAction(
        targetHost,
        'monitor_complete',
        'system',
        `Host monitoring completed but Tower reboot failed after ${elapsed}s. Please check host status manually.`,
        true // Force email notification
      );
    }

    // Store callback data for potential future use
    const displayStatus = host ? (rebooted ? 'rebooted' : 'callback') : (status || 'unknown');
    logDebug(`📋 Tower callback processed: ${targetHost} - ${displayStatus}`);

    // Respond to Tower that we received the callback
    res.status(200).json({
      message: 'Callback received successfully',
      job_id: workflowJobId,
      target_host: targetHost,
      status: displayStatus,
      rebooted: rebooted || false,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logError('❌ Error processing Tower callback:', error);

    // Still respond with 200 to avoid Tower retries
    res.status(200).json({
      message: 'Callback received with errors',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * Health check endpoint for Tower callbacks
 * GET /api/health/tower/callback/health
 */
router.get('/tower/callback/health', (req, res) => {
  res.status(200).json({
    message: 'Tower callback endpoint is healthy',
    timestamp: new Date().toISOString()
  });
});

export default router; 
