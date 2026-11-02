import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useAutoRefresh } from '../hooks/useAutoRefresh';

interface CheckHostProps {
  onExecute: (command: string) => Promise<void>;
}

const CheckHost: React.FC<CheckHostProps> = ({ onExecute }) => {
  const [checkType, setCheckType] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [lastRefreshTime, setLastRefreshTime] = useState<string>('');
  const [hasInitialCheck, setHasInitialCheck] = useState(false);
  
  // Track component mount state
  const isMounted = useRef(true);

  // Effect to handle cleanup
  useEffect(() => {
    // Ensure no auto-refresh is active on mount
    const flags = window.autoRefreshFlags ?? {
      checkHost: false,
      jobs: false,
      gpu: false,
      hosts: false,
      queues: false
    };
    window.autoRefreshFlags = flags;
    flags.checkHost = false;
    window.userInitiatedCommand = false;  // Reset on mount
    
    return () => {
      console.log('[CheckHost] Component unmounting');
      isMounted.current = false;
      // Ensure auto-refresh is disabled on unmount
      if (window.autoRefreshFlags) {
        window.autoRefreshFlags.checkHost = false;
      }
      window.userInitiatedCommand = false;  // Reset on unmount
    };
  }, []);

  // Check host function - minimized dependencies
  const handleCheck = useCallback(async (type: string) => {
    if (!isMounted.current || isExecuting) {
      return;
    }

    try {
      setIsExecuting(true);
      setLastRefreshTime(new Date().toLocaleTimeString());

      // Construct the command based on the check type
      let command = '';
      if (type === 'closed') {
        command = 'check_closed_hosts --show-empty';
      } else if (type === 'availability') {
        command = 'check_unavailable_hosts';
      } else {
        setError('Invalid check type');
        setIsExecuting(false);
        return;
      }

      await onExecute(command);
      setHasInitialCheck(true);
    } catch (error) {
      console.error('Error executing check_host command:', error);
      setError('Failed to execute command');
    } finally {
      setIsExecuting(false);
    }
  }, [isExecuting, onExecute]);

  // Handle button click - combine type change and check
  const handleButtonClick = useCallback((type: string) => {
    console.log('[CheckHost] Button clicked for type:', type);
    window.userInitiatedCommand = true;  // Ensure command is marked as user-initiated
    setAutoRefresh(false);
    setHasInitialCheck(false);
    setLastRefreshTime('');
    setCheckType(type);
    handleCheck(type);
  }, [handleCheck]);

  // Set up auto-refresh
  useAutoRefresh({
    enabled: autoRefresh && checkType !== '',
    interval: 90000, // 90 seconds
    onRefresh: () => handleCheck(checkType),
    isExecuting,
    hasInitialCheck
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <button
            onClick={() => handleButtonClick('availability')}
            className="btn btn-secondary w-full"
            disabled={isExecuting}
          >
            {isExecuting && checkType === 'availability' ? (
              <div className="flex justify-center items-center w-full">
                <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2"></div>
                <span>Checking...</span>
              </div>
            ) : (
              <span>Check Unavailable</span>
            )}
          </button>
        </div>

        <div>
          <button
            onClick={() => handleButtonClick('closed')}
            className="btn btn-secondary w-full"
            disabled={isExecuting}
          >
            {isExecuting && checkType === 'closed' ? (
              <div className="flex justify-center items-center w-full">
                <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2"></div>
                <span>Checking...</span>
              </div>
            ) : (
              <span>Check Closed</span>
            )}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-center">
        <div className="flex items-center space-x-2">
          <input
            type="checkbox"
            id="autoRefresh"
            checked={autoRefresh}
            onChange={(e) => {
              const newValue = e.target.checked;
              console.log('[CheckHost] Auto-refresh toggled:', newValue);
              if (!hasInitialCheck && newValue) {
                // If no initial check, do one first
                if (checkType) {
                  handleCheck(checkType).then(() => {
                    if (isMounted.current) {
                      setAutoRefresh(newValue);
                    }
                  });
                }
              } else {
                setAutoRefresh(newValue);
                if (!newValue) {
                  console.log('[CheckHost] Auto-refresh disabled');
                }
              }
            }}
            className="w-4 h-4 rounded border-enterprise-700 bg-enterprise-800 text-enterprise-500 
                     light:border-slate-300 light:bg-white light:text-enterprise-500 light:checked:bg-enterprise-500
                     focus:ring-enterprise-500 focus:ring-offset-0"
            disabled={isExecuting || !checkType}
          />
          <label htmlFor="autoRefresh" className="text-sm text-enterprise-400 light:text-slate-800">
            Auto-refresh every 90 seconds
          </label>
        </div>
        {autoRefresh && (
          <span className="ml-3 text-xs text-emerald-500 flex items-center">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>
            Auto-refresh active
          </span>
        )}
      </div>
      
      {lastRefreshTime && (
        <div className="text-xs text-enterprise-400 light:text-slate-900">
          Last refreshed: {lastRefreshTime}
        </div>
      )}

      {error && (
        <div className="bg-status-error/10 border border-status-error/50 rounded-lg p-4 text-status-error">
          {error}
        </div>
      )}
    </div>
  );
};

export default CheckHost;
