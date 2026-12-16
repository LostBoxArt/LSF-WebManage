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

  return payload as T;
};

export interface OperationsConsoleState {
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
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const refreshInFlightRef = useRef(false);
  const gpfsRefreshInFlightRef = useRef(false);

  const refreshData = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (refreshInFlightRef.current) {
      return;
    }

    refreshInFlightRef.current = true;

    if (!hasLoadedOnce && !silent) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      // Optional feeds must not sink core data: settle each request separately.
      const results = await Promise.allSettled([
        fetchJson<HostStatusRecord[]>('/api/check-hosts'),
        fetchJson<ClosedHostsResponse>('/api/closed-hosts'),
        fetchJson<MonitoringOverview>('/api/host-monitoring'),
        fetchJson<QueueStatusRecord[]>('/api/check-queues'),
        fetchJson<LogEntry[]>('/api/logs/history'),
        fetchJson<ReportsInfoResponse>('/api/reports/info'),
        grafanaEnabled ? fetchJson<InfrastructureSummaryResponse>('/api/infrastructure/summary') : null
      ]);

      const firstFailure = results.find((result) => result.status === 'rejected');
      if (firstFailure && firstFailure.status === 'rejected') {
        setError(getErrorMessage(firstFailure.reason));
      } else {
        setError(null);
      }

      const fulfilled = <T,>(index: number): T | null =>
        results[index].status === 'fulfilled' ? (results[index] as PromiseFulfilledResult<T>).value : null;

      const nextHosts = fulfilled<HostStatusRecord[]>(0);
      const nextClosedHosts = fulfilled<ClosedHostsResponse>(1);
      const nextMonitoring = fulfilled<MonitoringOverview>(2);
      const nextQueues = fulfilled<QueueStatusRecord[]>(3);
      const nextHistory = fulfilled<LogEntry[]>(4);
      const nextReportsInfo = fulfilled<ReportsInfoResponse>(5);
      const nextInfrastructureSummary = fulfilled<InfrastructureSummaryResponse>(6);

      if (nextHosts) setHosts(nextHosts);
      if (nextClosedHosts) setClosedHosts(nextClosedHosts.hosts);
      if (nextMonitoring) setMonitoring(nextMonitoring);
      if (nextQueues) setQueues(nextQueues);
      if (nextHistory) setHistory(nextHistory);
      if (nextReportsInfo) setReportsInfo(nextReportsInfo);
      if (nextInfrastructureSummary) setInfrastructureSummary(nextInfrastructureSummary);
      if (results.some((result) => result.status === 'fulfilled')) {
        setLastUpdated(new Date().toISOString());
      }
      setHasLoadedOnce(true);
    } catch (refreshError) {
      setError(getErrorMessage(refreshError));
    } finally {
      refreshInFlightRef.current = false;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [hasLoadedOnce, grafanaEnabled]);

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
    return buildHostRows(hosts, closedHosts, history, monitoring?.sessions || []);
  }, [closedHosts, history, hosts, monitoring?.sessions]);

  return {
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
