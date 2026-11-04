import { runReportRefresh } from './reportRefresh.js';

export const refreshPowerUsageReport = (options) =>
  runReportRefresh({ label: 'POWER REPORT REFRESH', ...options });
