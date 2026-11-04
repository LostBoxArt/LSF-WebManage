import { runReportRefresh, isReportRefreshInFlight } from './reportRefresh.js';

export const refreshHwStateReport = (options) =>
  runReportRefresh({ label: 'HW STATE REFRESH', ...options });

export const isHwStateRefreshInFlight = () => isReportRefreshInFlight('HW STATE REFRESH');
