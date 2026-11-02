import fs from 'fs/promises';
import path from 'path';
import config from '../config/server.config.js';
import { chownIfConfigured } from './fileOwnership.js';
import { getCachedUserLabs } from './labCache.js';

// Job usage data directory
const JOB_USAGE_DIR = path.join(config.storage.dataDir, 'reports');
const REPORTS_DIR = path.join(JOB_USAGE_DIR, 'generated');
const CURRENT_FILE = path.join(JOB_USAGE_DIR, 'job-usage.jsonl');

/**
 * Ensure job usage directories exist with proper permissions
 */
export const ensureJobUsageDirs = async () => {
  try {
    // Create main directory
    await fs.mkdir(JOB_USAGE_DIR, { recursive: true });
    
    // Create reports subdirectory
    await fs.mkdir(REPORTS_DIR, { recursive: true });
    
    // Set proper permissions (optional ownership via FILE_OWNER/FILE_GROUP)
    try {
      await chownIfConfigured(JOB_USAGE_DIR, { recursive: true });
      await fs.chmod(JOB_USAGE_DIR, 0o775);
      await fs.chmod(REPORTS_DIR, 0o775);
    } catch (permError) {
      console.warn(`Warning: Could not set permissions on job usage directory: ${permError.message}`);
    }
    
  } catch (error) {
    console.error(`Error creating job usage directories: ${error.message}`);
    throw error;
  }
};

/**
 * Get current month filename
 */
const getCurrentMonthFile = () => {
  const now = new Date();
  const monthString = now.toISOString().slice(0, 7); // YYYY-MM
  return path.join(JOB_USAGE_DIR, `job-usage-${monthString}.jsonl`);
};

/**
 * Rotate current file to monthly archive if needed
 */
const rotateFileIfNeeded = async () => {
  try {
    const stats = await fs.stat(CURRENT_FILE);
    const fileDate = new Date(stats.mtime);
    const now = new Date();
    
    // If file is from a different month, rotate it
    if (fileDate.getMonth() !== now.getMonth() || fileDate.getFullYear() !== now.getFullYear()) {
      const monthString = fileDate.toISOString().slice(0, 7);
      const archiveFile = path.join(JOB_USAGE_DIR, `job-usage-${monthString}.jsonl`);
      
      // Move current file to archive
      await fs.rename(CURRENT_FILE, archiveFile);
      console.log(`Rotated job usage file to: ${archiveFile}`);
      
      // Set permissions on archived file
      try {
        await chownIfConfigured(archiveFile);
        await fs.chmod(archiveFile, 0o664);
      } catch (permError) {
        console.warn(`Warning: Could not set permissions on archived file: ${permError.message}`);
      }
    }
  } catch (error) {
    // File doesn't exist yet, which is fine
    if (error.code !== 'ENOENT') {
      console.error(`Error during file rotation: ${error.message}`);
    }
  }
};

/**
 * Append job usage snapshot to current file
 * @param {Object} userStats - User statistics object {username: {total, running, pending}}
 */
export const appendJobUsageSnapshot = async (userStats) => {
  try {
    await ensureJobUsageDirs();
    await rotateFileIfNeeded();
    
    const timestamp = new Date().toISOString();
    const records = [];
    
    // Get lab information for all users efficiently using cache
    const usernames = Object.keys(userStats);
    const userLabs = await getCachedUserLabs(usernames);
    
    // Convert user stats to JSON Lines format with cached lab data
    for (const [username, stats] of Object.entries(userStats)) {
      const record = {
        timestamp,
        username,
        lab: userLabs[username] || 'unknown',
        total: stats.total || 0,
        running: stats.running || 0,
        pending: stats.pending || 0
      };
      records.push(JSON.stringify(record));
    }
    
    if (records.length > 0) {
      // Append all records to current file
      await fs.appendFile(CURRENT_FILE, records.join('\n') + '\n');
      
      // Set permissions on current file
      try {
        await chownIfConfigured(CURRENT_FILE);
        await fs.chmod(CURRENT_FILE, 0o664);
      } catch (permError) {
        console.warn(`Warning: Could not set permissions on current file: ${permError.message}`);
      }
      
      // Job usage data stored silently
    }
    
  } catch (error) {
    console.error(`Error storing job usage snapshot: ${error.message}`);
    throw error;
  }
};

/**
 * Read job usage data from files within a date range
 * @param {Date} startDate - Start date
 * @param {Date} endDate - End date  
 * @returns {Array} Array of job usage records
 */
export const readJobUsageData = async (startDate, endDate) => {
  try {
    await ensureJobUsageDirs();
    
    const files = [];
    const records = [];
    
    // Get list of all job usage files
    const dirContents = await fs.readdir(JOB_USAGE_DIR);
    const jobUsageFiles = dirContents.filter(file => file.startsWith('job-usage') && file.endsWith('.jsonl'));
    
    // Add current file if it exists
    try {
      await fs.access(CURRENT_FILE);
      jobUsageFiles.push(path.basename(CURRENT_FILE));
    } catch (error) {
      // Current file doesn't exist, which is fine
    }
    
    // Read all relevant files
    for (const filename of jobUsageFiles) {
      const filePath = path.join(JOB_USAGE_DIR, filename);
      try {
        const content = await fs.readFile(filePath, 'utf8');
        const lines = content.split('\n').filter(line => line.trim());
        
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
        console.warn(`Warning: Could not read job usage file ${filename}: ${readError.message}`);
      }
    }
    
    // Sort by timestamp
    records.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    
    return records;
    
  } catch (error) {
    console.error(`Error reading job usage data: ${error.message}`);
    throw error;
  }
};

/**
 * Save report to reports directory
 * @param {string} reportName - Report filename (e.g., 'weekly-2024-W03.json')
 * @param {Object} reportData - Report data object
 */
export const saveReport = async (reportName, reportData) => {
  try {
    await ensureJobUsageDirs();
    
    const reportPath = path.join(REPORTS_DIR, reportName);
    const reportContent = JSON.stringify(reportData, null, 2);
    
    await fs.writeFile(reportPath, reportContent);
    
    // Set permissions on report file
    try {
      await chownIfConfigured(reportPath);
      await fs.chmod(reportPath, 0o664);
    } catch (permError) {
      console.warn(`Warning: Could not set permissions on report file: ${permError.message}`);
    }
    
    console.log(`✅ Saved report: ${reportPath}`);
    
  } catch (error) {
    console.error(`Error saving report: ${error.message}`);
    throw error;
  }
};

/**
 * Load report from reports directory
 * @param {string} reportName - Report filename
 * @returns {Object|null} Report data or null if not found
 */
export const loadReport = async (reportName) => {
  try {
    const reportPath = path.join(REPORTS_DIR, reportName);
    const content = await fs.readFile(reportPath, 'utf8');
    return JSON.parse(content);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null; // Report doesn't exist
    }
    console.error(`Error loading report ${reportName}: ${error.message}`);
    throw error;
  }
};

/**
 * Get file size and record count for monitoring
 */
export const getJobUsageStats = async () => {
  try {
    const stats = {};
    
    // Current file stats
    try {
      const currentStats = await fs.stat(CURRENT_FILE);
      stats.currentFile = {
        size: currentStats.size,
        modified: currentStats.mtime,
        exists: true
      };
    } catch (error) {
      stats.currentFile = { exists: false };
    }
    
    // Total directory size
    try {
      const dirContents = await fs.readdir(JOB_USAGE_DIR);
      let totalSize = 0;
      let fileCount = 0;
      
      for (const filename of dirContents) {
        if (filename.endsWith('.jsonl')) {
          const filePath = path.join(JOB_USAGE_DIR, filename);
          const fileStats = await fs.stat(filePath);
          totalSize += fileStats.size;
          fileCount++;
        }
      }
      
      stats.directory = {
        totalSize,
        fileCount,
        path: JOB_USAGE_DIR
      };
    } catch (error) {
      stats.directory = { error: error.message };
    }
    
    return stats;
    
  } catch (error) {
    console.error(`Error getting job usage stats: ${error.message}`);
    return { error: error.message };
  }
}; 