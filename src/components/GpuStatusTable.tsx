import React, { useState, useMemo, memo } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, AlertTriangle } from 'lucide-react';

// --- Types (Copied from Jobs.tsx for self-containment, consider moving to a types file) ---
interface GpuInfo {
  gpu_id: number;
  utilization_percent: number;
  memory_used_mb: number;
  memory_free_mb: number;
  total_memory_mb: number;
}

interface HostGpuData {
  host: string;
  gpus?: GpuInfo[];
  error?: string;
}

// Flattened data structure for the table
interface FlatGpuData {
  host: string;
  gpu_id?: number;
  utilization_percent?: number;
  memory_used_mb?: number;
  memory_free_mb?: number;
  total_memory_mb?: number;
  error?: string;
}

type GpuSortField = keyof Omit<FlatGpuData, 'error' | 'gpus'>; // Sortable fields
type SortDirection = 'asc' | 'desc';

// --- GpuStatusTable Component ---
interface GpuStatusTableProps {
  data: HostGpuData[];
}

export const GpuStatusTable: React.FC<GpuStatusTableProps> = memo(({ data }) => {
  const [sortField, setSortField] = useState<GpuSortField>('host');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // Flatten the data for easier table rendering and sorting
  const flatData = useMemo((): FlatGpuData[] => { // Re-added explicit return type
    return data.flatMap((hostData): FlatGpuData[] => { // Added explicit return type for flatMap callback
      if (hostData.error) {
        // Ensure the error object conforms to FlatGpuData
        return [{ host: hostData.host, error: hostData.error }];
      }
      if (!hostData.gpus || hostData.gpus.length === 0) {
        // Ensure this object also conforms to FlatGpuData
        return [{ host: hostData.host, error: 'No GPU data available' }];
      }
      // Ensure the mapped object conforms to FlatGpuData
      return hostData.gpus.map((gpu): FlatGpuData => ({
        host: hostData.host,
        ...gpu,
      }));
    });
  }, [data]);

  const handleSort = (field: GpuSortField) => {
    if (field === sortField) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default sort direction based on field type
      setSortDirection(['host'].includes(field) ? 'asc' : 'desc');
    }
  };

  const sortedData = useMemo(() => {
     // Explicitly type a and b in the sort callback
    return [...flatData].sort((a: FlatGpuData, b: FlatGpuData) => {
      // Keep errors grouped by host, but sort hosts alphabetically
      if (a.error && !b.error) return 1; // Errors sink
      if (!a.error && b.error) return -1; // Errors sink
      if (a.error && b.error) { // Sort hosts with errors alphabetically
         // Type assertion might be needed if TS still complains, but ideally not
         return a.host.localeCompare(b.host);
      }

      // Now a and b are known to not have errors, or both have errors (handled above)
      // We can safely access sortField, but ensure it exists on FlatGpuData
      const aValue = a[sortField];
      const bValue = b[sortField];


      // Handle undefined values (e.g., if a field is missing unexpectedly)
      if (aValue === undefined && bValue === undefined) return 0;
      if (aValue === undefined) return sortDirection === 'asc' ? 1 : -1; // Undefined last in asc, first in desc
      if (bValue === undefined) return sortDirection === 'asc' ? -1 : 1; // Undefined last in asc, first in desc

      let comparison = 0;
      if (typeof aValue === 'string' && typeof bValue === 'string') {
        comparison = aValue.localeCompare(bValue);
      } else if (typeof aValue === 'number' && typeof bValue === 'number') {
        comparison = aValue - bValue;
      } else {
        // Fallback for mixed types or other types (shouldn't happen with current data)
        comparison = String(aValue).localeCompare(String(bValue));
      }

      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [flatData, sortField, sortDirection]);

  const SortIcon = ({ field }: { field: GpuSortField }) => {
    if (field !== sortField) return <ArrowUpDown className="w-4 h-4 text-enterprise-400 light:text-enterprise-500/70 opacity-50 inline-block ml-1" />;
    return sortDirection === 'asc' ?
      <ArrowUp className="w-4 h-4 text-enterprise-500 inline-block ml-1" /> :
      <ArrowDown className="w-4 h-4 text-enterprise-500 inline-block ml-1" />;
  };

  const HeaderCell: React.FC<{ field: GpuSortField; label: string; className?: string }> =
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

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-enterprise-700/50 light:bg-slate-100">
            <HeaderCell field="host" label="Host" />
            <HeaderCell field="gpu_id" label="GPU ID" className="text-center" />
            <HeaderCell field="utilization_percent" label="Util %" className="text-right" />
            <HeaderCell field="memory_used_mb" label="Mem Used (MB)" className="text-right" />
            <HeaderCell field="memory_free_mb" label="Mem Free (MB)" className="text-right" />
            <HeaderCell field="total_memory_mb" label="Mem Total (MB)" className="text-right" />
          </tr>
        </thead>
        <tbody>
           {/* Explicitly type item in the map callback */}
          {sortedData.map((item: FlatGpuData, index) => (
            <tr
              key={`${item.host}-${item.gpu_id ?? `error-${index}`}`}
              className={`border-t border-enterprise-700 light:border-slate-300 hover:bg-enterprise-600/30 light:hover:bg-slate-200 transition-colors duration-150 ${item.error ? 'bg-red-900/20 hover:bg-red-900/30' : ''}`}
            >
              <td className="p-3 text-slate-300 light:text-slate-900 whitespace-nowrap">{item.host}</td>
              {item.error ? (
                <td colSpan={5} className="p-3 text-red-400 italic">
                  <div className="flex items-center">
                    <AlertTriangle className="w-4 h-4 mr-2 text-red-500" />
                    {item.error}
                  </div>
                </td>
              ) : (
                <>
                  <td className="p-3 text-slate-300 light:text-slate-900 text-center">{item.gpu_id ?? '-'}</td>
                  <td className="p-3 text-slate-300 light:text-slate-900 text-right">{item.utilization_percent ?? '-'}%</td>
                  <td className="p-3 text-slate-300 light:text-slate-900 text-right">{item.memory_used_mb ?? '-'}</td>
                  <td className="p-3 text-slate-300 light:text-slate-900 text-right">{item.memory_free_mb ?? '-'}</td>
                  <td className="p-3 text-slate-300 light:text-slate-900 text-right">{item.total_memory_mb ?? '-'}</td>
                </>
              )}
            </tr>
          ))}
          {sortedData.length === 0 && (
             <tr>
               <td colSpan={6} className="p-4 text-center text-enterprise-400 light:text-slate-900 italic">
                 No GPU data to display.
               </td>
             </tr>
           )}
        </tbody>
      </table>
    </div>
  );
});