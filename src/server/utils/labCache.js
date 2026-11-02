import fs from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import config from '../config/server.config.js';
import { chownIfConfigured } from './fileOwnership.js';
import { validateUsername } from './commandSafety.js';

const execFileAsync = promisify(execFile);

// Group names in this cluster's directory follow <lab><LAB_GROUP_SUFFIX>
const LAB_GROUP_SUFFIX = process.env.LAB_GROUP_SUFFIX || '-grp';
const LAB_GROUP_PATTERN = new RegExp('^([^-]+)' + LAB_GROUP_SUFFIX.replace(/-/g, '\\-') + '$');

export const LAB_CACHE_FILE = path.join(config.storage.dataDir, 'reports', 'user-labs.json');

/**
 * Extract lab name from user's primary group
 * @param {string} username - Username to check
 * @returns {Promise<string>} Lab name or 'unknown'
 */
const getUserLabFromSystem = async (username) => {
  try {
    const { stdout } = await execFileAsync('id', [validateUsername(username)]);
    const gidMatch = stdout.match(/gid=\d+\(([^)]+)\)/);
    
    if (gidMatch && gidMatch[1]) {
      const primaryGroup = gidMatch[1];
      const labMatch = primaryGroup.match(LAB_GROUP_PATTERN);
      const labName = labMatch ? labMatch[1] : primaryGroup;
      return labName;
    }
    
    return 'unknown';
  } catch (error) {
    console.warn(`Could not determine lab for user ${username}: ${error.message}`);
    return 'unknown';
  }
};

/**
 * Update lab cache for a list of users (runs in batches for efficiency)
 * @param {string[]} usernames - List of usernames to update
 * @returns {Promise<Object>} Updated lab cache
 */
export const updateLabCache = async (usernames) => {
  // Updating lab information for users
  
  // Load existing cache
  let labCache = {};
  try {
    const cacheData = await fs.readFile(LAB_CACHE_FILE, 'utf8');
    labCache = JSON.parse(cacheData);
  } catch (error) {
    console.log('📝 Creating new lab cache file');
  }

  // Process users in batches of 10 to avoid overwhelming the system
  const batchSize = 10;
  let updatedCount = 0;
  
  for (let i = 0; i < usernames.length; i += batchSize) {
    const batch = usernames.slice(i, i + batchSize);
    
    // Process batch in parallel
    const batchPromises = batch.map(async (username) => {
      const lab = await getUserLabFromSystem(username);
      labCache[username] = {
        lab,
        lastUpdated: new Date().toISOString()
      };
      return { username, lab };
    });
    
    try {
      const results = await Promise.all(batchPromises);
      updatedCount += results.length;
      // Batch updated silently
      
      // Small delay between batches to be nice to the system
      if (i + batchSize < usernames.length) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    } catch (error) {
      console.error(`❌ Error processing batch: ${error.message}`);
    }
  }

  // Save updated cache
  try {
    await fs.mkdir(path.dirname(LAB_CACHE_FILE), { recursive: true });
    await fs.writeFile(LAB_CACHE_FILE, JSON.stringify(labCache, null, 2));
    
    // Set proper permissions
    await chownIfConfigured(LAB_CACHE_FILE);
    await fs.chmod(LAB_CACHE_FILE, 0o664);
    
    // Lab cache updated silently
  } catch (error) {
    console.error(`❌ Error saving lab cache: ${error.message}`);
  }

  return labCache;
};

/**
 * Get lab for a user from cache
 * @param {string} username - Username to lookup
 * @returns {Promise<string>} Lab name or 'unknown'
 */
export const getCachedUserLab = async (username) => {
  try {
    const cacheData = await fs.readFile(LAB_CACHE_FILE, 'utf8');
    const labCache = JSON.parse(cacheData);
    
    if (labCache[username]) {
      return labCache[username].lab;
    }
    
    return 'unknown';
  } catch (error) {
    return 'unknown';
  }
};

/**
 * Get labs for multiple users from cache
 * @param {string[]} usernames - List of usernames
 * @returns {Promise<Object>} Object mapping username -> lab
 */
export const getCachedUserLabs = async (usernames) => {
  try {
    const cacheData = await fs.readFile(LAB_CACHE_FILE, 'utf8');
    const labCache = JSON.parse(cacheData);
    
    const result = {};
    usernames.forEach(username => {
      result[username] = labCache[username]?.lab || 'unknown';
    });
    
    return result;
  } catch (error) {
    // Return all unknown if cache doesn't exist
    const result = {};
    usernames.forEach(username => {
      result[username] = 'unknown';
    });
    return result;
  }
};

/**
 * Check if lab cache needs updating (older than 1 day)
 * @returns {Promise<boolean>} True if cache needs updating
 */
export const shouldUpdateLabCache = async () => {
  try {
    const stats = await fs.stat(LAB_CACHE_FILE);
    const hoursSinceUpdate = (Date.now() - stats.mtime.getTime()) / (1000 * 60 * 60);
    return hoursSinceUpdate > 24; // Update daily
  } catch (error) {
    return true; // Update if file doesn't exist
  }
};

/**
 * Check if we should do a daily update (once per day during off-peak hours)
 * @returns {Promise<boolean>} True if we should update now
 */
export const shouldDoDailyLabCacheUpdate = async () => {
  try {
    const stats = await fs.stat(LAB_CACHE_FILE);
    const now = new Date();
    const lastUpdate = new Date(stats.mtime);
    
    // Check if it's been at least 20 hours since last update
    const hoursSinceUpdate = (now.getTime() - lastUpdate.getTime()) / (1000 * 60 * 60);
    
    // Only update during off-peak hours (server local time)
    const hour = now.getHours();
    const isOffPeakHours = hour >= 2 && hour <= 6;
    
    return hoursSinceUpdate > 20 && isOffPeakHours;
  } catch (error) {
    return true; // Update if file doesn't exist
  }
}; 