/**
 * Notification Channels - Interfaces and implementations for different notification channels
 * Provides a standardized way to add new notification channels
 */

import { NOTIFICATION_CHANNELS, NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationConstants.js';

/**
 * Base Notification Channel Interface
 * All notification channels must implement these methods
 */
export class BaseNotificationChannel {
  constructor(config = {}) {
    this.config = config;
    this.name = this.constructor.name;
    this.enabled = true;
  }

  /**
   * Initialize the channel (connect, authenticate, etc.)
   * @returns {Promise<boolean>} - True if initialization successful
   */
  async initialize() {
    throw new Error('initialize() method must be implemented by subclass');
  }

  /**
   * Send a notification through this channel
   * @param {Object} notification - Notification object with type, data, etc.
   * @param {Object} templateData - Pre-formatted data from templates
   * @returns {Promise<boolean>} - True if sent successfully
   */
  async send(notification, templateData) {
    throw new Error('send() method must be implemented by subclass');
  }

  /**
   * Test the channel connectivity
   * @returns {Promise<boolean>} - True if channel is working
   */
  async test() {
    throw new Error('test() method must be implemented by subclass');
  }

  /**
   * Cleanup resources when shutting down
   * @returns {Promise<void>}
   */
  async cleanup() {
    // Default implementation - override if needed
  }

  /**
   * Get channel-specific configuration schema
   * @returns {Object} - Configuration schema for validation
   */
  getConfigSchema() {
    return {};
  }

  /**
   * Validate configuration for this channel
   * @param {Object} config - Configuration to validate
   * @returns {Object} - Validation result {valid: boolean, errors: string[]}
   */
  validateConfig(config) {
    const schema = this.getConfigSchema();
    const errors = [];

    for (const [key, requirements] of Object.entries(schema)) {
      if (requirements.required && !config[key]) {
        errors.push(`Missing required configuration: ${key}`);
      }

      if (config[key] && requirements.type && typeof config[key] !== requirements.type) {
        errors.push(`Invalid type for ${key}: expected ${requirements.type}, got ${typeof config[key]}`);
      }

      if (config[key] && requirements.pattern && !requirements.pattern.test(config[key])) {
        errors.push(`Invalid format for ${key}: ${requirements.pattern}`);
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

/**
 * Webhook Notification Channel
 */
export class WebhookNotificationChannel extends BaseNotificationChannel {
  constructor(config = {}) {
    super(config);
    this.name = 'webhook';
  }

  async initialize() {
    if (!this.config.urls || this.config.urls.length === 0) {
      throw new Error('Webhook URLs are required');
    }

    // Validate URLs
    for (const url of this.config.urls) {
      try {
        new URL(url);
      } catch (error) {
        throw new Error(`Invalid webhook URL: ${url}`);
      }
    }

    return true;
  }

  async send(notification, templateData) {
    const promises = this.config.urls.map(url =>
      this.sendToWebhook(url, templateData)
    );

    const results = await Promise.allSettled(promises);

    // Check if any succeeded
    const hasSuccess = results.some(result => result.status === 'fulfilled');

    if (!hasSuccess) {
      const errors = results.map((result, index) =>
        `URL ${this.config.urls[index]}: ${result.reason?.message || 'Unknown error'}`
      );
      throw new Error(`All webhook requests failed: ${errors.join('; ')}`);
    }

    return true;
  }

  async sendToWebhook(url, templateData) {
    let attempts = 0;
    const maxAttempts = this.config.retries + 1;

    while (attempts < maxAttempts) {
      try {
        console.log(`Sending webhook to ${url} (attempt ${attempts + 1}/${maxAttempts})`);

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'LSF-WebManage-Notification-Service/1.0',
            ...this.config.headers
          },
          body: JSON.stringify(templateData),
          timeout: this.config.timeout || 5000
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        console.log(`Webhook sent successfully to ${url}`);
        return true;

      } catch (error) {
        attempts++;
        console.error(`Webhook attempt ${attempts} failed for ${url}:`, error.message);

        if (attempts >= maxAttempts) {
          throw error;
        }

        // Exponential backoff
        const delay = Math.pow(2, attempts - 1) * 1000;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  async test() {
    try {
      // Send a test notification to the first URL
      const testData = {
        timestamp: new Date().toISOString(),
        test: true,
        message: 'Test notification from LSF-WebManage'
      };

      await this.sendToWebhook(this.config.urls[0], testData);
      return true;
    } catch (error) {
      console.error('Webhook test failed:', error);
      return false;
    }
  }

  getConfigSchema() {
    return {
      urls: {
        required: true,
        type: 'array',
        minItems: 1
      },
      headers: {
        required: false,
        type: 'object'
      },
      timeout: {
        required: false,
        type: 'number'
      },
      retries: {
        required: false,
        type: 'number'
      }
    };
  }
}

/**
 * Email Notification Channel
 */
export class EmailNotificationChannel extends BaseNotificationChannel {
  constructor(config = {}) {
    super(config);
    this.name = 'email';
    this.transporter = null;
  }

  async initialize() {
    try {
      const nodemailer = await import('nodemailer');

      if (!this.config.to || this.config.to.length === 0) {
        throw new Error('Email recipients are required');
      }

      const transporterConfig = {
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure || false
      };

      if (this.config.auth?.user && this.config.auth?.pass) {
        transporterConfig.auth = this.config.auth;
      }

      this.transporter = nodemailer.createTransporter(transporterConfig);

      // Test connection
      await this.transporter.verify();

      return true;
    } catch (error) {
      console.error('Failed to initialize email channel:', error);
      return false;
    }
  }

  async send(notification, templateData) {
    try {
      if (!this.transporter) {
        throw new Error('Email transporter not initialized');
      }

      const { type, data } = notification;
      const subject = templateData.title || `Notification: ${type}`;
      const html = this.formatEmailContent(templateData);
      const text = this.formatTextContent(templateData);

      const mailOptions = {
        from: this.config.from,
        to: this.config.to,
        subject,
        text,
        html
      };

      const result = await this.transporter.sendMail(mailOptions);

      if (!result.messageId) {
        throw new Error('Email sending failed - no message ID returned');
      }

      return true;
    } catch (error) {
      console.error('Error sending email notification:', error);
      throw error;
    }
  }

  formatEmailContent(templateData) {
    return `
      <html>
        <body>
          <h2>${templateData.title || 'Notification'}</h2>
          <div style="font-family: Arial, sans-serif;">
            ${templateData.content ? `<p>${templateData.content}</p>` : ''}
            <hr>
            <small>Generated by Host Management System</small>
          </div>
        </body>
      </html>
    `;
  }

  formatTextContent(templateData) {
    return templateData.content || 'Notification from Host Management System';
  }

  async test() {
    try {
      if (!this.transporter) {
        return false;
      }

      await this.transporter.verify();
      return true;
    } catch (error) {
      console.error('Email test failed:', error);
      return false;
    }
  }

  async cleanup() {
    if (this.transporter) {
      this.transporter.close();
      this.transporter = null;
    }
  }

  getConfigSchema() {
    return {
      host: {
        required: true,
        type: 'string'
      },
      port: {
        required: true,
        type: 'number'
      },
      secure: {
        required: false,
        type: 'boolean'
      },
      from: {
        required: true,
        type: 'string'
      },
      to: {
        required: true,
        type: 'array',
        minItems: 1
      },
      auth: {
        required: false,
        type: 'object'
      }
    };
  }
}

/**
 * Console Notification Channel
 */
export class ConsoleNotificationChannel extends BaseNotificationChannel {
  constructor(config = {}) {
    super(config);
    this.name = 'console';
  }

  async initialize() {
    // Console channel is always ready
    return true;
  }

  async send(notification, templateData) {
    const { type, priority, timestamp } = notification;
    const prefix = `[${new Date(timestamp).toISOString()}] [${priority}] ${type.toUpperCase()}:`;

    let message = `${prefix} ${templateData.title || 'Notification'}`;

    if (templateData.content) {
      message += ` - ${templateData.content}`;
    }

    console.log(message);
    return true;
  }

  async test() {
    console.log('Console notification channel test');
    return true;
  }

  getConfigSchema() {
    return {
      logLevel: {
        required: false,
        type: 'string'
      },
      colorize: {
        required: false,
        type: 'boolean'
      }
    };
  }
}

/**
 * Channel Factory - Creates channel instances based on configuration
 */
export class NotificationChannelFactory {
  static createChannel(channelType, config = {}) {
    switch (channelType) {
      case NOTIFICATION_CHANNELS.WEBHOOK:
        return new WebhookNotificationChannel(config);
      case NOTIFICATION_CHANNELS.EMAIL:
        return new EmailNotificationChannel(config);
      case NOTIFICATION_CHANNELS.CONSOLE:
        return new ConsoleNotificationChannel(config);
      default:
        throw new Error(`Unknown notification channel type: ${channelType}`);
    }
  }

  static getAvailableChannels() {
    return Object.values(NOTIFICATION_CHANNELS);
  }

  static getChannelClass(channelType) {
    switch (channelType) {
      case NOTIFICATION_CHANNELS.WEBHOOK:
        return WebhookNotificationChannel;
      case NOTIFICATION_CHANNELS.EMAIL:
        return EmailNotificationChannel;
      case NOTIFICATION_CHANNELS.CONSOLE:
        return ConsoleNotificationChannel;
      default:
        throw new Error(`Unknown notification channel type: ${channelType}`);
    }
  }
}

/**
 * Channel Manager - Manages multiple notification channels
 */
export class NotificationChannelManager {
  constructor() {
    this.channels = new Map();
    this.initialized = false;
  }

  /**
   * Initialize all configured channels
   */
  async initializeChannels(config) {
    try {
      for (const [channelType, channelConfig] of Object.entries(config.channels)) {
        if (channelConfig.enabled) {
          const channel = NotificationChannelFactory.createChannel(channelType, channelConfig.config);

          const success = await channel.initialize();
          if (success) {
            this.channels.set(channelType, channel);
            console.log(`Initialized ${channelType} notification channel`);
          } else {
            console.error(`Failed to initialize ${channelType} notification channel`);
          }
        }
      }

      this.initialized = true;
      return true;
    } catch (error) {
      console.error('Error initializing notification channels:', error);
      return false;
    }
  }

  /**
   * Get a specific channel
   */
  getChannel(channelType) {
    return this.channels.get(channelType);
  }

  /**
   * Send notification through specific channel
   */
  async sendThroughChannel(channelType, notification, templateData) {
    const channel = this.getChannel(channelType);
    if (!channel) {
      throw new Error(`Channel ${channelType} not found or not initialized`);
    }

    return await channel.send(notification, templateData);
  }

  /**
   * Test all channels
   */
  async testAllChannels() {
    const results = {};

    for (const [channelType, channel] of this.channels) {
      try {
        results[channelType] = await channel.test();
      } catch (error) {
        console.error(`Error testing ${channelType} channel:`, error);
        results[channelType] = false;
      }
    }

    return results;
  }

  /**
   * Cleanup all channels
   */
  async cleanup() {
    for (const channel of this.channels.values()) {
      try {
        await channel.cleanup();
      } catch (error) {
        console.error(`Error cleaning up ${channel.name} channel:`, error);
      }
    }

    this.channels.clear();
    this.initialized = false;
  }

  /**
   * Get status of all channels
   */
  getChannelStatus() {
    const status = {};

    for (const [channelType, channel] of this.channels) {
      status[channelType] = {
        enabled: channel.enabled,
        initialized: true,
        name: channel.name
      };
    }

    return status;
  }
}

// Create singleton instance
const notificationChannelManager = new NotificationChannelManager();

export default notificationChannelManager;

