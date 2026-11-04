/**
 * Zabbix API Key Store
 * Generates and persists API keys for Zabbix integration.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { logInfo, logWarn, logError } from './logger.js';
import config from '../config/server.config.js';

const DATA_DIR = config.storage.dataDir;
const KEYS_FILE = path.join(DATA_DIR, 'zabbix-keys.json');

class ZabbixKeyStore {
  constructor() {
    this.keys = [];
    this.ensureDataDirectory();
    this.loadKeys();
  }

  ensureDataDirectory() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
  }

  loadKeys() {
    try {
      if (!fs.existsSync(KEYS_FILE)) {
        this.saveKeys();
        return;
      }

      const raw = fs.readFileSync(KEYS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      this.keys = Array.isArray(parsed.keys) ? parsed.keys : [];

      // Migrate any legacy plaintext keys to hashes.
      let migrated = false;
      for (const record of this.keys) {
        if (record.key && !record.keyHash) {
          record.keyHash = this.hashKey(record.key);
          record.keyMask = `${record.key.slice(0, 6)}…${record.key.slice(-4)}`;
          delete record.key;
          migrated = true;
        }
      }
      if (migrated) {
        this.saveKeys();
      }
    } catch (error) {
      logError('ZabbixKeyStore: Failed to load keys file:', error);
      this.keys = [];
    }
  }

  saveKeys() {
    try {
      const payload = {
        version: 1,
        updatedAt: new Date().toISOString(),
        keys: this.keys
      };

      const tempFile = KEYS_FILE + '.tmp';
      fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
      fs.chmodSync(tempFile, 0o600);
      fs.renameSync(tempFile, KEYS_FILE);
      fs.chmodSync(KEYS_FILE, 0o600);
    } catch (error) {
      logError('ZabbixKeyStore: Failed to save keys file:', error);
    }
  }

  generateKey() {
    return crypto.randomBytes(32).toString('hex');
  }

  hashKey(key) {
    return crypto.createHash('sha256').update(String(key)).digest('hex');
  }

  createKey({ label, createdBy, expiresAt } = {}) {
    const key = this.generateKey();
    const record = {
      id: crypto.randomUUID(),
      keyHash: this.hashKey(key),
      keyMask: `${key.slice(0, 6)}…${key.slice(-4)}`,
      label: label || 'zabbix',
      createdBy: createdBy || 'unknown',
      createdAt: new Date().toISOString(),
      expiresAt: expiresAt || null,
      revokedAt: null,
      lastUsedAt: null
    };

    this.keys.push(record);
    this.saveKeys();
    logInfo(`ZabbixKeyStore: Created API key ${record.id} (${record.label})`);

    return { key, record: this.toPublicRecord(record, false) };
  }

  listKeys() {
    return this.keys.map(record => this.toPublicRecord(record, false));
  }

  revokeKey(id) {
    const record = this.keys.find(item => item.id === id);
    if (!record) {
      return null;
    }

    if (!record.revokedAt) {
      record.revokedAt = new Date().toISOString();
      this.saveKeys();
      logWarn(`ZabbixKeyStore: Revoked API key ${record.id} (${record.label})`);
    }

    return this.toPublicRecord(record, false);
  }

  isValidKey(candidateKey, legacyKey) {
    const safeEqual = (left, right) => {
      if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) {
        return false;
      }
      return crypto.timingSafeEqual(Buffer.from(left), Buffer.from(right));
    };

    if (legacyKey && safeEqual(candidateKey, legacyKey)) {
      return true;
    }

    const candidateHash = this.hashKey(candidateKey);
    const record = this.keys.find((item) => safeEqual(item.keyHash, candidateHash));
    if (!record) {
      return false;
    }

    if (record.revokedAt) {
      return false;
    }

    if (record.expiresAt) {
      const expiresAt = new Date(record.expiresAt).getTime();
      if (!Number.isNaN(expiresAt) && Date.now() > expiresAt) {
        return false;
      }
    }

    return true;
  }

  toPublicRecord(record, includeKey) {
    return {
      id: record.id,
      key: includeKey ? record.key : (record.keyMask || this.maskKey(record.keyHash)),
      label: record.label,
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      revokedAt: record.revokedAt,
      lastUsedAt: record.lastUsedAt
    };
  }

  maskKey(key) {
    if (!key || key.length < 8) {
      return '****';
    }

    return `${key.slice(0, 4)}...${key.slice(-4)}`;
  }
}

const zabbixKeyStore = new ZabbixKeyStore();

export default zabbixKeyStore;
