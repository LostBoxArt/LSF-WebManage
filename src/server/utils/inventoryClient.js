import config from '../config/server.config.js';

const inventoryCache = new Map();

const normalizeHostname = (value) => {
  const hostname = String(value || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!hostname || !/^[a-z0-9][a-z0-9.-]{0,252}$/.test(hostname)) {
    return null;
  }
  return hostname;
};

const buildInventoryLink = (hostname) => {
  const normalized = normalizeHostname(hostname);
  const baseUrl = config.inventory?.baseUrl;
  if (!normalized || !baseUrl) {
    return null;
  }

  try {
    const url = new URL(baseUrl);
    url.searchParams.set('hostname', normalized);
    url.searchParams.set('focus_host', normalized);
    url.searchParams.set('lifecycle', 'all');
    return url.toString();
  } catch {
    return null;
  }
};

const cacheResult = (key, value, ttlMs) => {
  inventoryCache.set(key, {
    expiresAt: Date.now() + Math.max(ttlMs, 1000),
    value
  });
};

const getCachedResult = (key) => {
  const cached = inventoryCache.get(key);
  if (!cached) {
    return null;
  }

  if (cached.expiresAt <= Date.now()) {
    inventoryCache.delete(key);
    return null;
  }

  return cached.value;
};

const fetchWithTimeout = async (url, options, timeoutMs) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeoutId);
  }
};

const buildUnavailableResponse = (hostname, error, enabled = true) => ({
  enabled,
  available: false,
  found: false,
  context: null,
  error,
  linkUrl: buildInventoryLink(hostname)
});

const mapInventoryContext = (row) => ({
  queryHostname: row.query_hostname || row.short_hostname || row.hostname,
  hostname: row.hostname,
  shortHostname: row.short_hostname || String(row.hostname || '').split('.')[0],
  hostClass: row.host_class || null,
  status: row.status || null,
  statusSource: row.status_source || null,
  lastSeen: row.last_seen || null,
  archived: Boolean(row.archived),
  archiveReason: row.archive_reason || null,
  archiveNotes: row.archive_notes || null,
  archivedAt: row.archived_at || null,
  removalDate: row.removal_date || null,
  removedBy: row.removed_by || null,
  archiveSource: row.archive_source || null,
  manufacturer: row.manufacturer || null,
  modelName: row.model_name || null,
  serialNumber: row.serial_number || null,
  rack: row.rack || null,
  rackPlace: row.rack_place || null,
  dcimChassis: row.dcim_chassis || null,
  roomName: row.room_name || null,
  cageName: row.cage_name || null,
  installDate: row.install_date || null,
  updatedAt: row.updated_at || null
});

export const getInventoryContext = async (hostname) => {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return buildUnavailableResponse(hostname, 'Invalid hostname.', false);
  }

  const inventoryConfig = config.inventory || {};
  const enabled = Boolean(inventoryConfig.enabled && inventoryConfig.baseUrl && inventoryConfig.integrationToken);
  if (!enabled) {
    return buildUnavailableResponse(normalized, null, false);
  }

  const cached = getCachedResult(normalized);
  if (cached) {
    return cached;
  }

  const endpoint = new URL('api/integration/hosts', `${inventoryConfig.baseUrl}/`);
  endpoint.searchParams.set('hostnames', normalized);
  endpoint.searchParams.set('lifecycle', 'all');

  try {
    const response = await fetchWithTimeout(
      endpoint.toString(),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${inventoryConfig.integrationToken}`
        }
      },
      inventoryConfig.timeoutMs || 5000
    );

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = payload?.detail || payload?.error || `Inventory lookup failed (${response.status})`;
      return buildUnavailableResponse(normalized, detail, true);
    }

    const row = Array.isArray(payload?.rows) ? payload.rows[0] : null;
    const result = {
      enabled: true,
      available: true,
      found: Boolean(row),
      context: row ? mapInventoryContext(row) : null,
      error: null,
      linkUrl: buildInventoryLink(normalized)
    };
    cacheResult(normalized, result, inventoryConfig.cacheTtlMs || 60000);
    return result;
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError' ? 'Inventory lookup timed out.' : error instanceof Error ? error.message : String(error);
    return buildUnavailableResponse(normalized, message, true);
  }
};
