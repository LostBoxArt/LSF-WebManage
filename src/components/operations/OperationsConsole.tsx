import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronsLeft,
  ChevronsRight,
  ChevronRight,
  Cpu,
  ExternalLink,
  Gauge,
  HardDrive,
  Layers3,
  Loader2,
  MonitorUp,
  PlayCircle,
  Power,
  RefreshCcw,
  Search,
  Server,
  ServerCog,
  ShieldAlert,
  TerminalSquare,
  TimerReset,
  Wrench,
  X
} from 'lucide-react';
import { CommandMenu, type CommandMenuItem } from '../CommandMenu/CommandMenu';
import { Header } from '../Header/Header';
import Reports from '../Reports';
import HwStateSection from './HwStateSection';
import { useCommandExecution } from '../../hooks/useCommandExecution';
import { coreFeatures, type Features } from '../../lib/features';
import { useOperationsConsoleData, type FeedIssues } from '../../hooks/useOperationsConsoleData';
import {
  filterHostsByPreset,
  formatAbsoluteTime,
  formatRelativeTime,
  getMonitoringLabel,
  parseHostTokens,
  requiresOperatorAttention,
  statusToneClass
} from '../../lib/operations';
import type { LogEntry } from '../../types/history';
import type {
  GpfsHealthSummary,
  HostFilterPreset,
  HostJobsRecord,
  HostJobsResponse,
  HostRowViewModel,
  InfrastructureSummaryResponse,
  InventoryContextResponse,
  GpfsNodeRecord,
  MonitoringSessionRecord,
  StatusTone
} from '../../types/operations';

type SectionId = 'overview' | 'hosts' | 'monitoring' | 'gpfs' | 'reports' | 'hwState';
type HostActionType = 'open' | 'close' | 'monitor' | 'requeue';
type HostActionSource = 'filtered' | 'selected' | 'typed';
type HostSortField = 'hostname' | 'status' | 'runningJobs' | 'utilization' | 'monitoring' | 'reason';
type OverviewSortField = 'target' | 'status' | 'signal' | 'nextStep';
type MonitoringSortField = 'host' | 'status' | 'reason' | 'jobCount' | 'lastCheckTime';
type GpfsSortField = 'nodeName' | 'nodeStatus' | 'components' | 'reasons';
type HostJobsSortField = 'jobid' | 'user' | 'queue' | 'start_time';
type SortDirection = 'asc' | 'desc';

interface ManageInterfaceProps {
  features?: Features;
  username: string;
  onLogout: () => void;
}

interface ConsoleMessage {
  title: string;
  content: string;
  tone: 'info' | 'error';
}

interface OverviewIssueItem {
  key: string;
  target: string;
  statusLabel: string;
  statusTone: StatusTone;
  signal: string;
  signalValue: number;
  nextStep: string;
}

type PendingConfirmation =
  | {
      kind: 'host';
      action: HostActionType;
      hosts: string[];
      source: HostActionSource;
      reason: string;
      reboot: boolean;
      openAfterReboot: boolean;
    }
  | {
      kind: 'gpfs';
      action: 'resolve_event' | 'start_gpfs';
      nodes: string[];
      eventName: string;
    };

const STORAGE_KEY = 'ops-active-section';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'ops-sidebar-collapsed';
const MAX_PREVIEW_HOSTS = 10;
const QUICK_ACTION_REASON_REQUIRED = 'Add a reason in Host Actions before reviewing this action.';
const HOST_PRESET_LABELS: Record<HostFilterPreset, string> = {
  all: 'All hosts',
  open: 'Open',
  free: 'Free',
  busy: 'Busy',
  full: 'Full',
  unavailable: 'Unavailable',
  adminClosed: 'Admin closed',
  monitoring: 'Monitoring',
  attention: 'Needs action'
};
const HOST_ACTION_SOURCE_LABELS: Record<HostActionSource, string> = {
  selected: 'Selected hosts',
  filtered: 'Current view',
  typed: 'Manual list'
};
const HOST_ACTION_META: Record<
  HostActionType,
  {
    label: string;
    shortLabel: string;
    description: string;
    icon: typeof Power;
  }
> = {
  open: {
    label: 'Open hosts',
    shortLabel: 'Open',
    description: 'Return selected hosts to scheduling.',
    icon: PlayCircle
  },
  close: {
    label: 'Close hosts',
    shortLabel: 'Close',
    description: 'Reserve hosts for maintenance or investigation.',
    icon: Power
  },
  monitor: {
    label: 'Monitor until empty',
    shortLabel: 'Monitor',
    description: 'Drain running jobs and optionally reboot after completion.',
    icon: MonitorUp
  },
  requeue: {
    label: 'Requeue jobs',
    shortLabel: 'Requeue',
    description: 'Move jobs off the selected hosts.',
    icon: TimerReset
  }
};

const SECTION_META: Record<SectionId, { title: string; description: string; icon: typeof Activity }> = {
  overview: {
    title: 'Overview',
    description: 'Cluster state, active interventions, and recent operator activity.',
    icon: Activity
  },
  hosts: {
    title: 'Hosts',
    description: 'Search hosts, inspect state, and stage safe bulk actions from one workspace.',
    icon: Server
  },
  monitoring: {
    title: 'Monitoring',
    description: 'Track maintenance sessions and the next action for each host.',
    icon: MonitorUp
  },
  gpfs: {
    title: 'GPFS',
    description: 'Health-first storage operations with node scope previews before repair actions.',
    icon: HardDrive
  },
  reports: {
    title: 'Reports',
    description: 'Usage analytics, freshness, and export-ready operational reporting.',
    icon: Layers3
  },
  hwState: {
    title: 'HW State',
    description: 'Hardware health from configured sources.',
    icon: ServerCog
  }
};

const isMac = typeof navigator !== 'undefined' && navigator.platform.toUpperCase().includes('MAC');

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
};

const BMC_SUFFIX = import.meta.env.VITE_BMC_HOST_SUFFIX ?? '-ilo';

const buildBmcUrl = (hostname: string) => {
  const [shortHostname, ...domainParts] = hostname.trim().toLowerCase().split('.').filter(Boolean);
  return shortHostname ? `https://${[`${shortHostname}${BMC_SUFFIX}`, ...domainParts].join('.')}` : null;
};

const formatHostCount = (count: number) => `${count} host${count === 1 ? '' : 's'}`;

const compareText = (left: string, right: string) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
const compareNumber = (left: number | null | undefined, right: number | null | undefined) => (left ?? -1) - (right ?? -1);
const compareDate = (left: string | number | null | undefined, right: string | number | null | undefined) => {
  const leftValue = left ? new Date(left).getTime() : 0;
  const rightValue = right ? new Date(right).getTime() : 0;
  if (Number.isNaN(leftValue) || Number.isNaN(rightValue)) {
    return compareText(String(left || ''), String(right || ''));
  }
  return leftValue - rightValue;
};
const getNextSortDirection = <T,>(field: T, currentField: T, currentDirection: SortDirection, defaultDirection: SortDirection) =>
  field === currentField ? (currentDirection === 'asc' ? 'desc' : 'asc') : defaultDirection;
const isAdminClosedStatus = (status: string) => ['closed_adm', 'closed_admin'].includes(status.trim().toLowerCase());
const getHostReasonDisplay = (row: HostRowViewModel) => row.reason?.summary || row.recommendation;

export const TableSortButton = ({
  label,
  isActive,
  direction,
  onClick,
  align = 'left'
}: {
  label: string;
  isActive: boolean;
  direction: SortDirection;
  onClick: () => void;
  align?: 'left' | 'right';
}) => (
  <button
    type="button"
    className={`ops-table-sort ${isActive ? 'is-active' : ''} ${align === 'right' ? 'justify-end' : ''}`}
    onClick={onClick}
  >
    <span>{label}</span>
    <span className={`ops-table-sort-indicator ${isActive ? 'is-active' : ''}`} aria-hidden="true">
      {isActive ? (direction === 'asc' ? '↑' : '↓') : '↕'}
    </span>
  </button>
);

const OVERVIEW_GPFS_MINOR_REASON = /ib_rdma_ext_port_speed_low/i;
const OVERVIEW_GPFS_MAJOR_REASON =
  /cluster_connections_down|out_of_memory|mmfsd_abort_warn|ib_rdma_ports_undefined|no_disk_space_inode|all_disks_down|disk_down|nsd_down/i;

const getHostActionSummary = (action: HostActionType, reboot = false) => {
  if (action === 'monitor') {
    return reboot ? 'Monitor until empty + reboot' : 'Monitor until empty';
  }

  return HOST_ACTION_META[action].label;
};

const getHostActionReviewLabel = (action: HostActionType, count: number, reboot = false) => {
  const subject = formatHostCount(count);

  switch (action) {
    case 'open':
      return `Review opening ${subject}`;
    case 'close':
      return `Review closing ${subject}`;
    case 'monitor':
      return reboot ? `Review monitoring and rebooting ${subject}` : `Review monitoring ${subject}`;
    case 'requeue':
      return `Review requeueing jobs on ${subject}`;
  }
};

const getHostActionButtonClass = (action: HostActionType, kind: 'compact' | 'regular' = 'regular') => {
  const base = kind === 'compact' ? 'ops-inline-action' : 'ops-button-secondary';

  switch (action) {
    case 'open':
      return `${base} is-open`;
    case 'close':
      return `${base} is-close`;
    case 'monitor':
      return `${base} is-monitor`;
    case 'requeue':
      return `${base} is-requeue`;
  }
};

const getPendingConfirmationLabel = (confirmation: PendingConfirmation | null) => {
  if (!confirmation) {
    return 'Submitting action…';
  }

  if (confirmation.kind === 'host') {
    return `${getHostActionSummary(confirmation.action, confirmation.action === 'monitor' ? confirmation.reboot : false)} in progress…`;
  }

  return confirmation.action === 'resolve_event'
    ? `Resolving GPFS event \`${confirmation.eventName}\`…`
    : 'Starting GPFS…';
};

const uniqueValues = (items: string[]) => {
  return Array.from(
    new Set(
      items
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean)
    )
  );
};

const fetchJson = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, {
    credentials: 'include',
    ...init
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(payload?.error || `HTTP ${response.status}`);
  }

  return payload as T;
};

const matchesHostEntry = (entry: LogEntry, hostname: string) => {
  const tokens = entry.host
    .split(/[\s,]+/)
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return tokens.includes(hostname.toLowerCase());
};

const sortHosts = (rows: HostRowViewModel[], field: HostSortField, direction: SortDirection) => {
  const sorted = [...rows].sort((left, right) => {
    const multiplier = direction === 'asc' ? 1 : -1;

    if (field === 'hostname') {
      return compareText(left.hostname, right.hostname) * multiplier;
    }

    if (field === 'status') {
      return compareText(left.status.label, right.status.label) * multiplier;
    }

    if (field === 'utilization') {
      return (left.utilization - right.utilization) * multiplier;
    }

    if (field === 'monitoring') {
      return compareText(getMonitoringLabel(left.monitoringStatus), getMonitoringLabel(right.monitoringStatus)) * multiplier;
    }

    if (field === 'reason') {
      return compareText(getHostReasonDisplay(left), getHostReasonDisplay(right)) * multiplier;
    }

    return (left.runningJobs - right.runningJobs) * multiplier;
  });

  return sorted;
};

const sortOverviewIssues = (items: OverviewIssueItem[], field: OverviewSortField, direction: SortDirection) => {
  const multiplier = direction === 'asc' ? 1 : -1;

  return [...items].sort((left, right) => {
    if (field === 'target') {
      return compareText(left.target, right.target) * multiplier;
    }

    if (field === 'status') {
      return compareText(left.statusLabel, right.statusLabel) * multiplier;
    }

    if (field === 'nextStep') {
      return compareText(left.nextStep, right.nextStep) * multiplier;
    }

    const signalComparison = compareNumber(left.signalValue, right.signalValue);
    return signalComparison !== 0 ? signalComparison * multiplier : compareText(left.signal, right.signal) * multiplier;
  });
};

const sortMonitoringSessions = (sessions: MonitoringSessionRecord[], field: MonitoringSortField, direction: SortDirection) => {
  const multiplier = direction === 'asc' ? 1 : -1;

  return [...sessions].sort((left, right) => {
    if (field === 'host') {
      return compareText(left.host, right.host) * multiplier;
    }

    if (field === 'status') {
      return compareText(getMonitoringLabel(left.status), getMonitoringLabel(right.status)) * multiplier;
    }

    if (field === 'reason') {
      return compareText(left.reason, right.reason) * multiplier;
    }

    if (field === 'jobCount') {
      return compareNumber(left.jobCount, right.jobCount) * multiplier;
    }

    return compareDate(left.lastCheckTime, right.lastCheckTime) * multiplier;
  });
};

const sortGpfsNodes = (nodes: GpfsNodeRecord[], field: GpfsSortField, direction: SortDirection) => {
  const multiplier = direction === 'asc' ? 1 : -1;

  return [...nodes].sort((left, right) => {
    const leftUnhealthy = left.components.filter((component) => component.status !== 'HEALTHY');
    const rightUnhealthy = right.components.filter((component) => component.status !== 'HEALTHY');
    const leftReasons = uniqueValues(leftUnhealthy.map((component) => component.reason)).join(', ');
    const rightReasons = uniqueValues(rightUnhealthy.map((component) => component.reason)).join(', ');

    if (field === 'nodeName') {
      return compareText(left.nodeName, right.nodeName) * multiplier;
    }

    if (field === 'nodeStatus') {
      return compareText(left.nodeStatus, right.nodeStatus) * multiplier;
    }

    if (field === 'reasons') {
      return compareText(leftReasons, rightReasons) * multiplier;
    }

    return compareNumber(leftUnhealthy.length, rightUnhealthy.length) * multiplier;
  });
};

const sortHostJobs = (jobs: HostJobsRecord[], field: HostJobsSortField, direction: SortDirection) => {
  const multiplier = direction === 'asc' ? 1 : -1;

  return [...jobs].sort((left, right) => {
    if (field === 'jobid') {
      return compareText(left.jobid, right.jobid) * multiplier;
    }

    if (field === 'user') {
      return compareText(left.user, right.user) * multiplier;
    }

    if (field === 'queue') {
      return compareText(left.queue, right.queue) * multiplier;
    }

    return compareDate(left.start_time, right.start_time) * multiplier;
  });
};

export const MetricCard = ({
  title,
  value,
  caption,
  icon: Icon,
  tone = 'neutral',
  onClick,
  disabled = false
}: {
  title: string;
  value: string | number;
  caption: string;
  icon: typeof Server;
  tone?: 'neutral' | 'warning' | 'danger' | 'healthy' | 'info';
  onClick?: () => void;
  disabled?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`ops-metric-card ${onClick ? 'ops-metric-card-interactive' : ''} ${tone !== 'neutral' ? `ops-metric-card-${tone}` : ''}`}
  >
    <div className="ops-metric-header">
      <span className="ops-metric-label">{title}</span>
      <Icon className="h-4 w-4" />
    </div>
    <div className="ops-metric-value">{value}</div>
    <div className="ops-metric-caption">{caption}</div>
  </button>
);

export const Panel = ({
  title,
  description,
  actions,
  children,
  className = ''
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => (
  <section className={`ops-panel ${className}`.trim()}>
    <div className="ops-panel-header">
      <div>
        <h3 className="ops-panel-title">{title}</h3>
        {description ? <p className="ops-panel-description">{description}</p> : null}
      </div>
      {actions ? <div className="ops-panel-actions">{actions}</div> : null}
    </div>
    {children}
  </section>
);

export const EmptyState = ({ title, description }: { title: string; description: string }) => (
  <div className="ops-empty-state">
    <div className="ops-empty-state-title">{title}</div>
    <p className="ops-empty-state-copy">{description}</p>
  </div>
);

export const LoadingState = ({ label }: { label: string }) => (
  <div className="ops-loading-state">
    <Loader2 className="h-4 w-4 animate-spin" />
    <span>{label}</span>
  </div>
);

const formatInfrastructureNumber = (value: number | null | undefined, digits = 0) => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'N/A';
  }

  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(value);
};

const formatInfrastructurePercent = (value: number | null | undefined) => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'N/A';
  }

  return `${formatInfrastructureNumber(value, 0)}%`;
};

const getInfrastructureRowTone = (
  summary: InfrastructureSummaryResponse['summary'],
  kind: 'load' | 'utilization' | 'storage' | 'facility'
): StatusTone => {
  if (!summary) {
    return 'neutral';
  }

  if (kind === 'storage') {
    if ((summary.storage.isilonDownNodes || 0) > 0 || (summary.storage.gpfsWaiters || 0) > 0) {
      return 'warning';
    }
    return 'healthy';
  }

  if (kind === 'utilization') {
    if ((summary.utilization.gpuRequestedPct || 0) >= 90 || (summary.utilization.cpuPct || 0) >= 90) {
      return 'warning';
    }
    return 'info';
  }

  if (kind === 'load') {
    return (summary.jobs.pending || 0) > 0 ? 'info' : 'neutral';
  }

  return 'neutral';
};

const infrastructureToneClass = (tone: StatusTone) => {
  if (tone === 'danger') {
    return 'ops-signal-card is-danger';
  }

  if (tone === 'warning') {
    return 'ops-signal-card is-warning';
  }

  if (tone === 'healthy') {
    return 'ops-signal-card is-healthy';
  }

  if (tone === 'info') {
    return 'ops-signal-card is-info';
  }

  return 'ops-signal-card';
};

const formatDurationMinutes = (minutes: number) => {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return 'Not running';
  }

  return `Every ${minutes} minute${minutes === 1 ? '' : 's'}`;
};

const HostsPreview = ({ hosts }: { hosts: string[] }) => {
  if (hosts.length === 0) {
    return <span className="ops-muted-copy">No hosts selected.</span>;
  }

  const visible = hosts.slice(0, MAX_PREVIEW_HOSTS);
  const remaining = hosts.length - visible.length;

  return (
    <div className="ops-chip-list">
      {visible.map((hostname) => (
        <span key={hostname} className="ops-chip">
          {hostname}
        </span>
      ))}
      {remaining > 0 ? <span className="ops-chip ops-chip-muted">+{remaining} more</span> : null}
    </div>
  );
};

const buildOverviewIssueItems = (hostRows: HostRowViewModel[], gpfsHealth: GpfsHealthSummary | null): OverviewIssueItem[] => {
  const hostIssues: OverviewIssueItem[] = hostRows
    .filter((row) => requiresOperatorAttention(row))
    .map((row) => ({
      key: `host:${row.hostname}`,
      target: row.hostname,
      statusLabel: row.status.label,
      statusTone: row.status.tone,
      signal: row.isUnavailable ? 'Scheduler unavailable' : `${row.runningJobs} running jobs`,
      signalValue: row.runningJobs,
      nextStep: row.recommendation
    }));

  const gpfsIssues: OverviewIssueItem[] = (gpfsHealth?.topReasons || [])
    .filter((reason) => !OVERVIEW_GPFS_MINOR_REASON.test(reason.reason))
    .filter((reason) => OVERVIEW_GPFS_MAJOR_REASON.test(reason.reason) || reason.count >= 5)
    .slice(0, 4)
    .map((reason) => ({
      key: `gpfs:${reason.reason}`,
      target: 'GPFS',
      statusLabel: 'Major Issue',
      statusTone: 'danger',
      signal: `${reason.count} nodes · ${reason.reason}`,
      signalValue: reason.count,
      nextStep: 'Open GPFS workspace'
    }));

  return [...hostIssues, ...gpfsIssues];
};

const OverviewSection = ({
  feedIssues,
  gpfsIncomplete,
  features,
  hostRows,
  recentActions,
  queues,
  gpfsHealth,
  infrastructureSummary,
  onNavigateHosts,
  onNavigateSection
}: {
  feedIssues: FeedIssues;
  gpfsIncomplete: boolean;
  features: Features;
  hostRows: HostRowViewModel[];
  recentActions: LogEntry[];
  queues: { queue_name: string; utilization: number; run: number; pend: number; max: number }[];
  gpfsHealth: GpfsHealthSummary | null;
  infrastructureSummary: InfrastructureSummaryResponse | null;
  onNavigateHosts: (preset: HostFilterPreset) => void;
  onNavigateSection: (section: SectionId) => void;
}) => {
  const [sortField, setSortField] = useState<OverviewSortField>('signal');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [isInfrastructureDialogOpen, setIsInfrastructureDialogOpen] = useState(false);
  const incompleteHostData = feedIssues.hosts || feedIssues.closedHosts;
  const closedCount = filterHostsByPreset(hostRows, 'adminClosed').length;
  const busyCount = filterHostsByPreset(hostRows, 'busy').length;
  const fullCount = filterHostsByPreset(hostRows, 'full').length;
  const unavailableCount = filterHostsByPreset(hostRows, 'unavailable').length;
  const freeCount = filterHostsByPreset(hostRows, 'free').length;
  const infrastructure = infrastructureSummary?.summary || null;
  const priorityIssues = useMemo(() => {
    return sortOverviewIssues(buildOverviewIssueItems(hostRows, gpfsHealth), sortField, sortDirection).slice(0, 12);
  }, [gpfsHealth, hostRows, sortDirection, sortField]);
  const queuePressure = queues
    .filter((queue) => queue.run > 0 || queue.pend > 0)
    .sort((left, right) => (right.run + right.pend) - (left.run + left.pend) || right.utilization - left.utilization)
    .slice(0, 6);
  const handleSortChange = (field: OverviewSortField) => {
    setSortDirection((current) => getNextSortDirection(field, sortField, current, field === 'signal' ? 'desc' : 'asc'));
    setSortField(field);
  };

  return (
    <div className="space-y-5">
      {feedIssues.hosts === 'unavailable' ? (
        <EmptyState title="Host status unavailable" description="Refresh to retry the scheduler query." />
      ) : (
        <div className="grid grid-cols-4 gap-4 xl:grid-cols-5">
          <MetricCard
            title="Closed"
            value={closedCount}
            caption="Hosts reserved by operators."
            icon={Power}
            tone={!incompleteHostData && closedCount > 0 ? 'warning' : 'neutral'}
            onClick={() => onNavigateHosts('adminClosed')}
          />
          <MetricCard
            title="Busy"
            value={busyCount}
            caption="Hosts loaded and temporarily not taking more work."
            icon={Gauge}
            tone={!incompleteHostData && busyCount > 0 ? 'info' : 'neutral'}
            onClick={() => onNavigateHosts('busy')}
          />
          <MetricCard
            title="Full"
            value={fullCount}
            caption="Hosts at full workload and working normally."
            icon={Layers3}
            tone={incompleteHostData || fullCount > 0 ? 'neutral' : 'healthy'}
            onClick={() => onNavigateHosts('full')}
          />
          <MetricCard
            title="Unavailable"
            value={unavailableCount}
            caption="Hosts not reachable by the scheduler."
            icon={ShieldAlert}
            tone={incompleteHostData ? 'neutral' : unavailableCount > 0 ? 'danger' : 'healthy'}
            onClick={() => onNavigateHosts('unavailable')}
          />
          <MetricCard
            title="Free"
            value={freeCount}
            caption="Open hosts with no jobs currently running."
            icon={CheckCircle2}
            tone={!incompleteHostData && freeCount > 0 ? 'healthy' : 'neutral'}
            onClick={() => onNavigateHosts('free')}
          />
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(360px,0.85fr)] gap-5">
        <div className="space-y-5">
          <Panel
            title="Priority Issues"
            description={features.gpfs ? "Unavailable hosts, LIM closures and major GPFS problems." : "Unavailable hosts and LIM closures."}
            actions={
              <div className="flex gap-2">
                <button type="button" className="ops-button-ghost" onClick={() => onNavigateHosts('attention')}>
                  Hosts
                </button>
                {features.gpfs && (
                  <button type="button" className="ops-button-ghost" onClick={() => onNavigateSection('gpfs')}>
                    GPFS
                  </button>
                )}
              </div>
            }
          >
            {priorityIssues.length === 0 && (incompleteHostData || gpfsIncomplete) ? (
              <EmptyState title="Priority checks incomplete" description="Wait for the checks to finish or refresh to retry a failed query." />
            ) : priorityIssues.length === 0 ? (
              <EmptyState title="No priority issues" description="There are no priority issues in the latest data." />
            ) : (
              <div className="ops-table-shell">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>
                        <TableSortButton
                          label="Target"
                          isActive={sortField === 'target'}
                          direction={sortDirection}
                          onClick={() => handleSortChange('target')}
                        />
                      </th>
                      <th>
                        <TableSortButton
                          label="Status"
                          isActive={sortField === 'status'}
                          direction={sortDirection}
                          onClick={() => handleSortChange('status')}
                        />
                      </th>
                      <th>
                        <TableSortButton
                          label="Signal"
                          isActive={sortField === 'signal'}
                          direction={sortDirection}
                          onClick={() => handleSortChange('signal')}
                        />
                      </th>
                      <th>
                        <TableSortButton
                          label="Next step"
                          isActive={sortField === 'nextStep'}
                          direction={sortDirection}
                          onClick={() => handleSortChange('nextStep')}
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {priorityIssues.map((item) => (
                      <tr key={item.key}>
                        <td className="font-mono">{item.target}</td>
                        <td>
                          <span className={statusToneClass(item.statusTone)}>{item.statusLabel}</span>
                        </td>
                        <td className="text-slate-300 light:text-slate-600">{item.signal}</td>
                        <td className="text-slate-300 light:text-slate-600">{item.nextStep}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {features.grafana && (
            <Panel
              title="Infrastructure Signals"
              description="Cluster-wide demand, compute pressure, storage health, and facility capacity."
              actions={
                infrastructureSummary?.enabled ? (
                  <button
                    type="button"
                    className="ops-button-ghost"
                    onClick={() => setIsInfrastructureDialogOpen(true)}
                    disabled={!infrastructureSummary.available}
                  >
                    View details
                  </button>
                ) : null
              }
            >
              {!infrastructureSummary?.enabled ? (
                <EmptyState title="Infrastructure source disabled" description="Enable the Grafana-backed summary to add cluster-wide infrastructure context here." />
              ) : !infrastructureSummary.available || !infrastructure ? (
                <EmptyState
                  title="Infrastructure source unavailable"
                  description={infrastructureSummary.errors[0] || 'The Grafana-backed infrastructure adapter is currently unavailable.'}
                />
              ) : (
                <div className="ops-signal-grid">
                  <div className={infrastructureToneClass(getInfrastructureRowTone(infrastructure, 'load'))}>
                    <div className="ops-signal-card-title">Cluster Load</div>
                    <div className="ops-signal-card-metrics">
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructureNumber(infrastructure.jobs.running)}</strong>
                        <span>running jobs</span>
                      </div>
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructureNumber(infrastructure.jobs.pending)}</strong>
                        <span>pending jobs</span>
                      </div>
                    </div>
                    <div className="ops-signal-card-footer">
                      {formatInfrastructureNumber(infrastructure.capacity.activeUsers)} active users · {formatInfrastructureNumber(infrastructure.capacity.totalUsers)} total users
                    </div>
                  </div>

                  <div className={infrastructureToneClass(getInfrastructureRowTone(infrastructure, 'utilization'))}>
                    <div className="ops-signal-card-title">Compute Usage</div>
                    <div className="ops-signal-card-metrics">
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructurePercent(infrastructure.utilization.cpuPct)}</strong>
                        <span>CPU used</span>
                      </div>
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructurePercent(infrastructure.utilization.gpuPct)}</strong>
                        <span>GPU used</span>
                      </div>
                    </div>
                    <div className="ops-signal-card-footer">
                      GPU memory {formatInfrastructurePercent(infrastructure.utilization.gpuMemPct)} · requested {formatInfrastructurePercent(infrastructure.utilization.gpuRequestedPct)}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={infrastructureToneClass(getInfrastructureRowTone(infrastructure, 'storage'))}
                    disabled={!features.gpfs}
                    onClick={() => onNavigateSection('gpfs')}
                  >
                    <div className="ops-signal-card-title">Storage Health</div>
                    <div className="ops-signal-card-metrics">
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructureNumber(infrastructure.storage.gpfsWaiters, 1)}</strong>
                        <span>GPFS waiters</span>
                      </div>
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructureNumber(infrastructure.storage.isilonDownNodes)}</strong>
                        <span>Storage alerts</span>
                      </div>
                    </div>
                    <div className="ops-signal-card-footer">
                      {formatInfrastructureNumber(infrastructure.storage.gpfsQuorumNodes)} quorum nodes · {formatInfrastructureNumber(infrastructure.storage.gpfsManagerNodes)} manager nodes
                    </div>
                    {features.gpfs && <div className="ops-signal-card-link">Open GPFS workspace</div>}
                  </button>

                  <div className={infrastructureToneClass(getInfrastructureRowTone(infrastructure, 'facility'))}>
                    <div className="ops-signal-card-title">Facility</div>
                    <div className="ops-signal-card-metrics">
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructureNumber(infrastructure.facility.powerKw)}</strong>
                        <span>kW power</span>
                      </div>
                      <div className="ops-signal-card-metric">
                        <strong>{formatInfrastructureNumber(infrastructure.capacity.totalNodes)}</strong>
                        <span>total nodes</span>
                      </div>
                    </div>
                    <div className="ops-signal-card-footer">
                      {formatInfrastructureNumber(infrastructure.capacity.totalRamTb, 2)} TB RAM available across the cluster
                    </div>
                  </div>
                </div>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-5">
          <Panel title="Queue Pressure" description="Most utilized queues right now.">
            {queuePressure.length === 0 && feedIssues.queues ? (
              <EmptyState title="Queue metrics unavailable" description="Refresh to retry the queue query." />
            ) : queuePressure.length === 0 ? (
              <EmptyState title="No queue data" description="Queue metrics will appear here after the next refresh." />
            ) : (
              <div className="space-y-3">
                {queuePressure.map((queue) => (
                  <div key={queue.queue_name} className="ops-inline-stat">
                    <div>
                      <div className="ops-inline-stat-title">{queue.queue_name}</div>
                      <div className="ops-inline-stat-copy">
                        {queue.run} running, {queue.pend} pending
                      </div>
                    </div>
                    <span className={statusToneClass(queue.pend > 0 || queue.run > 100 ? 'warning' : 'healthy')}>
                      {queue.max > 0 ? `${queue.utilization}%` : `${queue.run + queue.pend} jobs`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Recent Actions" description="Latest operator actions and automated completions.">
            {recentActions.length === 0 && feedIssues.history ? (
              <EmptyState title="Action history unavailable" description="Refresh to retry the history query." />
            ) : recentActions.length === 0 ? (
              <EmptyState title="No recent actions" description="History entries will appear once the next operator action is logged." />
            ) : (
              <div className="space-y-3">
                {recentActions.slice(0, 7).map((entry) => (
                  <div key={`${entry.timestamp}-${entry.host}-${entry.action}`} className="ops-activity-row">
                    <div className="ops-activity-meta">
                      <span className="font-mono">{entry.host || 'cluster'}</span>
                      <span>{entry.action}</span>
                    </div>
                    <div className="ops-activity-copy">{entry.result}</div>
                    <div className="ops-activity-time">
                      {entry.user} · {formatRelativeTime(entry.timestamp)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      <Dialog.Root open={isInfrastructureDialogOpen} onOpenChange={setIsInfrastructureDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content fixed left-1/2 top-1/2 w-full max-w-4xl -translate-x-1/2 -translate-y-1/2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Dialog.Title className="text-xl font-semibold text-slate-100 light:text-slate-900">Infrastructure Signals</Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-slate-400 light:text-slate-600">
                  Cluster-wide metrics sourced from the HPC infrastructure dashboard for read-only operator context.
                </Dialog.Description>
              </div>
              <Dialog.Close className="ops-icon-button">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            {!infrastructureSummary?.enabled ? (
              <EmptyState title="Infrastructure source disabled" description="Enable the Grafana summary adapter to populate this view." />
            ) : !infrastructureSummary.available || !infrastructure ? (
              <EmptyState
                title="Infrastructure source unavailable"
                description={infrastructureSummary.errors[0] || 'The Grafana adapter is not currently returning data.'}
              />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="ops-key-value"><span>Total nodes</span><strong>{formatInfrastructureNumber(infrastructure.capacity.totalNodes)}</strong></div>
                  <div className="ops-key-value"><span>Total RAM</span><strong>{formatInfrastructureNumber(infrastructure.capacity.totalRamTb, 2)} TB</strong></div>
                  <div className="ops-key-value"><span>Total users</span><strong>{formatInfrastructureNumber(infrastructure.capacity.totalUsers)}</strong></div>
                  <div className="ops-key-value"><span>Active users</span><strong>{formatInfrastructureNumber(infrastructure.capacity.activeUsers)}</strong></div>
                  <div className="ops-key-value"><span>Running jobs</span><strong>{formatInfrastructureNumber(infrastructure.jobs.running)}</strong></div>
                  <div className="ops-key-value"><span>Pending jobs</span><strong>{formatInfrastructureNumber(infrastructure.jobs.pending)}</strong></div>
                  <div className="ops-key-value"><span>Suspended jobs</span><strong>{formatInfrastructureNumber(infrastructure.jobs.suspended)}</strong></div>
                  <div className="ops-key-value"><span>Protocol nodes OK</span><strong>{formatInfrastructureNumber(infrastructure.capacity.okProtocolNodes)}</strong></div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="ops-key-value"><span>CPU usage</span><strong>{formatInfrastructurePercent(infrastructure.utilization.cpuPct)}</strong></div>
                  <div className="ops-key-value"><span>GPU usage</span><strong>{formatInfrastructurePercent(infrastructure.utilization.gpuPct)}</strong></div>
                  <div className="ops-key-value"><span>GPU memory usage</span><strong>{formatInfrastructurePercent(infrastructure.utilization.gpuMemPct)}</strong></div>
                  <div className="ops-key-value"><span>GPU requested</span><strong>{formatInfrastructurePercent(infrastructure.utilization.gpuRequestedPct)}</strong></div>
                  <div className="ops-key-value"><span>Shared queue used slots</span><strong>{formatInfrastructureNumber(infrastructure.queues.sharedUsedSlots)}</strong></div>
                  <div className="ops-key-value"><span>Service queue used slots</span><strong>{formatInfrastructureNumber(infrastructure.queues.serviceUsedSlots)}</strong></div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="ops-key-value"><span>GPFS waiters</span><strong>{formatInfrastructureNumber(infrastructure.storage.gpfsWaiters, 1)}</strong></div>
                  <div className="ops-key-value"><span>GPFS client log events (15m)</span><strong>{formatInfrastructureNumber(infrastructure.trends.gpfsClientLogEvents15m)}</strong></div>
                  <div className="ops-key-value"><span>GPFS quorum nodes</span><strong>{formatInfrastructureNumber(infrastructure.storage.gpfsQuorumNodes)}</strong></div>
                  <div className="ops-key-value"><span>GPFS managers</span><strong>{formatInfrastructureNumber(infrastructure.storage.gpfsManagerNodes)}</strong></div>
                  <div className="ops-key-value"><span>Storage nodes</span><strong>{formatInfrastructureNumber(infrastructure.storage.isilonNodes)}</strong></div>
                  <div className="ops-key-value"><span>Storage down</span><strong>{formatInfrastructureNumber(infrastructure.storage.isilonDownNodes)}</strong></div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="ops-key-value"><span>Open hosts</span><strong>{formatInfrastructureNumber(infrastructure.availability.open)}</strong></div>
                  <div className="ops-key-value"><span>Closed admin</span><strong>{formatInfrastructureNumber(infrastructure.availability.closedAdm)}</strong></div>
                  <div className="ops-key-value"><span>Closed busy</span><strong>{formatInfrastructureNumber(infrastructure.availability.closedBusy)}</strong></div>
                  <div className="ops-key-value"><span>Closed full</span><strong>{formatInfrastructureNumber(infrastructure.availability.closedFull)}</strong></div>
                  <div className="ops-key-value"><span>Closed LIM</span><strong>{formatInfrastructureNumber(infrastructure.availability.closedLim)}</strong></div>
                  <div className="ops-key-value"><span>Unavailable</span><strong>{formatInfrastructureNumber(infrastructure.availability.unavailable)}</strong></div>
                  <div className="ops-key-value"><span>Unreachable</span><strong>{formatInfrastructureNumber(infrastructure.availability.unreachable)}</strong></div>
                  <div className="ops-key-value"><span>Total power</span><strong>{formatInfrastructureNumber(infrastructure.facility.powerKw)} kW</strong></div>
                </div>

                <div className="ops-muted-copy">
                  Source: Grafana org {infrastructureSummary.source.orgId ?? 'N/A'} · Updated {infrastructureSummary.asOf ? formatRelativeTime(infrastructureSummary.asOf) : 'unknown'}
                </div>
                {infrastructureSummary.errors.length > 0 ? (
                  <div className="ops-banner">
                    <AlertTriangle className="h-4 w-4" />
                    <span>{infrastructureSummary.errors.join(' · ')}</span>
                  </div>
                ) : null}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};

const MonitoringSection = ({
  sessions,
  recentSessions,
  availabilityMonitor,
  stoppingHosts,
  onInspectHost,
  onStopMonitoring
}: {
  sessions: MonitoringSessionRecord[];
  recentSessions: MonitoringSessionRecord[];
  availabilityMonitor: { active: boolean; interval: number; lastUnavailableCount: number; lastUnavailableHosts: string[] } | null;
  stoppingHosts: Set<string>;
  onInspectHost: (hostname: string) => void;
  onStopMonitoring: (hostname: string, sessionId: string) => void;
}) => {
  const [sortField, setSortField] = useState<MonitoringSortField>('lastCheckTime');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [inspectedHost, setInspectedHost] = useState<string | null>(null);
  const [inspectedJobs, setInspectedJobs] = useState<HostJobsResponse | null>(null);
  const [inspectedJobsLoading, setInspectedJobsLoading] = useState(false);
  const [hostJobsSortField, setHostJobsSortField] = useState<HostJobsSortField>('start_time');
  const [hostJobsSortDirection, setHostJobsSortDirection] = useState<SortDirection>('desc');

  useEffect(() => {
    if (!inspectedHost) {
      setInspectedJobs(null);
      return;
    }

    let cancelled = false;
    setInspectedJobsLoading(true);

    fetchJson<HostJobsResponse>(`/api/host-jobs/${inspectedHost}`)
      .then((payload) => {
        if (!cancelled) setInspectedJobs(payload);
      })
      .catch((error) => {
        if (!cancelled) {
          setInspectedJobs({
            hostname: inspectedHost,
            count: 0,
            jobs: [],
            error: error instanceof Error ? error.message : String(error)
          });
        }
      })
      .finally(() => {
        if (!cancelled) setInspectedJobsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [inspectedHost]);

  const handleHostJobsSortChange = (field: HostJobsSortField) => {
    setHostJobsSortDirection((current) =>
      getNextSortDirection(field, hostJobsSortField, current, 'asc')
    );
    setHostJobsSortField(field);
  };

  const sortedInspectedJobs = useMemo(() => {
    if (!inspectedJobs) return [];
    return sortHostJobs(inspectedJobs.jobs, hostJobsSortField, hostJobsSortDirection);
  }, [inspectedJobs, hostJobsSortField, hostJobsSortDirection]);

  const waiting = sessions.filter((session) => session.status === 'active').length;
  const rebooting = sessions.filter((session) => session.status === 'rebooting').length;
  const needsIntervention = recentSessions.filter((session) => session.status === 'failed' || session.status === 'timeout').length;
  const sortedSessions = useMemo(() => sortMonitoringSessions(sessions, sortField, sortDirection), [sessions, sortDirection, sortField]);
  const handleSortChange = (field: MonitoringSortField) => {
    setSortDirection((current) =>
      getNextSortDirection(field, sortField, current, field === 'jobCount' || field === 'lastCheckTime' ? 'desc' : 'asc')
    );
    setSortField(field);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-4">
        <MetricCard
          title="Waiting"
          value={waiting}
          caption="Sessions actively draining jobs."
          icon={TimerReset}
          tone={waiting > 0 ? 'info' : 'neutral'}
        />
        <MetricCard
          title="Rebooting"
          value={rebooting}
          caption="Tower or callback workflow currently active."
          icon={RefreshCcw}
          tone={rebooting > 0 ? 'warning' : 'neutral'}
        />
        <MetricCard
          title="Needs Intervention"
          value={needsIntervention}
          caption="Recent failures and timeouts."
          icon={AlertTriangle}
          tone={needsIntervention > 0 ? 'danger' : 'healthy'}
        />
        <MetricCard
          title="Availability Monitor"
          value={availabilityMonitor?.active ? 'On' : 'Off'}
          caption={
            availabilityMonitor?.active
              ? `${availabilityMonitor.lastUnavailableCount} unavailable last scan`
              : 'Background unavailable-host monitor.'
          }
          icon={Activity}
          tone={availabilityMonitor?.active ? 'healthy' : 'neutral'}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(320px,0.85fr)] gap-5">
        <Panel title="Active Sessions" description="Current host maintenance sessions with explicit operator context.">
          {sessions.length === 0 ? (
            <EmptyState title="No active sessions" description="Start monitoring from the Hosts workspace to drain nodes." />
          ) : (
            <div className="ops-table-shell">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>
                      <TableSortButton
                        label="Host"
                        isActive={sortField === 'host'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('host')}
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Status"
                        isActive={sortField === 'status'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('status')}
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Reason"
                        isActive={sortField === 'reason'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('reason')}
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Jobs"
                        isActive={sortField === 'jobCount'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('jobCount')}
                        align="right"
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Last Check"
                        isActive={sortField === 'lastCheckTime'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('lastCheckTime')}
                      />
                    </th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sortedSessions.map((session) => (
                    <tr key={session.id} className={inspectedHost === session.host ? 'is-selected' : ''}>
                      <td>
                        <button type="button" className="ops-link-button font-mono" onClick={() => setInspectedHost(prev => prev === session.host ? null : session.host)}>
                          {session.host}
                        </button>
                      </td>
                      <td>
                        <span className={statusToneClass(session.status === 'failed' || session.status === 'timeout' ? 'danger' : session.status === 'rebooting' ? 'warning' : 'info')}>
                          {getMonitoringLabel(session.status)}
                        </span>
                      </td>
                      <td className="text-slate-300 light:text-slate-600">
                        {session.reason}
                        <div className="ops-muted-copy">
                          {session.user} · started {formatRelativeTime(session.startTime)}
                        </div>
                      </td>
                      <td>{session.jobCount ?? '-'}</td>
                      <td>{formatRelativeTime(session.lastCheckTime)}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="ops-button-ghost"
                          onClick={() => onStopMonitoring(session.host, session.id)}
                          disabled={stoppingHosts.has(session.host)}
                        >
                          {stoppingHosts.has(session.host) ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                          {stoppingHosts.has(session.host) ? 'Stopping…' : 'Stop'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="space-y-5">
          {inspectedHost ? (
            <Panel
              title={`Jobs on ${inspectedHost}`}
              description="Running jobs on the selected host."
              actions={
                <button type="button" className="ops-link-button" onClick={() => onInspectHost(inspectedHost)}>
                  Open in Hosts workspace &rarr;
                </button>
              }
            >
              {inspectedJobsLoading ? (
                <LoadingState label="Loading jobs…" />
              ) : inspectedJobs?.error ? (
                <div className="ops-banner ops-banner-error">{inspectedJobs.error}</div>
              ) : !inspectedJobs || inspectedJobs.jobs.length === 0 ? (
                <EmptyState title="No running jobs" description="The selected host currently has no RUN jobs attached." />
              ) : (
                <div className="ops-table-shell">
                  <table className="ops-table ops-table-dense">
                    <thead>
                      <tr>
                        <th>
                          <TableSortButton
                            label="Job"
                            isActive={hostJobsSortField === 'jobid'}
                            direction={hostJobsSortDirection}
                            onClick={() => handleHostJobsSortChange('jobid')}
                          />
                        </th>
                        <th>
                          <TableSortButton
                            label="User"
                            isActive={hostJobsSortField === 'user'}
                            direction={hostJobsSortDirection}
                            onClick={() => handleHostJobsSortChange('user')}
                          />
                        </th>
                        <th>
                          <TableSortButton
                            label="Queue"
                            isActive={hostJobsSortField === 'queue'}
                            direction={hostJobsSortDirection}
                            onClick={() => handleHostJobsSortChange('queue')}
                          />
                        </th>
                        <th>
                          <TableSortButton
                            label="Start"
                            isActive={hostJobsSortField === 'start_time'}
                            direction={hostJobsSortDirection}
                            onClick={() => handleHostJobsSortChange('start_time')}
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedInspectedJobs.map((job) => (
                        <tr key={job.jobid}>
                          <td className="font-mono">{job.jobid}</td>
                          <td>{job.user}</td>
                          <td>{job.queue}</td>
                          <td>{job.start_time}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          ) : null}

          <Panel title="Recent Session Timeline" description="Most recent monitoring completions and failures.">
            {recentSessions.length === 0 ? (
              <EmptyState title="No recent session history" description="Recent session outcomes will appear after the next monitoring completion." />
            ) : (
              <div className="space-y-3">
                {recentSessions.slice(0, 8).map((session) => (
                  <div key={session.id} className="ops-activity-row">
                    <div className="ops-activity-meta">
                      <span className="font-mono">{session.host}</span>
                      <span>{getMonitoringLabel(session.status)}</span>
                    </div>
                    <div className="ops-activity-copy">{session.reason}</div>
                    <div className="ops-activity-time">
                      {session.user} · {formatAbsoluteTime(session.lastCheckTime)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Unavailable Host Scan" description="Background availability monitor state.">
            {availabilityMonitor ? (
              <div className="space-y-3">
                <div className="ops-inline-stat">
                  <div>
                    <div className="ops-inline-stat-title">Monitor loop</div>
                    <div className="ops-inline-stat-copy">{formatDurationMinutes(Math.round(availabilityMonitor.interval / 60000))}</div>
                  </div>
                  <span className={statusToneClass(availabilityMonitor.active ? 'healthy' : 'neutral')}>
                    {availabilityMonitor.active ? 'Active' : 'Idle'}
                  </span>
                </div>
                <div className="ops-inline-stat">
                  <div>
                    <div className="ops-inline-stat-title">Last unavailable count</div>
                    <div className="ops-inline-stat-copy">
                      {availabilityMonitor.lastUnavailableHosts.length > 0
                        ? availabilityMonitor.lastUnavailableHosts.join(', ')
                        : 'No hosts recorded in the last scan.'}
                    </div>
                  </div>
                  <span className={statusToneClass(availabilityMonitor.lastUnavailableCount > 0 ? 'danger' : 'healthy')}>
                    {availabilityMonitor.lastUnavailableCount}
                  </span>
                </div>
              </div>
            ) : (
              <EmptyState title="Monitor status unavailable" description="The availability monitor status endpoint did not return data." />
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
};

const GpfsSection = ({
  gpfsHealth,
  gpfsLoading,
  gpfsError,
  onRefresh,
  pendingNodes,
  action,
  eventName,
  onActionChange,
  onEventNameChange,
  onNodesChange,
  onReviewAction
}: {
  gpfsHealth: GpfsHealthSummary | null;
  gpfsLoading: boolean;
  gpfsError: string | null;
  onRefresh: () => void;
  pendingNodes: string;
  action: 'show_health' | 'resolve_event' | 'start_gpfs';
  eventName: string;
  onActionChange: (value: 'show_health' | 'resolve_event' | 'start_gpfs') => void;
  onEventNameChange: (value: string) => void;
  onNodesChange: (value: string) => void;
  onReviewAction: () => void;
}) => {
  const [sortField, setSortField] = useState<GpfsSortField>('nodeName');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const parsedNodes = parseHostTokens(pendingNodes);
  const validNodes = parsedNodes.filter((token) => token.isValid).map((token) => token.value);
  const explicitAll = pendingNodes.trim().toLowerCase() === 'all';
  const gpfsActionValidationError =
    action === 'show_health'
      ? null
      : !explicitAll && validNodes.length === 0
        ? 'Provide `all` or at least one valid node.'
        : action === 'resolve_event' && !eventName
          ? 'Select a GPFS event before continuing.'
          : null;
  const sortedNodes = useMemo(() => sortGpfsNodes(gpfsHealth?.nodes || [], sortField, sortDirection), [gpfsHealth?.nodes, sortDirection, sortField]);
  const handleSortChange = (field: GpfsSortField) => {
    setSortDirection((current) => getNextSortDirection(field, sortField, current, field === 'components' ? 'desc' : 'asc'));
    setSortField(field);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-4">
        <MetricCard
          title="Nodes"
          value={gpfsHealth?.totalNodes ?? 0}
          caption="Nodes returned in the latest health query."
          icon={HardDrive}
          tone="neutral"
        />
        <MetricCard
          title="Degraded Nodes"
          value={gpfsHealth?.degradedNodes ?? 0}
          caption="Nodes with degraded or failed GPFS components."
          icon={ShieldAlert}
          tone={(gpfsHealth?.degradedNodes || 0) > 0 ? 'danger' : 'healthy'}
        />
        <MetricCard
          title="Degraded Components"
          value={gpfsHealth?.degradedComponents ?? 0}
          caption="Total components requiring operator attention."
          icon={Wrench}
          tone={(gpfsHealth?.degradedComponents || 0) > 0 ? 'warning' : 'healthy'}
        />
        <MetricCard
          title="Last Refresh"
          value={gpfsHealth ? formatRelativeTime(gpfsHealth.generatedAt) : 'Pending'}
          caption="GPFS summary freshness."
          icon={RefreshCcw}
          tone="info"
          onClick={onRefresh}
          disabled={gpfsLoading}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(340px,0.85fr)] gap-5">
        <Panel
          title="Cluster Health"
          description="Node-level summary first, then component reasons for drill-down."
          actions={
            <button type="button" className="ops-button-secondary" onClick={onRefresh} disabled={gpfsLoading}>
              {gpfsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
              {gpfsLoading ? 'Refreshing…' : 'Refresh health'}
            </button>
          }
        >
          {gpfsLoading && !gpfsHealth ? (
            <LoadingState label="Running GPFS health query..." />
          ) : gpfsError ? (
            <EmptyState title="GPFS health unavailable" description={gpfsError} />
          ) : !gpfsHealth ? (
            <EmptyState title="No GPFS summary loaded" description="Run the health query to populate cluster health and component state." />
          ) : (
            <div className="ops-table-shell">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>
                      <TableSortButton
                        label="Node"
                        isActive={sortField === 'nodeName'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('nodeName')}
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Status"
                        isActive={sortField === 'nodeStatus'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('nodeStatus')}
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Components"
                        isActive={sortField === 'components'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('components')}
                      />
                    </th>
                    <th>
                      <TableSortButton
                        label="Reasons"
                        isActive={sortField === 'reasons'}
                        direction={sortDirection}
                        onClick={() => handleSortChange('reasons')}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedNodes.map((node) => {
                    const unhealthy = node.components.filter((component) => component.status !== 'HEALTHY');
                    return (
                      <tr key={node.nodeName}>
                        <td className="font-mono">{node.nodeName}</td>
                        <td>
                          <span className={statusToneClass(node.nodeStatus === 'HEALTHY' ? 'healthy' : 'danger')}>
                            {node.nodeStatus}
                          </span>
                        </td>
                        <td className="text-slate-300 light:text-slate-600">
                          {unhealthy.length === 0 ? 'All healthy' : unhealthy.map((component) => `${component.component}:${component.status}`).join(', ')}
                        </td>
                        <td className="text-slate-300 light:text-slate-600">
                          {unhealthy.length === 0 ? '-' : uniqueValues(unhealthy.map((component) => component.reason)).join(', ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="Action Studio" description="State-changing GPFS actions require explicit node scope review before execution.">
            <div className="space-y-4">
              <div className="ops-field">
                <label htmlFor="gpfs-action" className="ops-label">
                  Action
                </label>
                <select
                  id="gpfs-action"
                  className="ops-select"
                  value={action}
                  onChange={(event) => onActionChange(event.target.value as 'show_health' | 'resolve_event' | 'start_gpfs')}
                >
                  <option value="show_health">Show health</option>
                  <option value="resolve_event">Resolve event</option>
                  <option value="start_gpfs">Start GPFS</option>
                </select>
              </div>

              {action === 'resolve_event' ? (
                <div className="ops-field">
                  <label htmlFor="gpfs-event" className="ops-label">
                    Event
                  </label>
                  <select id="gpfs-event" className="ops-select" value={eventName} onChange={(event) => onEventNameChange(event.target.value)}>
                    <option value="">Select an event</option>
                    <option value="out_of_memory">Out of memory</option>
                    <option value="cluster_connections_down">Cluster connections down</option>
                  </select>
                </div>
              ) : null}

              <div className="ops-field">
                <label htmlFor="gpfs-nodes" className="ops-label">
                  Nodes
                </label>
                <textarea
                  id="gpfs-nodes"
                  className="ops-textarea"
                  value={pendingNodes}
                  onChange={(event) => onNodesChange(event.target.value)}
                  placeholder="all or node001 node002"
                  rows={3}
                />
                <div className="ops-muted-copy">Use `all` for the full cluster, or paste one or more node names.</div>
              </div>

              <div className="ops-action-preview">
                <div className="ops-preview-row">
                  <span>Resolved scope</span>
                  <span>
                    {explicitAll
                      ? 'All nodes'
                      : validNodes.length === 0
                        ? pendingNodes.trim() || 'No nodes'
                        : `${validNodes.length} node${validNodes.length === 1 ? '' : 's'}`}
                  </span>
                </div>
                {explicitAll ? <span className="ops-muted-copy">Full cluster scope.</span> : <HostsPreview hosts={validNodes} />}
              </div>

              {gpfsActionValidationError ? <div className="ops-banner ops-banner-error">{gpfsActionValidationError}</div> : null}

              <div className="flex gap-2">
                {action === 'show_health' ? (
                  <button type="button" className="ops-button-primary" onClick={onRefresh} disabled={gpfsLoading}>
                    {gpfsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
                    {gpfsLoading ? 'Running…' : 'Run health check'}
                  </button>
                ) : (
                  <button type="button" className="ops-button-primary" onClick={onReviewAction} disabled={gpfsLoading || Boolean(gpfsActionValidationError)}>
                    <Wrench className="h-4 w-4" />
                    {gpfsActionValidationError ? 'Complete required fields' : 'Review action'}
                  </button>
                )}
              </div>
            </div>
          </Panel>

          <Panel title="Top Reasons" description="Most frequent non-healthy GPFS reasons in the current snapshot.">
            {!gpfsHealth || gpfsHealth.topReasons.length === 0 ? (
              <EmptyState title="No degraded reasons" description="All returned GPFS components are healthy in the current snapshot." />
            ) : (
              <div className="space-y-3">
                {gpfsHealth.topReasons.map((reason) => (
                  <div key={reason.reason} className="ops-inline-stat">
                    <div>
                      <div className="ops-inline-stat-title">{reason.reason}</div>
                      <div className="ops-inline-stat-copy">Recurring degraded component reason.</div>
                    </div>
                    <span className={statusToneClass(reason.count > 1 ? 'warning' : 'neutral')}>{reason.count}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
};

const ReportsSection = ({
  reportsInfo,
  lastUpdated
}: {
  reportsInfo: {
    monitoring?: { active: boolean; interval: string; nextCapture: string };
    storage?: { currentFile: { exists: boolean; modified?: string }; directory: { fileCount: number } };
    reports?: { total_reports: number; weekly_count: number; monthly_count: number };
    labCache?: { exists: boolean; lastUpdated?: string; needsUpdate: boolean };
  } | null;
  lastUpdated: string | null;
}) => (
  <div className="space-y-5">
    <div className="grid grid-cols-4 gap-4">
      <MetricCard
        title="Stored Reports"
        value={reportsInfo?.reports?.total_reports ?? '—'}
        caption="Current cached weekly and monthly reports."
        icon={Layers3}
      />
      <MetricCard
        title="Capture Loop"
        value={!reportsInfo ? '—' : reportsInfo.monitoring?.active ? 'Active' : 'Idle'}
        caption={reportsInfo?.monitoring?.interval ? `Sampling ${reportsInfo.monitoring.interval}` : 'Job usage capture status.'}
        icon={Activity}
        tone={reportsInfo?.monitoring?.active ? 'healthy' : 'warning'}
      />
      <MetricCard
        title="Current Snapshot"
        value={reportsInfo?.storage?.currentFile?.exists ? 'Present' : 'Missing'}
        caption={
          reportsInfo?.storage?.currentFile?.modified
            ? `Updated ${formatRelativeTime(reportsInfo.storage.currentFile.modified)}`
            : 'Current snapshot file availability.'
        }
        icon={Gauge}
        tone={reportsInfo?.storage?.currentFile?.exists ? 'healthy' : 'warning'}
      />
      <MetricCard
        title="Lab Cache"
        value={!reportsInfo ? '—' : reportsInfo.labCache?.exists ? 'Ready' : 'Missing'}
        caption={
          reportsInfo?.labCache?.lastUpdated
            ? `Updated ${formatRelativeTime(reportsInfo.labCache.lastUpdated)}`
            : lastUpdated ? `Last full refresh ${formatRelativeTime(lastUpdated)}` : 'Refresh time unavailable.'
        }
        icon={Cpu}
        tone={reportsInfo?.labCache?.needsUpdate ? 'warning' : 'neutral'}
      />
    </div>

    <Panel title="Analytics Workspace" description="Existing report generation and download flows live inside the redesigned shell.">
      <Reports />
    </Panel>
  </div>
);

const OperationsConsole = ({ username, onLogout, features = coreFeatures }: ManageInterfaceProps) => {
  const {
    hostRows,
    monitoring,
    queues,
    history,
    reportsInfo,
    infrastructureSummary,
    gpfsHealth,
    gpfsError,
    gpfsLoading,
    isLoading,
    isRefreshing,
    feedIssues = {},
    error,
    lastUpdated,
    refreshData,
    refreshGpfs
  } = useOperationsConsoleData(features.grafana);
  const { execute, output, isLoading: isCommandLoading, error: commandError, clearOutput } = useCommandExecution();

  const [activeSection, setActiveSection] = useState<SectionId>(() => {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (stored === 'overview' || stored === 'hosts' || stored === 'monitoring' || (features.gpfs && stored === 'gpfs') || stored === 'reports' || (features.hardware && stored === 'hwState')) {
      return stored;
    }
    return 'overview';
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  });
  const [isCommandMenuOpen, setIsCommandMenuOpen] = useState(false);
  const [hostPreset, setHostPreset] = useState<HostFilterPreset>('all');
  const [hostSearch, setHostSearch] = useState('');
  const [selectedHosts, setSelectedHosts] = useState<string[]>([]);
  const [detailHost, setDetailHost] = useState<string | null>(null);
  const [hostActionSource, setHostActionSource] = useState<HostActionSource>('typed');
  const [hostActionType, setHostActionType] = useState<HostActionType | null>(null);
  const [hostReason, setHostReason] = useState('');
  const [hostActionReboot, setHostActionReboot] = useState(false);
  const [hostActionOpenAfterReboot, setHostActionOpenAfterReboot] = useState(true);
  const [typedHostsInput, setTypedHostsInput] = useState('');
  const [hostActionError, setHostActionError] = useState<string | null>(null);
  const [hostSortField, setHostSortField] = useState<HostSortField>('hostname');
  const [hostSortDirection, setHostSortDirection] = useState<SortDirection>('asc');
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsData, setJobsData] = useState<HostJobsResponse | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryContext, setInventoryContext] = useState<InventoryContextResponse | null>(null);
  const [hostJobsSortField, setHostJobsSortField] = useState<HostJobsSortField>('start_time');
  const [hostJobsSortDirection, setHostJobsSortDirection] = useState<SortDirection>('desc');
  const [consoleMessage, setConsoleMessage] = useState<ConsoleMessage | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [isSubmittingConfirmation, setIsSubmittingConfirmation] = useState(false);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [stoppingHosts, setStoppingHosts] = useState<string[]>([]);
  const [gpfsAction, setGpfsAction] = useState<'show_health' | 'resolve_event' | 'start_gpfs'>('show_health');
  const [gpfsNodesInput, setGpfsNodesInput] = useState('all');
  const [gpfsEventName, setGpfsEventName] = useState('');
  const hostReasonRef = useRef<HTMLTextAreaElement | null>(null);

  const deferredHostSearch = useDeferredValue(hostSearch);
  const monitoringSessions = monitoring?.sessions || [];
  const recentMonitoringSessions = monitoring?.monitoringManager?.stats?.recent || [];
  const stoppingHostSet = useMemo(() => new Set(stoppingHosts), [stoppingHosts]);

  useEffect(() => {
    window.sessionStorage.setItem(STORAGE_KEY, activeSection);
  }, [activeSection]);

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  useEffect(() => {
    if (features.gpfs && (activeSection === 'overview' || activeSection === 'gpfs') && !gpfsHealth && !gpfsLoading && !gpfsError) {
      void refreshGpfs({ silent: false });
    }
  }, [features.gpfs, activeSection, gpfsError, gpfsHealth, gpfsLoading, refreshGpfs]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setIsCommandMenuOpen((current) => !current);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filteredRows = useMemo(() => {
    const scoped = filterHostsByPreset(hostRows, hostPreset);
    const query = deferredHostSearch.trim().toLowerCase();
    const searched = query
      ? scoped.filter((row) => {
          const reason = row.reason?.summary?.toLowerCase() || '';
          const executor = row.reason?.executor?.toLowerCase() || '';
          return (
            row.hostname.toLowerCase().includes(query) ||
            row.status.label.toLowerCase().includes(query) ||
            reason.includes(query) ||
            executor.includes(query)
          );
        })
      : scoped;
    return sortHosts(searched, hostSortField, hostSortDirection);
  }, [deferredHostSearch, hostPreset, hostRows, hostSortDirection, hostSortField]);

  const selectedHostSet = useMemo(() => new Set(selectedHosts), [selectedHosts]);

  useEffect(() => {
    if (hostRows.length === 0) {
      if (detailHost) {
        setDetailHost(null);
      }
      return;
    }

    if (filteredRows.length === 0) {
      if (detailHost) {
        setDetailHost(null);
      }
      return;
    }

    if (!detailHost || !filteredRows.some((row) => row.hostname === detailHost)) {
      setDetailHost(filteredRows[0].hostname);
    }
  }, [detailHost, filteredRows, hostRows]);

  const detailRow = useMemo(
    () => hostRows.find((row) => row.hostname === detailHost) || filteredRows[0] || null,
    [detailHost, filteredRows, hostRows]
  );

  const detailHistory = useMemo(() => {
    if (!detailRow) {
      return [];
    }
    return history.filter((entry) => matchesHostEntry(entry, detailRow.hostname)).slice(0, 6);
  }, [detailRow, history]);

  const sortedDetailJobs = useMemo(() => {
    if (!jobsData) {
      return [];
    }

    return sortHostJobs(jobsData.jobs, hostJobsSortField, hostJobsSortDirection).slice(0, 6);
  }, [hostJobsSortDirection, hostJobsSortField, jobsData]);

  const parsedTypedHosts = useMemo(() => parseHostTokens(typedHostsInput), [typedHostsInput]);
  const validTypedHosts = useMemo(
    () => uniqueValues(parsedTypedHosts.filter((token) => token.isValid).map((token) => token.value)),
    [parsedTypedHosts]
  );
  const normalizedGpfsScope = useMemo(() => {
    const trimmed = gpfsNodesInput.trim();
    if (!trimmed) {
      return 'all';
    }

    if (trimmed.toLowerCase() === 'all') {
      return 'all';
    }

    return uniqueValues(parseHostTokens(gpfsNodesInput).filter((token) => token.isValid).map((token) => token.value)).join(',');
  }, [gpfsNodesInput]);
  const activeGpfsRefreshScope = activeSection === 'gpfs' ? normalizedGpfsScope : 'all';

  const effectiveActionHosts = useMemo(() => {
    if (hostActionSource === 'selected') {
      return uniqueValues(selectedHosts);
    }

    if (hostActionSource === 'typed') {
      return validTypedHosts;
    }

    return uniqueValues(filteredRows.map((row) => row.hostname));
  }, [filteredRows, hostActionSource, selectedHosts, validTypedHosts]);

  const commandMenuItems = useMemo<CommandMenuItem[]>(() => {
    const items: CommandMenuItem[] = [
      {
        id: 'nav-overview',
        group: 'Navigate',
        label: 'Overview',
        description: 'Open the cluster overview dashboard.',
        keywords: ['dashboard', 'summary']
      },
      {
        id: 'nav-hosts',
        group: 'Navigate',
        label: 'Hosts',
        description: 'Open the host workspace.',
        keywords: ['host', 'inventory']
      },
      {
        id: 'nav-monitoring',
        group: 'Navigate',
        label: 'Monitoring',
        description: 'Open active maintenance sessions.',
        keywords: ['monitor', 'drain', 'reboot']
      },
      {
        id: 'nav-gpfs',
        group: 'Navigate',
        label: 'GPFS',
        description: 'Open storage health and repair actions.',
        keywords: ['storage', 'gpfs', 'health']
      },
      {
        id: 'nav-reports',
        group: 'Navigate',
        label: 'Reports',
        description: 'Open usage analytics and downloads.',
        keywords: ['reports', 'analytics']
      },
      {
        id: 'nav-hw-state',
        group: 'Navigate',
        label: 'HW State',
        description: 'Open vendor hardware health for the cluster.',
        keywords: ['hardware', 'hw', 'oneview', 'openmanage', 'xclarity', 'ilo', 'idrac', 'bmc']
      },
      {
        id: 'hosts-open',
        group: 'Views',
        label: 'Hosts: Open',
        description: 'Jump to hosts that are open to scheduling.',
        keywords: ['open', 'available']
      },
      {
        id: 'hosts-busy',
        group: 'Views',
        label: 'Hosts: Busy',
        description: 'Jump to busy hosts.',
        keywords: ['busy', 'loaded']
      },
      {
        id: 'hosts-full',
        group: 'Views',
        label: 'Hosts: Full',
        description: 'Jump to hosts that are full but working normally.',
        keywords: ['full', 'capacity']
      },
      {
        id: 'hosts-unavailable',
        group: 'Views',
        label: 'Hosts: Unavailable',
        description: 'Jump to unavailable hosts.',
        keywords: ['unavailable', 'down']
      },
      {
        id: 'hosts-admin-closed',
        group: 'Views',
        label: 'Hosts: Admin Closed',
        description: 'Jump to admin-closed hosts.',
        keywords: ['closed']
      },
      {
        id: 'hosts-monitoring',
        group: 'Views',
        label: 'Hosts: Monitoring',
        description: 'Show hosts with active monitoring sessions.',
        keywords: ['monitoring']
      },
      {
        id: 'refresh-data',
        group: 'Actions',
        label: 'Refresh Data',
        description: 'Refresh host, queue, monitoring, and history data.',
        keywords: ['refresh', 'reload']
      },
      {
        id: 'refresh-gpfs',
        group: 'Actions',
        label: 'Refresh GPFS Health',
        description: 'Run a new GPFS health query.',
        keywords: ['refresh', 'storage']
      }
    ];
    return items.filter(({ id }) => {
      if (id === 'nav-hw-state') return features.hardware;
      if (id === 'nav-gpfs' || id === 'refresh-gpfs') return features.gpfs;
      return true;
    });
  }, [features.hardware, features.gpfs]);

  const runUserCommand = useCallback(
    async (commandOrPayload: string | object) => {
      setConsoleMessage(null);
      window.userInitiatedCommand = true;

      try {
        return (await execute(commandOrPayload)) || '';
      } finally {
        window.userInitiatedCommand = false;
      }
    },
    [execute]
  );

  const refreshSelectedHostJobs = useCallback(
    async (hostname: string) => {
      setJobsLoading(true);
      try {
        const nextJobs = await fetchJson<HostJobsResponse>(`/api/host-jobs/${hostname}`);
        setJobsData(nextJobs);
      } catch (jobsError) {
        setJobsData({
          hostname,
          count: 0,
          jobs: [],
          error: getErrorMessage(jobsError)
        });
      } finally {
        setJobsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (detailRow) {
      void refreshSelectedHostJobs(detailRow.hostname);
    }
  }, [detailRow, refreshSelectedHostJobs]);

  useEffect(() => {
    if (!features.inventory || !detailRow) {
      setInventoryContext(null);
      setInventoryLoading(false);
      return;
    }

    let cancelled = false;
    setInventoryLoading(true);
    setInventoryContext(null);

    void fetchJson<InventoryContextResponse>(`/api/inventory-context/${detailRow.hostname}`)
      .then((payload) => {
        if (!cancelled) {
          setInventoryContext(payload);
        }
      })
      .catch((inventoryError) => {
        if (!cancelled) {
          setInventoryContext({
            enabled: true,
            available: false,
            found: false,
            context: null,
            error: getErrorMessage(inventoryError),
            linkUrl: null
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInventoryLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [features.inventory, detailRow]);

  const setManualConsole = useCallback((title: string, content: string, tone: 'info' | 'error' = 'info') => {
    setConsoleMessage({ title, content, tone });
  }, []);

  const handleSectionChange = useCallback((section: SectionId) => {
    setActiveSection(section);
  }, []);

  const handleNavigateHosts = useCallback((preset: HostFilterPreset) => {
    setHostPreset(preset);
    setActiveSection('hosts');
  }, []);

  /**
   * Jump to the Hosts workspace focused on a single host: clear any filter that
   * could hide it, narrow the table to it, check it so the bulk actions apply,
   * and open its detail pane.
   */
  const handleNavigateToHost = useCallback((hostname: string) => {
    const target = hostname.trim();
    if (!target) {
      return;
    }

    setHostPreset('all');
    setHostSearch(target);
    setSelectedHosts([target]);
    setDetailHost(target);
    setActiveSection('hosts');
  }, []);

  const handleCommandSelect = useCallback(
    (id: string) => {
      if (id === 'nav-overview') {
        setActiveSection('overview');
      } else if (id === 'nav-hosts') {
        setActiveSection('hosts');
      } else if (id === 'nav-monitoring') {
        setActiveSection('monitoring');
      } else if (id === 'nav-gpfs') {
        setActiveSection('gpfs');
      } else if (id === 'nav-reports') {
        setActiveSection('reports');
      } else if (id === 'nav-hw-state') {
        setActiveSection('hwState');
      } else if (id === 'hosts-open') {
        handleNavigateHosts('open');
      } else if (id === 'hosts-busy') {
        handleNavigateHosts('busy');
      } else if (id === 'hosts-full') {
        handleNavigateHosts('full');
      } else if (id === 'hosts-unavailable') {
        handleNavigateHosts('unavailable');
      } else if (id === 'hosts-admin-closed') {
        handleNavigateHosts('adminClosed');
      } else if (id === 'hosts-monitoring') {
        handleNavigateHosts('monitoring');
      } else if (id === 'refresh-data') {
        void refreshData();
      } else if (id === 'refresh-gpfs') {
        void refreshGpfs({ silent: false, nodes: activeGpfsRefreshScope });
      }
      setIsCommandMenuOpen(false);
    },
    [activeGpfsRefreshScope, handleNavigateHosts, refreshData, refreshGpfs]
  );

  const toggleHostSelection = (hostname: string) => {
    setSelectedHosts((current) => {
      const set = new Set(current);
      if (set.has(hostname)) {
        set.delete(hostname);
      } else {
        set.add(hostname);
      }
      return Array.from(set);
    });
  };

  const handleSortChange = (field: HostSortField) => {
    if (field === hostSortField) {
      setHostSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }

    setHostSortField(field);
    setHostSortDirection(field === 'hostname' || field === 'status' || field === 'monitoring' || field === 'reason' ? 'asc' : 'desc');
  };

  const handleHostJobsSortChange = (field: HostJobsSortField) => {
    setHostJobsSortDirection((current) => getNextSortDirection(field, hostJobsSortField, current, field === 'start_time' ? 'desc' : 'asc'));
    setHostJobsSortField(field);
  };

  const loadHostsIntoManualList = useCallback((hosts: string[]) => {
    setHostActionSource('typed');
    setTypedHostsInput(uniqueValues(hosts).join(' '));
    setHostActionError(null);
  }, []);

  const focusHostReasonField = useCallback(() => {
    window.requestAnimationFrame(() => {
      hostReasonRef.current?.focus();
    });
  }, []);

  const openHostConfirmation = useCallback(
    (action: HostActionType, hosts: string[], source: HostActionSource, reason: string, reboot = false, openAfterReboot = true) => {
      const normalizedReason = action === 'close' || action === 'monitor' ? reason : '';
      setConfirmationError(null);

      setPendingConfirmation({
        kind: 'host',
        action,
        hosts,
        source,
        reason: normalizedReason,
        reboot: action === 'monitor' ? reboot : false,
        openAfterReboot: action === 'monitor' ? openAfterReboot : true
      });
    },
    []
  );

  const validateHostAction = useCallback(() => {
    if (!hostActionType) {
      return 'Choose the action you want to run first.';
    }

    if (effectiveActionHosts.length === 0) {
      return 'Select one or more hosts before continuing.';
    }

    if ((hostActionType === 'close' || hostActionType === 'monitor') && !hostReason.trim()) {
      return 'A reason is required for close and monitor actions.';
    }

    if (hostActionSource === 'typed' && parsedTypedHosts.some((token) => !token.isValid)) {
      return 'Typed host list contains invalid tokens. Fix them before continuing.';
    }

    return null;
  }, [effectiveActionHosts.length, hostActionSource, hostActionType, hostReason, parsedTypedHosts]);

  const reviewHostAction = () => {
    const validationError = validateHostAction();
    if (validationError) {
      setHostActionError(validationError);
      if ((hostActionType === 'close' || hostActionType === 'monitor') && !hostReason.trim()) {
        focusHostReasonField();
      }
      return;
    }

    setHostActionError(null);
    if (!hostActionType) {
      return;
    }
    openHostConfirmation(
      hostActionType,
      effectiveActionHosts,
      hostActionSource,
      hostReason.trim(),
      hostActionType === 'monitor' ? hostActionReboot : false,
      hostActionType === 'monitor' ? hostActionOpenAfterReboot : true
    );
  };

  const reviewSingleHostAction = (action: HostActionType, hostname: string, reason = '') => {
    const normalizedReason = reason.trim();
    setHostActionType(action);
    setHostActionSource('typed');
    setTypedHostsInput(hostname);
    if (action === 'close' || action === 'monitor') {
      setHostReason(normalizedReason);
      if (!normalizedReason) {
        setHostActionError(QUICK_ACTION_REASON_REQUIRED);
        focusHostReasonField();
        return;
      }
    }
    setHostActionError(null);
    openHostConfirmation(
      action,
      [hostname],
      'typed',
      normalizedReason,
      action === 'monitor' ? hostActionReboot : false,
      action === 'monitor' ? hostActionOpenAfterReboot : true
    );
  };

  const launchSelectedHostAction = useCallback(
    (action: HostActionType) => {
      const hosts = uniqueValues(selectedHosts);
      setHostActionType(action);
      setHostActionSource('selected');

      if (hosts.length === 0) {
        setHostActionError('Select one or more hosts before continuing.');
        return;
      }

      if ((action === 'close' || action === 'monitor') && !hostReason.trim()) {
        setHostActionError(QUICK_ACTION_REASON_REQUIRED);
        focusHostReasonField();
        return;
      }

      setHostActionError(null);
      openHostConfirmation(
        action,
        hosts,
        'selected',
        hostReason.trim(),
        action === 'monitor' ? hostActionReboot : false,
        action === 'monitor' ? hostActionOpenAfterReboot : true
      );
    },
    [focusHostReasonField, hostActionOpenAfterReboot, hostActionReboot, hostReason, openHostConfirmation, selectedHosts]
  );

  const reviewGpfsAction = () => {
    const parsedNodes = parseHostTokens(gpfsNodesInput);
    const validNodes = uniqueValues(parsedNodes.filter((token) => token.isValid).map((token) => token.value));
    const explicitAll = gpfsNodesInput.trim().toLowerCase() === 'all';

    if (!explicitAll && validNodes.length === 0) {
      setManualConsole('GPFS scope required', 'Provide `all` or at least one valid node before continuing.', 'error');
      return;
    }

    if (gpfsAction === 'resolve_event' && !gpfsEventName) {
      setManualConsole('GPFS event required', 'Select the event you want to resolve before continuing.', 'error');
      return;
    }

    setConfirmationError(null);
    setPendingConfirmation({
      kind: 'gpfs',
      action: gpfsAction as 'resolve_event' | 'start_gpfs',
      nodes: explicitAll ? ['all'] : validNodes,
      eventName: gpfsEventName
    });
  };

  const updatePendingMonitorOption = (option: 'reboot' | 'openAfterReboot', value: boolean) => {
    setPendingConfirmation((current) => {
      if (current?.kind !== 'host' || current.action !== 'monitor') {
        return current;
      }

      return { ...current, [option]: value };
    });
  };

  const handleStopMonitoring = useCallback(
    async (hostname: string, sessionId?: string) => {
      if (stoppingHostSet.has(hostname)) {
        return;
      }

      setStoppingHosts((current) => [...current, hostname]);
      try {
        const response = await fetchJson<{ message: string }>('/api/stop-host-monitoring', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostname, sessionId })
        });
        setManualConsole('Monitoring cancelled', response.message);
        await refreshData();
      } catch (stopError) {
        setManualConsole('Failed to stop monitoring', getErrorMessage(stopError), 'error');
      } finally {
        setStoppingHosts((current) => current.filter((host) => host !== hostname));
      }
    },
    [refreshData, setManualConsole, stoppingHostSet]
  );

  const handleRefreshAll = useCallback(async () => {
    await refreshData();
    if (features.gpfs && (activeSection === 'overview' || activeSection === 'gpfs')) {
      await refreshGpfs({ silent: false, nodes: activeGpfsRefreshScope });
    }
  }, [features.gpfs, activeGpfsRefreshScope, activeSection, refreshData, refreshGpfs]);

  const executePendingConfirmation = useCallback(async () => {
    if (!pendingConfirmation || isSubmittingConfirmation) {
      return;
    }

    setConfirmationError(null);
    setIsSubmittingConfirmation(true);

    try {
      if (pendingConfirmation.kind === 'host') {
        if (pendingConfirmation.action === 'open') {
          await runUserCommand({
            actionType: 'OPEN_HOSTS_STRUCTURED',
            payload: {
              hosts: pendingConfirmation.hosts,
              username
            }
          });
        } else if (pendingConfirmation.action === 'close') {
          await runUserCommand({
            actionType: 'CLOSE_HOSTS_STRUCTURED',
            payload: {
              hosts: pendingConfirmation.hosts,
              username,
              reason: pendingConfirmation.reason
            }
          });
        } else if (pendingConfirmation.action === 'monitor') {
          await runUserCommand({
            actionType: 'MONITOR_HOST_STRUCTURED',
            payload: {
              hosts: pendingConfirmation.hosts,
              username,
              reason: pendingConfirmation.reason,
              reboot: pendingConfirmation.reboot,
              openAfterReboot: pendingConfirmation.openAfterReboot
            }
          });
        } else {
          const results: string[] = [];
          for (const hostname of pendingConfirmation.hosts) {
            const response = await fetchJson<{
              success: boolean;
              hostname: string;
              count: number;
              successCount?: number;
              failCount?: number;
              message?: string;
            }>('/api/requeue-host-jobs', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ hostname })
            });
            results.push(
              response.message ||
                `Requeue ${response.hostname}: ${response.success ? 'completed' : 'completed with failures'} (${response.count} jobs)`
            );
          }
          setManualConsole('Requeue complete', results.join('\n'));
        }

        await refreshData();
        if (detailRow) {
          await refreshSelectedHostJobs(detailRow.hostname);
        }
      } else {
        const scope = pendingConfirmation.nodes.join(',');
        const command =
          pendingConfirmation.action === 'resolve_event'
            ? `manage_gpfs resolve_event ${pendingConfirmation.eventName} ${scope}`
            : `manage_gpfs start_gpfs ${scope}`;
        await runUserCommand(command);
        await refreshGpfs({ silent: false });
      }
      setPendingConfirmation(null);
    } catch (actionError) {
      const message = getErrorMessage(actionError);
      setConfirmationError(message);
      setManualConsole('Action failed', message, 'error');
    } finally {
      setIsSubmittingConfirmation(false);
    }
  }, [detailRow, isSubmittingConfirmation, pendingConfirmation, refreshData, refreshGpfs, refreshSelectedHostJobs, runUserCommand, setManualConsole, username]);

  useEffect(() => {
    if (!hostActionError) {
      return;
    }

    if (!validateHostAction()) {
      setHostActionError(null);
    }
  }, [hostActionError, validateHostAction]);

  const commandConsoleTitle = consoleMessage?.title || (commandError ? 'Command failed' : 'Latest output');
  const commandConsoleTone = consoleMessage?.tone || (commandError ? 'error' : 'info');
  const commandConsoleBody = consoleMessage?.content || commandError || output;
  const shouldShowCommandConsole = Boolean(commandConsoleBody) || isCommandLoading;
  const hostActionValidationError = validateHostAction();
  const bmcUrl =
    inventoryContext?.context?.hostClass?.trim().toLowerCase() === 'physical'
      ? buildBmcUrl(inventoryContext.context.hostname)
      : null;
  const hostActionButtonLabel = !hostActionType
    ? 'Choose an action'
    : hostActionValidationError
      ? effectiveActionHosts.length === 0
        ? 'Add hosts to continue'
        : (hostActionType === 'close' || hostActionType === 'monitor') && !hostReason.trim()
          ? 'Add a reason to continue'
          : parsedTypedHosts.some((token) => !token.isValid)
            ? 'Fix invalid hosts to continue'
            : 'Review action'
      : getHostActionReviewLabel(hostActionType, effectiveActionHosts.length, hostActionType === 'monitor' ? hostActionReboot : false);

  const currentMeta = SECTION_META[activeSection];
  const confirmationPreviewTitle =
    pendingConfirmation?.kind === 'host'
      ? getHostActionReviewLabel(
          pendingConfirmation.action,
          pendingConfirmation.hosts.length,
          pendingConfirmation.action === 'monitor' ? pendingConfirmation.reboot : false
        )
      : pendingConfirmation?.action === 'resolve_event'
        ? 'Resolve GPFS event'
        : 'Start GPFS';

  return (
    <div className="ops-shell">
      <Header
        onLogout={onLogout}
        username={username}
        onOpenCommandMenu={() => setIsCommandMenuOpen(true)}
        onRefresh={handleRefreshAll}
        isRefreshing={isRefreshing || isCommandLoading}
        sectionTitle={currentMeta.title}
        shortcutLabel={`${isMac ? '⌘' : 'Ctrl'}K`}
      />

      <div className={`ops-layout ${isSidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
        <aside className={`ops-sidebar ${isSidebarCollapsed ? 'is-collapsed' : ''}`}>
          <div className="ops-sidebar-block">
            <div className="ops-sidebar-header">
              {!isSidebarCollapsed ? <div className="ops-sidebar-heading">Workspace</div> : <span className="sr-only">Workspace</span>}
              <button
                type="button"
                className="ops-icon-button"
                onClick={() => setIsSidebarCollapsed((current) => !current)}
                aria-label={isSidebarCollapsed ? 'Expand workspace navigation' : 'Collapse workspace navigation'}
                title={isSidebarCollapsed ? 'Expand workspace navigation' : 'Collapse workspace navigation'}
              >
                {isSidebarCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
              </button>
            </div>
            <nav className="ops-nav">
              {(Object.keys(SECTION_META) as SectionId[]).map((section) => {
                if (section === 'gpfs' && !features.gpfs) return null;
                if (section === 'hwState' && !features.hardware) return null;
                const sectionMeta = SECTION_META[section];
                const SectionIcon = sectionMeta.icon;

                return (
                  <button
                    key={section}
                    type="button"
                    className={`ops-nav-item ${activeSection === section ? 'is-active' : ''} ${isSidebarCollapsed ? 'is-collapsed' : ''}`}
                    onClick={() => handleSectionChange(section)}
                    aria-label={sectionMeta.title}
                    title={sectionMeta.title}
                  >
                    <span className="ops-nav-item-main">
                      <SectionIcon className="h-4 w-4 shrink-0" />
                      {!isSidebarCollapsed ? <span>{sectionMeta.title}</span> : null}
                    </span>
                    {!isSidebarCollapsed ? <ChevronRight className="h-4 w-4 shrink-0" /> : null}
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        <main className="ops-content">
          <div className="ops-page-header">
            <div>
              <div className="ops-page-eyebrow">Operations Console</div>
              <h2 className="ops-page-title">{currentMeta.title}</h2>
              <p className="ops-page-description">{currentMeta.description}</p>
            </div>
            <div className="ops-page-tools">
              {lastUpdated ? <span className="ops-kicker">Last full refresh {formatRelativeTime(lastUpdated)}</span> : null}
              {isRefreshing ? <LoadingState label="Refreshing…" /> : null}
            </div>
          </div>

          {error ? (
            <div role="alert" className="ops-banner ops-banner-error">
              <AlertTriangle className="h-4 w-4" />
              <span>{error}</span>
            </div>
          ) : null}

          {isLoading ? (
            <Panel title="Loading workspace">
              <LoadingState label="Collecting host, queue, monitoring, and report data…" />
            </Panel>
          ) : null}

          {!isLoading && activeSection === 'overview' && gpfsError ? (
            <div role="alert" className="ops-banner ops-banner-error">
              <AlertTriangle className="h-4 w-4" />
              <span>GPFS {gpfsHealth ? 'stale' : 'unavailable'} ({gpfsError})</span>
            </div>
          ) : null}

          {!isLoading && activeSection === 'overview' ? (
            <OverviewSection
              feedIssues={feedIssues}
              gpfsIncomplete={features.gpfs && (!gpfsHealth || Boolean(gpfsError))}
              features={features}
              hostRows={hostRows}
              recentActions={history}
              queues={queues}
              gpfsHealth={gpfsHealth}
              infrastructureSummary={infrastructureSummary}
              onNavigateHosts={handleNavigateHosts}
              onNavigateSection={handleSectionChange}
            />
          ) : null}

          {!isLoading && activeSection === 'hosts' ? (
            <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(360px,0.85fr)] gap-5">
              <div className="space-y-5">
                <Panel title="Host Workspace" description="Filter host state, inspect details, and run common open or close actions without leaving the table.">
                  <div className="ops-toolbar">
                    <div className="ops-segmented">
                      {(Object.keys(HOST_PRESET_LABELS) as HostFilterPreset[]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={`ops-segmented-item ${hostPreset === preset ? 'is-active' : ''}`}
                          onClick={() => setHostPreset(preset)}
                        >
                          {HOST_PRESET_LABELS[preset]}
                        </button>
                      ))}
                    </div>

                    <label className="ops-search">
                      <Search className="h-4 w-4" />
                      <input
                        value={hostSearch}
                        onChange={(event) => setHostSearch(event.target.value)}
                        placeholder="Search host, status, reason, executor"
                      />
                    </label>
                  </div>

                  <div className="ops-toolbar-meta">
                    <div className="ops-selection-meta">
                      <span className="ops-selection-count">{formatHostCount(selectedHosts.length)} selected</span>
                      <span>{filteredRows.length} hosts in current view</span>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="ops-button-ghost" onClick={() => setSelectedHosts(filteredRows.map((row) => row.hostname))}>
                        Select all in view
                      </button>
                      <button type="button" className="ops-button-ghost" onClick={() => setSelectedHosts([])}>
                        Clear selection
                      </button>
                    </div>
                  </div>

                  <div className="ops-selection-strip">
                    <div>
                      <div className="ops-selection-strip-title">
                        {selectedHosts.length > 0 ? `${formatHostCount(selectedHosts.length)} ready for action` : 'Select hosts in the table to act on them'}
                      </div>
                      <div className="ops-selection-strip-copy">
                        Fast path for common actions. These buttons always use the current row selection.
                      </div>
                    </div>
                    <div className="ops-inline-actions">
                      <button
                        type="button"
                        className={getHostActionButtonClass('open')}
                        disabled={selectedHosts.length === 0}
                        onClick={() => launchSelectedHostAction('open')}
                      >
                        Open selected
                      </button>
                      <button
                        type="button"
                        className={getHostActionButtonClass('close')}
                        disabled={selectedHosts.length === 0}
                        onClick={() => launchSelectedHostAction('close')}
                      >
                        Close selected
                      </button>
                      <button
                        type="button"
                        className={getHostActionButtonClass('monitor')}
                        disabled={selectedHosts.length === 0}
                        onClick={() => launchSelectedHostAction('monitor')}
                      >
                        Monitor selected
                      </button>
                      <button
                        type="button"
                        className={getHostActionButtonClass('requeue')}
                        disabled={selectedHosts.length === 0}
                        onClick={() => launchSelectedHostAction('requeue')}
                      >
                        Requeue selected
                      </button>
                    </div>
                  </div>

                  {filteredRows.length === 0 && hostRows.length === 0 && feedIssues.hosts ? (
                    <EmptyState title="Host status unavailable" description="Refresh the host list before reviewing host actions." />
                  ) : filteredRows.length === 0 ? (
                    <EmptyState title="No hosts in this view" description="Adjust the preset or search query to widen the current filter." />
                  ) : (
                    <div className="ops-table-shell">
                      <table className="ops-table ops-table-dense">
                        <thead>
                          <tr>
                            <th />
                            <th>
                              <TableSortButton
                                label="Host"
                                isActive={hostSortField === 'hostname'}
                                direction={hostSortDirection}
                                onClick={() => handleSortChange('hostname')}
                              />
                            </th>
                            <th>
                              <TableSortButton
                                label="Status"
                                isActive={hostSortField === 'status'}
                                direction={hostSortDirection}
                                onClick={() => handleSortChange('status')}
                              />
                            </th>
                            <th>
                              <TableSortButton
                                label="Jobs"
                                isActive={hostSortField === 'runningJobs'}
                                direction={hostSortDirection}
                                onClick={() => handleSortChange('runningJobs')}
                                align="right"
                              />
                            </th>
                            <th>
                              <TableSortButton
                                label="Util"
                                isActive={hostSortField === 'utilization'}
                                direction={hostSortDirection}
                                onClick={() => handleSortChange('utilization')}
                                align="right"
                              />
                            </th>
                            <th>
                              <TableSortButton
                                label="Monitoring"
                                isActive={hostSortField === 'monitoring'}
                                direction={hostSortDirection}
                                onClick={() => handleSortChange('monitoring')}
                              />
                            </th>
                            <th>
                              <TableSortButton
                                label="Reason"
                                isActive={hostSortField === 'reason'}
                                direction={hostSortDirection}
                                onClick={() => handleSortChange('reason')}
                              />
                            </th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRows.map((row) => {
                            const primaryRowAction: HostActionType = isAdminClosedStatus(row.rawStatus) ? 'open' : 'close';

                            return (
                              <tr key={row.hostname} className={detailRow?.hostname === row.hostname ? 'is-selected' : ''}>
                                <td>
                                  <input
                                    type="checkbox"
                                    checked={selectedHostSet.has(row.hostname)}
                                    onChange={() => toggleHostSelection(row.hostname)}
                                    aria-label={`Select ${row.hostname}`}
                                  />
                                </td>
                                <td>
                                  <button type="button" className="ops-link-button font-mono" onClick={() => setDetailHost(row.hostname)}>
                                    {row.hostname}
                                  </button>
                                </td>
                                <td>
                                  <span className={statusToneClass(row.status.tone)}>{row.status.label}</span>
                                </td>
                                <td>{row.runningJobs}</td>
                                <td>{row.utilization}%</td>
                                <td>
                                  <span className={statusToneClass(row.isMonitored ? 'info' : 'neutral')}>
                                    {getMonitoringLabel(row.monitoringStatus)}
                                  </span>
                                </td>
                                <td className="text-slate-300 light:text-slate-600">
                                  {getHostReasonDisplay(row)}
                                </td>
                                <td>
                                  <div className="ops-row-actions">
                                    <button
                                      type="button"
                                      className={getHostActionButtonClass(primaryRowAction, 'compact')}
                                      onClick={() =>
                                        reviewSingleHostAction(primaryRowAction, row.hostname, primaryRowAction === 'close' ? row.reason?.summary || '' : '')
                                      }
                                    >
                                      {HOST_ACTION_META[primaryRowAction].shortLabel}
                                    </button>
                                    {row.isMonitored ? (
                                      <button
                                        type="button"
                                        className="ops-button-ghost"
                                        onClick={() => void handleStopMonitoring(row.hostname, row.monitoringSession?.id)}
                                        disabled={stoppingHostSet.has(row.hostname)}
                                      >
                                        {stoppingHostSet.has(row.hostname) ? 'Cancelling…' : 'Cancel monitor'}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className={getHostActionButtonClass('monitor', 'compact')}
                                        onClick={() => reviewSingleHostAction('monitor', row.hostname, row.reason?.summary || '')}
                                      >
                                        Monitor
                                      </button>
                                    )}
                                    <button type="button" className={getHostActionButtonClass('requeue', 'compact')} onClick={() => reviewSingleHostAction('requeue', row.hostname)}>
                                      Requeue
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              </div>

              <div className="space-y-5">
                <Panel title="Host Actions" description="Pick hosts, choose what to do, and review the exact scope before execution.">
                  <div className="space-y-4">
                    <div className="ops-field">
                      <span className="ops-label">Action</span>
                      <div className="ops-inline-actions">
                        {(['open', 'close', 'monitor', 'requeue'] as HostActionType[]).map((action) => (
                          <button
                            key={action}
                            type="button"
                            className={`${getHostActionButtonClass(action)} ${hostActionType === action ? 'is-selected-action' : ''}`}
                            onClick={() => {
                              setHostActionType(action);
                              setHostActionError(null);
                            }}
                          >
                            {HOST_ACTION_META[action].label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="ops-field">
                      <label className="ops-label" htmlFor="typed-hosts">
                        Hosts
                      </label>
                      <div className="ops-inline-actions">
                        <button
                          type="button"
                          className="ops-button-ghost"
                          onClick={() => loadHostsIntoManualList(selectedHosts)}
                          disabled={selectedHosts.length === 0}
                        >
                          Use checked rows ({selectedHosts.length})
                        </button>
                        <button
                          type="button"
                          className="ops-button-ghost"
                          onClick={() => loadHostsIntoManualList(filteredRows.map((row) => row.hostname))}
                          disabled={filteredRows.length === 0}
                        >
                          Use current view ({filteredRows.length})
                        </button>
                        <button
                          type="button"
                          className="ops-button-ghost"
                          onClick={() => {
                            setHostActionSource('typed');
                            setTypedHostsInput('');
                            setHostActionError(null);
                          }}
                          disabled={!typedHostsInput.trim()}
                        >
                          Clear
                        </button>
                      </div>
                      <textarea
                        id="typed-hosts"
                        className="ops-textarea"
                        aria-label="Manual host list"
                        value={typedHostsInput}
                        onChange={(event) => {
                          setHostActionSource('typed');
                          setTypedHostsInput(event.target.value);
                        }}
                        rows={3}
                        placeholder="node002 node003"
                      />
                      {typedHostsInput.trim() ? (
                        <div className="ops-muted-copy">
                          {validTypedHosts.length} valid host{validTypedHosts.length === 1 ? '' : 's'}
                          {parsedTypedHosts.some((token) => !token.isValid)
                            ? ` · ${parsedTypedHosts.filter((token) => !token.isValid).length} invalid`
                            : ''}
                        </div>
                      ) : null}
                      {parsedTypedHosts.some((token) => !token.isValid) ? (
                        <div className="ops-chip-list">
                          {parsedTypedHosts
                            .filter((token) => !token.isValid)
                            .map((token, index) => (
                              <span key={`${token.value}-${index}`} className="ops-chip ops-chip-danger">
                                {token.value}
                              </span>
                            ))}
                        </div>
                      ) : null}
                    </div>

                    {(hostActionType === 'close' || hostActionType === 'monitor') ? (
                      <div className="ops-field">
                        <label className="ops-label" htmlFor="host-reason">
                          Reason
                        </label>
                        <textarea
                          id="host-reason"
                          className="ops-textarea"
                          ref={hostReasonRef}
                          value={hostReason}
                          onChange={(event) => setHostReason(event.target.value)}
                          rows={3}
                          placeholder="Explain why these hosts are being closed or monitored."
                        />
                      </div>
                    ) : null}

                    {features.tower && hostActionType === 'monitor' ? (
                      <div className="space-y-2">
                        <label className="ops-checkbox-row">
                          <input
                            type="checkbox"
                            checked={hostActionReboot}
                            onChange={(event) => setHostActionReboot(event.target.checked)}
                          />
                          <span>Request reboot after jobs drain</span>
                        </label>
                        {hostActionReboot ? (
                          <label className="ops-checkbox-row">
                            <input
                              type="checkbox"
                              checked={hostActionOpenAfterReboot}
                              onChange={(event) => setHostActionOpenAfterReboot(event.target.checked)}
                            />
                            <span>Reopen host after reboot completes</span>
                          </label>
                        ) : null}
                      </div>
                    ) : null}

                    {hostActionError ? <div className="ops-banner ops-banner-error">{hostActionError}</div> : null}

                    <button
                      type="button"
                      className="ops-button-primary w-full justify-center"
                      onClick={reviewHostAction}
                      disabled={Boolean(hostActionValidationError)}
                    >
                      <ArrowRight className="h-4 w-4" />
                      {hostActionButtonLabel}
                    </button>
                  </div>
                </Panel>

                <Panel title="Host Detail" description="Reason, operator attribution, live jobs, and recent activity for the selected host.">
                  {!detailRow ? (
                    <EmptyState title="No host selected" description="Pick a host from the table to inspect status, jobs, and recent actions." />
                  ) : (
                    <div className="space-y-4">
                      <div className="ops-detail-header">
                        <div>
                          <div className="font-mono text-lg text-slate-100 light:text-slate-900">{detailRow.hostname}</div>
                          <div className="ops-muted-copy">
                            {detailRow.runningJobs}/{detailRow.maxJobs} jobs · {detailRow.utilization}% utilization
                          </div>
                        </div>
                        <span className={statusToneClass(detailRow.status.tone)}>{detailRow.status.label}</span>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="ops-key-value">
                          <span>Monitoring</span>
                          <strong>{getMonitoringLabel(detailRow.monitoringStatus)}</strong>
                        </div>
                        <div className="ops-key-value">
                          <span>Recommendation</span>
                          <strong>{detailRow.recommendation}</strong>
                        </div>
                        <div className="ops-key-value col-span-2">
                          <span>Reason</span>
                          <strong>{detailRow.reason?.summary || 'No admin reason recorded.'}</strong>
                        </div>
                        <div className="ops-key-value">
                          <span>Executed by</span>
                          <strong>{detailRow.reason?.executor || detailRow.latestAction?.user || 'Unknown'}</strong>
                        </div>
                        <div className="ops-key-value">
                          <span>Last action</span>
                          <strong>{detailRow.latestAction ? formatRelativeTime(detailRow.latestAction.timestamp) : 'None'}</strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={getHostActionButtonClass(isAdminClosedStatus(detailRow.rawStatus) ? 'open' : 'close')}
                          onClick={() =>
                            reviewSingleHostAction(
                              isAdminClosedStatus(detailRow.rawStatus) ? 'open' : 'close',
                              detailRow.hostname,
                              isAdminClosedStatus(detailRow.rawStatus) ? '' : detailRow.reason?.summary || ''
                            )
                          }
                        >
                          {isAdminClosedStatus(detailRow.rawStatus) ? 'Open host' : 'Close host'}
                        </button>
                        {detailRow.isMonitored ? (
                          <button
                            type="button"
                            className="ops-button-ghost"
                            onClick={() => void handleStopMonitoring(detailRow.hostname, detailRow.monitoringSession?.id)}
                            disabled={stoppingHostSet.has(detailRow.hostname)}
                          >
                            {stoppingHostSet.has(detailRow.hostname) ? 'Cancelling…' : 'Cancel monitor'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={getHostActionButtonClass('monitor')}
                            onClick={() => reviewSingleHostAction('monitor', detailRow.hostname, detailRow.reason?.summary || '')}
                          >
                            Monitor until empty
                          </button>
                        )}
                        <button type="button" className={getHostActionButtonClass('requeue')} onClick={() => reviewSingleHostAction('requeue', detailRow.hostname)}>
                          Requeue jobs
                        </button>
                      </div>

                      {features.inventory && (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="ops-subheading">Asset context</div>
                            <div className="flex flex-wrap items-center justify-end gap-3">
                              {inventoryContext?.linkUrl ? (
                                <a
                                  href={inventoryContext.linkUrl}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="inline-flex items-center gap-1 text-sm text-blue-300 transition hover:text-blue-200 light:text-sky-700 light:hover:text-sky-800"
                                >
                                  Open in Inventory
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              ) : null}
                              {bmcUrl ? (
                                <a
                                  href={bmcUrl}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="inline-flex items-center gap-1 text-sm text-blue-300 transition hover:text-blue-200 light:text-sky-700 light:hover:text-sky-800"
                                >
                                  Open BMC
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              ) : null}
                            </div>
                          </div>

                          {inventoryLoading ? (
                            <LoadingState label="Loading asset metadata…" />
                          ) : !inventoryContext?.enabled ? (
                            <EmptyState title="Inventory integration disabled" description="Inventory metadata is not configured for this environment." />
                          ) : !inventoryContext.available ? (
                            <div className="ops-banner">{inventoryContext.error || 'Inventory metadata is temporarily unavailable.'}</div>
                          ) : !inventoryContext.found || !inventoryContext.context ? (
                            <EmptyState title="No inventory record found" description="Inventory does not currently have a matching asset record for this host." />
                          ) : (
                            <div className="grid grid-cols-2 gap-3">
                              <div className="ops-key-value">
                                <span>Inventory status</span>
                                <strong>
                                  {inventoryContext.context.status || 'Unknown'}
                                  {inventoryContext.context.statusSource ? ` · ${inventoryContext.context.statusSource}` : ''}
                                </strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Lifecycle</span>
                                <strong>{inventoryContext.context.archived ? 'Archived' : 'Active'}</strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Rack</span>
                                <strong>
                                  {inventoryContext.context.rack || 'Unknown'}
                                  {inventoryContext.context.rackPlace ? ` · ${inventoryContext.context.rackPlace}` : ''}
                                </strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Room / cage</span>
                                <strong>
                                  {[inventoryContext.context.roomName, inventoryContext.context.cageName].filter(Boolean).join(' · ') || 'Not recorded'}
                                </strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Platform</span>
                                <strong>
                                  {[inventoryContext.context.manufacturer, inventoryContext.context.modelName].filter(Boolean).join(' · ') || 'Not recorded'}
                                </strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Serial</span>
                                <strong>{inventoryContext.context.serialNumber || 'Not recorded'}</strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Chassis</span>
                                <strong>{inventoryContext.context.dcimChassis || 'Not recorded'}</strong>
                              </div>
                              <div className="ops-key-value">
                                <span>Last seen</span>
                                <strong>{inventoryContext.context.lastSeen ? formatRelativeTime(inventoryContext.context.lastSeen) : 'Unknown'}</strong>
                              </div>
                              {inventoryContext.context.archived && inventoryContext.context.archiveReason ? (
                                <div className="ops-key-value col-span-2">
                                  <span>Archive reason</span>
                                  <strong>{inventoryContext.context.archiveReason}</strong>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <div className="ops-subheading">Running jobs</div>
                        {jobsLoading ? (
                          <LoadingState label="Loading jobs on selected host…" />
                        ) : jobsData?.error ? (
                          <div className="ops-banner ops-banner-error">{jobsData.error}</div>
                        ) : !jobsData || jobsData.jobs.length === 0 ? (
                          <EmptyState title="No running jobs" description="The selected host currently has no RUN jobs attached." />
                        ) : (
                          <div className="ops-table-shell">
                            <table className="ops-table ops-table-dense">
                              <thead>
                                <tr>
                                  <th>
                                    <TableSortButton
                                      label="Job"
                                      isActive={hostJobsSortField === 'jobid'}
                                      direction={hostJobsSortDirection}
                                      onClick={() => handleHostJobsSortChange('jobid')}
                                    />
                                  </th>
                                  <th>
                                    <TableSortButton
                                      label="User"
                                      isActive={hostJobsSortField === 'user'}
                                      direction={hostJobsSortDirection}
                                      onClick={() => handleHostJobsSortChange('user')}
                                    />
                                  </th>
                                  <th>
                                    <TableSortButton
                                      label="Queue"
                                      isActive={hostJobsSortField === 'queue'}
                                      direction={hostJobsSortDirection}
                                      onClick={() => handleHostJobsSortChange('queue')}
                                    />
                                  </th>
                                  <th>
                                    <TableSortButton
                                      label="Start"
                                      isActive={hostJobsSortField === 'start_time'}
                                      direction={hostJobsSortDirection}
                                      onClick={() => handleHostJobsSortChange('start_time')}
                                    />
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {sortedDetailJobs.map((job) => (
                                  <tr key={job.jobid}>
                                    <td className="font-mono">{job.jobid}</td>
                                    <td>{job.user}</td>
                                    <td>{job.queue}</td>
                                    <td>{job.start_time}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="ops-subheading">Recent activity</div>
                        {detailHistory.length === 0 ? (
                          <EmptyState title="No host history" description="No matching log entries were found for the selected host." />
                        ) : (
                          <div className="space-y-3">
                            {detailHistory.map((entry) => (
                              <div key={`${entry.timestamp}-${entry.action}`} className="ops-activity-row">
                                <div className="ops-activity-meta">
                                  <span>{entry.action}</span>
                                  <span>{entry.user}</span>
                                </div>
                                <div className="ops-activity-copy">{entry.result}</div>
                                <div className="ops-activity-time">{formatAbsoluteTime(entry.timestamp)}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </Panel>
              </div>
            </div>
          ) : null}

          {!isLoading && activeSection === 'monitoring' && feedIssues.monitoring && monitoringSessions.length === 0 ? (
            <EmptyState title="Monitoring status unavailable" description="Refresh to check active sessions before starting new maintenance." />
          ) : !isLoading && activeSection === 'monitoring' ? (
            <MonitoringSection
              sessions={monitoringSessions}
              recentSessions={recentMonitoringSessions}
              availabilityMonitor={monitoring?.availabilityMonitor || null}
              stoppingHosts={stoppingHostSet}
              onInspectHost={(hostname) => {
                setDetailHost(hostname);
                handleNavigateHosts('monitoring');
              }}
              onStopMonitoring={handleStopMonitoring}
            />
          ) : null}

          {!isLoading && activeSection === 'gpfs' ? (
            <GpfsSection
              gpfsHealth={gpfsHealth}
              gpfsLoading={gpfsLoading}
              gpfsError={gpfsError}
              onRefresh={() => {
                void refreshGpfs({ silent: false, nodes: normalizedGpfsScope });
              }}
              pendingNodes={gpfsNodesInput}
              action={gpfsAction}
              eventName={gpfsEventName}
              onActionChange={setGpfsAction}
              onEventNameChange={setGpfsEventName}
              onNodesChange={setGpfsNodesInput}
              onReviewAction={reviewGpfsAction}
            />
          ) : null}

          {!isLoading && activeSection === 'reports' ? (
            <ReportsSection reportsInfo={reportsInfo} lastUpdated={lastUpdated} />
          ) : null}

          {activeSection === 'hwState' ? (
            <HwStateSection active canRefresh={features.hardwareRefresh} onSelectHost={handleNavigateToHost} />
          ) : null}

          {shouldShowCommandConsole ? (
            <Panel
              title={commandConsoleTitle}
              description="Structured command output stays visible here for auditability and operator feedback."
              actions={
                commandConsoleBody ? (
                  <button type="button" className="ops-button-ghost" onClick={() => { clearOutput(); setConsoleMessage(null); }}>
                    Clear
                  </button>
                ) : null
              }
            >
              {commandConsoleBody ? (
                <pre className={`ops-console ${commandConsoleTone === 'error' ? 'ops-console-error' : ''}`}>{commandConsoleBody}</pre>
              ) : (
                <LoadingState label="Running command…" />
              )}
            </Panel>
          ) : null}
        </main>
      </div>

      <CommandMenu
        isOpen={isCommandMenuOpen}
        onClose={() => setIsCommandMenuOpen(false)}
        onSelect={handleCommandSelect}
        items={commandMenuItems}
      />

      <Dialog.Root
        open={Boolean(pendingConfirmation)}
        onOpenChange={(open) => {
          if (!open && !isSubmittingConfirmation) {
            setPendingConfirmation(null);
            setConfirmationError(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content fixed left-1/2 top-1/2 w-full max-w-2xl -translate-x-1/2 -translate-y-1/2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Dialog.Title className="text-xl font-semibold text-slate-100 light:text-slate-900">
                  {confirmationPreviewTitle}
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-slate-400 light:text-slate-600">
                  Review the exact scope and intent before the action is submitted.
                </Dialog.Description>
              </div>
              <Dialog.Close className="ops-icon-button" disabled={isSubmittingConfirmation}>
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            {pendingConfirmation ? (
              <div className="space-y-4">
                {pendingConfirmation.kind === 'host' ? (
                  <>
                    {features.tower && pendingConfirmation.action === 'monitor' ? (
                      <div className="space-y-2">
                        <div className="ops-subheading">Completion behavior</div>
                        <label className="ops-checkbox-row">
                          <input
                            type="checkbox"
                            checked={pendingConfirmation.reboot}
                            onChange={(event) => updatePendingMonitorOption('reboot', event.target.checked)}
                            disabled={isSubmittingConfirmation}
                          />
                          <span>Request reboot after jobs drain</span>
                        </label>
                        {pendingConfirmation.reboot ? (
                          <label className="ops-checkbox-row">
                            <input
                              type="checkbox"
                              checked={pendingConfirmation.openAfterReboot}
                              onChange={(event) => updatePendingMonitorOption('openAfterReboot', event.target.checked)}
                              disabled={isSubmittingConfirmation}
                            />
                            <span>Reopen host after reboot completes</span>
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="ops-key-value">
                        <span>Action</span>
                        <strong>
                          {getHostActionSummary(
                            pendingConfirmation.action,
                            pendingConfirmation.action === 'monitor' ? pendingConfirmation.reboot : false
                          )}
                        </strong>
                      </div>
                      <div className="ops-key-value">
                        <span>Apply to</span>
                        <strong>{HOST_ACTION_SOURCE_LABELS[pendingConfirmation.source]}</strong>
                      </div>
                      <div className="ops-key-value">
                        <span>Affected hosts</span>
                        <strong>{formatHostCount(pendingConfirmation.hosts.length)}</strong>
                      </div>
                      {features.tower && pendingConfirmation.action === 'monitor' && (<>
                        <div className="ops-key-value">
                          <span>Reboot</span>
                          <strong>{pendingConfirmation.reboot ? 'Requested' : 'No'}</strong>
                        </div>
                        <div className="ops-key-value">
                          <span>Reopen after reboot</span>
                          <strong>{pendingConfirmation.reboot ? (pendingConfirmation.openAfterReboot ? 'Yes' : 'No') : 'N/A'}</strong>
                        </div>
                      </>)}
                    </div>
                    {pendingConfirmation.reason ? (
                      <div className="ops-banner">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{pendingConfirmation.reason}</span>
                      </div>
                    ) : null}
                    <HostsPreview hosts={pendingConfirmation.hosts} />
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="ops-key-value">
                        <span>Action</span>
                        <strong>{pendingConfirmation.action}</strong>
                      </div>
                      <div className="ops-key-value">
                        <span>Node scope</span>
                        <strong>{pendingConfirmation.nodes.join(', ')}</strong>
                      </div>
                      {pendingConfirmation.action === 'resolve_event' ? (
                        <div className="ops-key-value col-span-2">
                          <span>Event</span>
                          <strong>{pendingConfirmation.eventName}</strong>
                        </div>
                      ) : null}
                    </div>
                  </>
                )}

                {isSubmittingConfirmation ? (
                  <div className="ops-banner">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{getPendingConfirmationLabel(pendingConfirmation)}</span>
                  </div>
                ) : null}

                {confirmationError ? (
                  <div className="ops-banner ops-banner-error">
                    <AlertTriangle className="h-4 w-4" />
                    <span>{confirmationError}</span>
                  </div>
                ) : null}

                <div className="flex justify-end gap-3">
                  <Dialog.Close className="ops-button-secondary" disabled={isSubmittingConfirmation}>
                    Cancel
                  </Dialog.Close>
                  <button
                    type="button"
                    className="ops-button-primary"
                    onClick={() => void executePendingConfirmation()}
                    disabled={isSubmittingConfirmation}
                  >
                    {isSubmittingConfirmation ? <Loader2 className="h-4 w-4 animate-spin" /> : <TerminalSquare className="h-4 w-4" />}
                    {isSubmittingConfirmation ? 'Submitting…' : 'Confirm action'}
                  </button>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};

export default OperationsConsole;
