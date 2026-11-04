import path from 'path';
import { readJobUsageData, saveReport, loadReport } from './jobUsageStorage.js';
import config from '../config/server.config.js';
import { getIsoWeekString, getWeekRange } from './isoWeek.js';

/**
 * Get month string in format YYYY-MM
 * @param {Date} date - Date to get month for
 * @returns {string} Month string like "2024-01"
 */
const getMonthString = (date) => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Get start and end of month
 * @param {Date} date - Date within the month
 * @returns {Object} {startDate, endDate}
 */
const getMonthRange = (date) => {
  const startDate = new Date(date.getFullYear(), date.getMonth(), 1);
  startDate.setHours(0, 0, 0, 0);
  
  const endDate = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  endDate.setHours(23, 59, 59, 999);
  
  return { startDate, endDate };
};

/**
 * Aggregate job usage data by user
 * @param {Array} records - Job usage records  
 * @returns {Object} Aggregated data by username
 */
const aggregateByUser = (records) => {
  const userAggregation = {};
  
  for (const record of records) {
    if (!userAggregation[record.username]) {
      userAggregation[record.username] = {
        username: record.username,
        lab: record.lab || 'unknown', // Include lab information
        peakTotalJobs: 0,
        peakRunningJobs: 0,
        peakPendingJobs: 0,
        totalJobsSum: 0,     // For calculating averages
        runningJobsSum: 0,   // For calculating averages  
        pendingJobsSum: 0,   // For calculating averages
        samples: 0,
        firstSeen: record.timestamp,
        lastSeen: record.timestamp,
        mostRecentTotal: 0,
        mostRecentRunning: 0,
        mostRecentPending: 0
      };
    }
    
    const user = userAggregation[record.username];
    
    // Track peak usage (maximum jobs seen at any snapshot)
    user.peakTotalJobs = Math.max(user.peakTotalJobs, record.total);
    user.peakRunningJobs = Math.max(user.peakRunningJobs, record.running);
    user.peakPendingJobs = Math.max(user.peakPendingJobs, record.pending);
    
    // Sum for averaging (keep for compatibility)
    user.totalJobsSum += record.total;
    user.runningJobsSum += record.running;
    user.pendingJobsSum += record.pending;
    user.samples += 1;
    
    // Track most recent values
    if (record.timestamp >= user.lastSeen) {
      user.mostRecentTotal = record.total;
      user.mostRecentRunning = record.running;
      user.mostRecentPending = record.pending;
      user.lastSeen = record.timestamp;
    }
    
    // Update lab info if available (in case it wasn't available initially)
    if (record.lab && record.lab !== 'unknown') {
      user.lab = record.lab;
    }
    
    if (record.timestamp < user.firstSeen) user.firstSeen = record.timestamp;
  }
  
  // Calculate averages and add derived metrics
  for (const user of Object.values(userAggregation)) {
    user.avgTotalJobs = Math.round(user.totalJobsSum / user.samples * 100) / 100;
    user.avgRunningJobs = Math.round(user.runningJobsSum / user.samples * 100) / 100;
    user.avgPendingJobs = Math.round(user.pendingJobsSum / user.samples * 100) / 100;
    
    // NEW: Activity score based on peak usage and consistency
    // Peak jobs weighted by how consistently the user had jobs
    user.activityScore = Math.round(user.peakTotalJobs * (user.samples / 100) * 100) / 100;
    
    // MAIN METRIC: Use peak usage as the primary indicator of user activity
    user.totalJobs = user.peakTotalJobs;
    user.runningJobs = user.peakRunningJobs; 
    user.pendingJobs = user.peakPendingJobs;
  }
  
  return userAggregation;
};

/**
 * Aggregate job usage data by lab
 * @param {Array} records - Job usage records
 * @returns {Object} Aggregated data by lab  
 */
const aggregateByLab = (records) => {
  const labAggregation = {};
  const userPeaks = {}; // Track peak per user to avoid double counting
  
  // First pass: find peak usage per user
  for (const record of records) {
    const key = `${record.username}`;
    if (!userPeaks[key]) {
      userPeaks[key] = {
        username: record.username,
        lab: record.lab || 'unknown',
        peakTotal: record.total,
        peakRunning: record.running,
        peakPending: record.pending
      };
    } else {
      // Update with peak values
      userPeaks[key].peakTotal = Math.max(userPeaks[key].peakTotal, record.total);
      userPeaks[key].peakRunning = Math.max(userPeaks[key].peakRunning, record.running);
      userPeaks[key].peakPending = Math.max(userPeaks[key].peakPending, record.pending);
    }
  }
  
  // Second pass: aggregate by lab using peak values per user
  for (const userPeak of Object.values(userPeaks)) {
    const lab = userPeak.lab;
    
    if (!labAggregation[lab]) {
      labAggregation[lab] = {
        lab,
        totalJobsSum: 0,    // Sum of peak usage across users in lab
        runningJobsSum: 0,  // Sum of peak running across users in lab  
        pendingJobsSum: 0,  // Sum of peak pending across users in lab
        uniqueUsers: new Set(),
        samples: 0
      };
    }
    
    const labData = labAggregation[lab];
    labData.totalJobsSum += userPeak.peakTotal;
    labData.runningJobsSum += userPeak.peakRunning;
    labData.pendingJobsSum += userPeak.peakPending;
    labData.uniqueUsers.add(userPeak.username);
  }
  
  // Convert Sets to counts and calculate averages
  for (const labData of Object.values(labAggregation)) {
    labData.userCount = labData.uniqueUsers.size;
    delete labData.uniqueUsers; // Remove Set object
    
    // Calculate samples based on original records count per lab
    labData.samples = records.filter(r => (r.lab || 'unknown') === labData.lab).length;
    
    labData.avgJobsPerSample = Math.round(labData.totalJobsSum / Math.max(labData.samples, 1) * 100) / 100;
    labData.avgJobsPerUser = Math.round(labData.totalJobsSum / Math.max(labData.userCount, 1) * 100) / 100;
    
    // Main metrics: Use sum of user peaks as lab total
    labData.totalJobs = labData.totalJobsSum;
    labData.runningJobs = labData.runningJobsSum;
    labData.pendingJobs = labData.pendingJobsSum;
  }
  
  return labAggregation;
};

/**
 * Generate weekly job usage report
 * @param {Date} weekDate - Any date within the target week
 * @param {boolean} forceRefresh - Force regeneration even if cached report exists
 * @returns {Object} Weekly report data
 */
export const generateWeeklyReport = async (weekDate = new Date(), forceRefresh = false) => {
  const weekString = getIsoWeekString(weekDate);
  const reportName = `weekly-${weekString}.json`;
  
  // Try to load cached report first (unless force refresh)
  if (!forceRefresh) {
    const cachedReport = await loadReport(reportName);
    if (cachedReport) {
      // Using cached weekly report (reduced logging)
      return cachedReport;
    }
  }
  
  const { startDate, endDate } = getWeekRange(weekDate);
  // Generating weekly report for ${weekString} (reduced logging)
  
  try {
    // Read job usage data for the week
    const records = await readJobUsageData(startDate, endDate);
    
    if (records.length === 0) {
      const emptyReport = {
        type: 'weekly',
        period: weekString,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        generatedAt: new Date().toISOString(),
        totalRecords: 0,
        uniqueUsers: 0,
        topUsers: [],
        summary: 'No job usage data available for this week'
      };
      
      await saveReport(reportName, emptyReport);
      return emptyReport;
    }
    
    // Aggregate data by user
    const userAggregation = aggregateByUser(records);
    const users = Object.values(userAggregation);
    
    // Aggregate data by lab
    const labAggregation = aggregateByLab(records);
    const labs = Object.values(labAggregation);
    
    // Sort users by activity score (most active first)
    users.sort((a, b) => b.activityScore - a.activityScore);
    
    // Sort labs by total jobs (most active first)
    labs.sort((a, b) => b.totalJobs - a.totalJobs);
    
    // Calculate summary statistics (using peak values)
    const totalJobsSubmitted = users.reduce((sum, user) => sum + user.totalJobs, 0);
    const avgJobsPerUser = totalJobsSubmitted / users.length;
    const topUsers = users.slice(0, 20); // Top 20 users
    const topLabs = labs.slice(0, 10); // Top 10 labs
    
          const report = {
        type: 'weekly',
        period: weekString,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        generatedAt: new Date().toISOString(),
        totalRecords: records.length,
        uniqueUsers: users.length,
        uniqueLabs: labs.length,
        summary: {
          totalJobsSubmitted,
          avgJobsPerUser: Math.round(avgJobsPerUser * 100) / 100,
          mostActiveUser: users[0]?.username || 'N/A',
          leastActiveUser: users[users.length - 1]?.username || 'N/A',
          mostActiveLab: labs[0]?.lab || 'N/A',
          leastActiveLab: labs[labs.length - 1]?.lab || 'N/A'
        },
        topUsers: topUsers.map((user, index) => ({
          rank: index + 1,
          username: user.username,
          lab: user.lab,
          totalJobs: user.totalJobs,          // Peak jobs (no double counting!)
          avgJobs: user.avgTotalJobs,         // Average across snapshots
          activityScore: user.activityScore,
          samples: user.samples
        })),
        topLabs: topLabs.map((lab, index) => ({
          rank: index + 1,
          lab: lab.lab,
          totalJobs: lab.totalJobs,           // Sum of user peaks (no double counting!)
          userCount: lab.userCount,
          avgJobsPerUser: lab.avgJobsPerUser,
          percentOfTotal: Math.round((lab.totalJobs / totalJobsSubmitted) * 10000) / 100
        })),
        allUsers: users.map(user => ({
          username: user.username,
          lab: user.lab,
          totalJobs: user.totalJobs,          // Peak jobs
          runningJobs: user.runningJobs,      // Peak running
          pendingJobs: user.pendingJobs,      // Peak pending
          avgTotalJobs: user.avgTotalJobs,    // Average across snapshots
          avgRunningJobs: user.avgRunningJobs,
          avgPendingJobs: user.avgPendingJobs,
          samples: user.samples,
          activityScore: user.activityScore,
          firstSeen: user.firstSeen,
          lastSeen: user.lastSeen
        })),
        allLabs: labs.map(lab => ({
          lab: lab.lab,
          totalJobs: lab.totalJobs,           // Sum of user peaks
          runningJobs: lab.runningJobs,       // Sum of user peak running
          pendingJobs: lab.pendingJobs,       // Sum of user peak pending
          userCount: lab.userCount,
          avgJobsPerSample: lab.avgJobsPerSample,
          avgJobsPerUser: lab.avgJobsPerUser,
          percentOfTotal: Math.round((lab.totalJobs / totalJobsSubmitted) * 10000) / 100
        }))
      };
    
    // Save the report
    await saveReport(reportName, report);
    
    // Weekly report generated successfully (reduced logging)
    return report;
    
  } catch (error) {
    console.error(`Error generating weekly report: ${error.message}`);
    throw error;
  }
};

/**
 * Generate monthly job usage report
 * @param {Date} monthDate - Any date within the target month
 * @param {boolean} forceRefresh - Force regeneration even if cached report exists
 * @returns {Object} Monthly report data
 */
export const generateMonthlyReport = async (monthDate = new Date(), forceRefresh = false) => {
  const monthString = getMonthString(monthDate);
  const reportName = `monthly-${monthString}.json`;
  
  // Try to load cached report first (unless force refresh)
  if (!forceRefresh) {
    const cachedReport = await loadReport(reportName);
    if (cachedReport) {
      // Using cached monthly report (reduced logging)
      return cachedReport;
    }
  }
  
  const { startDate, endDate } = getMonthRange(monthDate);
      // Generating monthly report (reduced logging)
  
  try {
    // Read job usage data for the month
    const records = await readJobUsageData(startDate, endDate);
    
    if (records.length === 0) {
      const emptyReport = {
        type: 'monthly',
        period: monthString,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        generatedAt: new Date().toISOString(),
        totalRecords: 0,
        uniqueUsers: 0,
        topUsers: [],
        summary: 'No job usage data available for this month'
      };
      
      await saveReport(reportName, emptyReport);
      return emptyReport;
    }
    
    // Aggregate data by user
    const userAggregation = aggregateByUser(records);
    const users = Object.values(userAggregation);
    
    // Aggregate data by lab
    const labAggregation = aggregateByLab(records);
    const labs = Object.values(labAggregation);
    
    // Sort users by total jobs submitted (most jobs first)
    users.sort((a, b) => b.totalJobs - a.totalJobs);
    
    // Sort labs by total jobs (most active first)
    labs.sort((a, b) => b.totalJobs - a.totalJobs);
    
    // Calculate summary statistics (using peak values)
    const totalJobsSubmitted = users.reduce((sum, user) => sum + user.totalJobs, 0);
    const avgJobsPerUser = totalJobsSubmitted / users.length;
    const topUsers = users.slice(0, 50); // Top 50 users for monthly
    const topLabs = labs.slice(0, 15); // Top 15 labs for monthly
    
    // Calculate daily averages
    const daysInMonth = Math.ceil((endDate - startDate) / (24 * 60 * 60 * 1000));
    const avgJobsPerDay = totalJobsSubmitted / daysInMonth;
    
    const report = {
      type: 'monthly',
      period: monthString,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      generatedAt: new Date().toISOString(),
      totalRecords: records.length,
      uniqueUsers: users.length,
      uniqueLabs: labs.length,
      daysInPeriod: daysInMonth,
      summary: {
        totalJobsSubmitted,
        avgJobsPerUser: Math.round(avgJobsPerUser * 100) / 100,
        avgJobsPerDay: Math.round(avgJobsPerDay * 100) / 100,
        mostActiveUser: users[0]?.username || 'N/A',
        leastActiveUser: users[users.length - 1]?.username || 'N/A',
        mostActiveLab: labs[0]?.lab || 'N/A',
        leastActiveLab: labs[labs.length - 1]?.lab || 'N/A',
        usersWithJobs: users.filter(user => user.totalJobs > 0).length
      },
              topUsers: topUsers.map((user, index) => ({
          rank: index + 1,
          username: user.username,
          lab: user.lab,
          totalJobs: user.totalJobs,          // Peak jobs (no double counting!)
          avgJobs: user.avgTotalJobs,         // Average across snapshots
          activityScore: user.activityScore,
          samples: user.samples,
          percentOfTotal: Math.round((user.totalJobs / totalJobsSubmitted) * 10000) / 100 // % with 2 decimals
        })),
        topLabs: topLabs.map((lab, index) => ({
          rank: index + 1,
          lab: lab.lab,
          totalJobs: lab.totalJobs,           // Sum of user peaks (no double counting!)
          userCount: lab.userCount,
          avgJobsPerUser: lab.avgJobsPerUser,
          percentOfTotal: Math.round((lab.totalJobs / totalJobsSubmitted) * 10000) / 100
        })),
        allUsers: users.map(user => ({
          username: user.username,
          lab: user.lab,
          totalJobs: user.totalJobs,          // Peak jobs
          runningJobs: user.runningJobs,      // Peak running
          pendingJobs: user.pendingJobs,      // Peak pending
          avgTotalJobs: user.avgTotalJobs,    // Average across snapshots
          avgRunningJobs: user.avgRunningJobs,
          avgPendingJobs: user.avgPendingJobs,
          samples: user.samples,
          activityScore: user.activityScore,
          percentOfTotal: Math.round((user.totalJobs / totalJobsSubmitted) * 10000) / 100,
          firstSeen: user.firstSeen,
          lastSeen: user.lastSeen
        })),
        allLabs: labs.map(lab => ({
          lab: lab.lab,
          totalJobs: lab.totalJobs,           // Sum of user peaks
          runningJobs: lab.runningJobs,       // Sum of user peak running
          pendingJobs: lab.pendingJobs,       // Sum of user peak pending
          userCount: lab.userCount,
          avgJobsPerSample: lab.avgJobsPerSample,
          avgJobsPerUser: lab.avgJobsPerUser,
          percentOfTotal: Math.round((lab.totalJobs / totalJobsSubmitted) * 10000) / 100
        }))
    };
    
    // Save the report
    await saveReport(reportName, report);
    
          // Monthly report generated successfully (reduced logging)
    return report;
    
  } catch (error) {
    console.error(`Error generating monthly report: ${error.message}`);
    throw error;
  }
};

/**
 * Get available reports list
 * @returns {Object} Lists of available weekly and monthly reports
 */
export const getAvailableReports = async () => {
  try {
    const { readdir } = await import('fs/promises');
    const reportsPath = path.join(config.storage.dataDir, 'reports', 'generated');
    
    try {
      const files = await readdir(reportsPath);
      
      const weeklyReports = files
        .filter(file => file.startsWith('weekly-') && file.endsWith('.json'))
        .map(file => file.replace('weekly-', '').replace('.json', ''))
        .sort()
        .reverse(); // Most recent first
        
      const monthlyReports = files
        .filter(file => file.startsWith('monthly-') && file.endsWith('.json'))
        .map(file => file.replace('monthly-', '').replace('.json', ''))
        .sort()
        .reverse(); // Most recent first
        
      return {
        weekly: weeklyReports,
        monthly: monthlyReports,
        total: files.length
      };
      
    } catch (error) {
      return {
        weekly: [],
        monthly: [],
        total: 0,
        error: `Reports directory not accessible: ${error.message}`
      };
    }
    
  } catch (error) {
    console.error(`Error getting available reports: ${error.message}`);
    return {
      weekly: [],
      monthly: [],
      total: 0,
      error: error.message
    };
  }
};

/**
 * Generate current week and month reports (useful for scheduled execution)
 * @returns {Object} Results of both report generations
 */
export const generateCurrentReports = async () => {
  const now = new Date();
  
  try {
    const weeklyReport = await generateWeeklyReport(now, false); // Don't force refresh
    const monthlyReport = await generateMonthlyReport(now, false); // Don't force refresh
    
    return {
      success: true,
      weekly: {
        period: weeklyReport.period,
        users: weeklyReport.uniqueUsers,
        records: weeklyReport.totalRecords
      },
      monthly: {
        period: monthlyReport.period,
        users: monthlyReport.uniqueUsers,
        records: monthlyReport.totalRecords
      },
      generatedAt: now.toISOString()
    };
    
  } catch (error) {
    console.error(`Error generating current reports: ${error.message}`);
    return {
      success: false,
      error: error.message,
      generatedAt: now.toISOString()
    };
  }
}; 