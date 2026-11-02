/**
 * Notification Templates - Reusable message builders for different notification types
 * Provides consistent formatting across all notification channels
 */

import { NOTIFICATION_TYPES } from './notificationConstants.js';

/**
 * Base template class for consistent notification formatting
 */
export class NotificationTemplate {
  constructor(type, data) {
    this.type = type;
    this.data = data;
    this.timestamp = new Date();
  }

  /**
   * Get formatted title for the notification
   */
  getTitle() {
    return this.constructor.getTitle(this.data);
  }

  /**
   * Get formatted message content
   */
  getContent() {
    return this.constructor.getContent(this.data);
  }

  /**
   * Get metadata for the notification (color, emoji, etc.)
   */
  getMetadata() {
    return this.constructor.getMetadata(this.data);
  }

  /**
   * Get structured data for different channels
   */
  getChannelData(channel) {
    return this.constructor.getChannelData(channel, this.data);
  }
}

/**
 * Action notification template
 * Used for host management actions (open, close, monitor, etc.)
 */
export class ActionNotificationTemplate extends NotificationTemplate {
  static getTitle(data) {
    const { action, isError } = data;
    const actionDesc = this.getActionDescription(action);
    return isError ? `❌ Error: ${actionDesc}` : `✅ ${actionDesc}`;
  }

  static getContent(data) {
    const { action, host, user, result, isError } = data;
    const hosts = Array.isArray(host) ? host : [host];

    return {
      summary: `${this.getActionDescription(action)} by ${user}`,
      details: result,
      hosts: hosts,
      isError
    };
  }

  static getMetadata(data) {
    const { action, isError } = data;
    const emoji = this.getActionEmoji(action, isError);
    const color = this.getActionColor(action, isError);

    return {
      emoji,
      color,
      priority: isError ? 'high' : 'normal'
    };
  }

  static getChannelData(channel, data) {
    const content = this.getContent(data);
    const metadata = this.getMetadata(data);

    switch (channel) {
      case 'webhook':
        return this.getWebhookData(data, content, metadata);
      case 'console':
        return this.getConsoleData(data, content, metadata);
      default:
        return this.getDefaultData(data, content, metadata);
    }
  }


  static getWebhookData(data, content, metadata) {
    const { action, host, user, result } = data;
    const hosts = Array.isArray(host) ? host : [host];

    return {
      timestamp: new Date().toISOString(),
      host: hosts.join(', '),
      action,
      user,
      result,
      severity: metadata.priority,
      source: 'lsf-webmanage',
      server: process.env.HOSTNAME || 'unknown',
      emoji: metadata.emoji,
      color: metadata.color
    };
  }

  static getConsoleData(data, content, metadata) {
    const { action, host, user, result } = data;
    const hosts = Array.isArray(host) ? host : [host];

    return `[${this.formatTimestamp(new Date())}] ${metadata.emoji} ${content.summary} - Host(s): ${hosts.join(', ')}, User: ${user}, Result: ${result}`;
  }

  static getDefaultData(data, content, metadata) {
    return {
      title: this.getTitle(data),
      content: this.getContent(data),
      metadata
    };
  }

  // Helper methods
  static getActionDescription(action) {
    const ACTIONS = {
      open_hosts: 'Host(s) Opened',
      close_hosts: 'Host(s) Closed',
      monitor_host: 'Host Monitoring Started',
      monitor_complete: 'Host Monitoring Complete',
      host_unavailable: 'Host(s) Became Unavailable',
      host_available_again: 'Host(s) Available Again',
      check_host: 'Host Status Checked',
      check_jobs: 'Jobs Checked',
      start_gpfs: 'GPFS Started',
      manage_gpfs: 'GPFS Managed',
      resolve_event: 'Event Resolved',
      update_infiniband: 'Infiniband Updated',
      ERROR: 'Error'
    };

    return ACTIONS[action] || action;
  }

  static getActionEmoji(action, isError) {
    if (isError) return '⚠️';

    const emojis = {
      open_hosts: '🔓',
      close_hosts: '🔒',
      monitor_host: '👁️',
      monitor_complete: '✅',
      host_unavailable: '🚨',
      host_available_again: '✅',
      check_host: '🔍',
      check_jobs: '📋',
      start_gpfs: '▶️',
      manage_gpfs: '⚙️',
      resolve_event: '✅',
      update_infiniband: '🔄'
    };

    return emojis[action] || '📢';
  }

  static getActionColor(action, isError) {
    if (isError) return '#DC2626';

    const colors = {
      open_hosts: '#059669',
      close_hosts: '#D97706',
      monitor_host: '#3B82F6',
      monitor_complete: '#0284C7',
      host_unavailable: '#DC2626',
      host_available_again: '#059669',
      check_host: '#6B7280',
      check_jobs: '#6B7280',
      start_gpfs: '#8B5CF6',
      manage_gpfs: '#8B5CF6',
      resolve_event: '#10B981',
      update_infiniband: '#6B7280'
    };

    return colors[action] || '#6B7280';
  }

  static formatTimestamp(timestamp) {
    return timestamp.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
  }
}

/**
 * Status change notification template
 * Used for host availability changes
 */
export class StatusChangeNotificationTemplate extends NotificationTemplate {
  static getTitle(data) {
    const { changeType, hosts } = data;
    const hostList = Array.isArray(hosts) ? hosts.join(', ') : hosts;
    return changeType === 'unavailable'
      ? `🚨 Host(s) Unavailable: ${hostList}`
      : `✅ Host(s) Available: ${hostList}`;
  }

  static getContent(data) {
    const { changeType, hosts } = data;
    const hostList = Array.isArray(hosts) ? hosts : [hosts];

    return {
      summary: `Host status changed to ${changeType}`,
      changeType,
      hosts: hostList,
      count: hostList.length
    };
  }

  static getMetadata(data) {
    const { changeType } = data;

    return {
      emoji: changeType === 'unavailable' ? '🚨' : '✅',
      color: changeType === 'unavailable' ? '#DC2626' : '#059669',
      priority: changeType === 'unavailable' ? 'high' : 'normal'
    };
  }

  static getChannelData(channel, data) {
    const content = this.getContent(data);
    const metadata = this.getMetadata(data);

    switch (channel) {
      case 'webhook':
        return this.getWebhookData(data, content, metadata);
      case 'console':
        return this.getConsoleData(data, content, metadata);
      default:
        return this.getDefaultData(data, content, metadata);
    }
  }


  static getWebhookData(data, content, metadata) {
    const { changeType, hosts } = data;
    const hostList = Array.isArray(hosts) ? hosts.join(', ') : hosts;

    return {
      timestamp: new Date().toISOString(),
      host: hostList,
      action: changeType,
      user: 'system',
      result: `Host status changed to ${changeType}`,
      severity: metadata.priority,
      source: 'lsf-webmanage',
      server: process.env.HOSTNAME || 'unknown',
      emoji: metadata.emoji,
      color: metadata.color
    };
  }

  static getConsoleData(data, content, metadata) {
    const { changeType, hosts } = data;
    const hostList = Array.isArray(hosts) ? hosts.join(', ') : hosts;

    return `[${this.formatTimestamp(new Date())}] ${metadata.emoji} Host ${changeType}: ${hostList}`;
  }

  static getDefaultData(data, content, metadata) {
    return {
      title: this.getTitle(data),
      content: this.getContent(data),
      metadata
    };
  }

  static formatTimestamp(timestamp) {
    return timestamp.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
  }
}

/**
 * Alert notification template
 * Used for system alerts and errors
 */
export class AlertNotificationTemplate extends NotificationTemplate {
  static getTitle(data) {
    const { alertType } = data;
    return `🚨 ${alertType}`;
  }

  static getContent(data) {
    const { alertType, message, details } = data;

    return {
      summary: `${alertType}: ${message}`,
      alertType,
      message,
      details: details || 'No additional details'
    };
  }

  static getMetadata(data) {
    return {
      emoji: '🚨',
      color: '#DC2626',
      priority: 'critical'
    };
  }

  static getChannelData(channel, data) {
    const content = this.getContent(data);
    const metadata = this.getMetadata(data);

    switch (channel) {
      case 'webhook':
        return this.getWebhookData(data, content, metadata);
      case 'console':
        return this.getConsoleData(data, content, metadata);
      default:
        return this.getDefaultData(data, content, metadata);
    }
  }


  static getWebhookData(data, content, metadata) {
    const { alertType, message, details } = data;

    return {
      timestamp: new Date().toISOString(),
      host: 'system',
      action: 'alert',
      user: 'system',
      result: `${alertType}: ${message}${details ? ` - ${details}` : ''}`,
      severity: 'critical',
      source: 'lsf-webmanage',
      server: process.env.HOSTNAME || 'unknown',
      emoji: metadata.emoji,
      color: metadata.color
    };
  }

  static getConsoleData(data, content, metadata) {
    const { alertType, message, details } = data;

    return `[${this.formatTimestamp(new Date())}] ${metadata.emoji} ${alertType}: ${message}${details ? ` - ${details}` : ''}`;
  }

  static getDefaultData(data, content, metadata) {
    return {
      title: this.getTitle(data),
      content: this.getContent(data),
      metadata
    };
  }

  static formatTimestamp(timestamp) {
    return timestamp.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
  }
}

/**
 * Template factory - creates appropriate template based on notification type
 */
export class NotificationTemplateFactory {
  static createTemplate(type, data) {
    switch (type) {
      case NOTIFICATION_TYPES.ACTION:
        return new ActionNotificationTemplate(type, data);
      case NOTIFICATION_TYPES.STATUS_CHANGE:
        return new StatusChangeNotificationTemplate(type, data);
      case NOTIFICATION_TYPES.ALERT:
        return new AlertNotificationTemplate(type, data);
      default:
        throw new Error(`Unknown notification type: ${type}`);
    }
  }

  static getTemplateClass(type) {
    switch (type) {
      case NOTIFICATION_TYPES.ACTION:
        return ActionNotificationTemplate;
      case NOTIFICATION_TYPES.STATUS_CHANGE:
        return StatusChangeNotificationTemplate;
      case NOTIFICATION_TYPES.ALERT:
        return AlertNotificationTemplate;
      default:
        throw new Error(`Unknown notification type: ${type}`);
    }
  }
}

