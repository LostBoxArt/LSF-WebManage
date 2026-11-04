import { refreshPowerUsageReport } from './powerUsageRefresh.js';
import { createReportScheduler } from './reportScheduler.js';

const scheduler = createReportScheduler('Power usage', (config) =>
  refreshPowerUsageReport({
    scriptPath: config.generatorScript,
    reportDir: config.reportDir,
    timeoutMs: config.generatorTimeoutMs
  })
);

export const startPowerUsageScheduler = scheduler.start;
export const stopPowerUsageScheduler = scheduler.stop;
