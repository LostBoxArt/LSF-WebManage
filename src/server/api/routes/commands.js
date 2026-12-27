import express from 'express';
import commandService from '../../services/command.service.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireApiKey, rateLimitApiKey } from '../../middleware/apiKey.middleware.js';
import { startHostMonitoring, stopHostMonitoring, getMonitoringStatus } from '../../utils/hostMonitor.js';
import hostMonitoringManager from '../../utils/hostMonitoringManager.js';
import { queryBjobs } from '../../utils/lsfCommands.js';
import { getAllQueuesStatus } from '../../utils/lsfCommands.js';
import { logAction, logDebug, logError, logWarn } from '../../utils/logger.js';
import { executeShellCommand } from '../../utils/shell.js';
import config from '../../config/server.config.js';
import { getLatestPowerUsage, normalizePowerUsageHostname } from '../../utils/powerUsageStore.js';
import { refreshPowerUsageReport } from '../../utils/powerUsageRefresh.js';
import { parseClosedHostsOutput } from '../../utils/hostData.js';

const router = express.Router();

const serializeMonitoringSession = (session) => {
  if (!session) {
    return null;
  }

  if (typeof session.toJSON === 'function') {
    return session.toJSON();
  }

  return {
    ...session,
    startTime: session.startTime instanceof Date ? session.startTime.toISOString() : session.startTime,
    lastCheckTime: session.lastCheckTime instanceof Date ? session.lastCheckTime.toISOString() : session.lastCheckTime
  };
};

const serializeMonitoringStats = (stats = {}) => ({
  ...stats,
  recent: Array.isArray(stats.recent) ? stats.recent.map(serializeMonitoringSession) : []
});

const requirePowerUsageAccess = (req, res, next) => {
  const checkEnabled = () => config.powerUsage.enabled
    ? next()
    : res.status(503).json({ error: 'Power reports are disabled.' });
  if (req.headers['x-api-key']) {
    return requireApiKey(req, res, () => rateLimitApiKey(req, res, checkEnabled));
  }

  return requireAuth(req, res, checkEnabled);
};

router.get('/features', requireAuth, (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    hardware: config.hardware.enabled,
    hardwareRefresh: config.hardware.enabled && config.hardware.canRefresh,
    inventory: config.inventory.enabled,
    grafana: config.infrastructureMetrics.enabled,
    gpfs: config.gpfsEnabled,
    gpu: config.gpuEnabled,
    tower: config.tower.enabled,
    power: config.powerUsage.enabled
  });
});

/**
 * Execute command endpoint
 * POST /api/execute
 */
router.post('/execute', requireAuth, async (req, res) => {
  const commandOrPayload = req.body;

  try {
    const userName = req.tuiUser?.username || req.session.user.username;

    if (typeof commandOrPayload === 'object' && commandOrPayload.actionType) {
      if (!commandOrPayload.payload || typeof commandOrPayload.payload !== 'object'
        || !Array.isArray(commandOrPayload.payload.hosts)) {
        return res.status(400).json({ error: 'Invalid payload structure for structured command.' });
      }
      if (commandOrPayload.payload.hosts.length === 0) {
        return res.status(400).json({ error: 'At least one host is required.' });
      }
      const { reason } = commandOrPayload.payload;
      if (['CLOSE_HOSTS_STRUCTURED', 'MONITOR_HOST_STRUCTURED'].includes(commandOrPayload.actionType)
        && (typeof reason !== 'string' || !reason.trim())) {
        return res.status(400).json({ error: 'A nonempty reason is required.' });
      }

      if (commandOrPayload.actionType === 'MONITOR_HOST_STRUCTURED') {
        const { reboot, openAfterReboot } = commandOrPayload.payload;
        if (reboot === true && !config.tower.enabled) {
          return res.status(503).json({ error: 'Tower reboot is disabled. Omit reboot for drain-only monitoring.' });
        }
        if ([reboot, openAfterReboot].some(value => value !== undefined && typeof value !== 'boolean')) {
          return res.status(400).json({ error: 'reboot and openAfterReboot must be JSON booleans' });
        }
      }

      // Attribution comes from the authenticated identity; a TUI caller cannot
      // choose somebody else's name for the audit log.

      if (
        commandOrPayload.actionType === 'OPEN_HOSTS_STRUCTURED' ||
        commandOrPayload.actionType === 'CLOSE_HOSTS_STRUCTURED' ||
        commandOrPayload.actionType === 'MONITOR_HOST_STRUCTURED'
      ) {
        const hostList = commandOrPayload.payload.hosts ? commandOrPayload.payload.hosts.join(', ') : '[no hosts specified]';
        logDebug(`Executing structured host command: ${commandOrPayload.actionType} for hosts: ${hostList} by user: ${userName}`);
      }
      // Add more detailed logging for other structured commands if necessary

      const output = await commandService.executeCommand(commandOrPayload, userName);
      return res.json({ success: true, output }); // Ensure response is sent and function exits

    } else if (typeof commandOrPayload === 'object' && commandOrPayload.command && typeof commandOrPayload.command === 'string') {
      const commandString = commandOrPayload.command;

      // The UI and TUI use a fixed set of legacy commands; anything else is
      // rejected so the endpoint cannot run arbitrary shell input.
      // Only the documented legacy commands, each matched against a strict
      // grammar: no caller text reaches the shell beyond validated values.
      const LEGACY_COMMAND_PATTERNS = [
        /^manage_gpfs [A-Za-z_-]+( [A-Za-z0-9._,-]+)*$/,
        /^check_jobs( -u (all|[A-Za-z0-9._-]+))?$/,
        /^check_closed_hosts( --sort (name|jobs))?$/,
        /^check_host_status [A-Za-z0-9._-]+$/,
        /^check_host [A-Za-z0-9._-]+$/,
        /^check_unavailable_hosts$/
      ];
      const trimmedCommand = commandString.trim();
      if (!LEGACY_COMMAND_PATTERNS.some((pattern) => pattern.test(trimmedCommand))) {
        return res.status(400).json({ error: 'Unsupported command' });
      }

      if (trimmedCommand.startsWith('manage_gpfs ')) {
        if (!config.gpfsEnabled) {
          return res.status(503).json({ error: 'GPFS is disabled.' });
        }
        const parts = commandString.replace('manage_gpfs', '').trim().split(' ');
        const gpfsAction = parts[0];
        if (!['show_health', 'resolve_event', 'start_gpfs'].includes(gpfsAction)) {
          return res.status(400).json({ error: `Unknown GPFS action: ${gpfsAction}` });
        }
      }

      // Only log state-modifying commands (not read-only status checks)
      if (commandString.includes('open_hosts') || commandString.includes('close_hosts')) {
        logDebug(`Executing host command: ${commandString} by user: ${userName}`);
      }

      const output = await commandService.executeCommand(commandString, userName);
      return res.json({ success: true, output }); // Ensure response is sent and function exits

    } else {
      logWarn('[API /execute] Invalid request payload structure:', commandOrPayload);
      return res.status(400).json({ error: 'Invalid request payload. Expecting { command: "string" } or { actionType: "TYPE", payload: { ... } }.' });
    }

  } catch (error) {
    const userForErrorLog = req.tuiUser?.username || req.session?.user?.username || 'UnknownUser';
    const payloadForErrorLog = JSON.stringify(req.body, null, 2); // Pretty print for logs
    logError(`[API /execute Error] User: ${userForErrorLog}, Payload: ${payloadForErrorLog}, Error: ${error.message}`, error.stack);
    return res.status(500).json({
      error: commandOrPayload?.actionType === 'MONITOR_HOST_STRUCTURED'
        ? 'Monitoring request failed. Check LSF and Tower before retrying.'
        : 'Request failed'
    });
  }
});

/**
 * Check GPU status endpoint
 * GET /api/check-gpu
 */
router.get('/check-gpu', requireAuth, async (req, res) => {
  if (!config.gpuEnabled) {
    return res.status(503).json({ error: 'GPU status is disabled.' });
  }
  try {
    const gpuDataArray = await commandService.checkGpuStatus(); // Expects a direct array now

    // console.log('[API /check-gpu route] Attempting to send gpuData. Length:', gpuDataArray ? gpuDataArray.length : 'undefined/null');
    res.json(gpuDataArray);
    // console.log('[API /check-gpu route] res.json(gpuDataArray) completed.');
  } catch (error) {
    logError('[API /check-gpu ROUTE HANDLER ERROR] Error checking GPU status:', error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: errorMessage || 'Failed to check GPU status in route handler' });
  }
});

/**
 * Check Hosts status endpoint
 * GET /api/check-hosts
 */
router.get('/check-hosts', requireAuth, async (req, res) => {
  try {
    const hostsDataArray = await commandService.checkHostsStatus(); // Expects a direct array now

    res.json(hostsDataArray);
  } catch (error) {
    logError('[API /check-hosts ROUTE HANDLER ERROR] Error checking hosts status:', error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: errorMessage || 'Failed to check hosts status in route handler' });
  }
});

/**
 * Get latest per-host power usage from generated report file
 * GET /api/power-usage
 */
router.get('/power-usage', requirePowerUsageAccess, async (req, res) => {
  try {
    const { sourceFile, generatedAt, hosts } = await getLatestPowerUsage({
      reportDir: config.powerUsage.reportDir
    });

    if (!sourceFile) {
      return res.status(404).json({
        error: `No power usage report found in ${config.powerUsage.reportDir}`,
        hosts: []
      });
    }

    return res.json({
      success: true,
      generated_at: generatedAt,
      source_file: sourceFile,
      count: hosts.length,
      hosts
    });
  } catch (error) {
    logError('[API /power-usage ROUTE HANDLER ERROR] Error reading power usage report:', error);
    return res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * Get latest power usage for one host
 * GET /api/power-usage/:hostname
 */
router.post('/power-usage/:hostname/refresh', requirePowerUsageAccess, async (req, res) => {
  if (!config.powerUsage.canRefresh) {
    return res.status(503).json({ error: 'Power reports are read-only. Configure a vendor or a custom generator.' });
  }
  try {
    const host = normalizePowerUsageHostname(req.params.hostname);
    if (!/^[a-z0-9_][a-z0-9_-]*$/.test(host)) {
      return res.status(400).json({ error: 'Invalid hostname' });
    }

    await refreshPowerUsageReport({
      scriptPath: config.powerUsage.generatorScript,
      reportDir: config.powerUsage.reportDir,
      timeoutMs: config.powerUsage.generatorTimeoutMs,
      host
    });

    const { sourceFile, generatedAt, hosts } = await getLatestPowerUsage({
      reportDir: config.powerUsage.reportDir,
      host
    });

    if (!sourceFile) {
      return res.status(404).json({ error: 'No power usage report found' });
    }

    const row = hosts.find((item) => item.hostname === host);
    if (!row) {
      return res.status(404).json({ error: 'Host missing from refreshed power report' });
    }
    return res.json({ success: true, generated_at: generatedAt, source_file: sourceFile, refreshed: true, ...row });
  } catch (error) {
    logError('[API /power-usage REFRESH] failed:', error);
    return res.status(500).json({ error: 'Request failed' });
  }
});

router.get('/power-usage/:hostname', requirePowerUsageAccess, async (req, res) => {
  try {
    const host = normalizePowerUsageHostname(req.params.hostname);

    if (!host) {
      return res.status(400).json({ error: 'Hostname is required' });
    }

    // GET is cache-only; POST /power-usage/:hostname/refresh triggers the collector.
    const { sourceFile, generatedAt, hosts } = await getLatestPowerUsage({
      reportDir: config.powerUsage.reportDir,
      host: null
    });

    if (!sourceFile) {
      return res.status(404).json({
        error: `No power usage report found in ${config.powerUsage.reportDir}`
      });
    }

    const row = hosts.find((item) => item.hostname === host);
    if (!row) {
      return res.status(404).json({
        error: `Host ${host} not found in latest power report`
      });
    }

    return res.json({
      success: true,
      generated_at: generatedAt,
      source_file: sourceFile,
      refreshed: false,
      ...row
    });
  } catch (error) {
    logError('[API /power-usage/:hostname ROUTE HANDLER ERROR] Error reading power usage report:', error);
    return res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * Check Queues status endpoint
 * GET /api/check-queues
 */
router.get('/check-queues', requireAuth, async (req, res) => {
  try {
    const queuesDataArray = await getAllQueuesStatus();

    res.json(queuesDataArray);
  } catch (error) {
    logError('[API /check-queues ROUTE HANDLER ERROR] Error checking queues status:', error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: errorMessage || 'Failed to check queues status in route handler' });
  }
});

/**
 * Get host monitoring status
 * GET /api/host-monitoring
 */
router.get('/host-monitoring', requireAuth, (req, res) => {
  try {
    const availabilityMonitor = getMonitoringStatus();
    const monitoringManager = hostMonitoringManager.getStatus();
    const sessions = hostMonitoringManager.getActiveSessions().map(serializeMonitoringSession);

    res.json({
      ...availabilityMonitor,
      availabilityMonitor,
      monitoringManager: {
        ...monitoringManager,
        stats: serializeMonitoringStats(monitoringManager.stats)
      },
      sessions
    });
  } catch (error) {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * Start host monitoring
 * POST /api/host-monitoring/start
 */
router.post('/host-monitoring/start', requireAuth, (req, res) => {
  try {
    const { interval } = req.body || {};
    const intervalMs = interval ? interval * 60 * 1000 : undefined; // Convert minutes to milliseconds
    const result = startHostMonitoring(intervalMs);
    res.json({ success: result, message: result ? 'Host monitoring started' : 'Host monitoring was already active' });
  } catch (error) {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * Stop host monitoring
 * POST /api/host-monitoring/stop
 */
router.post('/host-monitoring/stop', requireAuth, (req, res) => {
  try {
    const result = stopHostMonitoring();
    res.json({ success: result, message: result ? 'Host monitoring stopped' : 'Host monitoring was not active' });
  } catch (error) {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * Stop monitoring for a specific host
 * POST /api/stop-host-monitoring
 */
router.post('/stop-host-monitoring', requireAuth, async (req, res) => {
  try {
    const { hostname, sessionId } = req.body || {};

    if (!hostname) {
      return res.status(400).json({ error: 'Hostname is required' });
    }

    // Older terminal clients send only the hostname. Keep the ID check and stop synchronous.
    if (sessionId !== undefined && hostMonitoringManager.getSession(hostname)?.id !== sessionId) {
      return res.status(409).json({ error: 'Monitoring session changed or ended. Refresh before cancelling.' });
    }

    hostMonitoringManager.stopMonitoring(hostname);

    res.json({
      success: true,
      message: `Monitoring cancelled for host ${hostname}`
    });
  } catch (error) {
    logError(`Error stopping monitoring for host:`, error);
    res.status(500).json({
      error: 'Request failed'
    });
  }
});

/**
 * Get closed hosts with monitoring status
 * GET /api/closed-hosts
 */
router.get('/closed-hosts', requireAuth, async (req, res) => {
  try {
    // Get active monitoring sessions
    const activeSessions = hostMonitoringManager.getActiveSessions();
    const monitoredHosts = new Set(activeSessions.map(s => s.host));

    // Execute check_closed_hosts command using commandService
    const result = await commandService.executeCommand('check_closed_hosts', 'system');

    // Parse the output to extract host information
    const hosts = parseClosedHostsOutput(result).map((host) => {
      const session = activeSessions.find((entry) => entry.host === host.hostname);
      return {
        ...host,
        is_monitored: monitoredHosts.has(host.hostname),
        monitoring_status: session?.status || null,
        monitoring_session: serializeMonitoringSession(session)
      };
    });

    res.json({ hosts });
  } catch (error) {
    logError('Error fetching closed hosts:', error);
    res.status(500).json({
      error: 'Request failed'
    });
  }
});

/**
 * Get jobs running on a specific host
 * GET /api/host-jobs/:hostname
 */
router.get('/host-jobs/:hostname', requireAuth, async (req, res) => {
  try {
    const { hostname } = req.params;

    if (!hostname) {
      return res.status(400).json({ error: 'Hostname is required' });
    }

    // Query bjobs for all running jobs
    const result = await queryBjobs({
      fields: ['jobid', 'user', 'stat', 'queue', 'job_name', 'start_time', 'exec_host'],
      user: 'all',
      host: hostname,
      state: 'run',
      useJson: true
    });

    const jobsOnHost = (result.RECORDS || []).map(job => ({
        jobid: job.JOBID,
        user: job.USER,
        stat: job.STAT,
        queue: job.QUEUE,
        job_name: job.JOB_NAME,
        start_time: job.START_TIME
      }));

    res.json({
      hostname,
      jobs: jobsOnHost,
      count: jobsOnHost.length
    });
  } catch (error) {
    logError(`Error fetching jobs for host ${req.params.hostname}:`, error);
    res.status(500).json({
      error: 'Request failed'
    });
  }
});

/**
 * Requeue all RUN/SSUSP/USUSP jobs running on a specific host
 * POST /api/requeue-host-jobs
 */
router.post('/requeue-host-jobs', requireAuth, async (req, res) => {
  try {
    const { hostname } = req.body || {};

    if (!hostname || typeof hostname !== 'string') {
      return res.status(400).json({ error: 'Hostname is required' });
    }

    const requestedBy = req.tuiUser?.username || req.session?.user?.username || 'UnknownUser';

    // Fetch candidate jobs: RUN + SUSP (suspended) for all users, then filter by exec host.
    // We avoid querying ALL jobs without a state filter to keep this scalable.
    const [runResult, suspResult] = await Promise.all([
      queryBjobs({
        fields: ['jobid', 'user', 'stat', 'queue', 'job_name', 'exec_host'],
        user: 'all',
        host: hostname,
        state: 'run',
        useJson: true
      }),
      queryBjobs({
        fields: ['jobid', 'user', 'stat', 'queue', 'job_name', 'exec_host'],
        user: 'all',
        host: hostname,
        state: 'susp',
        useJson: true
      })
    ]);

    const records = []
      .concat(runResult?.RECORDS || [])
      .concat(suspResult?.RECORDS || []);

    // De-duplicate job IDs
    const jobIds = Array.from(new Set(records.map(j => j.JOBID).filter(Boolean)));

    if (jobIds.length === 0) {
      await logAction(hostname, 'requeue_host_jobs', requestedBy, 'SUCCESS - No running/suspended jobs found to requeue.');
      return res.json({
        success: true,
        hostname,
        count: 0,
        message: `No running/suspended jobs found on ${hostname}.`
      });
    }

    // Validate every id before touching the scheduler: no partial requeues.
    if (jobIds.some((jobId) => !/^\d+$/.test(String(jobId)))) {
      return res.status(400).json({ error: 'Invalid job id' });
    }

    // Requeue sequentially to avoid hammering mbatchd with many parallel requests
    const results = [];
    for (const jobId of jobIds) {
      try {
        const output = await executeShellCommand(`brequeue ${jobId}`);
        results.push({ jobId, success: true, output: (output || '').trim() });
      } catch (err) {
        results.push({ jobId, success: false, error: err?.message || String(err) });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failCount = results.length - successCount;

    const summary = `${failCount ? 'ERROR' : 'SUCCESS'} - Requeued ${successCount}/${results.length} job(s) on ${hostname}${failCount ? `; ${failCount} failed` : ''}.`;
    await logAction(hostname, 'requeue_host_jobs', requestedBy, summary);

    return res.json({
      success: failCount === 0,
      hostname,
      count: results.length,
      successCount,
      failCount,
      results
    });
  } catch (error) {
    const requestedBy = req.tuiUser?.username || req.session?.user?.username || 'UnknownUser';
    const hostname = req.body?.hostname;
    if (hostname) {
      await logAction(hostname, 'requeue_host_jobs', requestedBy, `ERROR - Requeue request failed: ${error.message || String(error)}`);
    }
    logError('Error requeueing jobs for host:', error);
    return res.status(500).json({
      error: 'Request failed'
    });
  }
});

export default router;
