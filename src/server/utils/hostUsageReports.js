import { readHostUsageData } from './hostUsageStorage.js';
import { getIsoWeekString, getWeekRange } from './isoWeek.js';
import { saveReport, loadReport } from './jobUsageStorage.js';

/**
 * Get month string in format YYYY-MM
 * @param {Date} date 
 * @returns {string} Month string
 */
const getMonthString = (date) => {
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  return `${year}-${month}`;
};

/**
 * Get month date range
 * @param {Date} date 
 * @returns {Object} {startDate, endDate}
 */
const getMonthRange = (date) => {
  const startDate = new Date(date.getFullYear(), date.getMonth(), 1);
  const endDate = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
  return { startDate, endDate };
};

/**
 * Aggregate host usage data by hostname
 * @param {Array} records - Array of host usage records
 * @returns {Object} Aggregated data by hostname
 */
const aggregateByHost = (records) => {
  const hostAggregation = {};
  
  for (const record of records) {
    const hostname = record.hostname;
    
    if (!hostAggregation[hostname]) {
      hostAggregation[hostname] = {
        hostname,
        samples: 0,
        totalJobsSum: 0,
        runningJobsSum: 0,
        maxJobsSum: 0,
        utilizationSum: 0,
        peakRunningJobs: 0,
        peakUtilization: 0,
        statusCounts: {},
        firstSeen: record.timestamp,
        lastSeen: record.timestamp
      };
    }
    
    const host = hostAggregation[hostname];
    
    // Update aggregation
    host.samples++;
    host.totalJobsSum += record.runningJobs || 0; // Use running jobs as "total jobs on host"
    host.runningJobsSum += record.runningJobs || 0;
    host.maxJobsSum += record.maxJobs || 0;
    host.utilizationSum += record.utilization || 0;
    
    // Track peaks
    host.peakRunningJobs = Math.max(host.peakRunningJobs, record.runningJobs || 0);
    host.peakUtilization = Math.max(host.peakUtilization, record.utilization || 0);
    
    // Track status counts
    const status = record.status || 'unknown';
    host.statusCounts[status] = (host.statusCounts[status] || 0) + 1;
    
    // Update timestamps
    if (record.timestamp < host.firstSeen) host.firstSeen = record.timestamp;
    if (record.timestamp > host.lastSeen) host.lastSeen = record.timestamp;
  }
  
  // Calculate averages and activity scores
  for (const hostname in hostAggregation) {
    const host = hostAggregation[hostname];
    
    host.avgRunningJobs = Math.round((host.runningJobsSum / host.samples) * 100) / 100;
    host.avgMaxJobs = Math.round((host.maxJobsSum / host.samples) * 100) / 100;
    host.avgUtilization = Math.round((host.utilizationSum / host.samples) * 100) / 100;
    
    // Activity score based on average running jobs and utilization
    host.activityScore = Math.round((host.avgRunningJobs * 10 + host.avgUtilization) * 100) / 100;
    
    // Determine most common status
    let mostCommonStatus = 'unknown';
    let maxCount = 0;
    for (const [status, count] of Object.entries(host.statusCounts)) {
      if (count > maxCount) {
        maxCount = count;
        mostCommonStatus = status;
      }
    }
    host.mostCommonStatus = mostCommonStatus;
    host.statusPercentage = Math.round((maxCount / host.samples) * 100);
  }
  
  return hostAggregation;
};

/**
 * Generate weekly host usage report
 * @param {Date} weekDate - Any date within the target week
 * @param {boolean} forceRefresh - Force regeneration even if cached report exists
 * @returns {Object} Weekly host report data
 */
export const generateWeeklyHostReport = async (weekDate = new Date(), forceRefresh = false) => {
  const weekString = getIsoWeekString(weekDate);
  const reportName = `weekly-hosts-${weekString}.json`;
  
  // Try to load cached report first (unless force refresh)
  if (!forceRefresh) {
    const cachedReport = await loadReport(reportName);
    if (cachedReport) {
      return cachedReport;
    }
  }
  
  const { startDate, endDate } = getWeekRange(weekDate);
  
  try {
    // Read host usage data for the week
    const records = await readHostUsageData(startDate, endDate);
    
    if (records.length === 0) {
      const emptyReport = {
        type: 'weekly-hosts',
        period: weekString,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        generatedAt: new Date().toISOString(),
        totalRecords: 0,
        uniqueHosts: 0,
        topHosts: [],
        summary: 'No host usage data available for this week'
      };
      
      await saveReport(reportName, emptyReport);
      return emptyReport;
    }
    
    // Calculate snapshot stats (distinct timestamps)
    const distinctTimestamps = new Set(records.map(r => r.timestamp));
    const snapshotCount = distinctTimestamps.size;
    // Expected snapshots up to 'now' (avoid counting future time in current period)
    const now = new Date();
    const effectiveEnd = now < endDate ? now : endDate;
    const expectedSnapshots = Math.max(1, Math.floor((effectiveEnd - startDate) / (15 * 60 * 1000)) + 1);
    const coveragePercent = Math.round((snapshotCount / expectedSnapshots) * 100);

    // Aggregate data by host
    const hostAggregation = aggregateByHost(records);
    const hosts = Object.values(hostAggregation);
    
    // Sort hosts by activity score (most active first)
    hosts.sort((a, b) => b.activityScore - a.activityScore);
    
    // Calculate summary statistics
    const totalJobsProcessed = hosts.reduce((sum, host) => sum + host.peakRunningJobs, 0);
    const avgJobsPerHost = totalJobsProcessed / hosts.length;
    const topHosts = hosts.slice(0, 20); // Top 20 hosts
    
    const report = {
      type: 'weekly-hosts',
      period: weekString,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      generatedAt: new Date().toISOString(),
      totalRecords: records.length,
      snapshotCount,
      expectedSnapshots,
      snapshotIntervalMinutes: 15,
      coveragePercent,
      uniqueHosts: hosts.length,
      summary: {
        totalJobsProcessed,
        avgJobsPerHost: Math.round(avgJobsPerHost * 100) / 100,
        mostActiveHost: hosts[0]?.hostname || 'N/A',
        leastActiveHost: hosts[hosts.length - 1]?.hostname || 'N/A',
        hostsWithJobs: hosts.filter(h => h.avgRunningJobs > 0).length,
        snapshotsCaptured: snapshotCount,
        expectedSnapshots,
        coveragePercent
      },
      topHosts: topHosts.map((host, index) => ({
        rank: index + 1,
        hostname: host.hostname,
        avgRunningJobs: host.avgRunningJobs,
        peakRunningJobs: host.peakRunningJobs,
        avgUtilization: host.avgUtilization,
        peakUtilization: host.peakUtilization,
        activityScore: host.activityScore,
        mostCommonStatus: host.mostCommonStatus,
        samples: host.samples,
        percentOfTotal: Math.round((host.peakRunningJobs / totalJobsProcessed) * 10000) / 100
      })),
      allHosts: hosts.map(host => ({
        hostname: host.hostname,
        avgRunningJobs: host.avgRunningJobs,
        peakRunningJobs: host.peakRunningJobs,
        avgMaxJobs: host.avgMaxJobs,
        avgUtilization: host.avgUtilization,
        peakUtilization: host.peakUtilization,
        activityScore: host.activityScore,
        mostCommonStatus: host.mostCommonStatus,
        statusPercentage: host.statusPercentage,
        samples: host.samples,
        firstSeen: host.firstSeen,
        lastSeen: host.lastSeen
      }))
    };
    
    // Save the report
    await saveReport(reportName, report);
    
    return report;
    
  } catch (error) {
    console.error(`Error generating weekly host report: ${error.message}`);
    throw error;
  }
};

/**
 * Generate monthly host usage report
 * @param {Date} monthDate - Any date within the target month
 * @param {boolean} forceRefresh - Force regeneration even if cached report exists
 * @returns {Object} Monthly host report data
 */
export const generateMonthlyHostReport = async (monthDate = new Date(), forceRefresh = false) => {
  const monthString = getMonthString(monthDate);
  const reportName = `monthly-hosts-${monthString}.json`;
  
  // Try to load cached report first (unless force refresh)
  if (!forceRefresh) {
    const cachedReport = await loadReport(reportName);
    if (cachedReport) {
      return cachedReport;
    }
  }
  
  const { startDate, endDate } = getMonthRange(monthDate);
  
  try {
    // Read host usage data for the month
    const records = await readHostUsageData(startDate, endDate);
    
    if (records.length === 0) {
      const emptyReport = {
        type: 'monthly-hosts',
        period: monthString,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        generatedAt: new Date().toISOString(),
        totalRecords: 0,
        uniqueHosts: 0,
        topHosts: [],
        summary: 'No host usage data available for this month'
      };
      
      await saveReport(reportName, emptyReport);
      return emptyReport;
    }
    
    // Calculate snapshot stats (distinct timestamps)
    const distinctTimestamps = new Set(records.map(r => r.timestamp));
    const snapshotCount = distinctTimestamps.size;
    const now = new Date();
    const effectiveEnd = now < endDate ? now : endDate;
    const expectedSnapshots = Math.max(1, Math.floor((effectiveEnd - startDate) / (15 * 60 * 1000)) + 1);
    const coveragePercent = Math.round((snapshotCount / expectedSnapshots) * 100);

    // Aggregate data by host
    const hostAggregation = aggregateByHost(records);
    const hosts = Object.values(hostAggregation);
    
    // Sort hosts by peak running jobs (most jobs processed first)
    hosts.sort((a, b) => b.peakRunningJobs - a.peakRunningJobs);
    
    // Calculate summary statistics
    const totalJobsProcessed = hosts.reduce((sum, host) => sum + host.peakRunningJobs, 0);
    const avgJobsPerHost = totalJobsProcessed / hosts.length;
    const topHosts = hosts.slice(0, 50); // Top 50 hosts for monthly
    
    // Calculate daily averages
    const daysInMonth = Math.ceil((endDate - startDate) / (24 * 60 * 60 * 1000));
    const avgJobsPerDay = totalJobsProcessed / daysInMonth;
    
    const report = {
      type: 'monthly-hosts',
      period: monthString,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      generatedAt: new Date().toISOString(),
      totalRecords: records.length,
      snapshotCount,
      expectedSnapshots,
      snapshotIntervalMinutes: 15,
      coveragePercent,
      uniqueHosts: hosts.length,
      daysInPeriod: daysInMonth,
      summary: {
        totalJobsProcessed,
        avgJobsPerHost: Math.round(avgJobsPerHost * 100) / 100,
        avgJobsPerDay: Math.round(avgJobsPerDay * 100) / 100,
        mostActiveHost: hosts[0]?.hostname || 'N/A',
        leastActiveHost: hosts[hosts.length - 1]?.hostname || 'N/A',
        hostsWithJobs: hosts.filter(h => h.avgRunningJobs > 0).length,
        snapshotsCaptured: snapshotCount,
        expectedSnapshots,
        coveragePercent
      },
      topHosts: topHosts.map((host, index) => ({
        rank: index + 1,
        hostname: host.hostname,
        avgRunningJobs: host.avgRunningJobs,
        peakRunningJobs: host.peakRunningJobs,
        avgUtilization: host.avgUtilization,
        peakUtilization: host.peakUtilization,
        activityScore: host.activityScore,
        mostCommonStatus: host.mostCommonStatus,
        samples: host.samples,
        percentOfTotal: Math.round((host.peakRunningJobs / totalJobsProcessed) * 10000) / 100
      })),
      allHosts: hosts.map(host => ({
        hostname: host.hostname,
        avgRunningJobs: host.avgRunningJobs,
        peakRunningJobs: host.peakRunningJobs,
        avgMaxJobs: host.avgMaxJobs,
        avgUtilization: host.avgUtilization,
        peakUtilization: host.peakUtilization,
        activityScore: host.activityScore,
        mostCommonStatus: host.mostCommonStatus,
        statusPercentage: host.statusPercentage,
        samples: host.samples,
        firstSeen: host.firstSeen,
        lastSeen: host.lastSeen
      }))
    };
    
    // Save the report
    await saveReport(reportName, report);
    
    return report;
    
  } catch (error) {
    console.error(`Error generating monthly host report: ${error.message}`);
    throw error;
  }
};

/**
 * Generate current week and month host reports
 * @returns {Object} Generation results
 */
export const generateCurrentHostReports = async () => {
  const results = {
    weekly: null,
    monthly: null,
    errors: []
  };
  
  try {
    results.weekly = await generateWeeklyHostReport();
  } catch (error) {
    results.errors.push(`Weekly host report: ${error.message}`);
  }
  
  try {
    results.monthly = await generateMonthlyHostReport();
  } catch (error) {
    results.errors.push(`Monthly host report: ${error.message}`);
  }
  
  return results;
};