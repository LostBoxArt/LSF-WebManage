import { refreshPowerUsageReport } from './powerUsageRefresh.js';
import { logError, logInfo } from './logger.js';

let schedulerInterval = null;

const runScheduledRefresh = async (config) => {
  try {
    await refreshPowerUsageReport({
      scriptPath: config.generatorScript,
      reportDir: config.reportDir,
      timeoutMs: config.generatorTimeoutMs
    });
    logInfo('Power usage report refresh completed');
  } catch (error) {
    logError('[POWER REPORT SCHEDULER] refresh failed:', error);
  }
};

export const startPowerUsageScheduler = (config) => {
  if (!config?.scheduleEnabled) {
    logInfo('Power usage scheduler is disabled');
    return;
  }

  if (schedulerInterval) {
    return;
  }

  logInfo(`Starting power usage scheduler (${config.scheduleIntervalMs}ms interval)`);
  runScheduledRefresh(config);

  schedulerInterval = setInterval(() => {
    runScheduledRefresh(config);
  }, config.scheduleIntervalMs);
};

export const stopPowerUsageScheduler = () => {
  if (!schedulerInterval) {
    return;
  }

  clearInterval(schedulerInterval);
  schedulerInterval = null;
  logInfo('Power usage scheduler stopped');
};
