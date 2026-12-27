import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildHostRows, parseGpfsHealthOutput } from '../lib/operations';
import { executeCommand } from '../lib/api';
import type { LogEntry } from '../types/history';
import type {
  ClosedHostsResponse,
  GpfsHealthSummary,
  HostRowViewModel,
  HostStatusRecord,
  InfrastructureSummaryResponse,
  MonitoringOverview,
  QueueStatusRecord,
  ReportsInfoResponse
} from '../types/operations';

const AUTO_REFRESH_INTERVAL_MS = 60000;
const GPFS_REFRESH_TIMEOUT_MS = 35000;

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
};

const fetchJson = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url, {
    credentials: 'include'
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error || `HTTP ${response.status}`);
  }

  if (payload == null) throw new Error('Invalid response');
  return payload as T;
};

const feedLabels = {
  hosts: 'Hosts',
  closedHosts: 'Closed hosts',
  monitoring: 'Monitoring',
  queues: 'Queues',
  history: 'History',
  reports: 'Reports',
  infrastructure: 'Infrastructure'
};

type Feed = keyof typeof feedLabels;
export type FeedIssues = Partial<Record<Feed, 'unavailable' | 'stale'>>;

export interface OperationsConsoleState {
  feedIssues: FeedIssues;
  hosts: HostStatusRecord[];
  closedHosts: ClosedHostsResponse['hosts'];
  monitoring: MonitoringOverview | null;
  queues: QueueStatusRecord[];
  history: LogEntry[];
  reportsInfo: ReportsInfoResponse | null;
  infrastructureSummary: InfrastructureSummaryResponse | null;
  hostRows: HostRowViewModel[];
  gpfsHealth: GpfsHealthSummary | null;
  gpfsError: string | null;
  gpfsLoading: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  lastUpdated: string | null;
  refreshData: (options?: { silent?: boolean }) => Promise<void>;
  refreshGpfs: (options?: { silent?: boolean; nodes?: string }) => Promise<GpfsHealthSummary | null>;
}

export const useOperationsConsoleData = (grafanaEnabled: boolean): OperationsConsoleState => {
  const [hosts, setHosts] = useState<HostStatusRecord[]>([]);
  const [closedHosts, setClosedHosts] = useState<ClosedHostsResponse['hosts']>([]);
  const [monitoring, setMonitoring] = useState<MonitoringOverview | null>(null);
  const [queues, setQueues] = useState<QueueStatusRecord[]>([]);
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [reportsInfo, setReportsInfo] = useState<ReportsInfoResponse | null>(null);
  const [infrastructureSummary, setInfrastructureSummary] = useState<InfrastructureSummaryResponse | null>(null);
  const [gpfsHealth, setGpfsHealth] = useState<GpfsHealthSummary | null>(null);
  const [gpfsError, setGpfsError] = useState<string | null>(null);
  const [gpfsLoading, setGpfsLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [feedIssues, setFeedIssues] = useState<FeedIssues>({});
  const loadedFeeds = useRef(new Set<Feed>());
  const refreshInFlightRef = useRef(false);
  const gpfsRefreshInFlightRef = useRef(false);

  const refreshData = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (refreshInFlightRef.current) {
      return;
    }

    refreshInFlightRef.current = true;

    if (loadedFeeds.current.size === 0 && !silent) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const [hostsResult, closedResult, monitoringResult, queuesResult, historyResult, reportsResult, infraResult] =
        await Promise.allSettled([
          fetchJson<HostStatusRecord[]>('/api/check-hosts'),
          fetchJson<ClosedHostsResponse>('/api/closed-hosts'),
          fetchJson<MonitoringOverview>('/api/host-monitoring'),
          fetchJson<QueueStatusRecord[]>('/api/check-queues'),
          fetchJson<LogEntry[]>('/api/logs/history'),
          fetchJson<ReportsInfoResponse>('/api/reports/info'),
          grafanaEnabled ? fetchJson<InfrastructureSummaryResponse>('/api/infrastructure/summary') : null
        ]);

      // Keep the last good value of each source, including a valid empty list.
      const issues: FeedIssues = {};
      const messages: string[] = [];
      const apply = <T,>(
        feed: Feed,
        result: PromiseSettledResult<T>,
        update: (value: T) => void,
        valid: (value: T) => boolean
      ) => {
        if (result.status === 'fulfilled' && valid(result.value)) {
          update(result.value);
          loadedFeeds.current.add(feed);
          return;
        }
        issues[feed] = loadedFeeds.current.has(feed) ? 'stale' : 'unavailable';
        const reason = result.status === 'rejected' ? getErrorMessage(result.reason) : 'Invalid response';
        messages.push(`${feedLabels[feed]} ${issues[feed]} (${reason})`);
      };

      apply('hosts', hostsResult, setHosts, value => Array.isArray(value) &&
        value.every(host => typeof host?.hostname === 'string' && typeof host.status === 'string'));
      apply('closedHosts', closedResult, value => setClosedHosts(value.hosts), value =>
        Array.isArray(value.hosts) && value.hosts.every(row => typeof row?.hostname === 'string' && typeof row.status === 'string'));
      apply('monitoring', monitoringResult, setMonitoring, value =>
        Array.isArray(value.sessions) && value.sessions.every(row => typeof row?.host === 'string'));
      apply('queues', queuesResult, setQueues, value => Array.isArray(value) && value.every(row => typeof row?.queue_name === 'string'));
      apply('history', historyResult, setHistory, value => Array.isArray(value) && value.every(row => typeof row?.host === 'string'));
      apply('reports', reportsResult, setReportsInfo, value => value.success === true);
      if (grafanaEnabled) {
        apply('infrastructure', infraResult, setInfrastructureSummary, value => typeof value?.enabled === 'boolean');
      }

      setFeedIssues(issues);
      setError(messages.length ? messages.join(' · ') : null);
      if (messages.length === 0) setLastUpdated(new Date().toISOString());
    } finally {
      refreshInFlightRef.current = false;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [grafanaEnabled]);

  const refreshGpfs = useCallback(
    async ({ silent = false, nodes = 'all' }: { silent?: boolean; nodes?: string } = {}) => {
      if (gpfsRefreshInFlightRef.current) {
        return gpfsHealth;
      }

      gpfsRefreshInFlightRef.current = true;
      if (!silent) {
        setGpfsLoading(true);
      }

      let timeoutId: number | undefined;

      try {
        const rawOutput = await Promise.race([
          executeCommand(`manage_gpfs show_health ${nodes}`),
          new Promise<never>((_, reject) => {
            timeoutId = window.setTimeout(
              () => reject(new Error('GPFS health query timed out. One or more nodes may be unreachable.')),
              GPFS_REFRESH_TIMEOUT_MS
            );
          })
        ]);
        const nextSummary = parseGpfsHealthOutput(rawOutput);
        setGpfsHealth(nextSummary);
        setGpfsError(null);
        return nextSummary;
      } catch (refreshError) {
        setGpfsError(getErrorMessage(refreshError));
        return null;
      } finally {
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
        }
        gpfsRefreshInFlightRef.current = false;
        setGpfsLoading(false);
      }
    },
    [gpfsHealth]
  );

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void refreshData({ silent: true });
    }, AUTO_REFRESH_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [refreshData]);

  const hostRows = useMemo(() => {
    // The closure list takes precedence in buildHostRows. An old closure must not
    // hide a newer scheduler status such as an unreachable host.
    const closures = feedIssues.closedHosts && !feedIssues.hosts ? [] : closedHosts;
    return buildHostRows(hosts, closures, history, monitoring?.sessions || []);
  }, [closedHosts, feedIssues.closedHosts, feedIssues.hosts, history, hosts, monitoring?.sessions]);

  return {
    feedIssues,
    hosts,
    closedHosts,
    monitoring,
    queues,
    history,
    reportsInfo,
    infrastructureSummary,
    hostRows,
    gpfsHealth,
    gpfsError,
    gpfsLoading,
    isLoading,
    isRefreshing,
    error,
    lastUpdated,
    refreshData,
    refreshGpfs
  };
};
