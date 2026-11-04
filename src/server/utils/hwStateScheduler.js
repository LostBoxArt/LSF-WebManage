import { refreshHwStateReport } from './hwStateRefresh.js';
import { createReportScheduler } from './reportScheduler.js';

const scheduler = createReportScheduler('Hardware state', (config) =>
  refreshHwStateReport({
    scriptPath: config.generatorScript,
    reportDir: config.reportDir,
    timeoutMs: config.generatorTimeoutMs
  })
);

export const startHwStateScheduler = scheduler.start;
export const stopHwStateScheduler = scheduler.stop;
