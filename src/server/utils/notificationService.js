import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import config from '../config/server.config.js';
import { sendWebhookNotification } from './webhookNotifier.js';
import { NotificationTemplateFactory } from './notificationTemplates.js';
import notificationConfig from './notificationConfig.js';
import { NOTIFICATION_CHANNELS, NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationConstants.js';
// Note: Cannot import logger functions here due to circular dependency
// Logger imports notificationService, so we use console.error for critical errors during initialization

/**
 * Notification Service - Centralized notification management
 * Handles all notification channels (webhook, email, etc.)
 * with unified interface, batching, templates, and error handling
 */

// Notification templates
const NOTIFICATION_TEMPLATES = {
  ACTION: {
    title: (action, isError) => {
      const actionDesc = getActionDescription(action);
      return isError ? `❌ Error: ${actionDesc}` : `✅ ${actionDesc}`;
    },
    format: (data) => {
      const { action, host, user, result, timestamp, isError } = data;
      const hosts = Array.isArray(host) ? host : [host];
      const emoji = getActionEmoji(action, isError);
      const color = getActionColor(action, isError);

      return {
        title: `${emoji} ${getActionDescription(action)}`,
        color,
        fields: [
          { name: 'Performed By', value: user, inline: true },
          { name: 'Time', value: formatTimestamp(timestamp), inline: true },
          { name: 'Host(s)', value: hosts.map(h => `\`${h}\``).join('\n') },
          { name: isError ? 'Error' : 'Status', value: result }
        ]
      };
    }
  },

  STATUS_CHANGE: {
    title: (changeType, hosts) => {
      const hostList = Array.isArray(hosts) ? hosts.join(', ') : hosts;
      return changeType === 'unavailable'
        ? `🚨 Host(s) Unavailable: ${hostList}`
        : `✅ Host(s) Available: ${hostList}`;
    },
    format: (data) => {
      const { changeType, hosts, timestamp } = data;
      const hostList = Array.isArray(hosts) ? hosts : [hosts];

      return {
        title: changeType === 'unavailable' ? '🚨 Host Unavailable' : '✅ Host Available',
        color: changeType === 'unavailable' ? '#DC2626' : '#059669',
        fields: [
          { name: 'Host(s)', value: hostList.map(h => `\`${h}\``).join('\n') },
          { name: 'Status Change', value: changeType === 'unavailable' ? 'Became Unavailable' : 'Now Available' },
          { name: 'Time', value: formatTimestamp(timestamp), inline: true }
        ]
      };
    }
  },

  ALERT: {
    title: (alertType, details) => `🚨 ${alertType}: ${details}`,
    format: (data) => {
      const { alertType, message, details, timestamp } = data;

      return {
        title: `🚨 ${alertType}`,
        color: '#DC2626',
        fields: [
          { name: 'Message', value: message },
          { name: 'Details', value: details || 'No additional details' },
          { name: 'Time', value: formatTimestamp(timestamp), inline: true }
        ]
      };
    }
  }
};

// Notification queue for batching
let notificationQueue = [];
let isProcessingQueue = false;
const BATCH_DELAY = 1000; // 1 second batching delay

/**
 * Notification Service Class
 */
class NotificationService {
  constructor() {
    this.config = notificationConfig;
    this.notificationHistory = new Map();
    this.maxHistorySize = this.config.getGlobalConfig().history.maxEntries;
    this.loadNotificationHistory();
  }

  /**
   * Get list of enabled notification channels
   */
  getEnabledChannels() {
    return Object.keys(NOTIFICATION_CHANNELS)
      .filter(channel => this.config.isChannelEnabled(NOTIFICATION_CHANNELS[channel]))
      .map(channel => NOTIFICATION_CHANNELS[channel]);
  }

  /**
   * Send a notification through all enabled channels
   */
  async sendNotification(type, data, priority = null, channels = null) {
    const notificationId = this.generateNotificationId();
    const timestamp = new Date();

    // Use configuration to determine priority if not provided
    const finalPriority = priority || this.config.getNotificationPriority(type, data?.action);

    // Use configuration to determine channels if not provided
    const finalChannels = channels || this.config.getChannelsForNotificationType(type, data?.action);

    // Check if this notification type is enabled
    if (!this.config.isNotificationTypeEnabled(type)) {
      return null;
    }

    // For action notifications, check if this specific action should be notified
    if (type === NOTIFICATION_TYPES.ACTION && !this.config.shouldNotifyForAction(data?.action)) {
      return null;
    }

    const notification = {
      id: notificationId,
      type,
      data,
      priority: finalPriority,
      timestamp,
      channels: finalChannels,
      status: 'pending'
    };

    // Store in history
    this.addToHistory(notification);

    // Check global batching configuration
    const globalConfig = this.config.getGlobalConfig();
    const shouldBatch = globalConfig.batching.enabled &&
      (finalPriority < NOTIFICATION_PRIORITIES.HIGH || type === NOTIFICATION_TYPES.ACTION);

    if (!shouldBatch) {
      return this.processNotification(notification);
    }

    // For normal priority, add to queue for batching
    notificationQueue.push(notification);

    if (!isProcessingQueue) {
      setTimeout(() => this.processNotificationQueue(), globalConfig.batching.delay);
    }

    return notificationId;
  }

  /**
   * Process notification queue (batching)
   */
  async processNotificationQueue() {
    if (isProcessingQueue || notificationQueue.length === 0) return;

    isProcessingQueue = true;

    try {
      const globalConfig = this.config.getGlobalConfig();
      const maxBatchSize = globalConfig.batching.maxBatchSize;

      // Process in batches if configured
      if (maxBatchSize > 0 && notificationQueue.length > maxBatchSize) {
        for (let i = 0; i < notificationQueue.length; i += maxBatchSize) {
          const batch = notificationQueue.slice(i, i + maxBatchSize);
          await this.processBatch(batch);
        }
      } else {
        await this.processBatch(notificationQueue);
      }

      notificationQueue = [];
    } catch (error) {
      console.error('Error processing notification queue:', error);
    } finally {
      isProcessingQueue = false;
    }
  }

  /**
   * Process a batch of notifications
   */
  async processBatch(notifications) {
    // Group notifications by type for better batching
    const groupedNotifications = this.groupNotifications(notifications);

    for (const [groupKey, notifications] of groupedNotifications) {
      await this.processGroupedNotifications(groupKey, notifications);
    }
  }

  /**
   * Group notifications for batching
   */
  groupNotifications(notifications) {
    const groups = new Map();

    for (const notification of notifications) {
      const key = `${notification.type}_${notification.priority}`;

      if (!groups.has(key)) {
        groups.set(key, []);
      }

      groups.get(key).push(notification);
    }

    return groups;
  }

  /**
   * Process grouped notifications
   */
  async processGroupedNotifications(groupKey, notifications) {
    const [type, priority] = groupKey.split('_');

    // For action notifications, batch similar actions
    if (type === NOTIFICATION_TYPES.ACTION && notifications.length > 1) {
      await this.sendBatchedActionNotification(notifications);
    } else {
      // Process each notification individually
      for (const notification of notifications) {
        await this.processNotification(notification);
      }
    }
  }

  /**
   * Send batched action notification
   */
  async sendBatchedActionNotification(notifications) {
    const firstNotification = notifications[0];
    const action = firstNotification.data.action;
    const isError = firstNotification.data.isError;

    // Group by user and action type
    const userGroups = new Map();

    for (const notification of notifications) {
      const user = notification.data.user;
      if (!userGroups.has(user)) {
        userGroups.set(user, []);
      }
      userGroups.get(user).push(notification);
    }

    // Send one notification per user with batched hosts
    for (const [user, userNotifications] of userGroups) {
      const allHosts = userNotifications.flatMap(n => Array.isArray(n.data.host) ? n.data.host : [n.data.host]);
      const uniqueHosts = [...new Set(allHosts)];

      const batchedData = {
        ...firstNotification.data,
        host: uniqueHosts.join(' '), // Convert array to space-separated string
        result: `Batch operation: ${userNotifications.length} actions processed`,
        batchedCount: userNotifications.length
      };

      await this.processNotification({
        ...firstNotification,
        data: batchedData
      });
    }
  }

  /**
   * Process a single notification
   */
  async processNotification(notification) {
    try {
      notification.status = 'processing';
      this.updateNotificationHistory(notification);

      const promises = [];

      // Send to each enabled channel
      for (const channel of notification.channels) {
        if (!notificationConfig.isChannelEnabled(channel)) {
          continue;
        }
        const promise = this.sendToChannel(channel, notification);
        promises.push(promise);
      }

      const results = await Promise.allSettled(promises);
      const failed = results.find(result => result.status === 'rejected');

      if (failed) {
        notification.status = 'failed';
        notification.error = failed.reason?.message || String(failed.reason);
        this.updateNotificationHistory(notification);
        return;
      }

      notification.status = 'sent';
      this.updateNotificationHistory(notification);

    } catch (error) {
      console.error('Error processing notification:', error);
      notification.status = 'failed';
      notification.error = error.message;
      this.updateNotificationHistory(notification);
    }
  }

  /**
   * Send notification to specific channel
   */
  async sendToChannel(channel, notification) {
    try {
      switch (channel) {
        case NOTIFICATION_CHANNELS.WEBHOOK:
          await this.sendWebhookNotification(notification);
          break;

        case NOTIFICATION_CHANNELS.EMAIL:
          await this.sendEmailNotification(notification);
          break;

        case NOTIFICATION_CHANNELS.CONSOLE:
          this.sendConsoleNotification(notification);
          break;

        default:
          throw new Error(`Unknown notification channel: ${channel}`);
      }
    } catch (error) {
      console.error(`Error sending ${channel} notification:`, error);
      throw error;
    }
  }

  /**
   * Send webhook notification
   */
  async sendWebhookNotification(notification) {
    const { type, data, timestamp } = notification;

    let host, action, user, result;

    if (type === NOTIFICATION_TYPES.ACTION) {
      ({ host, action, user, result } = data);
      await sendWebhookNotification(host, action, user, result, timestamp);
    } else if (type === NOTIFICATION_TYPES.STATUS_CHANGE) {
      const { changeType, hosts } = data;
      const hostList = Array.isArray(hosts) ? hosts.join(' ') : hosts;
      await sendWebhookNotification(hostList, changeType, 'system', `Host status changed to ${changeType}`, timestamp);
    } else if (type === NOTIFICATION_TYPES.ALERT) {
      const { alertType, message } = data;
      await sendWebhookNotification('system', 'alert', 'system', `${alertType}: ${message}`, timestamp);
    }
  }

  async sendEmailNotification(notification) {
    const emailConfig = this.config.getChannelConfig(NOTIFICATION_CHANNELS.EMAIL)?.config;
    if (!emailConfig) {
      throw new Error('Email notification channel is not configured');
    }

    const recipients = normalizeRecipients(emailConfig.to);
    if (recipients.length === 0) {
      throw new Error('Email recipients are required');
    }

    const transporterConfig = {
      host: emailConfig.host,
      port: emailConfig.port,
      secure: Boolean(emailConfig.secure),
      tls: {
        rejectUnauthorized: !emailConfig.insecureSkipTlsVerify
      }
    };

    if (emailConfig.user && emailConfig.pass) {
      transporterConfig.auth = { user: emailConfig.user, pass: emailConfig.pass };
    }

    const transporter = nodemailer.createTransport(transporterConfig);
    const email = formatEmailNotification(notification);

    await transporter.sendMail({
      from: emailConfig.from,
      to: recipients.join(', '),
      subject: email.subject,
      text: email.text
    });
  }

  /**
   * Send console notification (logs to file only, not terminal)
   * Note: This method is called by the logger, so we avoid logging here to prevent circular dependency
   */
  sendConsoleNotification(notification) {
    const { type, data, timestamp, priority } = notification;

    let message = `[${formatTimestamp(timestamp)}] [${priority}] ${type.toUpperCase()}:`;

    if (type === NOTIFICATION_TYPES.ACTION) {
      const { action, host, user, result } = data;
      message += ` ${getActionDescription(action)} - Host: ${host}, User: ${user}, Result: ${result}`;
    } else if (type === NOTIFICATION_TYPES.STATUS_CHANGE) {
      const { changeType, hosts } = data;
      const hostList = Array.isArray(hosts) ? hosts.join(', ') : hosts;
      message += ` Host ${changeType}: ${hostList}`;
    } else if (type === NOTIFICATION_TYPES.ALERT) {
      const { alertType, message: alertMessage } = data;
      message += ` ${alertType}: ${alertMessage}`;
    }

    // Write directly to detailed log file to avoid circular dependency
    try {
      const logFile = path.join(config.logs.directory, 'detailed.log');
      const logDir = path.dirname(logFile);
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }
      const logTimestamp = new Date().toISOString();
      fs.appendFileSync(logFile, `${logTimestamp} | DEBUG | ${message}\n`);
    } catch (error) {
      // Fallback to console.error only for critical file write errors
      console.error('Failed to write console notification to log file:', error.message);
    }
  }

  /**
   * Generate unique notification ID
   */
  generateNotificationId() {
    return `notif_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Add notification to history
   */
  addToHistory(notification) {
    if (this.notificationHistory.size >= this.maxHistorySize) {
      // Remove oldest entries
      const entries = Array.from(this.notificationHistory.entries());
      const toRemove = entries.slice(0, Math.floor(this.maxHistorySize * 0.1));
      toRemove.forEach(([key]) => this.notificationHistory.delete(key));
    }

    this.notificationHistory.set(notification.id, notification);
  }

  /**
   * Update notification in history
   */
  updateNotificationHistory(notification) {
    this.notificationHistory.set(notification.id, notification);
    this.saveNotificationHistory();
  }

  /**
   * Load notification history from file
   */
  loadNotificationHistory() {
    try {
      const historyFile = path.join(config.logs.directory, 'notification-history.json');
      if (fs.existsSync(historyFile)) {
        const data = fs.readFileSync(historyFile, 'utf8');
        const history = JSON.parse(data);

        // Convert back to Map
        this.notificationHistory = new Map(Object.entries(history));
        // Silently loaded - no need to log during initialization
      }
    } catch (error) {
      // Use console.error for critical initialization errors (circular dependency prevents using logError)
      console.error('Error loading notification history:', error.message);
    }
  }

  /**
   * Save notification history to file
   */
  saveNotificationHistory() {
    try {
      const historyFile = path.join(config.logs.directory, 'notification-history.json');
      const historyObj = Object.fromEntries(this.notificationHistory);
      fs.writeFileSync(historyFile, JSON.stringify(historyObj, null, 2));
    } catch (error) {
      // Use console.error for critical file write errors (circular dependency prevents using logError)
      console.error('Error saving notification history:', error.message);
    }
  }

  /**
   * Get notification history
   */
  getNotificationHistory(limit = 100) {
    const entries = Array.from(this.notificationHistory.values())
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    return entries.slice(0, limit);
  }

  /**
   * Get notification statistics
   */
  getNotificationStats() {
    const stats = {
      total: this.notificationHistory.size,
      byType: {},
      byStatus: {},
      byChannel: {},
      recent: this.getNotificationHistory(10)
    };

    for (const notification of this.notificationHistory.values()) {
      // Count by type
      stats.byType[notification.type] = (stats.byType[notification.type] || 0) + 1;

      // Count by status
      stats.byStatus[notification.status] = (stats.byStatus[notification.status] || 0) + 1;

      // Count by channel
      for (const channel of notification.channels) {
        stats.byChannel[channel] = (stats.byChannel[channel] || 0) + 1;
      }
    }

    return stats;
  }
}

// Helper functions (imported from actions.js)
function getActionDescription(action) {
  const ACTIONS = {
    open_hosts: { description: 'Host(s) Opened' },
    close_hosts: { description: 'Host(s) Closed' },
    monitor_host: { description: 'Host Monitoring Started' },
    monitor_complete: { description: 'Host Monitoring Complete' },
    host_unavailable: { description: 'Host(s) Became Unavailable' },
    host_available_again: { description: 'Host(s) Available Again' },
    ERROR: { description: 'Error' }
  };

  return ACTIONS[action]?.description || action;
}

function getActionEmoji(action, isError) {
  if (isError) return '⚠️';

  const emojis = {
    open_hosts: '🔓',
    close_hosts: '🔒',
    monitor_host: '👁️',
    monitor_complete: '✅',
    host_unavailable: '🚨',
    host_available_again: '✅'
  };

  return emojis[action] || '📢';
}

function getActionColor(action, isError) {
  if (isError) return '#DC2626';

  const colors = {
    open_hosts: '#059669',
    close_hosts: '#D97706',
    monitor_host: '#3B82F6',
    monitor_complete: '#0284C7',
    host_unavailable: '#DC2626',
    host_available_again: '#059669'
  };

  return colors[action] || '#6B7280';
}

function formatTimestamp(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function formatEmailTimestamp(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: 'full',
    timeStyle: 'long'
  });
}

function capitalizeFirstLetter(value) {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function normalizeRecipients(value) {
  if (Array.isArray(value)) {
    return value.map(recipient => String(recipient).trim()).filter(Boolean);
  }

  return String(value || '')
    .split(',')
    .map(recipient => recipient.trim())
    .filter(Boolean);
}

function normalizeHosts(value) {
  if (Array.isArray(value)) {
    return value.map(host => String(host).replace(/^"(.*)"$/, '$1')).filter(Boolean);
  }

  return String(value || '')
    .split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .filter(Boolean)
    .map(host => host.replace(/^"(.*)"$/, '$1'));
}

function trimSuccessPrefix(result) {
  const text = String(result || '');
  return text.startsWith('SUCCESS - ') ? text.substring(10) : text;
}

function getEmailActionData(notification) {
  const { type, data } = notification;

  if (type === NOTIFICATION_TYPES.ACTION) {
    return {
      action: data.action,
      hosts: normalizeHosts(data.host),
      user: data.user,
      result: data.result,
      isError: data.isError
    };
  }

  if (type === NOTIFICATION_TYPES.STATUS_CHANGE) {
    const action = data.changeType === 'unavailable' ? 'host_unavailable' : 'host_available_again';
    const hosts = normalizeHosts(data.hosts);
    return {
      action,
      hosts,
      user: 'system',
      result: `Host(s) ${data.changeType}: ${hosts.join(' ')}`,
      isError: data.changeType === 'unavailable'
    };
  }

  if (type === NOTIFICATION_TYPES.ALERT || type === NOTIFICATION_TYPES.ERROR) {
    return {
      action: 'ERROR',
      hosts: ['system'],
      user: 'system',
      result: data.message || data.details || 'System alert',
      isError: true
    };
  }

  return {
    action: type,
    hosts: ['system'],
    user: 'system',
    result: data?.message || 'Notification',
    isError: false
  };
}

function formatEmailNotification(notification) {
  const { action, hosts, user, result, isError } = getEmailActionData(notification);
  const actionDescription = getActionDescription(action);
  const hostLabel = hosts.join(' ') || 'system';
  const formattedUser = capitalizeFirstLetter(String(user || 'system').replace(/^"(.*)"$/, '$1'));
  const cleanStatus = trimSuccessPrefix(result);
  const subject = isError
    ? `[Host Management] ERROR: ${actionDescription} - ${hostLabel}`
    : `[Host Management] ${actionDescription} - ${hostLabel}`;
  const hostList = hosts.map(host => `  - ${host}`).join('\n');

  return {
    subject,
    text: `Host Management System Notification
==================================

Action:     ${actionDescription}
Performed:  ${formatEmailTimestamp(notification.timestamp)}
By User:    ${formattedUser}
Host(s):
${hostList}
Status:     ${cleanStatus}

--
LSF WebManage
${config.server?.baseUrl || ''}`
  };
}

// Create singleton instance
const notificationService = new NotificationService();

// Export the service and helper functions
export default notificationService;
export {
  NOTIFICATION_PRIORITIES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  formatTimestamp
};
