/* eslint-disable no-useless-escape -- bracketed log parsing */
import fs from 'fs/promises';
import { watch } from 'fs';
import path from 'path';
import config from '../config/server.config.js';

export class LogService {
  /**
   * Get the last n log entries
   * @param {number} n - Number of entries to get
   * @returns {Promise<Array>} - Array of log entries
   */
  async getLastLogEntries(n = 50) {
    try {
      const logFilePath = path.join(config.logs.directory, config.logs.filename);
      
      // Check if log file exists, create empty one if not
      try {
        await fs.access(logFilePath);
      } catch (error) {
        if (error.code === 'ENOENT') {
          // Create log directory if it doesn't exist
          await fs.mkdir(config.logs.directory, { recursive: true });
          // Create empty log file
          await fs.writeFile(logFilePath, '');
          console.log(`Created empty log file: ${logFilePath}`);
          return [];
        }
        throw error;
      }
      
      const logData = await fs.readFile(logFilePath, 'utf-8');
      
      return this.parseLogEntries(logData, n);
    } catch (error) {
      console.error('Error reading log file:', error);
      return [];
    }
  }

  /**
   * Parse log entries from log data
   * @param {string} logData - Log data
   * @param {number} n - Number of entries to get
   * @returns {Array} - Array of log entries
   */
  parseLogEntries(logData, n) {
    return logData
      .trim()
      .split('\n')
      .slice(-n) // Only get last n entries
      .map(line => {
        // New pipe-delimited format: "timestamp | host | action | user | result"
        const pipeMatch = line.match(/^\s*(.+?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*)\s*$/);
        if (pipeMatch) {
          const [, timestamp, host, action, user, result] = pipeMatch;
          return {
            timestamp: timestamp.trim(),
            user: user.trim(),
            action: action.trim(),
            host: host.trim(),
            result: result.trim()
          };
        }

        // Use a more flexible regex: captures the main parts even if the final ']' is missing on the line.
        const match = line.match(/^(.+?) - \[(.*?)\] \[(.*?)\] \[(.*?)\] \[(.*)/);
        if (match) {
          // Groups: 1:timestamp, 2:host, 3:action, 4:user, 5:result (potentially incomplete)
          const [, timestamp, host, action, user, result] = match;
          
          // Use raw timestamp string due to format variations and potential invalid dates
          const rawTimestamp = timestamp.trim();

          return {
            timestamp: rawTimestamp, // Display raw timestamp
            // Trim and clean captured groups
            user: user.trim().replace(/[\[\]"]/g, ''),
            action: action.trim().replace(/[\[\]"]/g, ''),
            host: host.trim().replace(/[\[\]"]/g, ''),
            // Trim result, remove trailing ']' if present, clean internal characters
            result: result.trim().replace(/\]$/, '').replace(/[\[\]"]/g, '').trim()
          };
        }
        // Attempt to match the [SERVER] format as a fallback
        const serverMatch = line.match(/^(.+?) - \[(SERVER)\] \[(.*?)\] \[(.*?)\] \[(.*?)\]$/);
        if (serverMatch) {
           const [, timestamp, host, action, user, result] = serverMatch;
           const rawTimestamp = timestamp.trim();
           return {
             timestamp: rawTimestamp,
             user: user.trim().replace(/[\[\]"]/g, ''),
             action: action.trim().replace(/[\[\]"]/g, ''),
             host: host.trim().replace(/[\[\]"]/g, ''), // Will be "SERVER"
             result: result.trim().replace(/\]$/, '').replace(/[\[\]"]/g, '').trim()
           };
        }
        
        // If no match, return null to filter out this line
        return null;
      })
      .filter(entry => entry !== null)
      .reverse(); // Show newest entries first
  }

  /**
   * Watch the log file for changes
   * @param {function} callback - Callback to call when the log file changes
   * @returns {object} - Watcher object
   */
  watchLogFile(callback) {
    return watch(
      path.join(config.logs.directory, config.logs.filename), 
      callback
    );
  }
}

export default new LogService(); 