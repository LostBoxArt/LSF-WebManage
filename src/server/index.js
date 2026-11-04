// New files are private by default; the service also runs with UMask=0077.
process.umask(0o077);

import app from './app.js';
import config from './config/server.config.js';
import { startJobUsageMonitoring } from './services/command.service.js';
import { startHostMonitoring } from './utils/hostMonitor.js';
import { logInfo } from './utils/logger.js';
import { startPowerUsageScheduler } from './utils/powerUsageScheduler.js';
import { startHwStateScheduler } from './utils/hwStateScheduler.js';

const port = config.port;
const host = process.env.HOST || '127.0.0.1';

// Start the server
app.listen(port, host, () => {
  logInfo(`Server running on ${host}:${port}`);

  // Host monitoring manager automatically loads saved state

  // Start background availability monitor (bhosts unavail scan)
  logInfo('Starting host availability monitoring...');
  startHostMonitoring();

  // Start job usage monitoring
  logInfo('Starting job usage monitoring...');
  startJobUsageMonitoring();

  // Start periodic power report refresh
  startPowerUsageScheduler(config.powerUsage);

  // Start periodic hardware state refresh (HPE / Dell / Lenovo)
  startHwStateScheduler(config.hardware);
}); 
