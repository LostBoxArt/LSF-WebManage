import fs from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';

import { logDebug, logError } from './logger.js';

const execFileAsync = promisify(execFile);
const activeRefreshes = new Map();

/**
 * Run a python report generator with a single-flight guard per task label.
 * @param {object} options
 * @param {string} options.label - log prefix and single-flight key
 * @param {string} options.scriptPath
 * @param {string} options.reportDir
 * @param {number} options.timeoutMs
 * @param {string} [options.host]
 */
export const runReportRefresh = async ({ label, scriptPath, reportDir, timeoutMs, host }) => {
  if (!scriptPath) {
    throw new Error(`${label} generator script is not configured`);
  }

  // Never return a different host's refresh as the requested result.
  const current = activeRefreshes.get(label);
  if (current) {
    if (current.host !== host) {
      throw new Error(label + ' is busy with another scope');
    }
    return current.run;
  }

  const run = (async () => {
    await fs.access(scriptPath);

    const args = [scriptPath, '--out-dir', reportDir];
    if (host) {
      args.push('--host', host);
    }

    logDebug(`Refreshing ${label} using script: ${scriptPath} (host=${host || 'all'})`);

    try {
      const { stdout, stderr } = await execFileAsync('python3', args, {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024 * 10
      });

      if (stderr && stderr.trim()) {
        logDebug(`[${label} STDERR] ${stderr.trim()}`);
      }
      if (stdout && stdout.trim()) {
        logDebug(`[${label} STDOUT] ${stdout.trim()}`);
      }
    } catch (error) {
      const details = [error?.stderr, error?.stdout, error?.message].filter(Boolean).join('\n').trim();
      throw new Error(details || `${label} refresh failed`);
    }
  })().catch((error) => {
    logError(`[${label}] failed:`, error);
    throw error;
  }).finally(() => {
    activeRefreshes.delete(label);
  });

  activeRefreshes.set(label, { host, run });
  return run;
};

export const isReportRefreshInFlight = (label) => activeRefreshes.has(label);
