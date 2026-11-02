import React, { useState, useMemo, memo } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, AlertCircle } from 'lucide-react';

// --- Types for Queue Status Data ---
interface QueueStatusData {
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

type QueueSortField = 'queue_name' | 'status' | 'priority' | 'max' | 'run' | 'pend' | 'susp' | 'njobs' | 'utilization';
type SortDirection = 'asc' | 'desc';

// --- QueuesStatusTable Component ---
interface QueuesStatusTableProps {
  data: QueueStatusData[];
}

export const QueuesStatusTable: React.FC<QueuesStatusTableProps> = memo(({ data }) => {
  const [sortField, setSortField] = useState<QueueSortField>('run');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const handleSort = (field: QueueSortField) => {
    if (field === sortField) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default sort direction based on field type
      setSortDirection(['queue_name', 'status'].includes(field) ? 'asc' : 'desc');
    }
  };

  const sortedData = useMemo(() => {
    return [...data].sort((a: QueueStatusData, b: QueueStatusData) => {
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

  const SortIcon = ({ field }: { field: QueueSortField }) => {
    if (field !== sortField) return <ArrowUpDown className="w-4 h-4 text-enterprise-400 light:text-enterprise-500/70 opacity-50 inline-block ml-1" />;
    return sortDirection === 'asc' ?
      <ArrowUp className="w-4 h-4 text-enterprise-500 inline-block ml-1" /> :
      <ArrowDown className="w-4 h-4 text-enterprise-500 inline-block ml-1" />;
  };

  const HeaderCell: React.FC<{ field: QueueSortField; label: string; className?: string }> =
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
    const statusLower = status.toLowerCase();
    if (statusLower.includes('open') || statusLower === 'ok') {
      return 'text-green-400';
    }
    if (statusLower.includes('closed') || statusLower.includes('inact')) {
      return 'text-orange-400';
    }
    return 'text-slate-300 light:text-slate-900';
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
            <HeaderCell field="queue_name" label="Queue Name" />
            <HeaderCell field="status" label="Status" />
            <HeaderCell field="priority" label="Priority" className="text-right" />
            <HeaderCell field="max" label="Max Slots" className="text-right" />
            <HeaderCell field="run" label="Running" className="text-right" />
            <HeaderCell field="pend" label="Pending" className="text-right" />
            <HeaderCell field="susp" label="Suspended" className="text-right" />
            <HeaderCell field="utilization" label="Utilization %" className="text-right" />
          </tr>
        </thead>
        <tbody>
          {sortedData.map((queue: QueueStatusData, index) => (
            <tr
              key={`${queue.queue_name}-${index}`}
              className="border-t border-enterprise-700 light:border-slate-300 hover:bg-enterprise-600/30 light:hover:bg-slate-200 transition-colors duration-150"
            >
              <td className="p-3 text-slate-300 light:text-slate-900 whitespace-nowrap font-mono">
                {queue.queue_name}
              </td>
              <td className={`p-3 whitespace-nowrap font-medium ${getStatusColor(queue.status)}`}>
                <div className="flex items-center">
                  {(queue.status.toLowerCase().includes('closed') || queue.status.toLowerCase().includes('inact')) && <AlertCircle className="w-4 h-4 mr-1" />}
                  {queue.status}
                </div>
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right">
                {queue.priority}
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right">
                {queue.max === 0 ? '-' : queue.max}
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right font-medium">
                {queue.run}
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right">
                {queue.pend}
              </td>
              <td className="p-3 text-slate-300 light:text-slate-900 text-right">
                {queue.susp}
              </td>
              <td className={`p-3 text-right font-medium ${getUtilizationColor(queue.utilization)}`}>
                {queue.max === 0 ? '-' : `${queue.utilization}%`}
              </td>
            </tr>
          ))}
          {sortedData.length === 0 && (
            <tr>
              <td colSpan={8} className="p-4 text-center text-enterprise-400 light:text-slate-900 italic">
                No queue data to display.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
});

