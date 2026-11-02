import React, { useState, useEffect, useCallback, memo, useMemo, useRef } from 'react';
import { Calendar, Users, Server, BarChart3, Clock, Database, Loader2, RefreshCw, TrendingUp, FileDown, Activity, ChevronDown } from 'lucide-react';
import { ReportSkeleton } from './skeletons';

// Types

interface ReportSummary {
  totalJobsSubmitted?: number;
  totalJobsProcessed?: number;
  avgJobsPerUser?: number;
  avgJobsPerHost?: number;
  avgJobsPerDay?: number;
  mostActiveUser?: string;
  mostActiveHost?: string;
  leastActiveUser?: string;
  leastActiveHost?: string;
  usersWithJobs?: number;
  hostsWithJobs?: number;
}

interface TopUser {
  rank: number;
  username: string;
  lab: string;
  totalJobs: number;
  avgJobs: number;
  activityScore: number;
  samples: number;
  percentOfTotal?: number;
}

interface TopHost {
  rank: number;
  hostname: string;
  avgRunningJobs: number;
  peakRunningJobs: number;
  avgUtilization: number;
  peakUtilization: number;
  activityScore: number;
  mostCommonStatus: string;
  samples: number;
  percentOfTotal?: number;
}

interface TopLab {
  rank: number;
  lab: string;
  totalJobs: number;
  userCount: number;
  avgJobsPerUser: number;
  percentOfTotal: number;
}

interface UserReport {
  type: 'weekly' | 'monthly';
  period: string;
  startDate: string;
  endDate: string;
  generatedAt: string;
  totalRecords: number;
  uniqueUsers: number;
  uniqueLabs: number;
  daysInPeriod?: number;
  summary: ReportSummary | string;
  topUsers: TopUser[];
  topLabs: TopLab[];
}

interface HostReport {
  type: 'weekly-hosts' | 'monthly-hosts';
  period: string;
  startDate: string;
  endDate: string;
  generatedAt: string;
  totalRecords: number;
  snapshotCount?: number;
  expectedSnapshots?: number;
  snapshotIntervalMinutes?: number;
  coveragePercent?: number;
  uniqueHosts: number;
  daysInPeriod?: number;
  summary: ReportSummary | string;
  topHosts: TopHost[];
}

interface MonitoringStatus {
  active: boolean;
  interval: string;
  nextCapture: string;
}

interface StorageStats {
  currentFile: {
    exists: boolean;
    size?: number;
    modified?: string;
  };
  directory: {
    totalSize: number;
    fileCount: number;
    path: string;
  };
}

type SortDirection = 'asc' | 'desc';
type UserDetailSortField = 'rank' | 'username' | 'lab' | 'totalJobs' | 'avgJobs' | 'activityScore' | 'percentOfTotal';
type HostDetailSortField = 'rank' | 'hostname' | 'peakRunningJobs' | 'avgRunningJobs' | 'peakUtilization' | 'mostCommonStatus' | 'percentOfTotal';

const getErrorMessage = (error: unknown) => {
  return error instanceof Error ? error.message : String(error);
};

const formatStorageSize = (bytes: number | null | undefined) => {
  if (!bytes || bytes <= 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const decimals = value >= 100 || unitIndex === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
};

const compareText = (left: string, right: string) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
const compareNumber = (left: number | null | undefined, right: number | null | undefined) => (left ?? -1) - (right ?? -1);

const Reports: React.FC = memo(() => {
  // State for reports
  const [userReports, setUserReports] = useState<{
    weekly: UserReport | null;
    monthly: UserReport | null;
  }>({ weekly: null, monthly: null });
  
  const [hostReports, setHostReports] = useState<{
    weekly: HostReport | null;
    monthly: HostReport | null;
  }>({ weekly: null, monthly: null });

  // UI state
  const [activeReportType, setActiveReportType] = useState<'users' | 'hosts'>('users');
  const [activePeriod, setActivePeriod] = useState<'weekly' | 'monthly'>('weekly');
  const [activeView, setActiveView] = useState<'summary' | 'details'>('summary');
  const [userSortField, setUserSortField] = useState<UserDetailSortField>('rank');
  const [userSortDirection, setUserSortDirection] = useState<SortDirection>('asc');
  const [hostSortField, setHostSortField] = useState<HostDetailSortField>('rank');
  const [hostSortDirection, setHostSortDirection] = useState<SortDirection>('asc');
  
  // Loading states
  const [isLoadingUser, setIsLoadingUser] = useState(false);
  const [isLoadingHost, setIsLoadingHost] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  
  // System status
  const [monitoringStatus, setMonitoringStatus] = useState<MonitoringStatus | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDownloadOpen, setIsDownloadOpen] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  // Close download menu on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as Node)) {
        setIsDownloadOpen(false);
      }
    };
    if (isDownloadOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDownloadOpen]);

  // Fetch system status
  const fetchStatus = useCallback(async (retryCount = 0) => {
    try {
      const response = await fetch('/api/reports/info');
      if (!response.ok) {
        if ((response.status === 403 || response.status === 404) && retryCount < 3) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          return fetchStatus(retryCount + 1);
        }
        throw new Error(`HTTP ${response.status}`);
      }
      
      const data = await response.json();
      setMonitoringStatus(data.monitoring);
      setStorageStats(data.storage);
      setError(null);
    } catch (error: unknown) {
      console.error('Error fetching status:', error);
      setError(`Status unavailable: ${getErrorMessage(error)}`);
    }
  }, []);

  // Fetch user reports
  const fetchUserReports = useCallback(async (period: 'weekly' | 'monthly') => {
    setIsLoadingUser(true);
    setError(null);
    
    try {
      const response = await fetch('/api/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: period })
      });
      
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      
      const data = await response.json();
      setUserReports(prev => ({ ...prev, [period]: data.report }));
    } catch (error: unknown) {
      console.error(`Error fetching ${period} user report:`, error);
      setError(`Failed to load ${period} user report: ${getErrorMessage(error)}`);
    } finally {
      setIsLoadingUser(false);
    }
  }, []);

  // Fetch host reports
  const fetchHostReports = useCallback(async (period: 'weekly' | 'monthly') => {
    setIsLoadingHost(true);
    setError(null);
    
    try {
      const response = await fetch('/api/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: `${period}-hosts` })
      });
      
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      
      const data = await response.json();
      setHostReports(prev => ({ ...prev, [period]: data.report }));
    } catch (error: unknown) {
      console.error(`Error fetching ${period} host report:`, error);
      setError(`Failed to load ${period} host report: ${getErrorMessage(error)}`);
    } finally {
      setIsLoadingHost(false);
    }
  }, []);

  // Generate current reports
  const generateCurrentReports = useCallback(async () => {
    setIsGenerating(true);
    setError(null);
    
    try {
      const response = await fetch('/api/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'current', force_refresh: true })
      });
      
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      
      const data = await response.json();
      
      // Update user reports
      if (data.results.user.weekly) {
        setUserReports(prev => ({ ...prev, weekly: data.results.user.weekly }));
      }
      if (data.results.user.monthly) {
        setUserReports(prev => ({ ...prev, monthly: data.results.user.monthly }));
      }
      
      // Update host reports
      if (data.results.host.weekly) {
        setHostReports(prev => ({ ...prev, weekly: data.results.host.weekly }));
      }
      if (data.results.host.monthly) {
        setHostReports(prev => ({ ...prev, monthly: data.results.host.monthly }));
      }
      
    } catch (error: unknown) {
      console.error('Error generating reports:', error);
      setError(`Failed to generate reports: ${getErrorMessage(error)}`);
    } finally {
      setIsGenerating(false);
    }
  }, []);

  // Download CSV
  const downloadCSV = useCallback(async () => {
    try {
      const currentReport = activeReportType === 'users' 
        ? userReports[activePeriod] 
        : hostReports[activePeriod];
        
      if (!currentReport) return;
      
      const response = await fetch('/api/reports/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          type: activeReportType === 'users' ? activePeriod : `${activePeriod}-hosts`
        })
      });
      
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeReportType}-${activePeriod}-${currentReport.period}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (error: unknown) {
      console.error('Error downloading CSV:', error);
      setError(`Failed to download CSV: ${getErrorMessage(error)}`);
    }
  }, [activeReportType, activePeriod, userReports, hostReports]);

  // Download ALL hosts CSV (full host list with averages)
  const downloadAllHostsCSV = useCallback(async () => {
    try {
      if (activeReportType !== 'hosts') return;
      const currentReport = hostReports[activePeriod];
      if (!currentReport) return;

      const response = await fetch('/api/reports/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          type: `${activePeriod}-hosts`,
          scope: 'all'
        })
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hosts-${activePeriod}-${currentReport.period}-all.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (error: unknown) {
      console.error('Error downloading ALL hosts CSV:', error);
      setError(`Failed to download ALL hosts CSV: ${getErrorMessage(error)}`);
    }
  }, [activeReportType, activePeriod, hostReports]);

  // Load initial data
  useEffect(() => {
    fetchStatus();
    fetchUserReports('weekly');
    fetchHostReports('weekly');
  }, [fetchStatus, fetchUserReports, fetchHostReports]);

  // Get current report
  const currentReport = activeReportType === 'users' 
    ? userReports[activePeriod] 
    : hostReports[activePeriod];
  const handleUserSort = (field: UserDetailSortField) => {
    if (field === userSortField) {
      setUserSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }

    setUserSortField(field);
    setUserSortDirection(['totalJobs', 'avgJobs', 'activityScore', 'percentOfTotal'].includes(field) ? 'desc' : 'asc');
  };
  const handleHostSort = (field: HostDetailSortField) => {
    if (field === hostSortField) {
      setHostSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }

    setHostSortField(field);
    setHostSortDirection(['peakRunningJobs', 'avgRunningJobs', 'peakUtilization', 'percentOfTotal'].includes(field) ? 'desc' : 'asc');
  };
  const sortedUserRows = useMemo(() => {
    if (activeReportType !== 'users' || !currentReport) {
      return [];
    }

    return [...(currentReport as UserReport).topUsers].sort((left, right) => {
      const multiplier = userSortDirection === 'asc' ? 1 : -1;

      if (userSortField === 'username') return compareText(left.username, right.username) * multiplier;
      if (userSortField === 'lab') return compareText(left.lab, right.lab) * multiplier;
      return compareNumber(left[userSortField], right[userSortField]) * multiplier;
    });
  }, [activeReportType, currentReport, userSortDirection, userSortField]);
  const sortedHostRows = useMemo(() => {
    if (activeReportType !== 'hosts' || !currentReport) {
      return [];
    }

    return [...(currentReport as HostReport).topHosts].sort((left, right) => {
      const multiplier = hostSortDirection === 'asc' ? 1 : -1;

      if (hostSortField === 'hostname') return compareText(left.hostname, right.hostname) * multiplier;
      if (hostSortField === 'mostCommonStatus') return compareText(left.mostCommonStatus, right.mostCommonStatus) * multiplier;
      return compareNumber(left[hostSortField], right[hostSortField]) * multiplier;
    });
  }, [activeReportType, currentReport, hostSortDirection, hostSortField]);

  const isLoading = activeReportType === 'users' ? isLoadingUser : isLoadingHost;
  const renderSortButton = (label: string, active: boolean, direction: SortDirection, onClick: () => void, align: 'left' | 'right' = 'left') => (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex w-full items-center gap-1 ${align === 'right' ? 'justify-end' : 'justify-start'} text-left font-medium transition-colors duration-150 ${
        active ? 'text-enterprise-300 light:text-slate-900' : 'text-enterprise-400 light:text-slate-900'
      }`}
    >
      <span>{label}</span>
      <span aria-hidden="true">{active ? (direction === 'asc' ? '↑' : '↓') : '↕'}</span>
    </button>
  );

  // Load report when switching
  useEffect(() => {
    const report = activeReportType === 'users' 
      ? userReports[activePeriod] 
      : hostReports[activePeriod];
      
    if (!report) {
      if (activeReportType === 'users') {
        fetchUserReports(activePeriod);
      } else {
        fetchHostReports(activePeriod);
      }
    }
  }, [activeReportType, activePeriod, userReports, hostReports, fetchUserReports, fetchHostReports]);

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="bg-enterprise-800 light:bg-enterprise-light-800 rounded-lg p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-200 light:text-slate-800 mb-2">
              Usage Analytics & Reports
            </h2>
            <p className="text-enterprise-400 light:text-slate-800 text-sm">
              Comprehensive analysis of system usage patterns and performance metrics
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto lg:ml-auto justify-end">
            {/* Generate All Reports */}
            <button
              onClick={generateCurrentReports}
              disabled={isGenerating}
              className="btn btn-ghost flex items-center gap-2"
              title="Refreshes the latest weekly and monthly reports for users and hosts"
            >
              {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              {isGenerating ? 'Generating...' : 'Update Reports'}
            </button>

            {/* Download actions (dropdown) */}
            <div className="relative" ref={downloadMenuRef}>
              <div className="inline-flex rounded-lg overflow-hidden border border-enterprise-600/20 light:border-slate-300">
                <button
                  onClick={() => currentReport && downloadCSV()}
                  onMouseDown={(e) => e.preventDefault()}
                  disabled={!currentReport}
                  className="btn btn-secondary border-0 rounded-none rounded-l-lg flex items-center gap-2"
                  aria-haspopup="menu"
                  aria-expanded={isDownloadOpen}
                  title={
                    currentReport
                      ? activeReportType === 'hosts'
                        ? 'Download Top Hosts CSV; use the arrow for more options'
                        : 'Download Users & Labs CSV; use the arrow for more options'
                      : 'Generate a report first'
                  }
                >
                  <FileDown className="w-4 h-4" />
                  Download
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsDownloadOpen((v) => !v);
                  }}
                  disabled={!currentReport}
                  className="btn btn-ghost border-0 rounded-none rounded-r-lg border-l border-enterprise-600/20 px-2"
                  aria-label="More download options"
                  title={currentReport ? 'More download options' : 'Generate a report first'}
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              {isDownloadOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-10 mt-2 w-64 rounded-md border border-enterprise-600/20 bg-enterprise-800 shadow-enterprise light:bg-white light:border-slate-300"
                >
                  <div className="py-1">
                    <button
                      role="menuitem"
                      className="w-full px-3 py-2 text-left text-sm hover:bg-enterprise-700/60 light:hover:bg-enterprise-light-700/40 flex items-center gap-2"
                      onClick={() => {
                        downloadCSV();
                        setIsDownloadOpen(false);
                      }}
                      title={
                        activeReportType === 'hosts'
                          ? 'Top 20 hosts with peak/average jobs and utilization'
                          : 'Top users and labs with aggregated usage metrics'
                      }
                    >
                      <FileDown className="w-4 h-4" />
                      {activeReportType === 'hosts' ? 'Top Hosts (CSV)' : 'Users & Labs (CSV)'}
                    </button>

                    {activeReportType === 'hosts' && (
                      <button
                        role="menuitem"
                        className="w-full px-3 py-2 text-left text-sm hover:bg-enterprise-700/60 light:hover:bg-enterprise-light-700/40 flex items-center gap-2"
                        onClick={() => {
                          downloadAllHostsCSV();
                          setIsDownloadOpen(false);
                        }}
                        title="Full host list with averages across all hosts for the selected period"
                      >
                        <FileDown className="w-4 h-4" />
                        All Hosts (CSV)
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-6 border-b border-enterprise-700 light:border-slate-300">
          <nav className="flex space-x-8">
            {/* Report Type Tabs */}
            <button
              onClick={() => setActiveReportType('users')}
              className={`py-2 px-1 border-b-2 font-medium text-sm transition-colors ${
                activeReportType === 'users'
                  ? 'border-enterprise-500 text-enterprise-500'
                  : 'border-transparent text-enterprise-400 hover:text-enterprise-300 hover:border-enterprise-300'
              }`}
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                User Reports
              </div>
            </button>
            
            <button
              onClick={() => setActiveReportType('hosts')}
              className={`py-2 px-1 border-b-2 font-medium text-sm transition-colors ${
                activeReportType === 'hosts'
                  ? 'border-enterprise-500 text-enterprise-500'
                  : 'border-transparent text-enterprise-400 hover:text-enterprise-300 hover:border-enterprise-300'
              }`}
            >
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4" />
                Host Reports
              </div>
            </button>
          </nav>
        </div>

        {/* Period and View Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActivePeriod('weekly')}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                activePeriod === 'weekly'
                  ? 'bg-enterprise-600 text-white'
                  : 'bg-enterprise-700 text-enterprise-300 hover:bg-enterprise-600'
              }`}
            >
              <Calendar className="w-4 h-4 inline mr-1" />
              Weekly
            </button>
            <button
              onClick={() => setActivePeriod('monthly')}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                activePeriod === 'monthly'
                  ? 'bg-enterprise-600 text-white'
                  : 'bg-enterprise-700 text-enterprise-300 hover:bg-enterprise-600'
              }`}
            >
              <Calendar className="w-4 h-4 inline mr-1" />
              Monthly
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveView('summary')}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                activeView === 'summary'
                  ? 'bg-enterprise-600 text-white'
                  : 'bg-enterprise-700 text-enterprise-300 hover:bg-enterprise-600'
              }`}
            >
              <BarChart3 className="w-4 h-4 inline mr-1" />
              Summary
            </button>
            <button
              onClick={() => setActiveView('details')}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                activeView === 'details'
                  ? 'bg-enterprise-600 text-white'
                  : 'bg-enterprise-700 text-enterprise-300 hover:bg-enterprise-600'
              }`}
            >
              <TrendingUp className="w-4 h-4 inline mr-1" />
              Top Performers
            </button>
          </div>
        </div>
      </div>

      {/* System Status */}
      {monitoringStatus && storageStats && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-enterprise-800 light:bg-enterprise-light-800 rounded-lg p-4">
            <div className="flex items-center gap-2 mb-2">
              <Activity className={`w-4 h-4 ${monitoringStatus.active ? 'text-green-500' : 'text-red-500'}`} />
              <h3 className="font-medium text-slate-200 light:text-slate-800">Monitoring Status</h3>
            </div>
            <p className="text-sm text-enterprise-400 light:text-slate-800">
              {monitoringStatus.active ? 'Active' : 'Inactive'} • {monitoringStatus.interval}
            </p>
          </div>

          <div className="bg-enterprise-800 light:bg-enterprise-light-800 rounded-lg p-4">
            <div className="flex items-center gap-2 mb-2">
              <Database className="w-4 h-4 text-enterprise-500" />
              <h3 className="font-medium text-slate-200 light:text-slate-800">Storage</h3>
            </div>
            <p className="text-sm text-enterprise-400 light:text-slate-800">
              {formatStorageSize(storageStats.directory.totalSize)} • {storageStats.directory.fileCount} files
            </p>
          </div>

          <div className="bg-enterprise-800 light:bg-enterprise-light-800 rounded-lg p-4">
            <div className="flex items-center gap-2 mb-2">
              <Clock className="w-4 h-4 text-enterprise-500" />
              <h3 className="font-medium text-slate-200 light:text-slate-800">Last Update</h3>
            </div>
            <p className="text-sm text-enterprise-400 light:text-slate-800">
              {currentReport ? new Date(currentReport.generatedAt).toLocaleString() : 'No data'}
            </p>
          </div>
        </div>
      )}

      {/* Error Display */}
      {error && (
        <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-4">
          <p className="text-red-400 text-sm">{error}</p>
        </div>
      )}

      {/* Report Content */}
      <div className="bg-enterprise-800 light:bg-enterprise-light-800 rounded-lg p-6">
        {isLoading ? (
          <ReportSkeleton />
        ) : currentReport ? (
          <div className="space-y-6">
            {/* Report Header */}
            <div className="border-b border-enterprise-700 light:border-slate-300 pb-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-semibold text-slate-200 light:text-slate-800 capitalize">
                    {activePeriod} {activeReportType === 'users' ? 'User' : 'Host'} Report
                  </h3>
                  <p className="text-sm text-enterprise-400 light:text-slate-800">
                    {currentReport.period} • {new Date(currentReport.startDate).toLocaleDateString()} - {new Date(currentReport.endDate).toLocaleDateString()}
                  </p>
                </div>
                <div className="text-right">
                  {activeReportType === 'hosts' ? (
                    <>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">
                        {(currentReport as HostReport).snapshotCount?.toLocaleString() || currentReport.totalRecords.toLocaleString()} snapshots
                        {typeof (currentReport as HostReport).coveragePercent === 'number' && (
                          <span className="ml-2 text-enterprise-500">{(currentReport as HostReport).coveragePercent}% coverage</span>
                        )}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">
                        {(currentReport as HostReport).uniqueHosts} unique hosts
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">
                        {currentReport.totalRecords.toLocaleString()} samples
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">
                        {(currentReport as UserReport).uniqueUsers} unique users
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Summary View */}
            {activeView === 'summary' && typeof currentReport.summary === 'object' && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {activeReportType === 'users' ? (
                  <>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {currentReport.summary.totalJobsSubmitted?.toLocaleString() ?? 'N/A'}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Total Jobs</p>
                    </div>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {Math.round(currentReport.summary.avgJobsPerUser || 0).toLocaleString()}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Avg Jobs/User</p>
                    </div>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {(currentReport as UserReport).uniqueUsers}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Active Users</p>
                    </div>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {(currentReport as UserReport).uniqueLabs}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Active Labs</p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {currentReport.summary.totalJobsProcessed?.toLocaleString() ?? 'N/A'}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Jobs Processed</p>
                    </div>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {Math.round(currentReport.summary.avgJobsPerHost || 0).toLocaleString()}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Avg Jobs/Host</p>
                    </div>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {(currentReport as HostReport).uniqueHosts}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Active Hosts</p>
                    </div>
                    <div className="bg-enterprise-900 light:bg-enterprise-light-900 rounded-lg p-4">
                      <p className="text-2xl font-bold text-slate-200 light:text-slate-800">
                        {currentReport.summary.hostsWithJobs ?? 'N/A'}
                      </p>
                      <p className="text-sm text-enterprise-400 light:text-slate-800">Hosts with Jobs</p>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Details View */}
            {activeView === 'details' && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-enterprise-700/50 light:bg-slate-100">
                      <th className="text-left p-3 font-medium">
                        {activeReportType === 'users'
                          ? renderSortButton('Rank', userSortField === 'rank', userSortDirection, () => handleUserSort('rank'))
                          : renderSortButton('Rank', hostSortField === 'rank', hostSortDirection, () => handleHostSort('rank'))}
                      </th>
                      <th className="text-left p-3 font-medium">
                        {activeReportType === 'users'
                          ? renderSortButton('Username', userSortField === 'username', userSortDirection, () => handleUserSort('username'))
                          : renderSortButton('Hostname', hostSortField === 'hostname', hostSortDirection, () => handleHostSort('hostname'))}
                      </th>
                      {activeReportType === 'users' ? (
                        <>
                          <th className="text-left p-3 font-medium">
                            {renderSortButton('Lab', userSortField === 'lab', userSortDirection, () => handleUserSort('lab'))}
                          </th>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Total Jobs', userSortField === 'totalJobs', userSortDirection, () => handleUserSort('totalJobs'), 'right')}
                          </th>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Avg Jobs', userSortField === 'avgJobs', userSortDirection, () => handleUserSort('avgJobs'), 'right')}
                          </th>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Activity Score', userSortField === 'activityScore', userSortDirection, () => handleUserSort('activityScore'), 'right')}
                          </th>
                        </>
                      ) : (
                        <>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Peak Jobs', hostSortField === 'peakRunningJobs', hostSortDirection, () => handleHostSort('peakRunningJobs'), 'right')}
                          </th>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Avg Jobs', hostSortField === 'avgRunningJobs', hostSortDirection, () => handleHostSort('avgRunningJobs'), 'right')}
                          </th>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Peak Util%', hostSortField === 'peakUtilization', hostSortDirection, () => handleHostSort('peakUtilization'), 'right')}
                          </th>
                          <th className="text-right p-3 font-medium">
                            {renderSortButton('Status', hostSortField === 'mostCommonStatus', hostSortDirection, () => handleHostSort('mostCommonStatus'), 'right')}
                          </th>
                        </>
                      )}
                      <th className="text-right p-3 font-medium">
                        {activeReportType === 'users'
                          ? renderSortButton('% of Total', userSortField === 'percentOfTotal', userSortDirection, () => handleUserSort('percentOfTotal'), 'right')
                          : renderSortButton('% of Total', hostSortField === 'percentOfTotal', hostSortDirection, () => handleHostSort('percentOfTotal'), 'right')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReportType === 'users' ? (
                      sortedUserRows.map((user) => (
                        <tr key={user.username} className="border-t border-enterprise-700 light:border-slate-300 hover:bg-enterprise-600/30 light:hover:bg-slate-200">
                          <td className="p-3 text-slate-300 light:text-slate-900">#{user.rank}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 font-mono">{user.username}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900">{user.lab}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right font-medium">{user.totalJobs.toLocaleString()}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">{user.avgJobs.toLocaleString()}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">{user.activityScore.toLocaleString()}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">{user.percentOfTotal?.toFixed(1)}%</td>
                        </tr>
                      ))
                    ) : (
                      sortedHostRows.map((host) => (
                        <tr key={host.hostname} className="border-t border-enterprise-700 light:border-slate-300 hover:bg-enterprise-600/30 light:hover:bg-slate-200">
                          <td className="p-3 text-slate-300 light:text-slate-900">#{host.rank}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 font-mono">{host.hostname}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right font-medium">{host.peakRunningJobs}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">{host.avgRunningJobs.toFixed(1)}</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">{host.peakUtilization}%</td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">
                            <span className={`px-2 py-1 rounded text-xs font-medium ${
                              host.mostCommonStatus === 'ok' ? 'bg-green-900/30 text-green-400' :
                              host.mostCommonStatus.includes('closed') ? 'bg-orange-900/30 text-orange-400' :
                              'bg-red-900/30 text-red-400'
                            }`}>
                              {host.mostCommonStatus}
                            </span>
                          </td>
                          <td className="p-3 text-slate-300 light:text-slate-900 text-right">{host.percentOfTotal?.toFixed(1)}%</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="text-center py-12">
            <BarChart3 className="w-16 h-16 text-enterprise-400 mx-auto mb-4" />
            <p className="text-enterprise-400 light:text-slate-800 mb-4">
              No {activeReportType} report available for the {activePeriod} period
            </p>
            <button
              onClick={() => activeReportType === 'users' ? fetchUserReports(activePeriod) : fetchHostReports(activePeriod)}
              className="btn btn-primary"
            >
              Generate Report
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

export default Reports;
