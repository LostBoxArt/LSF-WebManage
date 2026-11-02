import { exec } from 'child_process';
import { promisify } from 'util';
import { quoteShellArg } from './commandSafety.js';

const execAsync = promisify(exec);

/**
 * Change ownership of a path when FILE_OWNER / FILE_GROUP are configured.
 * Ownership is optional for local/dev installs, so failures never throw.
 * @param {string} target - File or directory to chown
 * @param {object} [options]
 * @param {boolean} [options.recursive] - Use chown -R
 */
export const chownIfConfigured = async (target, { recursive = false } = {}) => {
  const owner = process.env.FILE_OWNER || '';
  const group = process.env.FILE_GROUP || '';

  if (!owner && !group) {
    return;
  }

  const ownerSpec = `${owner}:${group}`;

  try {
    await execAsync(`chown ${recursive ? '-R ' : ''}${ownerSpec} ${quoteShellArg(target)}`);
  } catch (error) {
    console.warn(`Warning: Could not chown ${target}: ${error.message}`);
  }
};
