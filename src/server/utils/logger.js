import fs from 'fs';
import path from 'path';
import config from '../config/server.config.js';
import notificationService, { NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationService.js';

const LOG_LEVELS = {
  ERROR: 0,
  WARN: 1,
  INFO: 2,
  DEBUG: 3
};

// Set log level based on environment (default to INFO in production)
const CURRENT_LOG_LEVEL = process.env.LOG_LEVEL ?
  LOG_LEVELS[process.env.LOG_LEVEL.toUpperCase()] :
  LOG_LEVELS.INFO;

// Log file for detailed logging
const DETAILED_LOG_FILE = path.join(config.logs.directory, 'detailed.log');

/**
 * Enhanced logging with level control
 * @param {string} level - Log level (ERROR, WARN, INFO, DEBUG)
 * @param {string} message - Message to log
 * @param {*} data - Optional additional data
 */
export const log = (level, message, data = null) => {
  const levelNum = LOG_LEVELS[level.toUpperCase()] ?? LOG_LEVELS.INFO;
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${level.toUpperCase()}]`;

  // Always write to file (detailed logging)
  writeToFile(level, message, data, timestamp);

  // Console output: Only WARN and ERROR levels
  if (levelNum <= LOG_LEVELS.WARN) {
    if (data) {
      console.log(`${prefix} ${message}`, data);
    } else {
      console.log(`${prefix} ${message}`);
    }
  }
};

/**
 * Write log entry to detailed log file (all levels)
 * @param {string} level - Log level
 * @param {string} message - Message to log
 * @param {*} data - Optional additional data
 * @param {string} timestamp - ISO timestamp
 */
const writeToFile = (level, message, data, timestamp) => {
  try {
    const logEntry = data
      ? `${timestamp} | ${level.toUpperCase()} | ${message} | ${JSON.stringify(data)}\n`
      : `${timestamp} | ${level.toUpperCase()} | ${message}\n`;

    // Ensure log directory exists
    const logDir = path.dirname(DETAILED_LOG_FILE);
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }

    fs.appendFileSync(DETAILED_LOG_FILE, logEntry);
  } catch (error) {
    // Fallback to console if file writing fails
    console.error('Failed to write to detailed log file:', error.message);
  }
};

/**
 * Log only state-modifying actions (not read-only status checks)
 * @param {string} host - Target host
 * @param {string} action - Action performed
 * @param {string} username - User who performed the action
 * @param {string} result - Result message
 * @param {boolean} forceEmail - Force email notification (deprecated)
 */
export const logAction = async (host, action, username, result, forceEmail = false) => {
  const timestamp = new Date().toISOString();
  const logDir = config.logs.directory;
  const logFile = path.join(logDir, config.logs.filename);

  // Ensure log directory exists
  try {
    await fs.promises.mkdir(logDir, { recursive: true });
  } catch (error) {
    logError('Failed to create log directory:', error.message);
    return;
  }

  const sanitize = (value) => String(value ?? '').replace(/[\r\n]+/g, ' ');
  const logEntry = `${timestamp} | ${sanitize(host)} | ${sanitize(action)} | ${sanitize(username)} | ${sanitize(result)}\n`;

  try {
    // Write to action log file (for action history)
    await fs.promises.appendFile(logFile, logEntry);

    // Also write to detailed log file (all levels)
    writeToFile('ACTION', `${action.toUpperCase()}: ${host} by ${username} - ${result}`);

    // Send notifications using the new notification service
    if (config.logs.actionsToLog.includes(action)) {
      // Determine notification priority based on action type
      const priority = result.includes('ERROR') ? NOTIFICATION_PRIORITIES.HIGH : NOTIFICATION_PRIORITIES.NORMAL;

      await notificationService.sendNotification(
        NOTIFICATION_TYPES.ACTION,
        {
          action,
          host,
          user: username,
          result,
          isError: result.includes('ERROR')
        },
        priority
      );
    }

  } catch (error) {
    logError('Failed to write to log file:', error.message);
  }
};

// Convenience methods
export const logError = (message, data) => log('ERROR', message, data);
export const logWarn = (message, data) => log('WARN', message, data);
export const logInfo = (message, data) => log('INFO', message, data);
export const logDebug = (message, data) => log('DEBUG', message, data);