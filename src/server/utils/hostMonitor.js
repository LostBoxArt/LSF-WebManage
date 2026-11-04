import { executeShellCommand } from './shell.js';
import notificationService, { NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationService.js';
import config from '../config/server.config.js';
import fs from 'fs';
import path from 'path';

const AVAILABILITY_STATE_FILE = path.join(config.storage?.dataDir || path.join(process.cwd(), 'data'), 'availability-state.json');
const AVAILABILITY_STATE_DIR = path.dirname(AVAILABILITY_STATE_FILE);

// Store the last known unavailable hosts to detect changes
let lastUnavailableHosts = new Set();

const loadAvailabilityState = () => {
  try {
    if (!fs.existsSync(AVAILABILITY_STATE_FILE)) {
      return;
    }
    const raw = fs.readFileSync(AVAILABILITY_STATE_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (Array.isArray(data.unavailableHosts)) {
      lastUnavailableHosts = new Set(data.unavailableHosts);
    }
  } catch (error) {
    console.warn('Failed to load availability state:', error?.message || error);
  }
};

const saveAvailabilityState = () => {
  try {
    fs.mkdirSync(AVAILABILITY_STATE_DIR, { recursive: true });
    const payload = {
      timestamp: new Date().toISOString(),
      unavailableHosts: Array.from(lastUnavailableHosts)
    };
    const tmpFile = AVAILABILITY_STATE_FILE + '.tmp';
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, AVAILABILITY_STATE_FILE);
    fs.chmodSync(AVAILABILITY_STATE_FILE, 0o600);
  } catch (error) {
    console.warn('Failed to save availability state:', error?.message || error);
  }
};

// Load persisted state on startup so availability monitoring survives restarts
loadAvailabilityState();
let isMonitoringActive = false;
let monitoringInterval = null;
let monitoringIntervalMs = null;
const DEFAULT_MONITORING_INTERVAL = 5 * 60 * 1000; // 5 minutes in milliseconds

/**
 * Check for unavailable hosts and notify if any new host becomes unavailable
 * @returns {Promise<void>}
 */
export const checkHostAvailability = async () => {
  try {
    // Get list of unavailable hosts
    const output = await executeShellCommand('check_unavailable_hosts');
    
    // Parse the output to extract host names
    const currentUnavailableHosts = new Set();
    
    if (!output.includes('No unavailable hosts found')) {
      const lines = output.split('\n');
      for (const line of lines) {
        if (line.includes('unavail')) {
          const host = line.split(/\s+/)[0]; // Extract host name from first column
          if (host) {
            currentUnavailableHosts.add(host);
          }
        }
      }
    }
    
    // Compare with previous state to find newly unavailable hosts
    const newlyUnavailableHosts = [...currentUnavailableHosts].filter(host => !lastUnavailableHosts.has(host));

    // Find hosts that became available again BEFORE updating lastUnavailableHosts
    const nowAvailableHosts = [...lastUnavailableHosts].filter(host => !currentUnavailableHosts.has(host));
    
    // If any new host becomes unavailable, send notification
    if (newlyUnavailableHosts.length > 0) {
      console.log(`Detected ${newlyUnavailableHosts.length} newly unavailable hosts: ${newlyUnavailableHosts.join(', ')}`);

      // Send notification using the new service
      await notificationService.sendNotification(
        NOTIFICATION_TYPES.STATUS_CHANGE,
        {
          changeType: 'unavailable',
          hosts: newlyUnavailableHosts
        },
        NOTIFICATION_PRIORITIES.CRITICAL
      );
    }
    
    // Update the last known state and persist it
    lastUnavailableHosts = currentUnavailableHosts;
    saveAvailabilityState();
    
    if (nowAvailableHosts.length > 0) {
      console.log(`Detected ${nowAvailableHosts.length} hosts now available again: ${nowAvailableHosts.join(', ')}`);

      // Send notification using the new service
      await notificationService.sendNotification(
        NOTIFICATION_TYPES.STATUS_CHANGE,
        {
          changeType: 'available',
          hosts: nowAvailableHosts
        },
        NOTIFICATION_PRIORITIES.HIGH
      );
    }
    
  } catch (error) {
    console.error('Error checking host availability:', error);
  }
};

/**
 * Start the automatic host availability monitoring
 * @param {number} interval - Interval in milliseconds (default 5 minutes)
 * @returns {boolean} - Whether monitoring was started
 */
export const startHostMonitoring = (interval = DEFAULT_MONITORING_INTERVAL) => {
  const requestedInterval = Number(interval);
  const safeInterval = Number.isFinite(requestedInterval) && requestedInterval >= 60000
    ? Math.min(requestedInterval, 24 * 60 * 60 * 1000)
    : DEFAULT_MONITORING_INTERVAL;
  interval = safeInterval;

  if (isMonitoringActive) {
    console.log('Host availability monitoring is already active');
    return false;
  }
  
  console.log(`Starting host availability monitoring with ${interval / 60000} minute interval`);
  
  // Run an initial check immediately
  checkHostAvailability().catch(err => {
    console.error('Error during initial host availability check:', err);
  });
  
  monitoringIntervalMs = interval;

  // Set up periodic monitoring
  monitoringInterval = setInterval(checkHostAvailability, interval);
  isMonitoringActive = true;
  
  return true;
};

/**
 * Stop the automatic host availability monitoring
 * @returns {boolean} - Whether monitoring was stopped
 */
export const stopHostMonitoring = () => {
  if (!isMonitoringActive) {
    console.log('Host availability monitoring is not active');
    return false;
  }
  
  console.log('Stopping host availability monitoring');
  
  if (monitoringInterval) {
    clearInterval(monitoringInterval);
    monitoringInterval = null;
    monitoringIntervalMs = null;
  }
  
  isMonitoringActive = false;
  return true;
};

/**
 * Get the current monitoring status
 * @returns {Object} - Status object
 */
export const getMonitoringStatus = () => {
  return {
    active: isMonitoringActive,
    interval: isMonitoringActive ? monitoringIntervalMs : 0, // Milliseconds, as documented
    lastUnavailableCount: lastUnavailableHosts.size,
    lastUnavailableHosts: Array.from(lastUnavailableHosts)
  };
}; 
