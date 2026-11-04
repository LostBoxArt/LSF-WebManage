import fs from 'fs/promises';
import path from 'path';

import { getAllHostsStatus } from './lsfCommands.js';
import { logError, logWarn } from './logger.js';

const SNAPSHOT_REGEX = /^hw_state_(\d{8}_\d{6})\.json$/;
const buildHostSnapshotRegex = (host) => new RegExp(`^hw_state_${escapeRegExp(host)}_`, '');

const HEALTH_VALUES = new Set(['ok', 'warning', 'critical', 'unknown', 'offline', 'unmanaged']);
const POWER_VALUES = new Set(['on', 'off', 'transitioning', 'unknown']);
const ACCESS_VALUES = new Set(['online', 'offline', 'unmanaged', 'unknown']);

// Keyed by report directory so a lookup against a different directory can
// never be served a stale payload from another one.
const cache = new Map();

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// BMC hostname suffix; override with BMC_HOST_SUFFIX when your BMCs use another one.
const BMC_SUFFIX = process.env.BMC_HOST_SUFFIX ?? '-ilo';

/**
 * Reduce a hostname/FQDN to its short form, dropping the BMC suffix.
 * Kept identical to normalizePowerUsageHostname() and the Python collector's
 * normalize_host() so keys line up across all three layers.
 */
export const normalizeHwStateHostname = (host) => {
  const base = String(host || '').trim().toLowerCase().split('.')[0];
  return BMC_SUFFIX && base.endsWith(BMC_SUFFIX) ? base.slice(0, -BMC_SUFFIX.length) : base;
};

const buildUnavailableResponse = (error) => ({
  enabled: true,
  available: false,
  generatedAt: null,
  hostSource: null,
  vendors: {},
  summary: {
    total: 0, ok: 0, warning: 0, critical: 0, offline: 0, unknown: 0, unmanaged: 0, attention: 0
  },
  hosts: [],
  error: error || null
});

const findLatestSnapshotFile = async (dirPath, host) => {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  const names = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);

  if (host) {
    const hostRegex = buildHostSnapshotRegex(host);
    const hostCandidates = names.filter((name) => hostRegex.test(name)).sort();
    if (hostCandidates.length > 0) {
      return path.join(dirPath, hostCandidates[hostCandidates.length - 1]);
    }
  }

  const candidates = names.filter((name) => SNAPSHOT_REGEX.test(name)).sort();
  if (candidates.length === 0) {
    return null;
  }

  // Timestamped names sort lexicographically in chronological order.
  return path.join(dirPath, candidates[candidates.length - 1]);
};

const oneOf = (value, allowed, fallback) => {
  const normalized = String(value || '').trim().toLowerCase();
  return allowed.has(normalized) ? normalized : fallback;
};

const cleanString = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value).trim();
  return text ? text : null;
};

const buildBmcUrl = (bmcAddress) => {
  const address = cleanString(bmcAddress);
  if (!address) {
    return null;
  }
  if (/^https?:\/\//i.test(address)) {
    return address;
  }
  return `https://${address}`;
};

const mapSnapshotHost = (row) => {
  const host = normalizeHwStateHostname(row?.host);
  if (!host) {
    return null;
  }

  return {
    hostname: host,
    vendor: cleanString(row?.vendor),
    health: oneOf(row?.health, HEALTH_VALUES, 'unknown'),
    healthDetail: cleanString(row?.health_detail),
    powerState: oneOf(row?.power_state, POWER_VALUES, 'unknown'),
    access: oneOf(row?.access, ACCESS_VALUES, 'unknown'),
    model: cleanString(row?.model),
    serial: cleanString(row?.serial),
    manufacturer: cleanString(row?.manufacturer),
    rack: cleanString(row?.rack),
    rackPlace: cleanString(row?.rack_place),
    room: cleanString(row?.room),
    bmcAddress: cleanString(row?.bmc_address),
    bmcUrl: buildBmcUrl(row?.bmc_address),
    lastSeen: cleanString(row?.last_seen),
    lsfStatus: null,
    lsfRunningJobs: null,
    lsfMaxJobs: null
  };
};

const summarize = (hosts) => {
  const summary = {
    total: hosts.length, ok: 0, warning: 0, critical: 0, offline: 0, unknown: 0, unmanaged: 0, attention: 0
  };

  hosts.forEach((host) => {
    if (Object.prototype.hasOwnProperty.call(summary, host.health)) {
      summary[host.health] += 1;
    }
  });

  summary.attention = summary.critical + summary.warning + summary.offline;
  return summary;
};

/**
 * Attach live LSF scheduler state. Additive and non-blocking: an LSF failure
 * degrades the rows rather than failing the request.
 */
const attachLsfStatus = async (hosts) => {
  let lsfHosts;
  try {
    lsfHosts = await getAllHostsStatus({ includeUtilization: false });
  } catch (error) {
    logWarn('[HW STATE] LSF status enrichment failed:', error?.message || error);
    return hosts;
  }

  const byHost = new Map();
  (Array.isArray(lsfHosts) ? lsfHosts : []).forEach((entry) => {
    const key = normalizeHwStateHostname(entry?.hostname);
    if (key) {
      byHost.set(key, entry);
    }
  });

  return hosts.map((host) => {
    const lsf = byHost.get(host.hostname);
    if (!lsf) {
      return host;
    }
    return {
      ...host,
      lsfStatus: cleanString(lsf.status),
      lsfRunningJobs: Number.isFinite(Number(lsf.running)) ? Number(lsf.running) : null,
      lsfMaxJobs: Number.isFinite(Number(lsf.max)) ? Number(lsf.max) : null
    };
  });
};

export const clearHwStateCache = (reportDir) => {
  if (reportDir) {
    cache.delete(reportDir);
    return;
  }
  cache.clear();
};

/**
 * Read the newest hardware state snapshot, enriched with live LSF status.
 * Never throws: callers receive a degraded payload instead.
 */
export const getHwState = async ({ reportDir, cacheTtlMs = 60000, force = false } = {}) => {
  if (!reportDir) {
    return buildUnavailableResponse('Hardware state report directory is not configured.');
  }

  if (!force) {
    const cached = cache.get(reportDir);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }
  }

  let snapshotPath;
  try {
    snapshotPath = await findLatestSnapshotFile(reportDir);
  } catch (error) {
    logError('[HW STATE] Failed to list snapshot directory:', error);
    return buildUnavailableResponse('Unable to read hardware state directory.');
  }

  if (!snapshotPath) {
    return buildUnavailableResponse('No hardware state snapshot available yet.');
  }

  let snapshot;
  try {
    snapshot = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
  } catch (error) {
    logError('[HW STATE] Failed to read snapshot:', error);
    return buildUnavailableResponse('Hardware state snapshot could not be read.');
  }

  if (!snapshot || !Array.isArray(snapshot.hosts)) {
    return buildUnavailableResponse('Hardware state snapshot is malformed.');
  }

  const hosts = snapshot.hosts.map(mapSnapshotHost).filter(Boolean);
  const enriched = await attachLsfStatus(hosts);

  const payload = {
    enabled: true,
    available: true,
    generatedAt: cleanString(snapshot.generated_at),
    hostSource: cleanString(snapshot.host_source),
    vendors: snapshot.vendors && typeof snapshot.vendors === 'object' ? snapshot.vendors : {},
    summary: summarize(enriched),
    hosts: enriched,
    error: null
  };

  cache.set(reportDir, { payload, expiresAt: Date.now() + cacheTtlMs });
  return payload;
};

export const getHwStateForHost = async (hostname, options = {}) => {
  const normalized = normalizeHwStateHostname(hostname);
  if (!normalized) {
    return { available: false, found: false, host: null, error: 'Invalid hostname.' };
  }

  const state = await getHwState(options);
  if (!state.available) {
    return { available: false, found: false, host: null, error: state.error };
  }

  const host = state.hosts.find((entry) => entry.hostname === normalized) || null;
  return {
    available: true,
    found: Boolean(host),
    generatedAt: state.generatedAt,
    host,
    error: null
  };
};
