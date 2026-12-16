import { logError, logInfo } from './logger.js';

/**
 * Create a start/stop pair around a periodic refresh function.
 * @param {string} label
 * @param {(config: object) => Promise<void>} refresh
 */
export const createReportScheduler = (label, refresh) => {
  let timer = null;
  let running = false;

  const run = async (config) => {
    if (running) {
      return;
    }
    running = true;
    try {
      await refresh(config);
      logInfo(`${label} refresh completed`);
    } catch (error) {
      logError(`[${label}] refresh failed:`, error);
    } finally {
      running = false;
    }
  };

  const start = (config) => {
    if (!config?.scheduleEnabled || config.enabled === false || config.canRefresh === false) {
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
