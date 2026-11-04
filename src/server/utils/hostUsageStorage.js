import fs from 'fs/promises';
import path from 'path';
import config from '../config/server.config.js';
import { chownIfConfigured } from './fileOwnership.js';

// Host usage storage paths
const HOST_USAGE_DIR = path.join(config.storage.dataDir, 'host-usage');
const CURRENT_HOST_FILE = path.join(HOST_USAGE_DIR, 'current.jsonl');

/**
 * Ensure host usage directories exist with proper permissions
 */
const ensureHostUsageDirs = async () => {
  try {
    await fs.mkdir(HOST_USAGE_DIR, { recursive: true });
    
    // Set proper permissions on directory
    try {
      await chownIfConfigured(HOST_USAGE_DIR, { recursive: true });
      await fs.chmod(HOST_USAGE_DIR, 0o700);
    } catch (permError) {
      console.warn(`Warning: Could not set permissions on host usage directory: ${permError.message}`);
    }
  } catch (error) {
    console.error(`Error creating host usage directories: ${error.message}`);
    throw error;
  }
};

/**
 * Rotate host usage file if it's too large (>50MB)
 */
const rotateHostFileIfNeeded = async () => {
  try {
    const stats = await fs.stat(CURRENT_HOST_FILE);
    const fileSizeMB = stats.size / (1024 * 1024);
    
    if (fileSizeMB > 50) {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const archiveFile = path.join(HOST_USAGE_DIR, `archive-${timestamp}.jsonl`);
      
      // Move current file to archive
      await fs.rename(CURRENT_HOST_FILE, archiveFile);
      
      // Set permissions on archived file
      try {
        await chownIfConfigured(archiveFile);
        await fs.chmod(archiveFile, 0o600);
      } catch (permError) {
        console.warn(`Warning: Could not set permissions on archived host file: ${permError.message}`);
      }
      
      console.log(`Rotated host usage file to: ${archiveFile}`);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Error during host file rotation: ${error.message}`);
    }
  }
};

/**
 * Append host usage snapshot to current file
 * @param {Array} hostStats - Array of host statistics objects
 */
export const appendHostUsageSnapshot = async (hostStats) => {
  try {
    await ensureHostUsageDirs();
    await rotateHostFileIfNeeded();
    
    const timestamp = new Date().toISOString();
    const records = [];
    
    // Convert host stats to JSON Lines format
    for (const host of hostStats) {
      const record = {
        timestamp,
        hostname: host.hostname,
        status: host.status,
        maxJobs: host.maxJobs || 0,
        runningJobs: host.runningJobs || 0,
        utilization: host.utilization || 0
      };
      records.push(JSON.stringify(record));
    }
    
    if (records.length > 0) {
      // Append all records to current file
      await fs.appendFile(CURRENT_HOST_FILE, records.join('\n') + '\n');
      
      // Set permissions on current file
      try {
        await chownIfConfigured(CURRENT_HOST_FILE);
        await fs.chmod(CURRENT_HOST_FILE, 0o600);
      } catch (permError) {
        console.warn(`Warning: Could not set permissions on current host file: ${permError.message}`);
      }
      
      // Host usage data stored silently
    }
    
  } catch (error) {
    console.error(`Error storing host usage snapshot: ${error.message}`);
    throw error;
  }
};

/**
 * Read host usage data from files within a date range
 * @param {Date} startDate - Start date
 * @param {Date} endDate - End date  
 * @returns {Array} Array of host usage records
 */
export const readHostUsageData = async (startDate, endDate) => {
  const records = [];
  
  try {
    // Check if directory exists, if not return empty array
    try {
      await fs.access(HOST_USAGE_DIR);
    } catch (error) {
      // Directory doesn't exist yet, return empty records
      return records;
    }
    
    // Get all host usage files in the directory
    const files = await fs.readdir(HOST_USAGE_DIR);
    const hostFiles = files.filter(f => f.endsWith('.jsonl')).sort();
    
    for (const filename of hostFiles) {
      const filepath = path.join(HOST_USAGE_DIR, filename);
      
      try {
        const content = await fs.readFile(filepath, 'utf8');
        const lines = content.trim().split('\n').filter(line => line.trim());
        
        for (const line of lines) {
          try {
            const record = JSON.parse(line);
            const recordDate = new Date(record.timestamp);
            
            // Filter by date range
            if (recordDate >= startDate && recordDate <= endDate) {
              records.push(record);
            }
          } catch (parseError) {
            console.warn(`Warning: Could not parse line in ${filename}: ${line}`);
          }
        }
      } catch (readError) {
        console.warn(`Warning: Could not read host usage file ${filename}: ${readError.message}`);
      }
    }
  } catch (error) {
    console.error(`Error reading host usage data: ${error.message}`);
    throw error;
  }
  
  return records.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
};

/**
 * Get host usage monitoring status
 * @returns {Object} Status information
 */
export const getHostUsageStatus = async () => {
  try {
    // Check if directory exists, if not return empty status
    try {
      await fs.access(HOST_USAGE_DIR);
    } catch (error) {
      return {
        totalFiles: 0,
        totalSizeMB: 0,
        totalRecords: 0,
        directory: HOST_USAGE_DIR,
        error: 'Directory does not exist yet'
      };
    }
    
    const files = await fs.readdir(HOST_USAGE_DIR);
    const hostFiles = files.filter(f => f.endsWith('.jsonl'));
    
    let totalSize = 0;
    let totalRecords = 0;
    let oldestRecord = null;
    let newestRecord = null;
    
    for (const filename of hostFiles) {
      const filepath = path.join(HOST_USAGE_DIR, filename);
      const stats = await fs.stat(filepath);
      totalSize += stats.size;
      
      // Sample first and last lines to get date range
      try {
        const content = await fs.readFile(filepath, 'utf8');
        const lines = content.trim().split('\n').filter(line => line.trim());
        totalRecords += lines.length;
        
        if (lines.length > 0) {
          const firstRecord = JSON.parse(lines[0]);
          const lastRecord = JSON.parse(lines[lines.length - 1]);
          
          if (!oldestRecord || new Date(firstRecord.timestamp) < new Date(oldestRecord)) {
            oldestRecord = firstRecord.timestamp;
          }
          if (!newestRecord || new Date(lastRecord.timestamp) > new Date(newestRecord)) {
            newestRecord = lastRecord.timestamp;
          }
        }
      } catch (error) {
        // Skip files that can't be read
      }
    }
    
    return {
      totalFiles: hostFiles.length,
      totalSizeMB: Math.round(totalSize / (1024 * 1024) * 100) / 100,
      totalRecords,
      oldestRecord,
      newestRecord,
      directory: HOST_USAGE_DIR
    };
  } catch (error) {
    return {
      error: error.message,
      directory: HOST_USAGE_DIR
    };
  }
};