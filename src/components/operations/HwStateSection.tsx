import { useMemo, useState } from 'react';
import { Cpu, HeartPulse, RefreshCw, Search, ServerCog, ShieldAlert } from 'lucide-react';

import {
  EmptyState,
  LoadingState,
  MetricCard,
  Panel,
  TableSortButton
} from './OperationsConsole';
import { formatRelativeTime } from '../../lib/operations';
import { useHwStateData } from '../../hooks/useHwStateData';
import type { HwHealth, HwStateHost } from '../../hooks/useHwStateData';
import type { StatusTone } from '../../types/operations';

type SortDirection = 'asc' | 'desc';

// Kept local rather than exported from OperationsConsole: exporting non-component
// values from a component module trips the react-refresh lint rule.
const compareText = (left: string, right: string) =>
  left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
const compareNumber = (left: number, right: number) => left - right;
const getNextSortDirection = <T,>(
  field: T,
  currentField: T,
  currentDirection: SortDirection,
  defaultDirection: SortDirection
) => (field === currentField ? (currentDirection === 'asc' ? 'desc' : 'asc') : defaultDirection);

type HwSortField =
  | 'hostname'
  | 'vendor'
  | 'health'
  | 'powerState'
  | 'access'
  | 'model'
  | 'serial'
  | 'rack'
  | 'lsfStatus'
  | 'lastSeen';

const HEALTH_META: Record<HwHealth, { label: string; tone: StatusTone; rank: number }> = {
  critical: { label: 'Critical', tone: 'danger', rank: 0 },
  warning: { label: 'Warning', tone: 'warning', rank: 1 },
  offline: { label: 'Offline', tone: 'danger', rank: 2 },
  unknown: { label: 'Unknown', tone: 'neutral', rank: 3 },
  unmanaged: { label: 'Unmanaged', tone: 'info', rank: 4 },
  ok: { label: 'Healthy', tone: 'healthy', rank: 5 }
};

const POWER_META: Record<string, { label: string; tone: StatusTone }> = {
  on: { label: 'On', tone: 'healthy' },
  off: { label: 'Off', tone: 'danger' },
  transitioning: { label: 'Changing', tone: 'warning' },
  unknown: { label: 'Unknown', tone: 'neutral' }
};

const ACCESS_META: Record<string, { label: string; tone: StatusTone }> = {
  online: { label: 'Online', tone: 'healthy' },
  offline: { label: 'Offline', tone: 'danger' },
  unmanaged: { label: 'Unmanaged', tone: 'info' },
  unknown: { label: 'Unknown', tone: 'neutral' }
};

const HEALTH_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'critical', label: 'Critical' },
  { id: 'warning', label: 'Warning' },
  { id: 'unmanaged', label: 'Unmanaged' }
] as const;

type HealthFilter = (typeof HEALTH_FILTERS)[number]['id'];

const badgeClass = (tone: StatusTone) => `ops-badge ops-badge-${tone}`;

const sortHosts = (hosts: HwStateHost[], field: HwSortField, direction: SortDirection) => {
  const factor = direction === 'asc' ? 1 : -1;

  return [...hosts].sort((left, right) => {
    let result = 0;

    switch (field) {
      case 'health':
        result = compareNumber((HEALTH_META[left.health] ?? HEALTH_META.unknown).rank, (HEALTH_META[right.health] ?? HEALTH_META.unknown).rank);
        break;
      case 'lsfStatus':
        result = compareText(left.lsfStatus || '', right.lsfStatus || '');
        break;
      case 'lastSeen':
        result = compareText(left.lastSeen || '', right.lastSeen || '');
        break;
      case 'rack':
        result = compareText(
          `${left.rack || ''} ${left.rackPlace || ''}`.trim(),
          `${right.rack || ''} ${right.rackPlace || ''}`.trim()
        );
        break;
      default:
        result = compareText(String(left[field] || ''), String(right[field] || ''));
        break;
    }

    if (result === 0) {
      result = compareText(left.hostname, right.hostname);
    }

    return result * factor;
  });
};

const matchesFilter = (host: HwStateHost, filter: HealthFilter) => {
  switch (filter) {
    case 'attention':
      return host.health === 'critical' || host.health === 'warning' || host.health === 'offline';
    case 'critical':
      return host.health === 'critical';
    case 'warning':
      return host.health === 'warning';
    case 'unmanaged':
      return host.health === 'unmanaged';
    default:
      return true;
  }
};

const HwStateSection = ({
  active,
  onSelectHost
}: {
  active: boolean;
  onSelectHost?: (hostname: string) => void;
}) => {
  const { data, hosts, summary, isLoading, isRefreshing, error, collectNow } = useHwStateData(active);

  const [sortField, setSortField] = useState<HwSortField>('health');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [healthFilter, setHealthFilter] = useState<HealthFilter>('all');
  const [search, setSearch] = useState('');

  const handleSortChange = (field: HwSortField) => {
    setSortDirection((current: SortDirection) => getNextSortDirection(field, sortField, current, 'asc'));
    setSortField(field);
  };

  const visibleHosts = useMemo(() => {
    const term = search.trim().toLowerCase();

    const filtered = hosts.filter((host) => {
      if (!matchesFilter(host, healthFilter)) {
        return false;
      }

      if (!term) {
        return true;
      }

      return [host.hostname, host.vendor, host.model, host.serial, host.rack, host.room]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });

    return sortHosts(filtered, sortField, sortDirection);
  }, [hosts, healthFilter, search, sortField, sortDirection]);

  const vendorEntries = Object.entries(data?.vendors ?? {});
  const failedVendors = vendorEntries.filter(([, status]) => !status.ok);

  const panelActions = (
    <button
      type="button"
      className="ops-button-secondary"
      onClick={collectNow}
      disabled={isRefreshing || !data?.enabled}
    >
      <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
      <span>{isRefreshing ? 'Polling vendors…' : 'Refresh'}</span>
    </button>
  );

  if (data && !data.enabled) {
    return (
      <div className="space-y-5">
        <Panel
          title="Hardware State"
          description="Vendor hardware health from HPE OneView, Dell OpenManage and Lenovo XClarity."
        >
          <EmptyState
            title="Hardware state collection is disabled"
            description="Set HW_STATE_ENABLED=true on the server to enable vendor hardware polling."
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-4">
        <MetricCard
          title="Managed Hosts"
          value={summary.total}
          caption={
            data?.generatedAt
              ? `Snapshot captured ${formatRelativeTime(data.generatedAt)}`
              : 'Cluster hosts covered by vendor managers.'
          }
          icon={ServerCog}
        />
        <MetricCard
          title="Healthy"
          value={summary.ok}
          caption="Reporting a normal hardware health rollup."
          icon={HeartPulse}
          tone={summary.ok > 0 ? 'healthy' : 'neutral'}
        />
        <MetricCard
          title="Needs Attention"
          value={summary.attention}
          caption={`${summary.critical} critical · ${summary.warning} warning · ${summary.offline} offline`}
          icon={ShieldAlert}
          tone={summary.critical > 0 ? 'danger' : summary.attention > 0 ? 'warning' : 'healthy'}
          onClick={summary.attention > 0 ? () => setHealthFilter('attention') : undefined}
        />
        <MetricCard
          title="Not Vendor-Managed"
          value={summary.unmanaged}
          caption="Cluster hosts absent from every hardware manager."
          icon={Cpu}
          tone={summary.unmanaged > 0 ? 'warning' : 'neutral'}
          onClick={summary.unmanaged > 0 ? () => setHealthFilter('unmanaged') : undefined}
        />
      </div>

      {error ? <div className="ops-banner ops-banner-error">{error}</div> : null}

      {failedVendors.length > 0 ? (
        <div className="ops-banner ops-banner-error">
          {`Partial data — ${failedVendors
            .map(([vendor, status]) => `${vendor}: ${status.error || 'unavailable'}`)
            .join('; ')}`}
        </div>
      ) : null}

      <Panel
        title="Hardware State"
        description="Health, power and access reported by HPE OneView, Dell OpenManage Enterprise and Lenovo XClarity. Select a host to manage it in the Hosts workspace."
        actions={panelActions}
      >
        <div className="flex flex-wrap items-center gap-3 pb-4">
          <div className="ops-segmented">
            {HEALTH_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`ops-segmented-item ${healthFilter === option.id ? 'is-active' : ''}`}
                onClick={() => setHealthFilter(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="ops-search">
            <Search className="h-4 w-4" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search host, model, serial or rack"
            />
          </label>
        </div>

        {isLoading ? <LoadingState label="Loading hardware state…" /> : null}

        {!isLoading && visibleHosts.length === 0 ? (
          <EmptyState
            title="No matching hosts"
            description={
              hosts.length === 0
                ? 'No hardware state snapshot is available yet. Try Refresh to poll the vendor managers.'
                : 'No hosts match the current filter and search.'
            }
          />
        ) : null}

        {!isLoading && visibleHosts.length > 0 ? (
          <div className="ops-table-shell">
            <table className="ops-table ops-table-dense">
              <thead>
                <tr>
                  <th>
                    <TableSortButton
                      label="Host"
                      isActive={sortField === 'hostname'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('hostname')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Vendor"
                      isActive={sortField === 'vendor'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('vendor')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Health"
                      isActive={sortField === 'health'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('health')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Power"
                      isActive={sortField === 'powerState'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('powerState')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Access"
                      isActive={sortField === 'access'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('access')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Model"
                      isActive={sortField === 'model'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('model')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Serial"
                      isActive={sortField === 'serial'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('serial')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Rack"
                      isActive={sortField === 'rack'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('rack')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="LSF Status"
                      isActive={sortField === 'lsfStatus'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('lsfStatus')}
                    />
                  </th>
                  <th>
                    <TableSortButton
                      label="Last Seen"
                      isActive={sortField === 'lastSeen'}
                      direction={sortDirection}
                      onClick={() => handleSortChange('lastSeen')}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleHosts.map((host) => {
                  const health = (HEALTH_META[host.health] ?? HEALTH_META.unknown);
                  const power = POWER_META[host.powerState] || POWER_META.unknown;
                  const access = ACCESS_META[host.access] || ACCESS_META.unknown;

                  return (
                    <tr key={host.hostname}>
                      <td>
                        {onSelectHost ? (
                          <button
                            type="button"
                            className="ops-link-button font-mono"
                            onClick={() => onSelectHost(host.hostname)}
                            title={`Open ${host.hostname} in Hosts`}
                          >
                            {host.hostname}
                          </button>
                        ) : (
                          <span className="font-medium">{host.hostname}</span>
                        )}
                      </td>
                      <td>{host.vendor || '—'}</td>
                      <td>
                        <span className={badgeClass(health.tone)} title={host.healthDetail || undefined}>
                          {health.label}
                        </span>
                      </td>
                      <td>
                        <span className={badgeClass(power.tone)}>{power.label}</span>
                      </td>
                      <td>
                        {host.bmcUrl ? (
                          <a
                            className="ops-link-button"
                            href={host.bmcUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={host.bmcAddress || undefined}
                          >
                            {access.label}
                          </a>
                        ) : (
                          <span className={badgeClass(access.tone)}>{access.label}</span>
                        )}
                      </td>
                      <td>{host.model || '—'}</td>
                      <td>{host.serial || '—'}</td>
                      <td>
                        {host.rack ? `${host.rack}${host.rackPlace ? ` / ${host.rackPlace}` : ''}` : '—'}
                      </td>
                      <td>{host.lsfStatus || '—'}</td>
                      <td>{host.lastSeen ? formatRelativeTime(host.lastSeen) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>
    </div>
  );
};

export default HwStateSection;
