/**
 * Notification Configuration - Flexible and extensible notification settings
 * Provides configuration management for different notification channels and types
 */

import config from '../config/server.config.js';

// Import constants from dedicated constants file to avoid circular dependency
import { NOTIFICATION_CHANNELS, NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationConstants.js';

/**
 * Notification Configuration Manager
 * Handles loading, validation, and management of notification settings
 */
export class NotificationConfigManager {
  constructor() {
    this.config = this.loadConfig();
    this.validateConfig();
  }

  /**
   * Load notification configuration from server config
   */
  loadConfig() {
    return {
      // Global settings
      global: {
        enabled: true,
        batching: {
          enabled: false,
          delay: 1000, // milliseconds
          maxBatchSize: 10
        },
        retry: {
          enabled: true,
          maxAttempts: 3,
          baseDelay: 1000, // milliseconds
          maxDelay: 30000 // milliseconds
        },
        history: {
          enabled: true,
          maxEntries: 1000,
          persistToFile: true
        }
      },

      // Channel-specific configurations
      channels: {
        [NOTIFICATION_CHANNELS.WEBHOOK]: {
          enabled: config.webhook?.enabled || false,
          priority: NOTIFICATION_PRIORITIES.NORMAL,
          batching: true,
          retry: true,
          config: {
            urls: config.webhook?.urls || [],
            headers: config.webhook?.headers || {},
            timeout: config.webhook?.timeout || 5000,
            retries: config.webhook?.retries || 2
          }
        },

        [NOTIFICATION_CHANNELS.EMAIL]: {
          enabled: config.email?.enabled || false,
          priority: NOTIFICATION_PRIORITIES.HIGH,
          batching: false, // Email should be sent immediately
          retry: true,
          config: {
            host: config.email?.host || 'localhost',
            port: config.email?.port || 25,
            secure: Boolean(config.email?.secure),
            from: config.email?.from || 'noreply@example.com',
            to: config.email?.to || [],
            insecureSkipTlsVerify: Boolean(config.email?.insecureSkipTlsVerify),
            auth: {
              user: config.email?.user || '',
              pass: config.email?.pass || ''
            }
          }
        },

        [NOTIFICATION_CHANNELS.CONSOLE]: {
          enabled: false,
          priority: NOTIFICATION_PRIORITIES.LOW,
          batching: false,
          retry: false,
          config: {
            logLevel: 'info',
            includeTimestamp: true,
            colorize: true
          }
        }
      },

      // Notification type configurations
      notificationTypes: {
        [NOTIFICATION_TYPES.ACTION]: {
          enabled: true,
          defaultPriority: NOTIFICATION_PRIORITIES.NORMAL,
          channels: [NOTIFICATION_CHANNELS.EMAIL],
          batching: true,
          conditions: {
            // Only send notifications for important actions
            importantActionsOnly: false,
            excludeActions: ['check_host', 'check_jobs']
          }
        },

        [NOTIFICATION_TYPES.STATUS_CHANGE]: {
          enabled: true,
          defaultPriority: NOTIFICATION_PRIORITIES.HIGH,
          channels: [NOTIFICATION_CHANNELS.EMAIL],
          batching: false, // Send immediately for status changes
          conditions: {
            // Send for all status changes
            sendForAllChanges: true
          }
        },

        [NOTIFICATION_TYPES.ALERT]: {
          enabled: true,
          defaultPriority: NOTIFICATION_PRIORITIES.CRITICAL,
          channels: [NOTIFICATION_CHANNELS.EMAIL],
          batching: false, // Send immediately for alerts
          conditions: {
            // Send for all alert types
            sendForAllAlerts: true
          }
        },

        [NOTIFICATION_TYPES.INFO]: {
          enabled: false,
          defaultPriority: NOTIFICATION_PRIORITIES.LOW,
          channels: [],
          batching: true,
          conditions: {
            // Only send for specific info types
            includeTypes: ['system_startup', 'system_shutdown']
          }
        },

        [NOTIFICATION_TYPES.ERROR]: {
          enabled: true,
          defaultPriority: NOTIFICATION_PRIORITIES.HIGH,
          channels: [NOTIFICATION_CHANNELS.EMAIL],
          batching: false, // Send immediately for errors
          conditions: {
            // Send for all errors
            sendForAllErrors: true
          }
        }
      },

      // Action-specific overrides
      actionOverrides: {
        'monitor_complete': {
          priority: NOTIFICATION_PRIORITIES.HIGH,
          channels: [NOTIFICATION_CHANNELS.EMAIL]
        },
        'host_unavailable': {
          priority: NOTIFICATION_PRIORITIES.CRITICAL,
          channels: [NOTIFICATION_CHANNELS.EMAIL]
        },
        'ERROR': {
          priority: NOTIFICATION_PRIORITIES.HIGH,
          channels: [NOTIFICATION_CHANNELS.EMAIL]
        }
      },

      // Rate limiting
      rateLimiting: {
        enabled: false,
        windowMs: 60000, // 1 minute window
        maxNotifications: 10, // Max 10 notifications per window
        channels: {
          [NOTIFICATION_CHANNELS.WEBHOOK]: {
            enabled: true,
            maxPerWindow: 3
          }
        }
      }
    };
  }

  /**
   * Validate configuration for consistency and required fields
   */
  validateConfig() {
    const errors = [];

    // Notifications are optional: warn instead of failing startup when none is enabled
    const enabledChannels = Object.values(this.config.channels)
      .filter(channel => channel.enabled);

    if (enabledChannels.length === 0) {
      console.warn('[notifications] No notification channel is enabled; notifications will be discarded.');
    }

    // Validate webhook configuration
    if (this.config.channels[NOTIFICATION_CHANNELS.WEBHOOK].enabled) {
      const webhookConfig = this.config.channels[NOTIFICATION_CHANNELS.WEBHOOK].config;
      if (!webhookConfig.urls || webhookConfig.urls.length === 0) {
        errors.push('At least one webhook URL is required when webhook is enabled');
      }
    }

    // Validate email configuration
    if (this.config.channels[NOTIFICATION_CHANNELS.EMAIL].enabled) {
      const emailConfig = this.config.channels[NOTIFICATION_CHANNELS.EMAIL].config;
      if (!emailConfig.to || emailConfig.to.length === 0) {
        errors.push('At least one email recipient is required when email is enabled');
      }
    }

    if (errors.length > 0) {
      throw new Error(`Notification configuration errors:\n${errors.join('\n')}`);
    }
  }

  /**
   * Get configuration for a specific channel
   */
  getChannelConfig(channel) {
    return this.config.channels[channel] || null;
  }

  /**
   * Get configuration for a specific notification type
   */
  getNotificationTypeConfig(type) {
    return this.config.notificationTypes[type] || null;
  }

  /**
   * Get action-specific override configuration
   */
  getActionOverride(action) {
    return this.config.actionOverrides[action] || null;
  }

  /**
   * Check if a notification type is enabled
   */
  isNotificationTypeEnabled(type) {
    const typeConfig = this.getNotificationTypeConfig(type);
    return typeConfig ? typeConfig.enabled : false;
  }

  /**
   * Check if a channel is enabled
   */
  isChannelEnabled(channel) {
    const channelConfig = this.getChannelConfig(channel);
    return channelConfig ? channelConfig.enabled : false;
  }

  /**
   * Get channels for a notification type
   */
  getChannelsForNotificationType(type, action = null) {
    const typeConfig = this.getNotificationTypeConfig(type);
    if (!typeConfig || !typeConfig.enabled) {
      return [];
    }

    // Apply action-specific overrides if applicable
    if (type === NOTIFICATION_TYPES.ACTION && action && this.config.actionOverrides[action]) {
      return this.config.actionOverrides[action].channels || typeConfig.channels;
    }

    return typeConfig.channels || [];
  }

  /**
   * Get priority for a notification
   */
  getNotificationPriority(type, action = null) {
    // Check for action-specific override
    if (action && this.config.actionOverrides[action]) {
      return this.config.actionOverrides[action].priority;
    }

    // Check for type-specific priority
    const typeConfig = this.getNotificationTypeConfig(type);
    if (typeConfig) {
      return typeConfig.defaultPriority;
    }

    // Default priority
    return NOTIFICATION_PRIORITIES.NORMAL;
  }

  /**
   * Check if an action should trigger notifications
   */
  shouldNotifyForAction(action, typeConfig = null) {
    const config = typeConfig || this.getNotificationTypeConfig(NOTIFICATION_TYPES.ACTION);

    if (!config || !config.enabled) {
      return false;
    }

    const conditions = config.conditions || {};

    // Check if only important actions should be notified
    if (conditions.importantActionsOnly) {
      const importantActions = [
        'open_hosts', 'close_hosts', 'monitor_host', 'monitor_complete',
        'host_unavailable', 'host_available_again', 'start_gpfs', 'resolve_event'
      ];
      if (!importantActions.includes(action)) {
        return false;
      }
    }

    // Check if action is in exclude list
    if (conditions.excludeActions && conditions.excludeActions.includes(action)) {
      return false;
    }

    return true;
  }

  /**
   * Check if rate limiting is enabled for a channel
   */
  isRateLimited(channel) {
    if (!this.config.rateLimiting.enabled) {
      return false;
    }

    return this.config.rateLimiting.channels[channel]?.enabled || false;
  }

  /**
   * Get rate limiting configuration for a channel
   */
  getRateLimitConfig(channel) {
    if (!this.isRateLimited(channel)) {
      return null;
    }

    return this.config.rateLimiting.channels[channel];
  }

  /**
   * Get global configuration settings
   */
  getGlobalConfig() {
    return this.config.global;
  }

  /**
   * Update configuration (for runtime changes)
   */
  updateConfig(updates) {
    this.config = this.deepMerge(this.config, updates);
    this.validateConfig();
  }

  /**
   * Deep merge utility for configuration updates
   */
  deepMerge(target, source) {
    const result = { ...target };

    for (const key in source) {
      if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        result[key] = this.deepMerge(target[key] || {}, source[key]);
      } else {
        result[key] = source[key];
      }
    }

    return result;
  }

  /**
   * Export current configuration
   */
  exportConfig() {
    return JSON.parse(JSON.stringify(this.config));
  }

  /**
   * Reset configuration to defaults
   */
  resetToDefaults() {
    this.config = this.loadConfig();
    this.validateConfig();
  }
}

// Create singleton instance
const notificationConfig = new NotificationConfigManager();

export default notificationConfig;
