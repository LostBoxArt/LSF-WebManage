import fs from 'fs/promises';
import path from 'path';

/**
 * Write JSON atomically: a crash never leaves a truncated file behind.
 * @param {string} target
 * @param {unknown} data
 * @param {number} mode
 */
export const writeJsonAtomic = async (target, data, mode = 0o600) => {
  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`;

  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2), { mode });
    await fs.rename(temp, target);
    await fs.chmod(target, mode);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
};
