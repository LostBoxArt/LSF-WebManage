import fs from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';

import { logDebug, logError } from './logger.js';

const execFileAsync = promisify(execFile);

let activeRefreshPromise = null;

export const refreshPowerUsageReport = async ({ scriptPath, reportDir, timeoutMs, host }) => {
  if (!scriptPath) {
    throw new Error('Power usage generator script is not configured');
  }

  const runRefresh = async () => {
    await fs.access(scriptPath);

    const args = [scriptPath, '--out-dir', reportDir];
    if (host) {
      args.push('--host', host);
    }

    logDebug(`Refreshing power usage report using script: ${scriptPath} (host=${host || 'all'})`);

    try {
      const { stdout, stderr } = await execFileAsync('python3', args, {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024 * 10
      });

      if (stderr && stderr.trim()) {
        logDebug(`[POWER REPORT REFRESH STDERR] ${stderr.trim()}`);
      }

      if (stdout && stdout.trim()) {
        logDebug(`[POWER REPORT REFRESH STDOUT] ${stdout.trim()}`);
      }
    } catch (error) {
      const details = [error?.stderr, error?.stdout, error?.message].filter(Boolean).join('\n').trim();
      throw new Error(details || 'Power usage report refresh failed');
    }
  };

  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = runRefresh()
    .catch((error) => {
      logError('[POWER REPORT REFRESH] failed:', error);
      throw error;
    })
    .finally(() => {
      activeRefreshPromise = null;
    });

  return activeRefreshPromise;
};
