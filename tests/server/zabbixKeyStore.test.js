import { describe, expect, it } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsfwm-keys-'));
process.env.DATA_DIR = dir;
const { default: zabbixKeyStore } = await import('../../src/server/utils/zabbixKeyStore.js');

describe('zabbix key store', () => {
  it('stores key hashes, accepts the plaintext once and rejects revocations', async () => {
    const { key, record } = zabbixKeyStore.createKey({ label: 'test' });

    expect(zabbixKeyStore.isValidKey(key)).toBe(true);
    expect(zabbixKeyStore.isValidKey('nope')).toBe(false);

    const stored = JSON.parse(await fs.readFile(path.join(dir, 'zabbix-keys.json'), 'utf8'));
    expect(stored.keys[0].key).toBeUndefined();
    expect(stored.keys[0].keyHash).toHaveLength(64);

    zabbixKeyStore.revokeKey(record.id);
    expect(zabbixKeyStore.isValidKey(key)).toBe(false);
  });
});
