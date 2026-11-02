import { useCallback, useEffect, useRef, useState } from 'react';

export type HwHealth = 'ok' | 'warning' | 'critical' | 'offline' | 'unknown' | 'unmanaged';
export type HwPowerState = 'on' | 'off' | 'transitioning' | 'unknown';
export type HwAccessState = 'online' | 'offline' | 'unmanaged' | 'unknown';

export interface HwStateHost {
  hostname: string;
  vendor: string | null;
  health: HwHealth;
  healthDetail: string | null;
  powerState: HwPowerState;
  access: HwAccessState;
  model: string | null;
  serial: string | null;
  manufacturer: string | null;
  rack: string | null;
  rackPlace: string | null;
  room: string | null;
  bmcAddress: string | null;
  bmcUrl: string | null;
  lastSeen: string | null;
  lsfStatus: string | null;
  lsfRunningJobs: number | null;
  lsfMaxJobs: number | null;
}

export interface HwStateSummary {
  total: number;
  ok: number;
  warning: number;
  critical: number;
  offline: number;
  unknown: number;
  unmanaged: number;
  attention: number;
}

export interface HwStateVendorStatus {
  ok: boolean;
  error: string | null;
  count: number;
}

export interface HwStatePayload {
  enabled: boolean;
  available: boolean;
  generatedAt: string | null;
  hostSource: string | null;
  vendors: Record<string, HwStateVendorStatus>;
  summary: HwStateSummary;
  hosts: HwStateHost[];
  error: string | null;
}

const EMPTY_SUMMARY: HwStateSummary = {
  total: 0, ok: 0, warning: 0, critical: 0, offline: 0, unknown: 0, unmanaged: 0, attention: 0
};

// The collector snapshot refreshes every 15 minutes server-side; polling more
// often than that only re-reads the same file.
const AUTO_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

const fetchJson = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, { credentials: 'include', ...init });
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(payload?.error || `HTTP ${response.status}`);
  }

  return payload as T;
};

export interface UseHwStateDataResult {
  data: HwStatePayload | null;
  hosts: HwStateHost[];
  summary: HwStateSummary;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  lastUpdated: string | null;
  refresh: () => Promise<void>;
  collectNow: () => Promise<void>;
}

/**
 * Loads hardware state lazily. Deliberately separate from
 * useOperationsConsoleData so the HW State tab does not add latency to the
 * console's shared startup fetch.
 */
export const useHwStateData = (active: boolean): UseHwStateDataResult => {
  const [data, setData] = useState<HwStatePayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const hasLoadedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }

    try {
      const payload = await fetchJson<HwStatePayload>('/api/hw-state');
      if (!mountedRef.current) {
        return;
      }
      setData(payload);
      setError(payload.available ? null : payload.error);
      setLastUpdated(new Date().toISOString());
      hasLoadedRef.current = true;
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load hardware state.');
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  /** Force the backend to re-poll the vendor appliances, then reload. */
  const collectNow = useCallback(async () => {
    setIsRefreshing(true);
    setError(null);

    try {
      const payload = await fetchJson<HwStatePayload>('/api/hw-state/refresh', { method: 'POST' });
      if (!mountedRef.current) {
        return;
      }
      setData(payload);
      setError(payload.available ? null : payload.error);
      setLastUpdated(new Date().toISOString());
      hasLoadedRef.current = true;
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Hardware state refresh failed.');
      }
    } finally {
      if (mountedRef.current) {
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!active) {
      return;
    }

    load();

    const interval = setInterval(load, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [active, load]);

  return {
    data,
    hosts: data?.hosts ?? [],
    summary: data?.summary ?? EMPTY_SUMMARY,
    isLoading,
    isRefreshing,
    error,
    lastUpdated,
    refresh: load,
    collectNow
  };
};

export default useHwStateData;
