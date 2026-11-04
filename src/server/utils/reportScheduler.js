import { logError, logInfo } from './logger.js';

/**
 * Create a start/stop pair around a periodic refresh function.
 * @param {string} label
 * @param {(config: object) => Promise<void>} refresh
 */
export const createReportScheduler = (label, refresh) => {
  let timer = null;

  const run = async (config) => {
    try {
      await refresh(config);
      logInfo(`${label} refresh completed`);
    } catch (error) {
      logError(`[${label}] refresh failed:`, error);
    }
  };

  const start = (config) => {
    if (!config?.enabled || !config?.scheduleEnabled) {
      logInfo(`${label} scheduler is disabled`);
      return;
    }
    if (timer) return;

    logInfo(`Starting ${label} scheduler (${config.scheduleIntervalMs}ms interval)`);
    run(config);
    timer = setInterval(() => run(config), config.scheduleIntervalMs);
  };

  const stop = () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    logInfo(`${label} scheduler stopped`);
  };

  return { start, stop };
};
