import fs from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';

import { logDebug, logError } from './logger.js';

const execFileAsync = promisify(execFile);

let activeRefreshPromise = null;

/**
 * Run the hardware state collector.
 *
 * Mirrors refreshPowerUsageReport(): a single-flight guard means concurrent
 * callers (the scheduler tick plus a user pressing Refresh) share one run
 * rather than hammering the three vendor appliances in parallel.
 */
export const refreshHwStateReport = async ({ scriptPath, reportDir, timeoutMs, host }) => {
  if (!scriptPath) {
    throw new Error('Hardware state generator script is not configured');
  }

  const runRefresh = async () => {
    await fs.access(scriptPath);

    const args = [scriptPath, '--out-dir', reportDir];
    if (host) {
      args.push('--host', host);
    }

    logDebug(`Refreshing hardware state using script: ${scriptPath} (host=${host || 'all'})`);

    try {
      const { stdout, stderr } = await execFileAsync('python3', args, {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024 * 10
      });

      if (stderr && stderr.trim()) {
        logDebug(`[HW STATE REFRESH STDERR] ${stderr.trim()}`);
      }

      if (stdout && stdout.trim()) {
        logDebug(`[HW STATE REFRESH STDOUT] ${stdout.trim()}`);
      }
    } catch (error) {
      const details = [error?.stderr, error?.stdout, error?.message].filter(Boolean).join('\n').trim();
      throw new Error(details || 'Hardware state refresh failed');
    }
  };

  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = runRefresh()
    .catch((error) => {
      logError('[HW STATE REFRESH] failed:', error);
      throw error;
    })
    .finally(() => {
      activeRefreshPromise = null;
    });

  return activeRefreshPromise;
};

export const isHwStateRefreshInFlight = () => Boolean(activeRefreshPromise);
