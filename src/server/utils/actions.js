/**
 * Centralized module for action handling
 * Contains all action-related functions and configurations
 */

/**
 * Standard action definitions with metadata
 */
export const ACTIONS = {
  // Host actions
  open_hosts: {
    description: 'Host(s) Opened',
    emoji: ':large_green_circle:', // More distinct green circle
    color: '#059669', // Green
    isImportant: true
  },
  close_hosts: {
    description: 'Host(s) Closed',
    emoji: ':red_circle:', // Red circle for closed
    color: '#D97706', // Amber
    isImportant: true
  },
  
  // Monitoring actions
  monitor_host: {
    description: 'Host Closed for Monitoring',
    emoji: ':eyes:',
    color: '#3B82F6', // Blue
    isImportant: true
  },
  monitor_complete: {
    description: 'Host Monitoring Complete',
    emoji: ':chart_with_upwards_trend:',
    color: '#0284C7', // Light blue
    isImportant: true
  },
  monitor_started: {
    description: 'Monitoring Started',
    emoji: ':eyes:',
    color: '#3B82F6', // Blue
    isImportant: false
  },
  monitor_check_failed: {
    description: 'Monitoring Check Failed',
    emoji: ':warning:',
    color: '#EF4444', // Red
    isImportant: false
  },
  
  // Check actions
  check_host: {
    description: 'Host Status Checked',
    emoji: ':mag:',
    color: '#6B7280', // Gray
    isImportant: false
  },
  check_host_status: {
    description: 'Host Status Checked',
    emoji: ':mag:',
    color: '#6B7280', // Gray
    isImportant: false
  },
  check_closed_hosts: {
    description: 'Closed Hosts Checked',
    emoji: ':closed_lock_with_key:',
    color: '#6B7280', // Gray
    isImportant: false
  },
  check_unavailable_hosts: {
    description: 'Unavailable Hosts Checked',
    emoji: ':no_entry:',
    color: '#6B7280', // Gray
    isImportant: false
  },
  // Host availability actions
  host_unavailable: {
    description: 'Host(s) Became Unavailable',
    emoji: ':rotating_light:', // Alarm emoji
    color: '#DC2626', // Red
    isImportant: true
  },
  host_available_again: {
    description: 'Host(s) Available Again',
    emoji: ':white_check_mark:', // Checkmark
    color: '#059669', // Green
    isImportant: true
  },
  check_jobs: {
    description: 'Jobs Checked',
    emoji: ':clipboard:',
    color: '#6B7280', // Gray
    isImportant: false
  },
  
  // GPFS actions
  start_gpfs: {
    description: 'GPFS Started',
    emoji: ':arrow_forward:',
    color: '#8B5CF6', // Purple
    isImportant: true
  },
  manage_gpfs: {
    description: 'GPFS Managed',
    emoji: ':gear:',
    color: '#8B5CF6', // Purple
    isImportant: false
  },
  resolve_event: {
    description: 'GPFS Event Resolved',
    emoji: ':white_check_mark:',
    color: '#10B981', // Teal
    isImportant: true
  },
  
  // Infiniband actions
  update_infiniband: {
    description: 'Infiniband Updated',
    emoji: ':arrows_counterclockwise:',
    color: '#6B7280', // Gray
    isImportant: true
  },
  
  // Error (special case)
  ERROR: {
    description: 'Error',
    emoji: ':warning:',
    color: '#DC2626', // Red
    isImportant: true
  }
};

/**
 * List of actions that should trigger notifications
 */
export const IMPORTANT_ACTIONS = Object.keys(ACTIONS).filter(
  action => ACTIONS[action].isImportant
);

/**
 * Get a descriptive name for an action
 * 
 * @param {string} action - The action code
 * @returns {string} - Human-readable action description
 */
export function getActionDescription(action) {
  return ACTIONS[action]?.description || action;
}

/**
 * Get an appropriate emoji for an action
 * 
 * @param {string} action - The action code
 * @param {boolean} isError - Whether this is an error notification
 * @returns {string} - Emoji code for the action
 */
export function getActionEmoji(action, isError) {
  if (isError) {
    return ACTIONS.ERROR.emoji;
  }
  return ACTIONS[action]?.emoji || ':information_source:';
}

/**
 * Get an appropriate color for an action
 * 
 * @param {string} action - The action code
 * @param {boolean} isError - Whether this is an error notification
 * @returns {string} - Color code for the action
 */
export function getActionColor(action, isError) {
  if (isError) {
    return ACTIONS.ERROR.color;
  }
  return ACTIONS[action]?.color || ACTIONS.ERROR.color;
}

/**
 * Check if an action modifies system state
 * 
 * @param {string} action - The action code
 * @returns {boolean} - True if the action modifies state
 */
export function isStateModifyingAction(action) {
  // Actions that modify system state should be logged
  return [
    'open_hosts',
    'close_hosts',
    'monitor_host',
    'resolve_event',
    'start_gpfs',
    'update_infiniband'
  ].includes(action);
}

/**
 * Extract the action from a command string
 * 
 * @param {string} command - The command string
 * @returns {string} - The extracted action
 */
export function extractActionFromCommand(command) {
  const parts = command.trim().split(' ');
  return parts[0];
} 