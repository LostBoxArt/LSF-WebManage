import React, { useState, useEffect, useCallback } from 'react';

interface MonitorHostProps {
  onExecute: (command: string | { actionType: string; payload: unknown }) => Promise<string>;
  username: string;
}

const MonitorHost: React.FC<MonitorHostProps> = ({ onExecute, username }) => {
  const [hostname, setHostname] = useState('');
  const [reason, setReason] = useState('');
  const [rebootAfterMonitoring, setRebootAfterMonitoring] = useState(false);
  const [openAfterReboot, setOpenAfterReboot] = useState(true);
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  useEffect(() => {
    // Initialize flags
    window.userInitiatedCommand = false;

    return () => {
      window.userInitiatedCommand = false;
    };
  }, []);

  const handleMonitorAction = useCallback(async (command: string | { actionType: string; payload: unknown }) => {
    if (isExecuting) return;

    try {
      window.userInitiatedCommand = true;  // Set flag before executing command
      setIsExecuting(true);
      setError(null);
      setConfirmationMessage(null); // Clear previous messages

      // onExecute should return the output string from the backend
      const output = await onExecute(command);
      setConfirmationMessage(output || 'Monitoring initiated.'); // Set confirmation message
    } catch (error) {
      console.error('Error executing monitor action:', error);
      // Try to get a more specific error message if available
      const errorMessage = error instanceof Error ? error.message : 'Failed to execute command';
      setError(errorMessage);
      setConfirmationMessage(null); // Clear confirmation on error
    } finally {
      setIsExecuting(false);
      window.userInitiatedCommand = false;  // Reset flag after execution
    }
  }, [isExecuting, onExecute]);

  const handleMonitor = async () => {
    if (!hostname) {
      alert('Please enter a hostname.');
      return;
    }
    if (!reason) {
      alert('Please enter a reason for monitoring.');
      return;
    }

    const command = {
      actionType: 'MONITOR_HOST_STRUCTURED',
      payload: {
        hosts: hostname.split(/\s+/).map((entry) => entry.trim()).filter(Boolean),
        username,
        reason,
        reboot: rebootAfterMonitoring,
        openAfterReboot
      }
    };
    await handleMonitorAction(command);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold bg-gradient-enterprise from-enterprise-400 to-enterprise-500 light:from-enterprise-500 light:to-enterprise-600 text-transparent bg-clip-text">
        Monitor & Restart Host
      </h3>

      <div className="bg-enterprise-800/50 light:bg-enterprise-light-800/50 border border-enterprise-700/50 light:border-enterprise-light-600/50 p-4 rounded-lg mb-4">
        <h4 className="text-md font-medium mb-2 text-enterprise-400 light:text-slate-900">What does this do?</h4>
        <ul className="list-disc list-inside space-y-1 text-enterprise-400 light:text-slate-800">
          <li>Closes the specified host (if not already closed) with your provided reason</li>
          <li>Monitors the host for running jobs</li>
          <li>Sends notification to system admins when all jobs complete</li>
          <li>If "Reboot" is unchecked: Host remains CLOSED after monitoring completes (for maintenance)</li>
          <li>If "Reboot" is checked: Reboots the machine when monitoring completes</li>
          <li>If "Reopen after reboot" is unchecked: Host stays CLOSED after reboot for continued maintenance</li>
          <li>Automatically logs the action to the system</li>
        </ul>
      </div>

      <div>
        <label htmlFor="hostname" className="block text-sm font-medium mb-1 text-enterprise-400 light:text-slate-900">
          Hostname(s) to monitor:
        </label>
        <div className="text-xs text-enterprise-400 light:text-slate-800 mb-1">
          Enter single host or multiple hosts separated by spaces. Hosts can be open or already closed.
        </div>
        <input
          type="text"
          id="hostname"
          value={hostname}
          onChange={(e) => setHostname(e.target.value)}
          className="input"
          placeholder="e.g., node001 or 'node001 node002 node003'"
        />
      </div>
      <div>
        <label htmlFor="reason" className="block text-sm font-medium mb-1 text-enterprise-400 light:text-slate-900">
          Reason for closing and monitoring:
        </label>
        <input
          type="text"
          id="reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="input"
          placeholder="Enter reason for closing and monitoring the host"
        />
      </div>

      <div className="flex items-center space-x-2">
        <input
          type="checkbox"
          id="rebootAfterMonitoring"
          checked={rebootAfterMonitoring}
          onChange={(e) => setRebootAfterMonitoring(e.target.checked)}
          className="w-4 h-4 rounded border-enterprise-700 bg-enterprise-800 text-enterprise-500 
                     light:border-enterprise-light-600 light:bg-white light:text-enterprise-500 light:checked:bg-enterprise-500
                     focus:ring-enterprise-500 focus:ring-offset-0"
          disabled={isExecuting}
        />
        <label htmlFor="rebootAfterMonitoring" className="text-sm text-enterprise-400 light:text-slate-800">
          Reboot machine after monitoring completes
        </label>
      </div>

      {rebootAfterMonitoring ? (
        <div className="flex items-center space-x-2">
          <input
            type="checkbox"
            id="openAfterReboot"
            checked={openAfterReboot}
            onChange={(e) => setOpenAfterReboot(e.target.checked)}
            className="w-4 h-4 rounded border-enterprise-700 bg-enterprise-800 text-enterprise-500
                     light:border-enterprise-light-600 light:bg-white light:text-enterprise-500 light:checked:bg-enterprise-500
                     focus:ring-enterprise-500 focus:ring-offset-0"
            disabled={isExecuting}
          />
          <label htmlFor="openAfterReboot" className="text-sm text-enterprise-400 light:text-slate-800">
            Reopen machine after reboot completes
          </label>
        </div>
      ) : null}

      <button onClick={handleMonitor} className="btn w-full">
        {rebootAfterMonitoring ? 'Close, Monitor & Reboot Host' : 'Close and Monitor Host'}
      </button>
      {confirmationMessage && (
        <div className="mt-4 p-3 bg-enterprise-700 border border-enterprise-600 rounded-md text-sm text-green-400">
          {confirmationMessage}
        </div>
      )}
      {error && (
        <div className="mt-4 p-3 bg-red-900/50 border border-red-700/50 rounded-md text-sm text-red-400">
          Error: {error}
        </div>
      )}
    </div>
  );
};

export default MonitorHost;
