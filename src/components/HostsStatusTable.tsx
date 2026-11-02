import React, { useState, useMemo, memo } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, AlertCircle } from 'lucide-react';

// --- Types for Host Status Data ---
interface HostStatusData {
  hostname: string;
  status: string;
  jobLU: string;
  maxJobs: number;
  runningJobs: number;
  utilization: number;
  additionalInfo: string;
}

type HostSortField = 'hostname' | 'status' | 'maxJobs' | 'runningJobs' | 'utilization';
type SortDirection = 'asc' | 'desc';

// --- HostsStatusTable Component ---
interface HostsStatusTableProps {
  data: HostStatusData[];
}

export const HostsStatusTable: React.FC<HostsStatusTableProps> = memo(({ data }) => {
  const [sortField, setSortField] = useState<HostSortField>('runningJobs');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const handleSort = (field: HostSortField) => {
    if (field === sortField) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default sort direction based on field type
      setSortDirection(['hostname', 'status'].includes(field) ? 'asc' : 'desc');
    }
  };

  const sortedData = useMemo(() => {
    return [...data].sort((a: HostStatusData, b: HostStatusData) => {
      const aValue = a[sortField];
      const bValue = b[sortField];

      // Handle undefined values
      if (aValue === undefined && bValue === undefined) return 0;
      if (aValue === undefined) return sortDirection === 'asc' ? 1 : -1;
      if (bValue === undefined) return sortDirection === 'asc' ? -1 : 1;

      let comparison = 0;
      if (typeof aValue === 'string' && typeof bValue === 'string') {
        comparison = aValue.localeCompare(bValue);
      } else if (typeof aValue === 'number' && typeof bValue === 'number') {
        comparison = aValue - bValue;
      } else {
        // Fallback for mixed types
        comparison = String(aValue).localeCompare(String(bValue));
      }

      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [data, sortField, sortDirection]);

  const SortIcon = ({ field }: { field: HostSortField }) => {
    if (field !== sortField) return <ArrowUpDown className="w-4 h-4 text-enterprise-400 light:text-enterprise-500/70 opacity-50 inline-block ml-1" />;
    return sortDirection === 'asc' ?
      <ArrowUp className="w-4 h-4 text-enterprise-500 inline-block ml-1" /> :
      <ArrowDown className="w-4 h-4 text-enterprise-500 inline-block ml-1" />;
  };

  const HeaderCell: React.FC<{ field: HostSortField; label: string; className?: string }> =
    ({ field, label, className = "" }) => (
    <th
      onClick={() => handleSort(field)}
      className={`text-left p-3 text-enterprise-400 light:text-slate-900 font-medium cursor-pointer hover:bg-enterprise-700/70 light:hover:bg-slate-200 transition-colors duration-150 ${className}`}
    >
      <div className="flex items-center">
        <span>{label}</span>
        <SortIcon field={field} />
      </div>
    </th>
  );

  const getStatusColor = (status: string) => {
    switch (status.toLowerCase()) {
      case 'ok':
        return 'text-green-400';
      case 'closed_admin':
      case 'closed_adm':
        return 'text-orange-400';
      case 'closed_full':
        return 'text-yellow-400';
      case 'closed_busy':
        return 'text-purple-400';
      case 'unavail':
        return 'text-red-400';
      case 'unreach':
        return 'text-red-500';
      default:
        return 'text-slate-300 light:text-slate-900';
    }
  };

  const getUtilizationColor = (utilization: number) => {
    if (utilization >= 90) return 'text-red-400';
    if (utilization >= 70) return 'text-orange-400';
    if (utilization >= 50) return 'text-yellow-400';
    return 'text-green-400';
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-enterprise-700/50 light:bg-slate-100">
            <HeaderCell field="hostname" label="Hostname" />
            <HeaderCell field="status" label="Status" />
            <HeaderCell field="maxJobs" label="Max Jobs" className="text-right" />
            <HeaderCell field="runningJobs" label="Running Jobs" className="text-right" />
            <HeaderCell field="utilization" label="Utilization %" className="text-right" />
          </tr>
        </thead>
        <tbody>
          {sortedData.map((host: HostStatusData, index) => (
            <tr
              key={`${host.hostname}-${index}`}
              className="border-t border-enterprise-700 light:border-slate-300 hover:bg-enterprise-600/30 light:hover:bg-slate-200 transition-colors duration-150"
            >
              <td className="p-3 text-slate-300 light:text-slate-900 whitespace-nowrap font-mono">
                {host.hostname}
              </td>
              <td className={`p-3 whitespace-nowrap font-medium ${getStatusColor(host.status)}`}>
                <div className="flex items-center">
                  {host.status === 'unavail' && <AlertCircle className="w-4 h-4 mr-1" />}
                  {host.status}
                </div>
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right">
                {host.maxJobs}
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right font-medium">
                {host.runningJobs}
              </td>
              <td className={`p-3 text-right font-medium ${getUtilizationColor(host.utilization)}`}>
                {host.utilization}%
              </td>
            </tr>
          ))}
          {sortedData.length === 0 && (
            <tr>
              <td colSpan={5} className="p-4 text-center text-enterprise-400 light:text-slate-900 italic">
                No host data to display.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
});