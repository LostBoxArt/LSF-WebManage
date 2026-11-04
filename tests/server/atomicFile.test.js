import { describe, expect, it } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { writeJsonAtomic } from '../../src/server/utils/atomicFile.js';

describe('writeJsonAtomic', () => {
  it('writes private JSON and leaves no temp file behind', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsfwm-atomic-'));
    const target = path.join(dir, 'data.json');

    await writeJsonAtomic(target, { ok: true }, 0o600);

    expect(JSON.parse(await fs.readFile(target, 'utf8'))).toEqual({ ok: true });
    const stat = await fs.stat(target);
    expect(stat.mode & 0o777).toBe(0o600);
    expect((await fs.readdir(dir)).filter((name) => name.includes('.tmp-'))).toHaveLength(0);
  });
});
