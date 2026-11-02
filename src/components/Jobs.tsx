import React, { useState, useCallback, useEffect, memo, useMemo } from 'react';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { ArrowUpDown, ArrowUp, ArrowDown, Loader2, BarChart3, Briefcase } from 'lucide-react';
import { GpuStatusTable } from './GpuStatusTable'; // Import the new table component
import { HostsStatusTable } from './HostsStatusTable'; // Import the hosts status table component
import { QueuesStatusTable } from './QueuesStatusTable'; // Import the queues status table component
import { GpuTableSkeleton, JobsTableSkeleton } from './skeletons';
import Reports from './Reports';
// Removed unused imports

// --- Types for Job Data ---
interface JobStats {
  total: number;
  running: number;
  pending: number;
}

interface UserJobData {
  username: string;
  stats: JobStats;
}

type JobSortField = 'username' | 'total' | 'running' | 'pending';
type SortDirection = 'asc' | 'desc';

// --- Types for GPU Data ---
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
  error?: string; // This will no longer be populated if we filter out errors on backend
}

// --- Types for Hosts Status Data ---
interface HostStatusData {
  hostname: string;
  status: string;
  jobLU: string;
  maxJobs: number;
  runningJobs: number;
  utilization: number;
  additionalInfo: string;
}

// --- Types for Queues Status Data ---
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

const getErrorMessage = (error: unknown) => {
  return error instanceof Error ? error.message : String(error);
};

// --- Job Table Component (Existing) ---
const parseJobsOutput = (output: string): UserJobData[] => {
  const lines = output.split('\n');
  const users: UserJobData[] = [];
  
  let startParsing = false;
  for (const line of lines) {
    if (line.includes('USERNAME')) {
      startParsing = true;
      continue;
    }
    if (line.includes('=')) continue;
    if (!startParsing || !line.trim()) continue;
    
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 4) {
      users.push({
        username: parts[0],
        stats: {
          total: parseInt(parts[1]) || 0,
          running: parseInt(parts[2]) || 0,
          pending: parseInt(parts[3]) || 0
        }
      });
    }
  }
  
  return users;
};

export const JobsTable: React.FC<{ output: string }> = ({ output }) => {
  const [sortField, setSortField] = useState<JobSortField>('total');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  
  // Memoize expensive string parsing - only reparse when output changes
  const users = useMemo(() => parseJobsOutput(output), [output]);
  
  const handleSort = (field: JobSortField) => {
    if (field === sortField) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };
  
  // Memoize expensive sorting - only resort when users, sortField, or sortDirection changes
  const sortedUsers = useMemo(() => {
    return [...users].sort((a, b) => {
      const getValue = (user: UserJobData, field: JobSortField) => {
        if (field === 'username') return user.username;
        return user.stats[field];
      };
      
      const aValue = getValue(a, sortField);
      const bValue = getValue(b, sortField);
      
      if (sortDirection === 'asc') {
        return aValue > bValue ? 1 : -1;
      } else {
        return aValue < bValue ? 1 : -1;
      }
    });
  }, [users, sortField, sortDirection]);

  const SortIcon = ({ field }: { field: JobSortField }) => {
    if (field !== sortField) return <ArrowUpDown className="w-4 h-4 text-enterprise-400 light:text-enterprise-500/70 opacity-50" />;
    return sortDirection === 'asc' ?
      <ArrowUp className="w-4 h-4 text-enterprise-500" /> :
      <ArrowDown className="w-4 h-4 text-enterprise-500" />;
  };

  const HeaderCell: React.FC<{
    field: JobSortField;
    label: string;
  }> = ({ field, label }) => (
    <th
      onClick={() => handleSort(field)}
      className="text-left p-3 text-enterprise-400 light:text-slate-900 font-medium cursor-pointer hover:bg-enterprise-700/70 light:hover:bg-slate-200 transition-colors duration-150"
    >
      <div className="flex items-center space-x-2">
        <span>{label}</span>
        <SortIcon field={field} />
      </div>
    </th>
  );
  
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="bg-enterprise-700/50 light:bg-slate-100">
            <HeaderCell field="username" label="Username" />
            <HeaderCell field="total" label="Total Jobs" />
            <HeaderCell field="running" label="Running Jobs" />
            <HeaderCell field="pending" label="Pending Jobs" />
          </tr>
        </thead>
        <tbody>
          {sortedUsers.map((user, index) => (
            <tr key={index} className="border-t border-enterprise-700 light:border-slate-300 hover:bg-enterprise-600/30 light:hover:bg-slate-200 transition-colors duration-150">
              <td className="p-3 text-slate-300 light:text-slate-900">{user.username}</td>
              <td className="p-3 text-slate-300 light:text-slate-900">{user.stats.total}</td>
              <td className="p-3 text-slate-300 light:text-slate-900">{user.stats.running}</td>
              <td className="p-3 text-slate-300 light:text-slate-900">{user.stats.pending}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// --- Main Jobs Component ---
interface JobsProps {
  onExecute: (command: string) => void;
  // We might need the job output state passed down if we want to display both tables
  jobOutput: string;
}

const Jobs: React.FC<JobsProps> = memo(({ onExecute, jobOutput }) => {
  // State for main tabs within Jobs
  const [activeMainTab, setActiveMainTab] = useState<'current' | 'reports'>('current');
  
  // State for Job Status
  const [autoRefreshJobs, setAutoRefreshJobs] = useState(false);
  const [isExecutingJobs, setIsExecutingJobs] = useState(false);
  const [lastJobRefreshTime, setLastJobRefreshTime] = useState<string>('');
  const [hasInitialJobCheck, setHasInitialJobCheck] = useState(false);

  // State for GPU Status (Simplified)
  const [gpuData, setGpuData] = useState<HostGpuData[]>([]); // Simple array for all data
  const [isGpuLoading, setIsGpuLoading] = useState(false);    // Single loading state
  const [gpuFetchError, setGpuFetchError] = useState<string | null>(null); // Single error state

  // State for Hosts Status
  const [hostsData, setHostsData] = useState<HostStatusData[]>([]); // Array for hosts data
  const [isHostsLoading, setIsHostsLoading] = useState(false);     // Loading state
  const [hostsFetchError, setHostsFetchError] = useState<string | null>(null); // Error state

  // State for Queues Status
  const [queuesData, setQueuesData] = useState<QueueStatusData[]>([]); // Array for queues data
  const [isQueuesLoading, setIsQueuesLoading] = useState(false);     // Loading state
  const [queuesFetchError, setQueuesFetchError] = useState<string | null>(null); // Error state

  // State to control which section is visible
  const [activeSection, setActiveSection] = useState<'jobs' | 'gpu' | 'hosts' | 'queues' | 'none'>('none');

  // Placeholder for toast hook
  // const { showToast } = useToast();

  // Add cleanup effect (Keep existing logic, maybe adapt flags if needed)
  useEffect(() => {
    if (!window.autoRefreshFlags) {
      window.autoRefreshFlags = { checkHost: false, jobs: false, gpu: false, hosts: false, queues: false }; // Add queues flag
    }
    window.autoRefreshFlags.jobs = false;
    window.autoRefreshFlags.gpu = false; // Initialize gpu flag
    window.autoRefreshFlags.hosts = false; // Initialize hosts flag
    window.autoRefreshFlags.queues = false; // Initialize queues flag
    window.userInitiatedCommand = false;

    return () => {
      if (window.autoRefreshFlags) {
        window.autoRefreshFlags.jobs = false;
        window.autoRefreshFlags.gpu = false; // Cleanup gpu flag
        window.autoRefreshFlags.hosts = false; // Cleanup hosts flag
        window.autoRefreshFlags.queues = false; // Cleanup queues flag
      }
      window.userInitiatedCommand = false;
    };
  }, []);

  // Jobs fetching function (Existing)
  const fetchJobs = useCallback(async () => {
    if (isExecutingJobs) return;
    
    try {
      window.userInitiatedCommand = true;
      setActiveSection('jobs'); // Set active section to jobs FIRST
      setIsExecutingJobs(true);
      setLastJobRefreshTime(new Date().toLocaleTimeString());
      await onExecute('check_jobs -u all');
      setHasInitialJobCheck(true);
    } catch (error) {
      console.error('Error executing check_jobs command:', error);
      // showToast('Error fetching job status', 'error'); // Example toast
    } finally {
      setIsExecutingJobs(false);
      window.userInitiatedCommand = false;
    }
  }, [onExecute, isExecutingJobs]);

  // GPU Status fetching function (New)
  const gpuRequestRef = React.useRef(false);

  const fetchAllGpuData = useCallback(async () => {
    if (isGpuLoading || gpuRequestRef.current) return;
    gpuRequestRef.current = true;
    setActiveSection('gpu'); // Set active section to gpu FIRST
    setIsGpuLoading(true);
    setGpuFetchError(null);
    setGpuData([]); // Clear previous data for a fresh check

    try {
      const response = await fetch(`/api/check-gpu`); // No page/limit params
      if (!response.ok) {
        let errorMsg = `HTTP error! status: ${response.status}`;
        try {
          const errorData = await response.clone().json();
          errorMsg = errorData.error || JSON.stringify(errorData);
        } catch {
          try {
            const textError = await response.clone().text();
            errorMsg = textError || errorMsg;
          } catch (textErr) {
            console.error("Failed to read error response as text:", textErr);
          }
        }
        throw new Error(errorMsg);
      }
      const fetchedData: HostGpuData[] = await response.json(); // Expects direct array
      
      setGpuData(fetchedData);

    } catch (error: unknown) {
      console.error('Error fetching GPU status:', error);
      setGpuFetchError(getErrorMessage(error) || 'Failed to fetch GPU status.');
    } finally {
      setIsGpuLoading(false);
      gpuRequestRef.current = false;
    }
  }, [isGpuLoading]);

  // Hosts Status fetching function (New)
  const hostsRequestRef = React.useRef(false);

  const fetchHostsStatus = useCallback(async () => {
    if (isHostsLoading || hostsRequestRef.current) return;
    hostsRequestRef.current = true;
    setActiveSection('hosts'); // Set active section to hosts FIRST
    setIsHostsLoading(true);
    setHostsFetchError(null);
    setHostsData([]); // Clear previous data for a fresh check

    try {
      const response = await fetch(`/api/check-hosts`); // New endpoint
      if (!response.ok) {
        let errorMsg = `HTTP error! status: ${response.status}`;
        try {
          const errorData = await response.clone().json();
          errorMsg = errorData.error || JSON.stringify(errorData);
        } catch {
          try {
            const textError = await response.clone().text();
            errorMsg = textError || errorMsg;
          } catch (textErr) {
            console.error("Failed to read error response as text:", textErr);
          }
        }
        throw new Error(errorMsg);
      }
      const fetchedData: HostStatusData[] = await response.json(); // Expects direct array
      
      setHostsData(fetchedData);

    } catch (error: unknown) {
      console.error('Error fetching hosts status:', error);
      setHostsFetchError(getErrorMessage(error) || 'Failed to fetch hosts status.');
    } finally {
      setIsHostsLoading(false);
      hostsRequestRef.current = false;
    }
  }, [isHostsLoading]);

  // Queues Status fetching function (New)
  const queuesRequestRef = React.useRef(false);

  const fetchQueuesStatus = useCallback(async () => {
    if (isQueuesLoading || queuesRequestRef.current) return;
    queuesRequestRef.current = true;
    setActiveSection('queues'); // Set active section to queues FIRST
    setIsQueuesLoading(true);
    setQueuesFetchError(null);
    setQueuesData([]); // Clear previous data for a fresh check

    try {
      const response = await fetch(`/api/check-queues`); // New endpoint
      if (!response.ok) {
        let errorMsg = `HTTP error! status: ${response.status}`;
        try {
          const errorData = await response.clone().json();
          errorMsg = errorData.error || JSON.stringify(errorData);
        } catch {
          try {
            const textError = await response.clone().text();
            errorMsg = textError || errorMsg;
          } catch (textErr) {
            console.error("Failed to read error response as text:", textErr);
          }
        }
        throw new Error(errorMsg);
      }
      const fetchedData: QueueStatusData[] = await response.json(); // Expects direct array
      
      setQueuesData(fetchedData);

    } catch (error: unknown) {
      console.error('Error fetching queues status:', error);
      setQueuesFetchError(getErrorMessage(error) || 'Failed to fetch queues status.');
    } finally {
      setIsQueuesLoading(false);
      queuesRequestRef.current = false;
    }
  }, [isQueuesLoading]);

  // Set up auto-refresh for Jobs (Existing)
  useAutoRefresh({
    enabled: autoRefreshJobs,
    interval: 90000,
    onRefresh: fetchJobs,
    isExecuting: isExecutingJobs,
    hasInitialCheck: hasInitialJobCheck
  });

  // --- Render Logic ---
  return (
    <div className="space-y-8"> {/* Increased spacing */}
      {/* --- Main Tab Controls --- */}
      <div className="p-6 bg-enterprise-800 light:bg-enterprise-light-800 rounded-lg shadow-md">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-semibold text-slate-200 light:text-slate-800">Status & Monitoring</h2>
          
          {/* Tab Controls */}
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setActiveMainTab('current')}
              className={`px-4 py-2 rounded transition-colors duration-150 ${
                activeMainTab === 'current'
                  ? 'bg-enterprise-500 text-white'
                  : 'bg-enterprise-700 text-enterprise-400 hover:bg-enterprise-600'
              }`}
            >
              <Briefcase className="inline mr-2" size={16} />
              Current Jobs
            </button>
            <button
              onClick={() => setActiveMainTab('reports')}
              className={`px-4 py-2 rounded transition-colors duration-150 ${
                activeMainTab === 'reports'
                  ? 'bg-enterprise-500 text-white'
                  : 'bg-enterprise-700 text-enterprise-400 hover:bg-enterprise-600'
              }`}
            >
              <BarChart3 className="inline mr-2" size={16} />
              Usage Reports
            </button>
          </div>
        </div>

        {/* Conditional Content Based on Active Tab */}
        {activeMainTab === 'current' && (
          <>
            <h3 className="text-lg font-medium mb-4 text-slate-200 light:text-slate-800">Job Status</h3>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-4">
              <button
                onClick={fetchJobs}
                className="btn w-full sm:w-auto"
                disabled={isExecutingJobs}
              >
                {isExecutingJobs ? <Loader2 className="animate-spin mr-2" /> : null}
                Check Jobs Status
              </button>
              <button
                onClick={fetchAllGpuData}
                className="btn w-full sm:w-auto"
                disabled={isGpuLoading}
              >
                {isGpuLoading ? <Loader2 className="animate-spin mr-2" /> : null}
                Check GPU Status
              </button>
              <button
                onClick={fetchHostsStatus}
                className="btn w-full sm:w-auto"
                disabled={isHostsLoading}
              >
                {isHostsLoading ? <Loader2 className="animate-spin mr-2" /> : null}
                Check Hosts Status
              </button>
              <button
                onClick={fetchQueuesStatus}
                className="btn w-full sm:w-auto"
                disabled={isQueuesLoading}
              >
                {isQueuesLoading ? <Loader2 className="animate-spin mr-2" /> : null}
                Check Queues Status
              </button>
            </div>
            {/* Auto-refresh checkbox moved under the buttons */}
            <div className="flex items-center justify-center space-x-4 mb-4">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="autoRefreshJobs"
                  checked={autoRefreshJobs}
                  onChange={(e) => {
                    if (!hasInitialJobCheck) {
                      fetchJobs().then(() => setAutoRefreshJobs(e.target.checked));
                    } else {
                      setAutoRefreshJobs(e.target.checked);
                    }
                  }}
                  disabled={isExecutingJobs}
                  className="w-4 h-4 rounded border-enterprise-700 bg-enterprise-800 text-enterprise-500 focus:ring-enterprise-500 focus:ring-offset-0
                             light:border-slate-300 light:bg-white light:text-enterprise-500"
                />
                <label htmlFor="autoRefreshJobs" className="text-sm text-enterprise-400 light:text-slate-800">
                  Auto-refresh Jobs (90s)
                </label>
                {autoRefreshJobs && (
                  <span className="ml-2 text-xs text-emerald-500 flex items-center">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>
                    Active
                  </span>
                )}
              </div>
              {lastJobRefreshTime && (
                <div className="text-xs text-enterprise-400 light:text-slate-900">
                  Jobs Last refreshed: {lastJobRefreshTime}
                </div>
              )}
            </div>
            {/* Job Output Area - Conditionally Rendered */}
            {activeSection === 'jobs' && (
              <div className="mt-4 p-4 bg-enterprise-900 light:bg-enterprise-light-900 rounded min-h-[100px]">
                <h3 className="text-lg font-medium mb-2 text-slate-300 light:text-slate-900">Job Output:</h3>
                {isExecutingJobs && <JobsTableSkeleton />}
                {!isExecutingJobs && jobOutput && <JobsTable output={jobOutput} />}
                {!isExecutingJobs && !jobOutput && (
                  <p className="text-enterprise-400 light:text-slate-900">No job output yet. Run 'Check Jobs Status' to see results.</p>
                )}
              </div>
            )}
            {/* GPU Output Area - Conditionally Rendered */}
            {activeSection === 'gpu' && (
              <div className="mt-4 p-4 bg-enterprise-900 light:bg-enterprise-light-900 rounded min-h-[100px]">
                <h3 className="text-lg font-medium mb-2 text-slate-300 light:text-slate-900">GPU Output:</h3>
                {isGpuLoading && <GpuTableSkeleton />}
                {gpuFetchError && <p className="text-red-500">Error: {gpuFetchError}</p>}
                
                {!isGpuLoading && gpuData.length > 0 && (
                  <GpuStatusTable data={gpuData} />
                )}

                {!isGpuLoading && !gpuFetchError && gpuData.length === 0 && (
                     <p className="text-enterprise-400 light:text-slate-900">No GPU data to display. Click 'Check GPU Status' or ensure hosts are responsive.</p>
                )}
              </div>
            )}
            {/* Hosts Output Area - Conditionally Rendered */}
            {activeSection === 'hosts' && (
              <div className="mt-4 p-4 bg-enterprise-900 light:bg-enterprise-light-900 rounded min-h-[100px]">
                <h3 className="text-lg font-medium mb-2 text-slate-300 light:text-slate-900">Hosts Status Output:</h3>
                {isHostsLoading && <JobsTableSkeleton />}
                {hostsFetchError && <p className="text-red-500">Error: {hostsFetchError}</p>}
                
                {!isHostsLoading && hostsData.length > 0 && (
                  <HostsStatusTable data={hostsData} />
                )}

                {!isHostsLoading && !hostsFetchError && hostsData.length === 0 && (
                     <p className="text-enterprise-400 light:text-slate-900">No hosts data to display. Click 'Check Hosts Status' to see results.</p>
                )}
              </div>
            )}
            {/* Queues Output Area - Conditionally Rendered */}
            {activeSection === 'queues' && (
              <div className="mt-4 p-4 bg-enterprise-900 light:bg-enterprise-light-900 rounded min-h-[100px]">
                <h3 className="text-lg font-medium mb-2 text-slate-300 light:text-slate-900">Queues Status Output:</h3>
                {isQueuesLoading && <JobsTableSkeleton />}
                {queuesFetchError && <p className="text-red-500">Error: {queuesFetchError}</p>}
                
                {!isQueuesLoading && queuesData.length > 0 && (
                  <QueuesStatusTable data={queuesData} />
                )}

                {!isQueuesLoading && !queuesFetchError && queuesData.length === 0 && (
                     <p className="text-enterprise-400 light:text-slate-900">No queues data to display. Click 'Check Queues Status' to see results.</p>
                )}
              </div>
            )}
          </>
        )}

        {/* Reports Tab Content */}
        {activeMainTab === 'reports' && (
          <div className="mt-4">
            <Reports />
          </div>
        )}
      </div>
    </div>
  );
});

// Declare the global type with all our new properties
declare global {
  interface Window {
    _jobsIntervals?: NodeJS.Timeout[];
    _allIntervals?: NodeJS.Timeout[];
    _lastJobsIntervalId?: NodeJS.Timeout | null;
    globalAutoRefreshActive?: boolean;
    jobsAutoRefreshActive?: boolean;
    userExpectsAutoRefresh?: boolean;
    hasManuallyEnabledAutoRefresh?: boolean;
    autoRefreshFlags?: {
      checkHost: boolean;
      jobs: boolean;
      gpu: boolean; // Added gpu flag
      hosts: boolean; // Added hosts flag
      queues: boolean; // Added queues flag
      [key: string]: boolean;
    };
    userInitiatedCommand?: boolean;
  }
}

export default Jobs;
