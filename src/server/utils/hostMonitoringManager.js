/**
 * Host Monitoring Manager - Stateless Single-Loop Design
 * 
 * Architecture:
 * - ONE master loop checks ALL hosts every 60 seconds
 * - JSON file (monitoring-state.json) is the source of truth
 * - Service restarts just resume the loop - state persists on disk
 * - No per-host intervals to lose or recreate
 */

import fs from 'fs';
import path from 'path';
import { monitoringConflict, sameLsfHost } from './monitoringPolicy.js';
import https from 'https';
import { logInfo, logDebug, logWarn, logError } from './logger.js';
import config from '../config/server.config.js';
import notificationService from './notificationService.js';
import { NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationConstants.js';
import { getHostStatus, adminOpenHost } from './lsfCommands.js';

const MONITORING_STATE_FILE = path.join(config.storage?.dataDir || path.join(process.cwd(), 'data'), 'monitoring-state.json');
const MONITORING_HISTORY_FILE = path.join(config.storage?.dataDir || path.join(process.cwd(), 'data'), 'monitoring-history.json');
const MONITORING_TIMEOUT = Number(process.env.MONITORING_TIMEOUT_MS) || 14 * 24 * 60 * 60 * 1000; // default 14 days
const CHECK_INTERVAL = 60000; // 60 seconds

/**
 * Host Monitoring Session Class
 * Represents a single host monitoring session with metadata and state
 */
export class MonitoringSession {
  constructor(host, user, reason, shouldReboot = false, shouldOpen = true) {
    this.id = this.generateId();
    this.host = host;
    this.user = user;
    this.reason = reason;
    this.shouldReboot = shouldReboot;
    this.shouldOpen = shouldOpen;
    this.startTime = new Date();
    this.lastCheckTime = new Date();
    this.status = 'active'; // active, rebooting, completed, failed, timeout
    this.jobCount = null;
    this.errorCount = 0;
    this.maxErrors = 5;
    this.towerJobId = null;     // Tower workflow job ID (set when reboot triggered)
    this.towerStatus = null;    // Last known Tower workflow status
    this.towerElapsed = null;   // Tower reboot elapsed time in seconds
    this.towerSubmittedAt = null;
    this.towerStartedAt = null;
    this.towerFinishedAt = null;
    this.towerLastCheckedAt = null;
    this.towerJobExplanation = null;
    this.towerCallbackReceivedAt = null;
    this.reopenAt = null;       // Earliest reopen time after controller confirmation
  }

  generateId() {
    return `monitor_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  toJSON() {
    return {
      id: this.id,
      host: this.host,
      user: this.user,
      reason: this.reason,
      shouldReboot: this.shouldReboot,
      shouldOpen: this.shouldOpen,
      startTime: this.startTime.toISOString(),
      lastCheckTime: this.lastCheckTime.toISOString(),
      status: this.status,
      jobCount: this.jobCount,
      errorCount: this.errorCount,
      towerJobId: this.towerJobId,
      towerStatus: this.towerStatus,
      towerElapsed: this.towerElapsed,
      towerSubmittedAt: this.towerSubmittedAt,
      towerStartedAt: this.towerStartedAt,
      towerFinishedAt: this.towerFinishedAt,
      towerLastCheckedAt: this.towerLastCheckedAt,
      towerJobExplanation: this.towerJobExplanation,
      towerCallbackReceivedAt: this.towerCallbackReceivedAt,
      reopenAt: this.reopenAt
    };
  }

  static fromJSON(data) {
    const session = new MonitoringSession(
      data.host,
      data.user,
      data.reason,
      data.shouldReboot,
      data.shouldOpen !== undefined ? data.shouldOpen : true
    );
    session.id = data.id;
    session.startTime = new Date(data.startTime);
    session.lastCheckTime = new Date(data.lastCheckTime);
    session.status = data.status;
    session.jobCount = data.jobCount;
    session.errorCount = data.errorCount || 0;
    session.towerJobId = data.towerJobId || null;
    session.towerStatus = data.towerStatus || null;
    session.towerElapsed = data.towerElapsed || null;
    session.towerSubmittedAt = data.towerSubmittedAt || null;
    session.towerStartedAt = data.towerStartedAt || null;
    session.towerFinishedAt = data.towerFinishedAt || null;
    session.towerLastCheckedAt = data.towerLastCheckedAt || null;
    session.towerJobExplanation = data.towerJobExplanation || null;
    session.towerCallbackReceivedAt = data.towerCallbackReceivedAt || null;
    session.reopenAt = data.reopenAt || null;
    return session;
  }

  isExpired() {
    return Date.now() - this.startTime.getTime() > MONITORING_TIMEOUT;
  }

  canRetry() {
    return this.errorCount < this.maxErrors;
  }

  recordError() {
    this.errorCount++;
    if (!this.canRetry()) {
      this.status = 'failed';
    }
  }
}

/**
 * Host Monitoring Manager Class
 * Single-loop design - one interval checks all hosts
 */
export class HostMonitoringManager {
  constructor() {
    this.sessions = new Map();
    this.sessionHistory = new Map();
    this.maxHistorySize = 1000;
    this.masterLoopInterval = null;
    this.isProcessing = false; // Prevent race conditions

    this.ensureDataDirectory();
    this.loadHistory();
    this.loadState();
    this.startMasterLoop();
  }

  /**
   * Start a new monitoring session for a host
   */
  startMonitoring(host, user, reason, shouldReboot = false, forceRestart = false, options = {}) {
    const shouldOpen = options.openAfterReboot ?? true;
    const existing = this.getSession(host);
    const conflict = monitoringConflict(existing, shouldReboot, shouldOpen);
    if (conflict) throw new Error(`${host}: ${conflict}`);
    if (existing) {
      if (!forceRestart) throw new Error(`Monitoring already active for host ${host}`);
      this.clearCallbackTimeout(existing.host);
      this.sessions.delete(existing.host);
      existing.status = 'cancelled';
      this.moveToHistory(existing);
    }

    const session = new MonitoringSession(host, user, reason, shouldReboot, shouldOpen);
    this.sessions.set(host, session);

    // Save state immediately
    this.saveState();

    logInfo(`Started monitoring session ${session.id} for host ${host} (shouldReboot: ${shouldReboot}, shouldOpen: ${shouldOpen})`);
    notificationService.sendNotification(
      NOTIFICATION_TYPES.INFO,
      {
        message: `Started monitoring session for host ${host}`,
        details: `User: ${user}, Reason: ${reason}, Reboot: ${shouldReboot}, Reopen: ${shouldOpen}`
      },
      NOTIFICATION_PRIORITIES.LOW
    );


    return session.id;
  }

  /**
   * Stop monitoring for a specific host
   */
  stopMonitoring(host) {
    const session = this.getSession(host);
    if (!session) {
      throw new Error(`No monitoring session found for host ${host}`);
    }

    this.finalizeSession(session, 'cancelled');
    return true;
  }

  /**
   * Start the master loop - ONE interval checks ALL hosts
   */
  startMasterLoop() {
    if (this.masterLoopInterval) {
      logWarn('Master loop already running');
      return;
    }

    logInfo(`Starting master monitoring loop (${CHECK_INTERVAL / 1000}s interval)`);

    // Run immediately on startup, then every CHECK_INTERVAL
    this.runMonitoringCycle();

    this.masterLoopInterval = setInterval(() => {
      this.runMonitoringCycle();
    }, CHECK_INTERVAL);
  }

  /**
   * Stop the master loop
   */
  stopMasterLoop() {
    if (this.masterLoopInterval) {
      clearInterval(this.masterLoopInterval);
      this.masterLoopInterval = null;
      logInfo('Master monitoring loop stopped');
    }
  }

  /**
   * Run one monitoring cycle - check ALL active sessions
   */
  async runMonitoringCycle() {
    // Prevent concurrent processing
    if (this.isProcessing) {
      logDebug('Monitoring cycle already in progress, skipping');
      return;
    }

    this.isProcessing = true;

    try {
      this.cleanupExpiredSessions();

      // Process sessions that need status checks (active monitoring)
      const activeSessions = Array.from(this.sessions.values()).filter(s => s.status === 'active');

      if (activeSessions.length > 0) {
        logDebug(`Monitoring cycle: checking ${activeSessions.length} active session(s)`);

        for (const session of activeSessions) {
          try {
            await this.checkHostStatus(session);
          } catch (error) {
            if (!this.isCurrent(session, 'active')) continue;
            logError(`Error checking host ${session.host}:`, error);
            session.recordError();

            if (!session.canRetry()) {
              await this.handleMonitoringFailure(session);
            } else {
              // Save the error count update
              this.saveState();
            }
          }
        }
      }

      // Confirm the original workflow again when a saved reopen becomes due.
      const rebootingSessions = Array.from(this.sessions.values()).filter(
        s => s.status === 'rebooting' && (!s.reopenAt || Date.now() >= s.reopenAt)
      );

      for (const session of rebootingSessions) {
        try {
          await this.reconcileRebootSession(session);
        } catch (error) {
          logError(`Error reconciling Tower reboot for ${session.host}:`, error);
        }
      }

      // Check for expired sessions
      this.cleanupExpiredSessions();

    } catch (error) {
      logError('Error in monitoring cycle:', error);
    } finally {
      this.isProcessing = false;
    }
  }

  // An operator can cancel or replace a session while LSF or Tower is responding.
  isCurrent(session, status) {
    return this.sessions.get(session.host) === session && session.status === status && !session.isExpired();
  }

  /**
   * Check the status of a monitored host
   */
  async checkHostStatus(session) {
    if (!this.isCurrent(session, 'active')) return;
    const hostStatus = await getHostStatus(session.host);
    if (!this.isCurrent(session, 'active')) return;
    if (hostStatus.running === 0 && hostStatus.status !== 'closed_Adm') {
      throw new Error(`Expected closed_Adm for ${session.host}, got ${hostStatus.status}`);
    }

    // Track running jobs (not total jobs including suspended)
    session.jobCount = hostStatus.running;
    session.lastCheckTime = new Date();
    session.errorCount = 0; // Reset error count on success

    logDebug(`Host ${session.host} running jobs: ${hostStatus.running} (${hostStatus.status})`);

    // Save state after every successful check
    this.saveState();

    // Check if monitoring is complete
    if (hostStatus.running === 0) {
      await this.completeMonitoring(session);
    }
  }

  /**
   * Process a pending reopen - called by master loop when reopenAt time is reached
   */
  async processReopen(session) {
    if (!this.isCurrent(session, 'rebooting') || !session.shouldOpen ||
        session.towerStatus !== 'successful' || !session.reopenAt || Date.now() < session.reopenAt) return;

    try {
      await adminOpenHost(session.host);
      // A newly opened host can reach a load or slot limit before the next check.
      let finalStatus;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!this.isCurrent(session, 'rebooting')) return;
        await new Promise(resolve => setTimeout(resolve, 10000));
        if (!this.isCurrent(session, 'rebooting')) return;
        const hostStatus = await getHostStatus(session.host);
        if (!this.isCurrent(session, 'rebooting')) return;
        finalStatus = hostStatus.status;
        if (['ok', 'closed_Full', 'closed_Busy'].includes(finalStatus)) {
          this.finalizeSession(session, 'completed');
          await this.sendCompletionNotification(session,
            `completed. ${session.host} rebooted (Tower job ${session.towerJobId}) and reopened. Status: ${finalStatus}.`);
          return;
        }
      }
      throw new Error(`Unexpected LSF status: ${finalStatus ?? 'unknown'}`);
    } catch (error) {
      if (!this.isCurrent(session, 'rebooting')) return;
      logError(`Could not verify reopen for ${session.host}:`, error);
      this.finalizeSession(session, 'failed');
      await this.sendCompletionNotification(session,
        `could not verify reopen after reboot: ${error.message}. Check LSF before reopening manually.`);
    }
  }

  /**
   * Reconcile a rebooting session against Tower job state.
   * This lets monitoring recover after restarts or delayed/missing callbacks.
   */
  async reconcileRebootSession(session) {
    if (!this.isCurrent(session, 'rebooting')) return;
    if (!/^[1-9][0-9]*$/.test(String(session.towerJobId))) {
      logWarn(`Rebooting session for ${session.host} has no valid Tower job ID. Verify the workflow manually.`);
      return;
    }

    const jobId = session.towerJobId;
    const towerJob = await this.getTowerWorkflowJob(jobId);
    if (!this.isCurrent(session, 'rebooting') || jobId !== session.towerJobId) return;
    if (String(towerJob.id) !== String(jobId)) {
      throw new Error(`Tower did not return the tracked workflow ${jobId} for ${session.host}`);
    }

    session.lastCheckTime = new Date();
    session.towerStatus = towerJob.status || session.towerStatus;
    session.towerElapsed = towerJob.elapsed ?? session.towerElapsed;
    session.towerStartedAt = towerJob.started || session.towerStartedAt;
    session.towerFinishedAt = towerJob.finished || session.towerFinishedAt;
    session.towerLastCheckedAt = new Date().toISOString();
    session.towerJobExplanation = towerJob.jobExplanation || session.towerJobExplanation;
    this.saveState();

    if (['pending', 'waiting', 'new', 'running', 'canceling'].includes(towerJob.status)) {
      logDebug(`Tower job ${session.towerJobId} for ${session.host} is ${towerJob.status}${towerJob.jobExplanation ? ` (${towerJob.jobExplanation})` : ''}`);
      return;
    }

    if (towerJob.status === 'successful') {
      if (session.shouldOpen === false) {
        this.finalizeSession(session, 'completed');
        await this.sendCompletionNotification(
          session,
          `completed. ${session.host} was rebooted (Tower Job: ${session.towerJobId}, reboot: ${session.towerElapsed ?? 'n/a'}s) and remains closed (reopen disabled).`
        );
        logInfo(`Tower job ${session.towerJobId} completed for ${session.host}; reopen disabled, session finalized.`);
        return;
      }

      const lsfDelay = config.tower.lsfInitializationDelay || (6 * 60 * 1000);
      const finishedAtMs = Date.parse(towerJob.finished);
      const reopenAt = Number.isFinite(finishedAtMs)
        ? finishedAtMs + lsfDelay
        : session.reopenAt || Date.now() + lsfDelay;
      if (session.reopenAt !== reopenAt) {
        session.reopenAt = reopenAt;
        this.saveState();
        logInfo(`Tower confirmed workflow ${jobId} for ${session.host}, reopen due at ${new Date(reopenAt).toISOString()}`);
      }

      if (Date.now() >= reopenAt) {
        await this.processReopen(session);
      }
      return;
    }

    if (['failed', 'error', 'canceled'].includes(towerJob.status)) {
      this.finalizeSession(session, 'failed');
      const failureDetail = towerJob.jobExplanation ? ` (${towerJob.jobExplanation})` : '';
      await this.sendCompletionNotification(
        session,
        `completed but Tower reboot ${towerJob.status}${failureDetail}. Please verify host status manually.`
      );
      logWarn(`Tower job ${session.towerJobId} for ${session.host} ended with status ${towerJob.status}${failureDetail}`);
      return;
    }

    logWarn(`Tower job ${session.towerJobId} for ${session.host} returned unexpected status "${towerJob.status}"`);
  }

  /**
   * Complete monitoring when host is empty
   */
  async completeMonitoring(session) {
    if (!this.isCurrent(session, 'active')) return;
    logInfo(`Host ${session.host} is now empty - monitoring complete`);

    // Execute reboot if requested
    if (session.shouldReboot) {
      try {
        // Keep session active with 'rebooting' status so UI shows it's in progress
        session.status = 'rebooting';
        session.jobCount = 0;
        this.saveState();

        const towerResult = await this.executeReboot(session);
        if (!this.isCurrent(session, 'rebooting')) {
          logWarn(`Tower job ${towerResult.workflowJobId} was submitted for ${session.host} after local tracking ended. Verify it in Tower.`);
          return;
        }

        // Store the Tower job ID in the session for reference
        session.towerJobId = towerResult.workflowJobId;
        session.towerStatus = towerResult.status || 'pending';
        session.towerSubmittedAt = towerResult.created || new Date().toISOString();
        session.towerLastCheckedAt = new Date().toISOString();
        session.towerJobExplanation = towerResult.jobExplanation || null;
        this.saveState();

        logInfo(`Tower reboot job ${towerResult.workflowJobId} submitted for ${session.host}. Waiting for callback or Tower reconciliation.`);
        return;
      } catch (rebootError) {
        if (!this.isCurrent(session, 'rebooting')) return;
        logError(`Error during Tower reboot process for ${session.host}:`, rebootError);
        this.finalizeSession(session, 'failed');
        await this.sendCompletionNotification(session, `completed but reboot failed: ${rebootError.message}`);
        return;
      }

    } else {
      // No reboot requested - host remains closed
      this.finalizeSession(session, 'completed');
      logInfo(`Monitoring complete for ${session.host}. Host remaining closed (no reboot requested).`);
      await this.sendCompletionNotification(session, 'completed. Host remains closed (no reboot requested).');
    }
  }

  /**
   * Execute reboot for a host via Tower
   */
  async executeReboot(session) {
    if (!config.tower.enabled) {
      throw new Error('Tower Automation is not enabled');
    }

    const hostDomain = config.cluster?.hostDomain || '';
    const fullHostname = session.host.includes('.') || !hostDomain
      ? session.host
      : `${session.host}.${hostDomain}`;

    const towerUrl = `${config.tower.baseUrl}${config.tower.apiPrefix}/workflow_job_templates/${config.tower.workflowTemplateId}/launch/`;

    const payload = {
      extra_vars: {
        target_host: fullHostname,
        callback_url: config.tower.callbackUrl
      }
    };

    const postData = JSON.stringify(payload);

    const options = {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.tower.token}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      },
      timeout: config.tower.timeout,
      rejectUnauthorized: !config.tower.insecureSkipTlsVerify
    };

    return new Promise((resolve, reject) => {
      logInfo(`Triggering Tower reboot request for ${fullHostname}...`);

      const req = https.request(towerUrl, options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          try {
            const response = JSON.parse(responseData);

            if (res.statusCode >= 200 && res.statusCode < 300) {
              logInfo(`Tower reboot request successful for ${fullHostname}`);
              logDebug(`Workflow Job ID: ${response.workflow_job || response.id}`);

              resolve({
                success: true,
                workflowJobId: response.workflow_job || response.id,
                status: response.status,
                created: response.created || null,
                jobExplanation: response.job_explanation || '',
                message: `Tower reboot job initiated (Job ID: ${response.workflow_job || response.id})`
              });
            } else {
              logError(`Tower API error (${res.statusCode}):`, responseData);
              reject(new Error(`Tower API returned ${res.statusCode}: ${responseData}`));
            }
          } catch (parseError) {
            logError('Error parsing Tower API response:', parseError);
            reject(new Error(`Invalid JSON response from Tower API: ${responseData}`));
          }
        });
      });

      req.on('error', (error) => {
        logError(`Tower API request failed for ${fullHostname}:`, error);
        reject(new Error(`Tower API request failed: ${error.message}`));
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error(`Tower API request timed out after ${config.tower.timeout}ms`));
      });

      req.write(postData);
      req.end();
    });
  }

  /**
   * Read the current Tower workflow state for a submitted reboot job.
   */
  async getTowerWorkflowJob(workflowJobId) {
    if (!config.tower.enabled) {
      throw new Error('Tower Automation is not enabled');
    }

    const towerUrl = `${config.tower.baseUrl}${config.tower.apiPrefix}/workflow_jobs/${workflowJobId}/`;

    const options = {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${config.tower.token}`,
        'Content-Type': 'application/json'
      },
      timeout: config.tower.timeout,
      rejectUnauthorized: !config.tower.insecureSkipTlsVerify
    };

    return new Promise((resolve, reject) => {
      const req = https.request(towerUrl, options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          try {
            const response = JSON.parse(responseData);

            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({
                id: response.id,
                status: response.status,
                started: response.started || null,
                finished: response.finished || null,
                elapsed: typeof response.elapsed === 'number' ? response.elapsed : null,
                jobExplanation: response.job_explanation || ''
              });
            } else {
              reject(new Error(`Tower workflow ${workflowJobId} returned ${res.statusCode}: ${responseData}`));
            }
          } catch (parseError) {
            reject(new Error(`Invalid JSON response from Tower workflow ${workflowJobId}: ${responseData}`));
          }
        });
      });

      req.on('error', (error) => {
        reject(new Error(`Tower workflow ${workflowJobId} request failed: ${error.message}`));
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error(`Tower workflow ${workflowJobId} request timed out after ${config.tower.timeout}ms`));
      });

      req.end();
    });
  }

  /**
   * Handle monitoring failure
   */
  async handleMonitoringFailure(session) {
    logError(`Monitoring failed for host ${session.host} after ${session.errorCount} errors`);

    this.finalizeSession(session, 'failed');

    await this.sendCompletionNotification(session, `failed after ${session.errorCount} errors`);
  }

  /**
   * Send completion notification
   */
  async sendCompletionNotification(session, result) {
    notificationService.sendNotification(
      NOTIFICATION_TYPES.ACTION,
      {
        action: 'monitor_complete',
        host: session.host,
        user: session.user,
        result: `Host monitoring ${result}`,
        isError: session.status === 'failed'
      },
      NOTIFICATION_PRIORITIES.HIGH
    );
  }

  /**
   * Finalize a session - move to history and remove from active sessions
   * Only the session that initiated the operation can finish it.
   */
  finalizeSession(session, status = 'completed') {
    const host = session.host;
    if (this.sessions.get(host) !== session) return;
    this.clearCallbackTimeout(host);
    session.status = status;
    this.moveToHistory(session);
    this.sessions.delete(host);
    this.saveState();
    logInfo(`Finalized monitoring session for ${host} with status: ${status}`);
  }

  /**
   * Helper to clear any pending Tower callback timeout for a host
   */
  clearCallbackTimeout(host) {
    if (global.towerCallbackTimeouts && global.towerCallbackTimeouts.has(host)) {
      clearTimeout(global.towerCallbackTimeouts.get(host));
      global.towerCallbackTimeouts.delete(host);
      logDebug(`Cleared pending Tower callback timeout for ${host}`);
    }
  }

  /**
   * Get active monitoring sessions
   */
  getActiveSessions() {
    return Array.from(this.sessions.values());
  }

  /**
   * Get monitoring session by host
   */
  getSession(host) {
    if (this.sessions.has(host)) return this.sessions.get(host);
    const matches = this.getActiveSessions().filter(session => sameLsfHost(session.host, host));
    if (matches.length > 1) throw new Error(`Ambiguous monitoring host ${host}. Use a qualified name.`);
    return matches[0];
  }

  /**
   * Get monitoring statistics
   */
  getStats() {
    const sessions = this.getActiveSessions();
    const history = Array.from(this.sessionHistory.values());

    return {
      active: sessions.length,
      completed: history.filter(s => s.status === 'completed').length,
      failed: history.filter(s => s.status === 'failed').length,
      timeout: history.filter(s => s.status === 'timeout').length,
      total: history.length,
      recent: history.slice(-10).reverse()
    };
  }

  /**
   * Move session to history
   */
  moveToHistory(session) {
    if (this.sessionHistory.size >= this.maxHistorySize) {
      // Remove oldest entries
      const entries = Array.from(this.sessionHistory.entries());
      const toRemove = entries.slice(0, Math.floor(this.maxHistorySize * 0.1));
      toRemove.forEach(([key]) => this.sessionHistory.delete(key));
    }

    this.sessionHistory.set(session.id, session);
    this.saveHistory();
  }

  /**
   * Load monitoring state from file
   */
  loadState() {
    try {
      if (!fs.existsSync(MONITORING_STATE_FILE)) {
        logInfo('No monitoring state file found, starting fresh');
        return;
      }

      const data = fs.readFileSync(MONITORING_STATE_FILE, 'utf8');
      const state = JSON.parse(data);

      const restoredCount = { total: 0, active: 0, expired: 0 };

      for (const [host, sessionData] of Object.entries(state.sessions || {})) {
        try {
          const session = MonitoringSession.fromJSON(sessionData);
          restoredCount.total++;

          if (!session.isExpired() && (session.status === 'active' || session.status === 'rebooting')) {
            if (host !== session.host) throw new Error('Saved host does not match its session');
            this.sessions.set(host, session);
            restoredCount.active++;
            logInfo(`Restored monitoring session for ${host} (status: ${session.status}, shouldReboot: ${session.shouldReboot}, shouldOpen: ${session.shouldOpen}, user: ${session.user}, reason: ${session.reason})`);
          } else {
            restoredCount.expired++;
            logWarn(`Session for ${host} expired or inactive (status: ${session.status}) - moving to history`);
            this.moveToHistory(session);
          }
        } catch (error) {
          logError(`Error restoring session for host ${host}:`, error);
        }
      }

      // Legacy files may contain two plans for the same machine. Fail both
      // before the first cycle, including a pending reopen, without choosing a winner.
      const restored = this.getActiveSessions();
      const duplicates = restored.filter(session =>
        restored.some(other => other !== session && sameLsfHost(session.host, other.host)));
      for (const session of duplicates) {
        logError(`Conflicting saved monitoring plans for ${session.host}. Verify LSF and Tower manually.`);
        this.sessions.delete(session.host);
        session.status = 'failed';
        this.moveToHistory(session);
        restoredCount.active--;
      }
      if (duplicates.length || restoredCount.expired) this.saveState();

      if (restoredCount.total > 0) {
        logInfo(`Session restore complete: ${restoredCount.active} active, ${restoredCount.expired} expired/inactive out of ${restoredCount.total} total`);
      }
    } catch (error) {
      logError('Error loading monitoring state:', error);
    }
  }

  /**
   * Load history from file
   */
  loadHistory() {
    try {
      if (!fs.existsSync(MONITORING_HISTORY_FILE)) {
        return;
      }

      const data = fs.readFileSync(MONITORING_HISTORY_FILE, 'utf8');
      const history = JSON.parse(data);

      for (const sessionData of (history.sessions || [])) {
        try {
          const session = MonitoringSession.fromJSON(sessionData);
          this.sessionHistory.set(session.id, session);
        } catch (error) {
          logDebug(`Error restoring history session: ${error.message}`);
        }
      }
    } catch (error) {
      logDebug('Error loading monitoring history:', error.message);
    }
  }

  /**
   * Save monitoring state to file
   */
  saveState() {
    try {
      const state = {
        timestamp: new Date().toISOString(),
        sessions: {}
      };

      for (const [host, session] of this.sessions) {
        state.sessions[host] = session.toJSON();
      }

      // Write atomically
      const tempFile = MONITORING_STATE_FILE + '.tmp';
      fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), { mode: 0o600 });
      fs.renameSync(tempFile, MONITORING_STATE_FILE);
    } catch (error) {
      logError('Error saving monitoring state:', error);
    }
  }

  /**
   * Save monitoring history to file
   */
  saveHistory() {
    try {
      const history = {
        timestamp: new Date().toISOString(),
        sessions: Array.from(this.sessionHistory.values()).map(s => s.toJSON())
      };

      // Write atomically
      const tempFile = MONITORING_HISTORY_FILE + '.tmp';
      fs.writeFileSync(tempFile, JSON.stringify(history, null, 2), { mode: 0o600 });
      fs.renameSync(tempFile, MONITORING_HISTORY_FILE);
    } catch (error) {
      logError('Error saving monitoring history:', error);
    }
  }

  /**
   * Ensure data directory exists
   */
  ensureDataDirectory() {
    const dataDir = path.dirname(MONITORING_STATE_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }

  /**
   * Clean up expired monitoring sessions
   */
  cleanupExpiredSessions() {
    const expiredHosts = [];

    for (const [host, session] of this.sessions) {
      if (session.isExpired()) {
        session.status = 'timeout';
        this.moveToHistory(session);
        this.sessions.delete(host);
        expiredHosts.push(host);

        // Send timeout notification
        this.sendCompletionNotification(session, 'monitoring timeout after ' + MONITORING_TIMEOUT + ' ms');
      }
    }

    if (expiredHosts.length > 0) {
      logInfo(`Cleaned up ${expiredHosts.length} expired monitoring sessions: ${expiredHosts.join(', ')}`);
      this.saveState();
    }
  }

  /**
   * Stop all monitoring sessions
   */
  stopAllMonitoring() {
    const hosts = Array.from(this.sessions.keys());

    for (const host of hosts) {
      try {
        this.stopMonitoring(host);
      } catch (error) {
        logError(`Error stopping monitoring for ${host}:`, error);
      }
    }

    return hosts.length;
  }

  /**
   * Get monitoring status
   */
  getStatus() {
    return {
      active: this.sessions.size,
      running: this.masterLoopInterval !== null,
      checkInterval: CHECK_INTERVAL,
      stats: this.getStats()
    };
  }
}

// Create TRUE singleton using global reference to prevent multiple instances
// This is necessary because ES modules can be loaded multiple times with different import paths
const GLOBAL_KEY = '__HOST_MONITORING_MANAGER_SINGLETON__';

let hostMonitoringManager;

if (global[GLOBAL_KEY]) {
  logWarn('HostMonitoringManager already instantiated! Using existing instance.');
  hostMonitoringManager = global[GLOBAL_KEY];
} else {
  logInfo('Creating HostMonitoringManager singleton instance');
  hostMonitoringManager = new HostMonitoringManager();
  global[GLOBAL_KEY] = hostMonitoringManager;
}

export default hostMonitoringManager;
