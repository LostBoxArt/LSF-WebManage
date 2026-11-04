import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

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

  const SAFE_OWNER = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
  if (![owner, group].filter(Boolean).every((value) => SAFE_OWNER.test(value))) {
    console.warn('Ignoring invalid FILE_OWNER/FILE_GROUP value.');
    return;
  }

  const spec = `${owner}:${group}`;
  const args = recursive ? ['-R', spec, target] : [spec, target];

  try {
    await execFileAsync('chown', args);
  } catch (error) {
    console.warn(`Warning: Could not chown ${target}: ${error.message}`);
  }
};
