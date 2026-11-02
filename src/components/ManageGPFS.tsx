import React, { useState, useEffect, useCallback } from 'react';

interface ManageGPFSProps {
  onExecute: (command: string) => Promise<void>;
}

const ManageGPFS: React.FC<ManageGPFSProps> = ({ onExecute }) => {
  const [action, setAction] = useState('');
  const [hostname, setHostname] = useState('');
  const [event, setEvent] = useState('');
  const [nodeScope, setNodeScope] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Initialize flags
    window.userInitiatedCommand = false;
    
    return () => {
      window.userInitiatedCommand = false;
    };
  }, []);

  const handleGPFSAction = useCallback(async (action: string) => {
    if (isExecuting) return;

    try {
      window.userInitiatedCommand = true;  // Set flag before executing command
      setIsExecuting(true);
      setError(null);

      const command = `manage_gpfs ${action}`;
      await onExecute(command);
    } catch (error) {
      console.error('Error executing GPFS action:', error);
      setError('Failed to execute command');
    } finally {
      setIsExecuting(false);
      window.userInitiatedCommand = false;  // Reset flag after execution
    }
  }, [isExecuting, onExecute]);

  const handleManage = async () => {
    if (!action) {
      alert('Please select an action.');
      return;
    }

    let command = '';
    switch (action) {
      case 'show_health':
        if (!hostname) {
          alert('Please enter a hostname.');
          return;
        }
        command = `show_health ${hostname}`;
        break;
      case 'resolve_event':
        if (!event) {
          alert('Please select an event to resolve.');
          return;
        }
        if (!nodeScope) {
          alert('Please select whether to run on a single node or all nodes.');
          return;
        }
        if (nodeScope === 'single' && !hostname) {
          alert('Please enter a hostname for the single node operation.');
          return;
        }
        command = `resolve_event ${event} ${nodeScope === 'all' ? 'all' : hostname}`;
        break;
      case 'start_gpfs':
        if (!hostname) {
          alert('Please enter a hostname.');
          return;
        }
        command = `start_gpfs ${hostname}`;
        break;
      default:
        alert('Invalid action.');
        return;
    }

    try {
      await handleGPFSAction(command);
    } catch (error) {
      console.error('Error managing GPFS:', error);
      alert('An error occurred while managing GPFS. Please try again.');
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold bg-gradient-enterprise from-enterprise-400 to-enterprise-500 text-transparent bg-clip-text">
        Manage GPFS Health
      </h3>
      <div>
        <label className="block text-sm font-medium mb-1 text-enterprise-400">Select action:</label>
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="select"
        >
          <option value="">Select an action</option>
          <option value="show_health">Show Health Status</option>
          <option value="resolve_event">Resolve Health Event</option>
          <option value="start_gpfs">Start GPFS</option>
        </select>
      </div>
      {action === 'resolve_event' && (
        <div>
          <label className="block text-sm font-medium mb-1 text-enterprise-400">Select node scope:</label>
          <select
            value={nodeScope}
            onChange={(e) => setNodeScope(e.target.value)}
            className="select"
          >
            <option value="">Select scope</option>
            <option value="single">Single Node</option>
            <option value="all">All Nodes</option>
          </select>
        </div>
      )}
      {(action === 'show_health' || action === 'start_gpfs' || (action === 'resolve_event' && nodeScope === 'single')) && (
        <div>
          <label htmlFor="hostname" className="block text-sm font-medium mb-1 text-enterprise-400">
            Hostname:
          </label>
          <input
            type="text"
            id="hostname"
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
            className="input"
            placeholder="Enter hostname"
          />
        </div>
      )}
      {action === 'resolve_event' && (
        <div>
          <label className="block text-sm font-medium mb-1 text-enterprise-400">Select event:</label>
          <select
            value={event}
            onChange={(e) => setEvent(e.target.value)}
            className="select"
          >
            <option value="">Select an event</option>
            <option value="out_of_memory">Out of Memory</option>
            <option value="cluster_connections_down">Cluster Connections Down</option>
          </select>
        </div>
      )}
      {error && (
        <div className="bg-status-error/10 border border-status-error/50 rounded-lg p-4 text-status-error">
          {error}
        </div>
      )}
      <button onClick={handleManage} className="btn w-full">
        Execute GPFS Action
      </button>
    </div>
  );
};

export default ManageGPFS;
