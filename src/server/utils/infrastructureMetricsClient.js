import config from '../config/server.config.js';
import https from 'https';
import http from 'http';

const summaryCache = new Map();

const ZABBIX_QUERY_DEFAULTS = {
  application: { filter: '' },
  countTriggersBy: '',
  evaltype: '0',
  functions: [],
  itemTag: { filter: '' },
  macro: { filter: '' },
  options: {
    count: false,
    disableDataAlignment: false,
    showDisabledItems: false,
    skipEmptyValues: false,
    useTrends: 'default',
    useZabbixValueMapping: false
  },
  proxy: { filter: '' },
  queryType: '0',
  resultFormat: 'time_series',
  schema: 12,
  table: { skipEmptyValues: false },
  tags: { filter: '' },
  textFilter: '',
  trigger: { filter: '' },
  maxDataPoints: 100,
  intervalMs: 60000
};

const SUMMARY_METRIC_DEFINITIONS = {
  totalNodes: { item: 'Servers', groupConfigKey: 'totalNodesGroup' },
  totalUsers: { item: 'Total users', groupConfigKey: 'totalUsersGroup' },
  activeUsers: { item: 'Total active users', groupConfigKey: 'activeUsersGroup' },
  runningJobs: { item: 'Running', groupConfigKey: 'totalUsersGroup' },
  pendingJobs: { item: 'Pending', groupConfigKey: 'totalUsersGroup' },
  suspendedJobs: { item: 'Total Suspended LSF jobs', groupConfigKey: 'totalUsersGroup' },
  cpuPct: { item: 'cluster_cpu_usage', groupConfigKey: 'totalUsersGroup' },
  gpuPct: { item: 'cluster_gpu_usage', groupConfigKey: 'totalUsersGroup' },
  gpuMemPct: { item: 'cluster_gpu_mem_usage', groupConfigKey: 'totalUsersGroup' },
  gpuRequestedPct: { item: 'cluster_gpu_allocation_request', groupConfigKey: 'totalUsersGroup' },
  sharedUsedSlots: { item: 'queue used slots', groupConfigKey: 'totalUsersGroup' },
  serviceUsedSlots: { item: 'service queue used slots', groupConfigKey: 'totalUsersGroup' },
  gpfsWaiters: { item: 'Total GPFS waiters', groupConfigKey: 'totalUsersGroup' },
  gpfsQuorumNodes: { item: 'quorum nodes number', groupConfigKey: 'totalUsersGroup' },
  gpfsManagerNodes: { item: 'number of quorum managers', groupConfigKey: 'totalUsersGroup' },
  isilonNodes: { item: 'Isilon number of nodes', groupConfigKey: 'totalUsersGroup' },
  isilonDownNodes: { item: 'Isilon down nodes', groupConfigKey: 'totalUsersGroup' },
  powerKw: { item: 'Total Power Usage', groupConfigKey: 'totalUsersGroup' },
  totalRamTb: { item: config.infrastructureMetrics?.ramItem || 'check_ram', groupConfigKey: 'activeUsersGroup' },
  okProtocolNodes: { item: 'number of ok protocol nodes', groupConfigKey: 'protocolNodesGroup' },
  openHosts: { item: 'OK', groupConfigKey: 'totalUsersGroup' },
  closedAdmHosts: { item: 'closed_Adm', groupConfigKey: 'totalUsersGroup' },
  closedBusyHosts: { item: 'closed_Busy', groupConfigKey: 'totalUsersGroup' },
  closedFullHosts: { item: 'closed_Full', groupConfigKey: 'totalUsersGroup' },
  closedLimHosts: { item: 'closed_LIM', groupConfigKey: 'totalUsersGroup' },
  unavailableHosts: { item: 'unavail', groupConfigKey: 'totalUsersGroup' },
  unreachableHosts: { item: 'unreach', groupConfigKey: 'totalUsersGroup' }
};

// Map of summary field -> Zabbix item name, e.g. {"totalNodes":"Servers"}
// shortcut: item names default to the sample dashboards, override per install
const ITEM_OVERRIDES = (() => {
  try {
    return JSON.parse(process.env.GRAFANA_ITEM_MAP || '{}');
  } catch {
    console.warn('GRAFANA_ITEM_MAP is not valid JSON; using default item names.');
    return {};
  }
})();

for (const [field, definition] of Object.entries(SUMMARY_METRIC_DEFINITIONS)) {
  if (ITEM_OVERRIDES[field]) {
    definition.item = ITEM_OVERRIDES[field];
  }
}

const buildDisabledResponse = () => ({
  enabled: false,
  available: false,
  partial: false,
  asOf: null,
  summary: null,
  errors: [],
  source: {
    provider: 'grafana',
    orgId: config.infrastructureMetrics?.orgId || null
  }
});

const buildBaseSummary = () => ({
  capacity: {
    totalNodes: null,
    totalUsers: null,
    activeUsers: null,
    totalRamTb: null,
    okProtocolNodes: null
  },
  jobs: {
    running: null,
    pending: null,
    suspended: null
  },
  utilization: {
    cpuPct: null,
    gpuPct: null,
    gpuMemPct: null,
    gpuRequestedPct: null
  },
  queues: {
    sharedUsedSlots: null,
    serviceUsedSlots: null
  },
  storage: {
    gpfsWaiters: null,
    gpfsQuorumNodes: null,
    gpfsManagerNodes: null,
    isilonNodes: null,
    isilonDownNodes: null
  },
  facility: {
    powerKw: null
  },
  availability: {
    open: null,
    closedAdm: null,
    closedBusy: null,
    closedFull: null,
    closedLim: null,
    unavailable: null,
    unreachable: null
  },
  trends: {
    gpfsClientLogEvents15m: null
  }
});

const getCachedSummary = (key) => {
  const cached = summaryCache.get(key);
  if (!cached) {
    return null;
  }

  if (cached.expiresAt <= Date.now()) {
    summaryCache.delete(key);
    return null;
  }

  return cached.value;
};

const setCachedSummary = (key, value, ttlMs) => {
  summaryCache.set(key, {
    expiresAt: Date.now() + Math.max(ttlMs, 1000),
    value
  });
};

const httpsJsonRequest = (url, { method = 'GET', headers = {}, body = null, timeoutMs = 8000, rejectUnauthorized = true } = {}) =>
  new Promise((resolve, reject) => {
    const requestUrl = typeof url === 'string' ? new URL(url) : url;
    const agent = requestUrl.protocol === 'https:' ? new https.Agent({ rejectUnauthorized }) : undefined;
    const client = requestUrl.protocol === 'http:' ? http : https;
    const request = client.request(
      requestUrl,
      {
        method,
        headers,
        agent
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed = null;

          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }

          resolve({
            ok: response.statusCode >= 200 && response.statusCode < 300,
            status: response.statusCode || 0,
            headers: response.headers,
            json: async () => parsed
          });
        });
      }
    );

    request.on('error', reject);
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error('Request timed out.'));
    });

    if (body) {
      request.write(body);
    }

    request.end();
  });

const getGrafanaConfig = () => config.infrastructureMetrics || {};

const extractCookieHeader = (setCookieHeader) => {
  if (!setCookieHeader) {
    return null;
  }

  const values = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const pairs = values
    .map((value) => String(value).split(';', 1)[0].trim())
    .filter(Boolean);

  return pairs.length > 0 ? pairs.join('; ') : null;
};

const getAuthHeaders = async (grafanaConfig) => {
  if (grafanaConfig.token) {
    return {
      Authorization: `Bearer ${grafanaConfig.token}`
    };
  }

  if (!grafanaConfig.username || !grafanaConfig.password) {
    throw new Error('Grafana credentials are not configured.');
  }

  const loginResponse = await httpsJsonRequest(
    `${grafanaConfig.baseUrl}/login`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        user: grafanaConfig.username,
        password: grafanaConfig.password
      }),
      timeoutMs: grafanaConfig.timeoutMs,
      rejectUnauthorized: !grafanaConfig.insecureSkipTlsVerify
    },
  );

  if (!loginResponse.ok) {
    throw new Error(`Grafana login failed (${loginResponse.status}).`);
  }

  const cookieHeader = extractCookieHeader(loginResponse.headers['set-cookie']);
  if (!cookieHeader) {
    throw new Error('Grafana login did not return a session cookie.');
  }

  return {
    Cookie: cookieHeader
  };
};

const getGrafanaHeaders = async () => {
  const grafanaConfig = getGrafanaConfig();
  const authHeaders = await getAuthHeaders(grafanaConfig);

  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-Grafana-Org-Id': String(grafanaConfig.orgId),
    ...authHeaders
  };
};

const fetchDatasources = async (headers) => {
  const grafanaConfig = getGrafanaConfig();
  const response = await httpsJsonRequest(`${grafanaConfig.baseUrl}/api/datasources`, {
    headers,
    timeoutMs: grafanaConfig.timeoutMs,
    rejectUnauthorized: !grafanaConfig.insecureSkipTlsVerify
  });

  if (!response.ok) {
    throw new Error(`Grafana datasource discovery failed (${response.status}).`);
  }

  const payload = await response.json().catch(() => []);
  return Array.isArray(payload) ? payload : [];
};

const resolveDatasourceUids = async (headers) => {
  const grafanaConfig = getGrafanaConfig();
  const datasources = await fetchDatasources(headers);

  const zabbix = datasources.find(
    (source) => source.name === grafanaConfig.zabbixDatasourceName || source.type === 'alexanderzobnin-zabbix-datasource'
  );
  const elasticsearch = datasources.find(
    (source) => source.name === grafanaConfig.elasticsearchDatasourceName || source.type === 'elasticsearch'
  );

  if (!zabbix?.uid) {
    throw new Error('Grafana Zabbix datasource could not be resolved.');
  }

  return {
    zabbixUid: zabbix.uid,
    elasticsearchUid: elasticsearch?.uid || null
  };
};

const buildZabbixQuery = (refId, item, group, zabbixUid, host) => ({
  refId,
  datasource: {
    type: 'alexanderzobnin-zabbix-datasource',
    uid: zabbixUid
  },
  group: {
    filter: group
  },
  host: {
    filter: host
  },
  item: {
    filter: item
  },
  ...ZABBIX_QUERY_DEFAULTS
});

const buildElasticGpfsQuery = (elasticUid) => ({
  refId: 'T',
  datasource: {
    type: 'elasticsearch',
    uid: elasticUid
  },
  alias: '',
  bucketAggs: [
    {
      field: '@timestamp',
      id: '2',
      settings: {
        interval: 'auto'
      },
      type: 'date_histogram'
    }
  ],
  metrics: [
    {
      id: '1',
      type: 'count'
    }
  ],
  query: '',
  timeField: '@timestamp',
  maxDataPoints: 100,
  intervalMs: 60000
});

const fetchQueryResults = async (queries, headers) => {
  const grafanaConfig = getGrafanaConfig();
  const response = await httpsJsonRequest(
    `${grafanaConfig.baseUrl}/api/ds/query`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: 'now-15m',
        to: 'now',
        queries
      }),
      timeoutMs: grafanaConfig.timeoutMs,
      rejectUnauthorized: !grafanaConfig.insecureSkipTlsVerify
    },
  );

  if (!response.ok) {
    throw new Error(`Grafana query failed (${response.status}).`);
  }

  const payload = await response.json().catch(() => ({}));
  return payload?.results || {};
};

const getLatestFrameValue = (resultEntry) => {
  const frame = resultEntry?.frames?.[0];
  const values = frame?.data?.values?.[1];
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }

  const latest = values[values.length - 1];
  return typeof latest === 'number' ? latest : Number(latest);
};

const getFrameValueSum = (resultEntry) => {
  const frame = resultEntry?.frames?.[0];
  const values = frame?.data?.values?.[1];
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }

  return values.reduce((total, value) => total + (typeof value === 'number' ? value : Number(value) || 0), 0);
};

const buildSummaryFromResults = (results) => {
  const summary = buildBaseSummary();

  summary.capacity.totalNodes = getLatestFrameValue(results.A);
  summary.capacity.totalUsers = getLatestFrameValue(results.B);
  summary.capacity.activeUsers = getLatestFrameValue(results.C);
  summary.jobs.running = getLatestFrameValue(results.D);
  summary.jobs.pending = getLatestFrameValue(results.E);
  summary.jobs.suspended = getLatestFrameValue(results.F);
  summary.utilization.cpuPct = getLatestFrameValue(results.G);
  summary.utilization.gpuPct = getLatestFrameValue(results.H);
  summary.utilization.gpuMemPct = getLatestFrameValue(results.I);
  summary.utilization.gpuRequestedPct = getLatestFrameValue(results.J);
  summary.queues.sharedUsedSlots = getLatestFrameValue(results.K);
  summary.queues.serviceUsedSlots = getLatestFrameValue(results.L);
  summary.storage.gpfsWaiters = getLatestFrameValue(results.M);
  summary.storage.gpfsQuorumNodes = getLatestFrameValue(results.N);
  summary.storage.gpfsManagerNodes = getLatestFrameValue(results.O);
  summary.storage.isilonNodes = getLatestFrameValue(results.P);
  summary.storage.isilonDownNodes = getLatestFrameValue(results.Q);
  summary.facility.powerKw = getLatestFrameValue(results.R);
  summary.capacity.totalRamTb = getLatestFrameValue(results.S);
  summary.capacity.okProtocolNodes = getLatestFrameValue(results.T);
  summary.availability.open = getLatestFrameValue(results.U);
  summary.availability.closedAdm = getLatestFrameValue(results.V);
  summary.availability.closedBusy = getLatestFrameValue(results.W);
  summary.availability.closedFull = getLatestFrameValue(results.X);
  summary.availability.closedLim = getLatestFrameValue(results.Y);
  summary.availability.unavailable = getLatestFrameValue(results.Z);
  summary.availability.unreachable = getLatestFrameValue(results.AA);

  return summary;
};

const buildSummaryQueries = (zabbixUid) => {
  const grafanaConfig = getGrafanaConfig();
  const host = grafanaConfig.accessHost;
  const totalNodesGroup = grafanaConfig.totalNodesGroup || '';
  const totalUsersGroup = grafanaConfig.totalUsersGroup || '';
  const activeUsersGroup = grafanaConfig.activeUsersGroup || '';
  const protocolNodesGroup = grafanaConfig.protocolNodesGroup || '';

  return [
    buildZabbixQuery('A', SUMMARY_METRIC_DEFINITIONS.totalNodes.item, totalNodesGroup, zabbixUid, host),
    buildZabbixQuery('B', SUMMARY_METRIC_DEFINITIONS.totalUsers.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('C', SUMMARY_METRIC_DEFINITIONS.activeUsers.item, activeUsersGroup, zabbixUid, host),
    buildZabbixQuery('D', SUMMARY_METRIC_DEFINITIONS.runningJobs.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('E', SUMMARY_METRIC_DEFINITIONS.pendingJobs.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('F', SUMMARY_METRIC_DEFINITIONS.suspendedJobs.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('G', SUMMARY_METRIC_DEFINITIONS.cpuPct.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('H', SUMMARY_METRIC_DEFINITIONS.gpuPct.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('I', SUMMARY_METRIC_DEFINITIONS.gpuMemPct.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('J', SUMMARY_METRIC_DEFINITIONS.gpuRequestedPct.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('K', SUMMARY_METRIC_DEFINITIONS.sharedUsedSlots.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('L', SUMMARY_METRIC_DEFINITIONS.serviceUsedSlots.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('M', SUMMARY_METRIC_DEFINITIONS.gpfsWaiters.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('N', SUMMARY_METRIC_DEFINITIONS.gpfsQuorumNodes.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('O', SUMMARY_METRIC_DEFINITIONS.gpfsManagerNodes.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('P', SUMMARY_METRIC_DEFINITIONS.isilonNodes.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('Q', SUMMARY_METRIC_DEFINITIONS.isilonDownNodes.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('R', SUMMARY_METRIC_DEFINITIONS.powerKw.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('S', SUMMARY_METRIC_DEFINITIONS.totalRamTb.item, activeUsersGroup, zabbixUid, host),
    buildZabbixQuery('T', SUMMARY_METRIC_DEFINITIONS.okProtocolNodes.item, protocolNodesGroup, zabbixUid, host),
    buildZabbixQuery('U', SUMMARY_METRIC_DEFINITIONS.openHosts.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('V', SUMMARY_METRIC_DEFINITIONS.closedAdmHosts.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('W', SUMMARY_METRIC_DEFINITIONS.closedBusyHosts.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('X', SUMMARY_METRIC_DEFINITIONS.closedFullHosts.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('Y', SUMMARY_METRIC_DEFINITIONS.closedLimHosts.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('Z', SUMMARY_METRIC_DEFINITIONS.unavailableHosts.item, totalUsersGroup, zabbixUid, host),
    buildZabbixQuery('AA', SUMMARY_METRIC_DEFINITIONS.unreachableHosts.item, totalUsersGroup, zabbixUid, host)
  ];
};

export const getInfrastructureSummary = async () => {
  const grafanaConfig = getGrafanaConfig();
  const enabled = Boolean(grafanaConfig.enabled && grafanaConfig.baseUrl && (grafanaConfig.token || (grafanaConfig.username && grafanaConfig.password)));

  if (!enabled) {
    return buildDisabledResponse();
  }

  const cacheKey = `summary:${grafanaConfig.orgId}`;
  const cached = getCachedSummary(cacheKey);
  if (cached) {
    return cached;
  }

  const errors = [];

  try {
    const headers = await getGrafanaHeaders();
    const { zabbixUid, elasticsearchUid } = await resolveDatasourceUids(headers);
    const summaryResults = await fetchQueryResults(buildSummaryQueries(zabbixUid), headers);
    const summary = buildSummaryFromResults(summaryResults);

    if (elasticsearchUid) {
      try {
        const trendResults = await fetchQueryResults([buildElasticGpfsQuery(elasticsearchUid)], headers);
        summary.trends.gpfsClientLogEvents15m = getFrameValueSum(trendResults.T);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }

    const payload = {
      enabled: true,
      available: true,
      partial: errors.length > 0,
      asOf: new Date().toISOString(),
      summary,
      errors,
      source: {
        provider: 'grafana',
        orgId: grafanaConfig.orgId
      }
    };
    setCachedSummary(cacheKey, payload, grafanaConfig.cacheTtlMs);
    return payload;
  } catch (error) {
    return {
      enabled: true,
      available: false,
      partial: false,
      asOf: null,
      summary: null,
      errors: [error instanceof Error ? error.message : String(error)],
      source: {
        provider: 'grafana',
        orgId: grafanaConfig.orgId
      }
    };
  }
};
