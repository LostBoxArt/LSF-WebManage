/**
 * Notification Constants - Shared constants to avoid circular dependencies
 */

// Notification priority levels
export const NOTIFICATION_PRIORITIES = {
  LOW: 1,
  NORMAL: 2,
  HIGH: 3,
  CRITICAL: 4
};

// Notification channels
export const NOTIFICATION_CHANNELS = {
  WEBHOOK: 'webhook',
  EMAIL: 'email',
  CONSOLE: 'console'
};

// Notification types
export const NOTIFICATION_TYPES = {
  ACTION: 'action',
  ALERT: 'alert',
  INFO: 'info',
  ERROR: 'error',
  STATUS_CHANGE: 'status_change'
};
