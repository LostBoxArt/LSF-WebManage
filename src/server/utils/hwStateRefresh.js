import { runReportRefresh, isReportRefreshInFlight } from './reportRefresh.js';

export const refreshHwStateReport = (options) =>
  runReportRefresh({ label: 'HW STATE REFRESH', ...options });
