import { refreshHwStateReport } from './hwStateRefresh.js';
import { logError, logInfo } from './logger.js';

let schedulerInterval = null;

const runScheduledRefresh = async (config) => {
  try {
    await refreshHwStateReport({
      scriptPath: config.generatorScript,
      reportDir: config.reportDir,
      timeoutMs: config.generatorTimeoutMs
    });
    logInfo('Hardware state refresh completed');
  } catch (error) {
    logError('[HW STATE SCHEDULER] refresh failed:', error);
  }
};

export const startHwStateScheduler = (config) => {
  if (!config?.enabled || !config?.scheduleEnabled) {
    logInfo('Hardware state scheduler is disabled');
    return;
  }

  if (schedulerInterval) {
    return;
  }

  logInfo(`Starting hardware state scheduler (${config.scheduleIntervalMs}ms interval)`);
  runScheduledRefresh(config);

  schedulerInterval = setInterval(() => {
    runScheduledRefresh(config);
  }, config.scheduleIntervalMs);
};

export const stopHwStateScheduler = () => {
  if (!schedulerInterval) {
    return;
  }

  clearInterval(schedulerInterval);
  schedulerInterval = null;
  logInfo('Hardware state scheduler stopped');
};
