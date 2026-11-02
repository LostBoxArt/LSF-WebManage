import type {
  ClosedHostRecord,
  GpfsHealthSummary,
  GpfsNodeComponent,
  GpfsNodeRecord,
  HostFilterPreset,
  HostInputToken,
  HostReasonMeta,
  HostRowViewModel,
  HostStatusPresentation,
  HostStatusRecord,
  MonitoringSessionRecord,
  StatusTone
} from '../types/operations';
import type { LogEntry } from '../types/history';

const HOST_TOKEN_PATTERN = /^[A-Za-z0-9._-]+$/;
const HOST_REASON_PATTERN = /^(.*?)(?:\s*\(Executed by:\s*([^)]+)\))?$/;

const STATUS_LABELS: Record<string, HostStatusPresentation> = {
  ok: { label: 'Open', tone: 'healthy' },
  open: { label: 'Open', tone: 'healthy' },
  closed_admin: { label: 'Admin Closed', tone: 'warning' },
  closed_adm: { label: 'Admin Closed', tone: 'warning' },
  closed_lim: { label: 'Closed LIM', tone: 'warning' },
  lim: { label: 'Closed LIM', tone: 'warning' },
  closed_full: { label: 'Full', tone: 'neutral' },
  full: { label: 'Full', tone: 'neutral' },
  closed_busy: { label: 'Busy', tone: 'neutral' },
  busy: { label: 'Busy', tone: 'neutral' },
  unavail: { label: 'Unavailable', tone: 'danger' },
  unreach: { label: 'Unreachable', tone: 'danger' }
};

const MONITORING_LABELS: Record<string, string> = {
  active: 'Waiting',
  rebooting: 'Rebooting',
  completed: 'Completed',
  failed: 'Needs Intervention',
  timeout: 'Timed Out',
  cancelled: 'Cancelled'
};

export const statusToneClass = (tone: StatusTone) => {
  switch (tone) {
    case 'healthy':
      return 'ops-badge ops-badge-healthy';
    case 'warning':
      return 'ops-badge ops-badge-warning';
    case 'danger':
      return 'ops-badge ops-badge-danger';
    case 'info':
      return 'ops-badge ops-badge-info';
    default:
      return 'ops-badge ops-badge-neutral';
  }
};

export const normalizeHostStatus = (status: string): HostStatusPresentation => {
  const normalized = status.trim().toLowerCase();
  return STATUS_LABELS[normalized] || {
    label: status,
    tone: normalized.includes('closed') ? 'warning' : 'neutral'
  };
};

const normalizeHostState = (status: string) => status.trim().toLowerCase();
const isOpenState = (status: string) => ['ok', 'open'].includes(normalizeHostState(status));
const isBusyState = (status: string) => ['closed_busy', 'busy'].includes(normalizeHostState(status));
const isFullState = (status: string) => ['closed_full', 'full'].includes(normalizeHostState(status));
const isLimClosedState = (status: string) => ['closed_lim', 'lim'].includes(normalizeHostState(status));
const isAdminClosedState = (status: string) => ['closed_adm', 'closed_admin'].includes(normalizeHostState(status));
const isUnavailableState = (status: string) => ['unavail', 'unreach'].includes(normalizeHostState(status));

export const getMonitoringLabel = (status: string | null) => {
  if (!status) return 'Not monitored';
  return MONITORING_LABELS[status] || status;
};

export const parseHostReason = (reason: string | null | undefined): HostReasonMeta | null => {
  if (!reason || reason === '-') {
    return null;
  }

  const match = reason.match(HOST_REASON_PATTERN);
  if (!match) {
    return { summary: reason, executor: null };
  }

  const summary = match[1]?.trim() || reason.trim();
  const executor = match[2]?.trim() || null;

  return { summary, executor };
};

export const formatRelativeTime = (value: string | number | null | undefined) => {
  if (!value) return 'N/A';

  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'N/A';
  }

  const diffMs = date.getTime() - Date.now();
  const absMs = Math.abs(diffMs);
  const minutes = Math.round(absMs / 60000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${diffMs < 0 ? `${minutes}m ago` : `in ${minutes}m`}`;

  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${diffMs < 0 ? `${hours}h ago` : `in ${hours}h`}`;

  const days = Math.round(hours / 24);
  return `${diffMs < 0 ? `${days}d ago` : `in ${days}d`}`;
};

export const formatAbsoluteTime = (value: string | number | null | undefined) => {
  if (!value) return 'N/A';

  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'N/A';
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
};

export const parseHostTokens = (input: string): HostInputToken[] => {
  return input
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((value) => ({
      value,
      isValid: HOST_TOKEN_PATTERN.test(value)
    }));
};

const buildHistoryIndex = (history: LogEntry[]) => {
  const index = new Map<string, LogEntry>();

  history.forEach((entry) => {
    const hosts = entry.host.split(/\s+/).filter(Boolean);
    hosts.forEach((host) => {
      if (!index.has(host)) {
        index.set(host, entry);
      }
    });
  });

  return index;
};

const buildClosedIndex = (closedHosts: ClosedHostRecord[]) => {
  const index = new Map<string, ClosedHostRecord>();

  closedHosts.forEach((record) => {
    index.set(record.hostname, record);
  });

  return index;
};

const buildSessionIndex = (sessions: MonitoringSessionRecord[]) => {
  const index = new Map<string, MonitoringSessionRecord>();

  sessions.forEach((session) => {
    index.set(session.host, session);
  });

  return index;
};

const getRecommendation = (host: HostStatusRecord, closedHost: ClosedHostRecord | undefined, session: MonitoringSessionRecord | undefined) => {
  const effectiveStatus = (closedHost?.status || host.status).trim().toLowerCase();

  if (session?.status === 'rebooting') return 'Waiting for reboot callback';
  if (session) return 'Monitoring in progress';
  if (isUnavailableState(host.status)) return 'Investigate host availability';
  if (closedHost) return closedHost.running_jobs > 0 ? 'Drain jobs or monitor until empty' : 'Ready to reopen or keep reserved';
  if (isFullState(effectiveStatus) || isBusyState(effectiveStatus)) return 'Working normally';
  if (host.utilization >= 90) return 'Working normally';
  if (host.runningJobs > 0) return 'Busy but open';
  return 'Idle and open';
};

export const buildHostRows = (
  hosts: HostStatusRecord[],
  closedHosts: ClosedHostRecord[],
  history: LogEntry[],
  sessions: MonitoringSessionRecord[]
): HostRowViewModel[] => {
  const closedIndex = buildClosedIndex(closedHosts);
  const historyIndex = buildHistoryIndex(history);
  const sessionIndex = buildSessionIndex(sessions);

  return hosts.map((host) => {
    const closedHost = closedIndex.get(host.hostname);
    const session = sessionIndex.get(host.hostname) || closedHost?.monitoring_session || null;
    const statusSource = closedHost?.status || host.status;

    return {
      hostname: host.hostname,
      rawStatus: statusSource,
      status: normalizeHostStatus(statusSource),
      maxJobs: host.maxJobs,
      runningJobs: host.runningJobs,
      utilization: host.utilization,
      additionalInfo: host.additionalInfo,
      reason: parseHostReason(closedHost?.reason),
      isClosed: statusSource.toLowerCase().startsWith('closed'),
      isUnavailable: isUnavailableState(statusSource),
      isMonitored: Boolean(closedHost?.is_monitored || session),
      monitoringStatus: closedHost?.monitoring_status || session?.status || null,
      monitoringSession: session,
      latestAction: historyIndex.get(host.hostname) || null,
      recommendation: getRecommendation(host, closedHost, session || undefined)
    };
  });
};

export const filterHostsByPreset = (rows: HostRowViewModel[], preset: HostFilterPreset) => {
  switch (preset) {
    case 'open':
      return rows.filter((row) => isOpenState(row.rawStatus) && !row.isMonitored);
    case 'free':
      return rows.filter((row) => isOpenState(row.rawStatus) && row.runningJobs === 0);
    case 'full':
      return rows.filter((row) => isFullState(row.rawStatus));
    case 'attention':
      return rows.filter((row) => requiresOperatorAttention(row));
    case 'adminClosed':
      return rows.filter((row) => isAdminClosedState(row.rawStatus));
    case 'monitoring':
      return rows.filter((row) => row.isMonitored);
    case 'unavailable':
      return rows.filter((row) => row.isUnavailable);
    case 'busy':
      return rows.filter((row) => isBusyState(row.rawStatus));
    default:
      return rows;
  }
};

export const requiresOperatorAttention = (row: HostRowViewModel) => {
  const normalizedStatus = normalizeHostState(row.rawStatus);
  const monitoringState = row.monitoringStatus?.trim().toLowerCase() || '';

  return (
    row.isUnavailable ||
    isLimClosedState(normalizedStatus) ||
    monitoringState === 'failed' ||
    monitoringState === 'timeout'
  );
};

export const parseGpfsHealthOutput = (rawOutput: string): GpfsHealthSummary => {
  const normalizedOutput = rawOutput.replace(/\r/g, '').trim();
  const chunks = normalizedOutput
    .split(/(?=Node name:\s*)/g)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  const nodes: GpfsNodeRecord[] = chunks.map((chunk) => {
    const nodeMatch = chunk.match(/Node name:\s*([^\s]+)/);
    const statusMatch = chunk.match(/Node status:\s*([A-Z_]+)/);
    const nodeName = nodeMatch?.[1] || 'unknown';
    const nodeStatus = statusMatch?.[1] || 'UNKNOWN';

    const components: GpfsNodeComponent[] = [];
    const section = chunk.replace(/^[\s\S]*?Component\s+Status[\s\S]*?-{5,}/, '').trim();

    if (section) {
      section
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .forEach((line) => {
          const parts = line.split(/\s{2,}/).map((part) => part.trim()).filter(Boolean);
          const [component, status] = parts;

          if (!component || !status) {
            return;
          }

          if (!['GPFS', 'NETWORK', 'FILESYSTEM', 'PERFMON', 'THRESHOLD'].includes(component)) {
            return;
          }

          components.push({
            component,
            status,
            reason: parts[3] || '-'
          });
        });
    }

    return { nodeName, nodeStatus, components };
  });

  const degradedComponents = nodes.reduce((count, node) => {
    return count + node.components.filter((component) => component.status !== 'HEALTHY').length;
  }, 0);

  const degradedNodes = nodes.filter((node) => {
    return node.nodeStatus !== 'HEALTHY' || node.components.some((component) => component.status !== 'HEALTHY');
  }).length;

  const reasonCounts = new Map<string, number>();
  nodes.forEach((node) => {
    node.components.forEach((component) => {
      if (component.status !== 'HEALTHY' && component.reason && component.reason !== '-') {
        reasonCounts.set(component.reason, (reasonCounts.get(component.reason) || 0) + 1);
      }
    });
  });

  const topReasons = Array.from(reasonCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));

  return {
    totalNodes: nodes.length,
    degradedNodes,
    degradedComponents,
    topReasons,
    nodes,
    rawOutput,
    generatedAt: new Date().toISOString()
  };
};
