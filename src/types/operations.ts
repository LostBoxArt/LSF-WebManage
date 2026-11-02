import type { LogEntry } from './history';

export interface HostStatusRecord {
  hostname: string;
  status: string;
  jobLU: string;
  maxJobs: number;
  runningJobs: number;
  utilization: number;
  additionalInfo: string;
}

export interface MonitoringSessionRecord {
  id: string;
  host: string;
  user: string;
  reason: string;
  shouldReboot: boolean;
  shouldOpen: boolean;
  startTime: string;
  lastCheckTime: string;
  status: string;
  jobCount: number | null;
  errorCount: number;
  towerJobId: string | null;
  towerStatus?: string | null;
  towerElapsed: number | null;
  towerSubmittedAt?: string | null;
  towerStartedAt?: string | null;
  towerFinishedAt?: string | null;
  towerLastCheckedAt?: string | null;
  towerJobExplanation?: string | null;
  towerCallbackReceivedAt?: string | null;
  reopenAt: number | null;
}

export interface MonitoringStats {
  active: number;
  completed: number;
  failed: number;
  timeout: number;
  total: number;
  recent: MonitoringSessionRecord[];
}

export interface MonitoringOverview {
  active: boolean;
  interval: number;
  lastUnavailableCount: number;
  lastUnavailableHosts: string[];
  availabilityMonitor: {
    active: boolean;
    interval: number;
    lastUnavailableCount: number;
    lastUnavailableHosts: string[];
  };
  monitoringManager: {
    active: number;
    running: boolean;
    checkInterval: number;
    stats: MonitoringStats;
  };
  sessions: MonitoringSessionRecord[];
}

export interface ClosedHostRecord {
  hostname: string;
  status: string;
  running_jobs: number;
  reason: string;
  is_monitored: boolean;
  monitoring_status: string | null;
  monitoring_session?: MonitoringSessionRecord | null;
}

export interface ClosedHostsResponse {
  hosts: ClosedHostRecord[];
}

export interface HostJobsRecord {
  jobid: string;
  user: string;
  stat: string;
  queue: string;
  job_name: string;
  start_time: string;
}

export interface HostJobsResponse {
  hostname: string;
  jobs: HostJobsRecord[];
  count: number;
  error?: string;
}

export interface QueueStatusRecord {
  queue_name: string;
  status: string;
  priority: number;
  max: number;
  njobs: number;
  pend: number;
  run: number;
  susp: number;
  pjobs: number;
  utilization: number;
}

export interface ReportsInfoResponse {
  success: boolean;
  monitoring: {
    active: boolean;
    interval: string;
    nextCapture: string;
  };
  storage: {
    currentFile: {
      exists: boolean;
      size?: number;
      modified?: string;
    };
    directory: {
      totalSize: number;
      fileCount: number;
      path: string;
    };
  };
  reports: {
    weekly_count: number;
    monthly_count: number;
    total_reports: number;
  };
  labCache?: {
    exists: boolean;
    lastUpdated?: string;
    hoursSinceUpdate?: number;
    needsUpdate: boolean;
    nextUpdateWindow: string;
  };
  timestamp: string;
}

export type StatusTone = 'neutral' | 'healthy' | 'warning' | 'danger' | 'info';

export interface HostStatusPresentation {
  label: string;
  tone: StatusTone;
}

export interface HostReasonMeta {
  summary: string;
  executor: string | null;
}

export interface InventoryHostContext {
  queryHostname: string;
  hostname: string;
  shortHostname: string;
  hostClass: string | null;
  status: string | null;
  statusSource: string | null;
  lastSeen: string | null;
  archived: boolean;
  archiveReason: string | null;
  archiveNotes: string | null;
  archivedAt: string | null;
  removalDate: string | null;
  removedBy: string | null;
  archiveSource: string | null;
  manufacturer: string | null;
  modelName: string | null;
  serialNumber: string | null;
  rack: string | null;
  rackPlace: string | null;
  dcimChassis: string | null;
  roomName: string | null;
  cageName: string | null;
  installDate: string | null;
  updatedAt: string | null;
}

export interface InventoryContextResponse {
  enabled: boolean;
  available: boolean;
  found: boolean;
  context: InventoryHostContext | null;
  error: string | null;
  linkUrl: string | null;
}

export interface InfrastructureCapacitySummary {
  totalNodes: number | null;
  totalUsers: number | null;
  activeUsers: number | null;
  totalRamTb: number | null;
  okProtocolNodes: number | null;
}

export interface InfrastructureJobsSummary {
  running: number | null;
  pending: number | null;
  suspended: number | null;
}

export interface InfrastructureUtilizationSummary {
  cpuPct: number | null;
  gpuPct: number | null;
  gpuMemPct: number | null;
  gpuRequestedPct: number | null;
}

export interface InfrastructureQueuesSummary {
  sharedUsedSlots: number | null;
  serviceUsedSlots: number | null;
}

export interface InfrastructureStorageSummary {
  gpfsWaiters: number | null;
  gpfsQuorumNodes: number | null;
  gpfsManagerNodes: number | null;
  isilonNodes: number | null;
  isilonDownNodes: number | null;
}

export interface InfrastructureFacilitySummary {
  powerKw: number | null;
}

export interface InfrastructureAvailabilitySummary {
  open: number | null;
  closedAdm: number | null;
  closedBusy: number | null;
  closedFull: number | null;
  closedLim: number | null;
  unavailable: number | null;
  unreachable: number | null;
}

export interface InfrastructureTrendsSummary {
  gpfsClientLogEvents15m: number | null;
}

export interface InfrastructureSummary {
  capacity: InfrastructureCapacitySummary;
  jobs: InfrastructureJobsSummary;
  utilization: InfrastructureUtilizationSummary;
  queues: InfrastructureQueuesSummary;
  storage: InfrastructureStorageSummary;
  facility: InfrastructureFacilitySummary;
  availability: InfrastructureAvailabilitySummary;
  trends: InfrastructureTrendsSummary;
}

export interface InfrastructureSummaryResponse {
  enabled: boolean;
  available: boolean;
  partial: boolean;
  asOf: string | null;
  summary: InfrastructureSummary | null;
  errors: string[];
  source: {
    provider: string;
    orgId: number | null;
  };
}

export interface HostRowViewModel {
  hostname: string;
  rawStatus: string;
  status: HostStatusPresentation;
  maxJobs: number;
  runningJobs: number;
  utilization: number;
  additionalInfo: string;
  reason: HostReasonMeta | null;
  isClosed: boolean;
  isUnavailable: boolean;
  isMonitored: boolean;
  monitoringStatus: string | null;
  monitoringSession: MonitoringSessionRecord | null;
  latestAction: LogEntry | null;
  recommendation: string;
}

export type HostFilterPreset =
  | 'all'
  | 'open'
  | 'free'
  | 'full'
  | 'attention'
  | 'adminClosed'
  | 'monitoring'
  | 'unavailable'
  | 'busy';

export interface HostInputToken {
  value: string;
  isValid: boolean;
}

export interface GpfsNodeComponent {
  component: string;
  status: string;
  reason: string;
}

export interface GpfsNodeRecord {
  nodeName: string;
  nodeStatus: string;
  components: GpfsNodeComponent[];
}

export interface GpfsReasonSummary {
  reason: string;
  count: number;
}

export interface GpfsHealthSummary {
  totalNodes: number;
  degradedNodes: number;
  degradedComponents: number;
  topReasons: GpfsReasonSummary[];
  nodes: GpfsNodeRecord[];
  rawOutput: string;
  generatedAt: string;
}
