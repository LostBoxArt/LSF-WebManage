import React, { useState, useEffect, useCallback, memo } from 'react';
import { LogEntry } from '../types/history';
import * as Dialog from '@radix-ui/react-dialog';
import { Maximize2, Minimize, X, Unlock, Lock, MonitorCheck, AlertCircle, History } from 'lucide-react';
import { HistorySkeleton } from './skeletons';

// Define a type for the structured payload for better type safety
interface HostActionPayload {
  actionType: 'OPEN_HOSTS_STRUCTURED' | 'CLOSE_HOSTS_STRUCTURED';
  payload: {
    hosts: string[];
    username: string; // Username of the user initiating the action from the UI
    reason?: string;  // Reason for closing, optional
  };
}

interface ManageHostsProps {
  // Update onExecute to accept the new payload type or a string for other potential commands
  onExecute: (commandOrPayload: string | HostActionPayload) => Promise<void>; 
  username: string; // This is the logged-in username
}

const ManageHosts: React.FC<ManageHostsProps> = memo(({ onExecute, username }) => {
  const [hostPattern, setHostPattern] = useState('');
  const [action, setAction] = useState(''); // 'open' or 'close'
  const [reason, setReason] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [lastActionTime, setLastActionTime] = useState('');
  const [error, setError] = useState('');

  const handleManage = async () => {
    if (!hostPattern) {
      alert('Please enter hostnames or a range.');
      return;
    }
    const hostsArray = hostPattern.split(/\s+/).filter(h => h.trim() !== '');
    if (hostsArray.length === 0) {
      alert('Please enter valid hostnames.');
      return;
    }
    if (!action) {
      alert('Please select an action (open or close).');
      return;
    }
    if (action === 'close' && !reason) {
      alert('Please provide a reason for closing the hosts.');
      return;
    }

    // Construct the structured payload instead of a command string
    const commandPayload: HostActionPayload = {
      actionType: action === 'close' ? 'CLOSE_HOSTS_STRUCTURED' : 'OPEN_HOSTS_STRUCTURED',
      payload: {
        hosts: hostsArray,
        username: username, // Pass the logged-in username; backend uses session username for auth
                            // but this can be used for logging "X performed action for Y hosts"
        reason: action === 'close' ? reason : undefined
      }
    };

    await handleHostAction(commandPayload); // Pass the structured payload
    
    // Refresh history after successful action
    if (showHistory) {
      fetchHistory();
    }
  };

  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      // Add a cache-busting query parameter
      const response = await fetch(`/api/logs/history?_=${Date.now()}`);
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const data = await response.json();
      setHistory(data);
    } catch (error) {
      console.error('Error fetching action history:', error);
      alert('Failed to fetch action history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleHostAction = useCallback(async (commandOrPayload: HostActionPayload) => {
    if (isExecuting) return;
    setError(''); // Clear previous errors

    try {
      window.userInitiatedCommand = true;  
      setIsExecuting(true);
      setLastActionTime(new Date().toLocaleTimeString());

      // Directly pass the structured payload to onExecute
      await onExecute(commandOrPayload); 

    } catch (err) { // Explicitly type error
      console.error('Error executing host action in ManageHosts:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to execute command';
      setError(errorMessage);
    } finally {
      setIsExecuting(false);
      window.userInitiatedCommand = false;  
    }
  // Dependencies: onExecute, isExecuting. Username is used in handleManage to build payload.
  // Reason is also used in handleManage. Action and hostPattern trigger handleManage.
  }, [isExecuting, onExecute]);

  useEffect(() => {
    window.userInitiatedCommand = false;
    
    return () => {
      window.userInitiatedCommand = false;
    };
  }, []);

  useEffect(() => {
    if (showHistory) {
      fetchHistory();
    }
  }, [showHistory]);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-semibold bg-gradient-enterprise from-enterprise-400 to-enterprise-500 light:from-enterprise-500 light:to-enterprise-600 text-transparent bg-clip-text">
          Manage Hosts
        </h3>
        <div className="flex items-center gap-4">
          {lastActionTime && (
            <span className="text-sm text-enterprise-400 light:text-slate-800">
              Last action: {lastActionTime}
            </span>
          )}
          <button
            onClick={() => setShowHistory(true)}
            className="btn"
          >
            <span className="btn-content">Show History</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-status-error/10 border border-status-error/30 rounded-lg text-status-error text-sm">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="hostPattern" className="block text-sm font-medium mb-1 text-enterprise-400 light:text-slate-900">
          Enter hostname(s):
        </label>
        <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">
          Enter single host or multiple hosts separated by spaces (e.g., node001 node002 node003)
        </div>
        <input
          type="text"
          id="hostPattern"
          value={hostPattern}
          onChange={(e) => setHostPattern(e.target.value)}
          className="input"
          placeholder="e.g., node001 or 'node001 node002 node003'"
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1 text-enterprise-400 light:text-slate-900">Select action:</label>
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="select"
        >
          <option value="">Select an action</option>
          <option value="open">Open Hosts</option>
          <option value="close">Close Hosts</option>
        </select>
      </div>

      {action === 'close' && (
        <div>
          <label htmlFor="reason" className="block text-sm font-medium mb-1 text-enterprise-400 light:text-slate-900">
            Reason for closing:
          </label>
          <input
            type="text"
            id="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="input"
            placeholder="Enter reason for closing hosts"
          />
        </div>
      )}

      <button 
        onClick={handleManage} 
        className="btn w-full"
      >
        <span className="relative z-10 text-white">{action === 'open' ? 'Open' : 'Close'} Hosts</span>
      </button>

      <Dialog.Root open={showHistory} onOpenChange={setShowHistory}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content 
            className={`dialog-content ${
              isMaximized 
                ? 'inset-0 rounded-none md:p-8' 
                : 'inset-4 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:max-w-4xl md:w-full md:max-h-[90vh]'
            }`}
          >
            <div className="flex justify-between items-center border-b border-enterprise-700/60 pb-4">
              <Dialog.Title className="text-xl font-semibold bg-gradient-enterprise from-enterprise-400 to-enterprise-500 light:from-enterprise-500 light:to-enterprise-600 text-transparent bg-clip-text">
                Action History
              </Dialog.Title>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsMaximized(!isMaximized)}
                  className="p-2 text-enterprise-400 light:text-slate-800 hover:text-white light:hover:text-slate-900 hover:bg-enterprise-600/50 light:hover:bg-enterprise-light-600/50 rounded transition-colors duration-200"
                >
                  {isMaximized ? (
                    <Minimize className="w-5 h-5" />
                  ) : (
                    <Maximize2 className="w-5 h-5" />
                  )}
                </button>
                <Dialog.Close className="p-2 text-enterprise-400 light:text-slate-800 hover:text-white light:hover:text-slate-900 hover:bg-enterprise-600/50 light:hover:bg-enterprise-light-600/50 rounded transition-colors duration-200">
                  <X className="w-5 h-5" />
                </Dialog.Close>
              </div>
            </div>

            {loadingHistory ? (
              <HistorySkeleton />
            ) : (
              <div className={`space-y-4 p-4 overflow-y-auto scrollbar ${
                isMaximized ? 'h-[calc(100vh-140px)]' : 'max-h-[60vh]'
              }`}>
                {history.map((entry, index) => {
                  const getActionStyle = (action: string) => {
                    switch (action) {
                      case 'open_hosts':
                        return 'bg-status-success/10 border-status-success/30 text-status-success';
                      case 'close_hosts':
                        return 'bg-status-warning/10 border-status-warning/30 text-status-warning';
                      case 'monitor_host':
                        return 'bg-status-info/10 border-status-info/30 text-status-info';
                      case 'monitor_complete':
                        return 'bg-status-success/10 border-status-success/30 text-status-success';
                      case 'monitor_failed':
                        return 'bg-status-error/10 border-status-error/30 text-status-error';
                      default:
                        return entry.result?.includes('ERROR') 
                          ? 'bg-status-error/10 border-status-error/30 text-status-error'
                          : 'bg-enterprise-700/30 light:bg-enterprise-light-700/30 border-enterprise-600/30 light:border-enterprise-light-600/30 text-enterprise-400 light:text-slate-900';
                    }
                  };

                  const getActionIcon = (action: string) => {
                    switch (action) {
                      case 'open_hosts':
                        return <Unlock className="w-4 h-4" />;
                      case 'close_hosts':
                        return <Lock className="w-4 h-4" />;
                      case 'monitor_host':
                        return <History className="w-4 h-4" />;
                      case 'monitor_complete':
                        return <MonitorCheck className="w-4 h-4" />;
                      case 'monitor_failed':
                        return <AlertCircle className="w-4 h-4" />;
                      default:
                        return null;
                    }
                  };

                  const actionStyle = getActionStyle(entry.action);
                  const ActionIcon = getActionIcon(entry.action);

                  return (
                    <div 
                      key={index} 
                      className={`p-4 rounded-lg border ${actionStyle} transition-all duration-200 hover:bg-opacity-20 group`}
                    >
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        <div>
                          <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">Time</div>
                          <div className="text-sm">{entry.timestamp}</div>
                        </div>
                        <div>
                          <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">User</div>
                          <div className="text-sm font-medium">{entry.user}</div>
                        </div>
                        <div>
                          <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">Action</div>
                          <div className="text-sm font-medium capitalize flex items-center space-x-2">
                            {ActionIcon && (
                              <div className="opacity-50 transition-opacity duration-200 group-hover:opacity-100">
                                {ActionIcon}
                              </div>
                            )}
                            <span>{entry.action.replace(/_/g, ' ')}</span>
                          </div>
                        </div>
                        <div className="col-span-2 md:col-span-3">
                          <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">Result</div>
                          <div className="text-sm">{entry.result}</div>
                        </div>
                        <div className="col-span-2 md:col-span-3">
                          <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">Hosts</div>
                          <div className="text-sm font-mono">{entry.host}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
});

export default ManageHosts;
