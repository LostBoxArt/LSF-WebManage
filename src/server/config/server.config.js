import path from 'path';
import fs from 'fs';

const rawPort = Number(process.env.PORT || 3001);
if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
  throw new Error(`PORT must be an integer between 1 and 65535 (got "${process.env.PORT}")`);
}
const port = rawPort;
const serverBaseUrl = process.env.SERVER_BASE_URL || `http://localhost:${port}`;
const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
if (process.env.TUI_CLIENT_TOKEN && process.env.TUI_CLIENT_TOKEN.length < 32) {
  throw new Error('TUI_CLIENT_TOKEN must be at least 32 characters when set');
}

const logDir = process.env.LOG_DIR || path.join(process.cwd(), 'data', 'logs');

// State and log directories are private; the service may run as an unprivileged user.
for (const dir of [dataDir, logDir]) {
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.chmodSync(dir, 0o700);
  } catch {
    // Startup surfaces unwritable paths later with a clearer error.
  }
}

// Scheduler intervals must never collapse into a subprocess storm.
const intervalMs = (raw, fallback, minimum = 60000) => {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < minimum) return fallback;
  return Math.min(value, 24 * 60 * 60 * 1000);
};

const flag = key => process.env[key]?.toLowerCase() === 'true';
const towerEnabled = flag('TOWER_ENABLED');
const hasVendor = ['HPE', 'DELL', 'LXCA'].some(prefix =>
  ['BASE', 'USER', 'PASS'].every(field => process.env[`${prefix}_${field}`]?.trim())
);

// An external producer can supply snapshots without local collector credentials.
const reportGenerator = (override, filename) => {
  const bundled = path.join(process.cwd(), 'scripts', filename);
  const generatorScript = override || bundled;
  const canRefresh = hasVendor || path.resolve(generatorScript) !== bundled;
  return { generatorScript, canRefresh };
};

export default {
  gpfsEnabled: flag('GPFS_ENABLED'),
  gpuEnabled: flag('GPU_ENABLED'),
  port,
  server: {
    // External URL where this server can be reached
    // Set SERVER_BASE_URL environment variable to override default
    baseUrl: serverBaseUrl
  },
  tui: {
    // Shared secret the TUI must send in x-client-token; unset disables TUI auth
    clientToken: process.env.TUI_CLIENT_TOKEN || ''
  },
  session: {
    secret: process.env.SESSION_SECRET || '',
    resave: false,
    saveUninitialized: false,
    store: {
      type: 'sqlite',
      // Directory for the SQLite session database
      dir: process.env.SESSION_DB_DIR || dataDir,
      // Filename for the SQLite session database
      db: process.env.SESSION_DB_NAME || 'sessions.sqlite',
      // Table name used by the session store
      table: 'sessions'
    },
    cookie: {
      secure: String(process.env.COOKIE_SECURE || 'false').toLowerCase() === 'true',
      httpOnly: true,
      maxAge: Number(process.env.SESSION_MAX_AGE_MS) || 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    },
    rolling: true
  },
  logs: {
    directory: process.env.LOG_DIR || path.join(process.cwd(), 'data', 'logs'),
    filename: 'manage.log',
    actionsToLog: [
      'open_hosts',
      'close_hosts',
      'monitor_host',
      'monitor_complete',
      'requeue_host_jobs'
    ]
  },
  email: {
    enabled: String(process.env.EMAIL_ENABLED || 'false').toLowerCase() === 'true',
    host: process.env.SMTP_HOST || 'localhost',
    port: Number(process.env.SMTP_PORT || 25),
    from: process.env.SMTP_FROM || 'webmanage@localhost',
    secure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    insecureSkipTlsVerify: String(process.env.SMTP_INSECURE_SKIP_TLS_VERIFY || 'false').toLowerCase() === 'true',
    to: process.env.SMTP_TO || ''
  },
  webhook: {
    enabled: String(process.env.WEBHOOK_ENABLED || 'false').toLowerCase() === 'true',
    urls: (process.env.WEBHOOK_URLS || '')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean),
    timeout: 5000,  // 5 seconds timeout
    retries: 2,     // Number of retry attempts
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'LSF-WebManage-Error-Reporter/1.0'
    }
  },
  tower: {
    enabled: towerEnabled,
    baseUrl: process.env.TOWER_BASE_URL || '',
    // AAP 2.4+ gateway path; classic Tower and AWX use /api/v2
    apiPrefix: (process.env.TOWER_API_PREFIX || '/api/controller/v2').replace(/\/$/, ''),
    workflowTemplateId: Number(process.env.TOWER_WORKFLOW_TEMPLATE_ID || 0),
    token: process.env.TOWER_TOKEN || '',
    callbackToken: process.env.TOWER_CALLBACK_TOKEN || '',
    insecureSkipTlsVerify: String(process.env.TOWER_INSECURE_SKIP_TLS_VERIFY || 'false').toLowerCase() === 'true',
    callbackUrl: process.env.TOWER_CALLBACK_URL || `${serverBaseUrl}/api/health/tower/callback`,
    timeout: 30000, // 30 seconds timeout for API calls
    retries: 2,
    lsfInitializationDelay: 6 * 60 * 1000, // fixed 6 minutes wait for LSF to initialize after reboot (in milliseconds)
  },
  zabbix: {
    enabled: String(process.env.ZABBIX_ENABLED || 'false').toLowerCase() === 'true',
    // API key for Zabbix authentication
    apiKey: process.env.ZABBIX_API_KEY || '',
    // When true, only allow /monitor calls from the target host's IP
    requireHostSelf: String(process.env.ZABBIX_REQUIRE_HOST_SELF || 'true').toLowerCase() !== 'false',
    // Default settings for Zabbix-triggered monitoring
    defaultSettings: {
      reboot: towerEnabled,
      reopen: true, // Reopen host after reboot by default
      user: 'zabbix' // Default user attribution
    }
  },
  cluster: {
    // Domain appended to short hostnames when an FQDN is required.
    // Leave empty to keep hostnames as provided.
    hostDomain: process.env.CLUSTER_HOST_DOMAIN || ''
  },
  auth: {
    // Group required for LDAP/AD logins
    adminGroup: process.env.ADMIN_GROUP || 'admins'
  },
  storage: {
    // Root directory for job/host usage reports, lab cache and state files
    dataDir
  },
  static: {
    path: path.join(process.cwd(), 'dist'),
    options: {
      maxAge: '1h',
      fallthrough: true,
      redirect: false
    }
  },
  powerUsage: {
    enabled: flag('POWER_REPORT_ENABLED'),
    // Directory containing all_vendor_power_cpu_report_YYYYMMDD_HHMMSS.csv
    reportDir: process.env.POWER_REPORT_DIR || path.join(process.cwd(), 'data', 'power-reports'),
    // Power report generator script used for live host refreshes
    ...reportGenerator(process.env.POWER_REPORT_GENERATOR_SCRIPT, 'all_vendor_power_cpu_report.py'),
    generatorTimeoutMs: intervalMs(process.env.POWER_REPORT_GENERATOR_TIMEOUT_MS, 300000, 1000),
    scheduleEnabled: String(process.env.POWER_REPORT_SCHEDULE_ENABLED || 'false').toLowerCase() === 'true',
    scheduleIntervalMs: intervalMs(process.env.POWER_REPORT_SCHEDULE_INTERVAL_MS, 900000)
  },
  hardware: {
    // HW State: hardware health collected from HPE OneView, Dell OpenManage
    // Enterprise and Lenovo XClarity Administrator.
    enabled: String(process.env.HW_STATE_ENABLED || 'false').toLowerCase() === 'true',
    // Directory containing hw_state_YYYYMMDD_HHMMSS.json snapshots
    reportDir: process.env.HW_STATE_REPORT_DIR || path.join(process.cwd(), 'data', 'hw-state'),
    ...reportGenerator(process.env.HW_STATE_GENERATOR_SCRIPT, 'hw_state_report.py'),
    generatorTimeoutMs: intervalMs(process.env.HW_STATE_GENERATOR_TIMEOUT_MS, 300000, 1000),
    cacheTtlMs: Number(process.env.HW_STATE_CACHE_TTL_MS || 60000),
    scheduleEnabled: String(process.env.HW_STATE_SCHEDULE_ENABLED || 'false').toLowerCase() === 'true',
    scheduleIntervalMs: intervalMs(process.env.HW_STATE_SCHEDULE_INTERVAL_MS, 900000)
  },
  inventory: {
    enabled: String(process.env.INVENTORY_ENABLED || 'false').toLowerCase() === 'true',
    baseUrl: (process.env.INVENTORY_BASE_URL || '').replace(/\/$/, ''),
    integrationToken: process.env.INVENTORY_INTEGRATION_TOKEN || '',
    timeoutMs: Number(process.env.INVENTORY_TIMEOUT_MS || 5000),
    cacheTtlMs: Number(process.env.INVENTORY_CACHE_TTL_MS || 60000)
  },
  infrastructureMetrics: {
    enabled: String(process.env.GRAFANA_INFRA_ENABLED || 'false').toLowerCase() === 'true',
    baseUrl: (process.env.GRAFANA_BASE_URL || '').replace(/\/$/, ''),
    orgId: Number(process.env.GRAFANA_ORG_ID || 1),
    timeoutMs: Number(process.env.GRAFANA_TIMEOUT_MS || 8000),
    cacheTtlMs: Number(process.env.GRAFANA_CACHE_TTL_MS || 60000),
    insecureSkipTlsVerify: String(process.env.GRAFANA_INSECURE_SKIP_TLS_VERIFY || 'false').toLowerCase() === 'true',
    token: process.env.GRAFANA_SERVICE_TOKEN || '',
    username: process.env.GRAFANA_USERNAME || '',
    password: process.env.GRAFANA_PASSWORD || '',
    zabbixDatasourceName: process.env.GRAFANA_ZABBIX_DATASOURCE_NAME || 'Zabbix',
    elasticsearchDatasourceName: process.env.GRAFANA_ELASTICSEARCH_DATASOURCE_NAME || 'elasticsearch',
    accessHost: process.env.GRAFANA_ACCESS_HOST || '',
    ramItem: process.env.GRAFANA_RAM_ITEM || 'check_ram',
    totalNodesGroup: process.env.GRAFANA_TOTAL_NODES_GROUP || '',
    totalUsersGroup: process.env.GRAFANA_TOTAL_USERS_GROUP || '',
    activeUsersGroup: process.env.GRAFANA_ACTIVE_USERS_GROUP || '',
    protocolNodesGroup: process.env.GRAFANA_PROTOCOL_NODES_GROUP || ''
  }
};
