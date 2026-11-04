import express from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { getIsoWeekDate, getIsoWeekString } from '../../utils/isoWeek.js';
import { 
  generateWeeklyReport, 
  generateMonthlyReport, 
  getAvailableReports,
} from '../../utils/jobUsageReports.js';
import {
  generateWeeklyHostReport,
  generateMonthlyHostReport,
} from '../../utils/hostUsageReports.js';
import { 
  getJobUsageStats,
  loadReport 
} from '../../utils/jobUsageStorage.js';
import { 
  getJobUsageMonitoringStatus
} from '../../services/command.service.js';
import { updateLabCache, shouldDoDailyLabCacheUpdate, LAB_CACHE_FILE } from '../../utils/labCache.js';

const router = express.Router();

// Reports expose per-user/lab data and trigger expensive generation, so they
// require a session (or a trusted TUI client). /test stays public.
router.use(requireAuth);

/**
 * GET /api/reports/weekly/:period
 * Get or generate weekly report for specific period (e.g., "2024-W03")
 */
router.get('/weekly/:period?', async (req, res) => {
  try {
    const { period } = req.params;
    // GET must not trigger writes (cross-site navigations would); use the
    // POST /generate endpoint for forced regeneration.
    const forceRefresh = false;
    
    let weekDate = new Date();
    
    // Parse period if provided (format: YYYY-WNN)
    if (period) {
      const match = period.match(/^(\d{4})-W(\d{2})$/);
      if (!match) {
        return res.status(400).json({ 
          error: 'Invalid period format. Use YYYY-WNN (e.g., 2024-W03)'
        });
      }
      
      const year = parseInt(match[1]);
      const week = parseInt(match[2]);
      if (week < 1 || week > 53) {
        return res.status(400).json({ error: 'Week must be between 01 and 53' });
      }
      weekDate = getIsoWeekDate(year, week);
      if (getIsoWeekString(weekDate) !== `${year}-W${String(week).padStart(2, '0')}`) {
        return res.status(400).json({ error: 'Week does not exist in that ISO year' });
      }
    }
    
    const report = await loadReport(`weekly-${getIsoWeekString(weekDate)}.json`);
    if (!report) {
      return res.status(404).json({
        error: 'Report not generated yet',
        hint: 'Use POST /api/reports/generate or /api/reports/download to create it'
      });
    }

    res.json({
      success: true,
      report,
      meta: {
        requested_period: period || 'current',
        generated_at: report.generatedAt,
        cached: !forceRefresh && period
      }
    });
    
  } catch (error) {
    console.error(`Error getting weekly report: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to generate weekly report',
      details: 'See server logs'
    });
  }
});

/**
 * GET /api/reports/monthly/:period
 * Get or generate monthly report for specific period (e.g., "2024-01")
 */
router.get('/monthly/:period?', async (req, res) => {
  try {
    const { period } = req.params;
    // GET must not trigger writes (cross-site navigations would); use the
    // POST /generate endpoint for forced regeneration.
    const forceRefresh = false;
    
    let monthDate = new Date();
    
    // Parse period if provided (format: YYYY-MM)
    if (period) {
      const match = period.match(/^(\d{4})-(\d{2})$/);
      if (!match) {
        return res.status(400).json({ 
          error: 'Invalid period format. Use YYYY-MM (e.g., 2024-01)'
        });
      }
      
      const year = parseInt(match[1]);
      const month = parseInt(match[2]);
      if (month < 1 || month > 12) {
        return res.status(400).json({ error: 'Month must be between 01 and 12' });
      }

      monthDate = new Date(year, month - 1, 1);
    }
    
    const monthKey = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
    const report = await loadReport(`monthly-${monthKey}.json`);
    if (!report) {
      return res.status(404).json({
        error: 'Report not generated yet',
        hint: 'Use POST /api/reports/generate or /api/reports/download to create it'
      });
    }

    res.json({
      success: true,
      report,
      meta: {
        requested_period: period || 'current',
        generated_at: report.generatedAt,
        cached: !forceRefresh && period
      }
    });
    
  } catch (error) {
    console.error(`Error getting monthly report: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to generate monthly report',
      details: 'See server logs'
    });
  }
});

/**
 * GET /api/reports/available
 * Get list of available reports
 */
router.get('/available', async (req, res) => {
  try {
    const availableReports = await getAvailableReports();
    const stats = await getJobUsageStats();
    const monitoringStatus = getJobUsageMonitoringStatus();
    
    res.json({
      success: true,
      available: availableReports,
      storage: stats,
      monitoring: monitoringStatus
    });
    
  } catch (error) {
    console.error(`Error getting available reports: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to get available reports',
      details: 'See server logs'
    });
  }
});

/**
 * POST /api/reports/generate
 * Generate current week and month reports
 */
router.post('/generate', async (req, res) => {
  try {
    const { type, force_refresh } = req.body;
    const forceRefresh = force_refresh === true;
    
    if (type === 'current') {
      const now = new Date();
      const weeklyUserReport = await generateWeeklyReport(now, forceRefresh);
      const monthlyUserReport = await generateMonthlyReport(now, forceRefresh);
      const weeklyHostReport = await generateWeeklyHostReport(now, forceRefresh);
      const monthlyHostReport = await generateMonthlyHostReport(now, forceRefresh);

      return res.json({
        success: true,
        results: {
          user: {
            weekly: weeklyUserReport,
            monthly: monthlyUserReport
          },
          host: {
            weekly: weeklyHostReport,
            monthly: monthlyHostReport
          }
        },
        message: 'Current reports generated successfully'
      });
    }
    
    if (type === 'weekly') {
      const report = await generateWeeklyReport(new Date(), forceRefresh);
      return res.json({
        success: true,
        report,
        message: 'Weekly user report generated successfully'
      });
    }
    
    if (type === 'monthly') {
      const report = await generateMonthlyReport(new Date(), forceRefresh);
      return res.json({
        success: true,
        report,
        message: 'Monthly user report generated successfully'
      });
    }
    
    if (type === 'weekly-hosts') {
      const report = await generateWeeklyHostReport(new Date(), forceRefresh);
      return res.json({
        success: true,
        report,
        message: 'Weekly host report generated successfully'
      });
    }
    
    if (type === 'monthly-hosts') {
      const report = await generateMonthlyHostReport(new Date(), forceRefresh);
      return res.json({
        success: true,
        report,
        message: 'Monthly host report generated successfully'
      });
    }
    
    return res.status(400).json({
      error: 'Invalid report type. Use "current", "weekly", "monthly", "weekly-hosts", or "monthly-hosts"'
    });
    
  } catch (error) {
    console.error(`Error generating reports: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to generate reports',
      details: 'See server logs'
    });
  }
});

/**
 * GET /api/reports/info
 * Get job usage monitoring and storage status
 * Requires a session, like the rest of the reports router.
 */
router.get('/info', async (req, res) => {
  try {
    const monitoringStatus = getJobUsageMonitoringStatus();
    const storageStats = await getJobUsageStats();
    const availableReports = await getAvailableReports();

    // Add lab cache status
    let labCacheStatus = {};
    try {
      const fs = await import('fs/promises');
      const stats = await fs.stat(LAB_CACHE_FILE);
      const hoursSinceUpdate = (Date.now() - stats.mtime.getTime()) / (1000 * 60 * 60);
      const shouldUpdate = await shouldDoDailyLabCacheUpdate();
      
      labCacheStatus = {
        exists: true,
        lastUpdated: stats.mtime.toISOString(),
        hoursSinceUpdate: Math.round(hoursSinceUpdate * 10) / 10,
        needsUpdate: shouldUpdate,
        nextUpdateWindow: 'off-peak hours (server local time)'
      };
    } catch (error) {
      labCacheStatus = {
        exists: false,
        needsUpdate: true,
        nextUpdateWindow: 'off-peak hours (server local time)'
      };
    }
    
    res.json({
      success: true,
      monitoring: monitoringStatus,
      storage: storageStats,
      reports: {
        weekly_count: availableReports.weekly.length,
        monthly_count: availableReports.monthly.length,
        total_reports: availableReports.total
      },
      labCache: labCacheStatus,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(`Error getting status: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to get status',
      details: 'See server logs'
    });
  }
});

/**
 * GET /api/reports/raw/:type/:filename
 * Get raw report data by filename (for direct access to cached reports)
 */
router.get('/raw/:type/:filename', async (req, res) => {
  try {
    const { type, filename } = req.params;
    
    if (!['weekly', 'monthly'].includes(type)) {
      return res.status(400).json({ 
        error: 'Invalid report type. Use "weekly" or "monthly"'
      });
    }
    
    if (!/^[A-Za-z0-9_-]+$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid report filename' });
    }

    const reportName = `${type}-${filename}.json`;
    const report = await loadReport(reportName);
    
    if (!report) {
      return res.status(404).json({ 
        error: 'Report not found',
        filename: reportName
      });
    }
    
    res.json({
      success: true,
      report,
      filename: reportName
    });
    
  } catch (error) {
    console.error(`Error getting raw report: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to get raw report',
      details: 'See server logs'
    });
  }
});

/**
 * POST /api/reports/update-labs
 * Manually trigger lab cache update (for immediate refresh)
 */
router.post('/update-labs', async (req, res) => {
  try {
    console.log('🔄 Manual lab cache update requested...');
    
    // Get current active users from a fresh check_jobs call
    const { executeShellCommand } = await import('../../utils/shell.js');
    const jobOutput = await executeShellCommand('check_jobs -u all');
    
    // Parse the USERNAME/TOTAL/RUNNING/PENDING table emitted by shell.js.
    const lines = jobOutput.split('\n');
    const currentUsers = [];
    let headerSeen = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (!headerSeen && trimmed.startsWith('USERNAME')) {
        headerSeen = true;
        continue;
      }
      if (!headerSeen || trimmed.startsWith('No ')) continue;
      const parts = trimmed.split(/\s+/);
      if (parts.length >= 4) {
        currentUsers.push(parts[0]);
      }
    }
    
    console.log(`🔄 Updating lab cache for ${currentUsers.length} active users...`);
    await updateLabCache(currentUsers);
    
    res.json({
      success: true,
      message: 'Lab cache updated successfully',
      usersUpdated: currentUsers.length,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(`Error in manual lab cache update: ${error.message}`);
    res.status(500).json({ 
      success: false,
      error: 'Failed to update lab cache',
      details: 'See server logs'
    });
  }
});

/**
 * Helper function to convert report data to Excel-friendly CSV format
 * @param {Object} report - Report data
 * @param {string} type - 'users', 'labs', or 'comprehensive'
 * @returns {string} Clean CSV content optimized for Excel
 */
export const csvCell = (value) => {
  const text = String(value ?? '');
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
};

const formatReportAsCSV = (report, type = 'comprehensive') => {
  if (typeof report.summary === 'string') {
    return `No data available: ${report.summary}\n`;
  }

  let csv = '';

  if (type === 'comprehensive' || type === 'users') {
    // Users table with clear header
    csv += `TOP USERS BY ACTIVITY - ${report.type.toUpperCase()} ${report.period}\n`;
    csv += `Rank,Username,Lab,Total Jobs,Running Jobs,Pending Jobs,Average Jobs,Activity Score,Samples,Percentage\n`;
    
    for (const user of report.topUsers || []) {
      // Remove % symbol from percentage for better Excel handling
      const percentage = (user.percentOfTotal || 0).toFixed(1);
      csv += `${user.rank},${csvCell(user.username)},${csvCell(user.lab || 'unknown')},${user.totalJobs},${user.runningJobs || 0},${user.pendingJobs || 0},${user.avgJobs || 0},${user.activityScore},${user.samples},${percentage}\n`;
    }
    
    if (type === 'comprehensive') {
      // Add separator rows for visual clarity
      csv += `\n\n`;
    }
  }
  
  if (type === 'comprehensive' || type === 'labs') {
    // Labs table with clear header  
    csv += `TOP LABS BY USAGE - ${report.type.toUpperCase()} ${report.period}\n`;
    csv += `Rank,Lab Name,Total Jobs,Running Jobs,Pending Jobs,User Count,Average Jobs per User,Percentage\n`;
    
    for (const lab of report.topLabs || []) {
      // Remove % symbol from percentage for better Excel handling
      const percentage = (lab.percentOfTotal || 0).toFixed(1);
      csv += `${lab.rank},${csvCell(lab.lab)},${lab.totalJobs},${lab.runningJobs || 0},${lab.pendingJobs || 0},${lab.userCount},${lab.avgJobsPerUser},${percentage}\n`;
    }
  }

  return csv;
};

/**
 * Helper function to convert HOST report data to CSV
 * @param {Object} report - Host report data (weekly-hosts | monthly-hosts)
 * @param {string} scope - 'top' (default) or 'all' for full host list
 * @returns {string} CSV content
 */
const formatHostReportAsCSV = (report, scope = 'top') => {
  if (!report) {
    return 'No data available\n';
  }

  if (typeof report.summary === 'string') {
    return `No data available: ${report.summary}\n`;
  }

  let csv = '';

  // Summary with averages across all hosts
  const allHostsArray = report.allHosts || [];
  if (allHostsArray.length > 0) {
    const avgRunningJobsAcrossHosts = allHostsArray.reduce((s, h) => s + (h.avgRunningJobs || 0), 0) / allHostsArray.length;
    const avgUtilizationAcrossHosts = allHostsArray.reduce((s, h) => s + (h.avgUtilization || 0), 0) / allHostsArray.length;
    csv += `AVERAGE HOST USAGE - ${report.type.toUpperCase()} ${report.period}\n`;
    csv += `Avg Running Jobs Across Hosts,${avgRunningJobsAcrossHosts.toFixed(2)}\n`;
    csv += `Avg Utilization Across Hosts (%),${avgUtilizationAcrossHosts.toFixed(2)}\n\n`;
  }

  // Table header
  csv += `${scope === 'all' ? 'ALL HOSTS' : 'TOP HOSTS'} - ${report.type.toUpperCase()} ${report.period}\n`;
  csv += `Rank,Hostname,Avg Running Jobs,Peak Running Jobs,Avg Util%,Peak Util%,Activity Score,Status,Samples,Percentage\n`;

  // Determine data source
  const totalJobsProcessed = (report.summary && report.summary.totalJobsProcessed) || (allHostsArray.reduce((s, h) => s + (h.peakRunningJobs || 0), 0));
  const rows = scope === 'all' ? (report.allHosts || []) : (report.topHosts || []);

  rows.forEach((host, idx) => {
    const percentage = totalJobsProcessed ? (((host.peakRunningJobs || 0) / totalJobsProcessed) * 100) : 0;
    csv += `${idx + 1},${csvCell(host.hostname)},${Number(host.avgRunningJobs || 0)},${Number(host.peakRunningJobs || 0)},${Number(host.avgUtilization || 0)},${Number(host.peakUtilization || 0)},${Number(host.activityScore || 0)},${csvCell(host.mostCommonStatus || '')},${Number(host.samples || 0)},${percentage.toFixed(1)}\n`;
  });

  return csv;
};

/**
 * POST /api/reports/download
 * Download report CSV (users or hosts). Body: { type: 'weekly'|'monthly'|'weekly-hosts'|'monthly-hosts', scope?: 'top'|'all' }
 */
router.post('/download', async (req, res) => {
  try {
    const { type, scope } = req.body || {};

    if (!type || typeof type !== 'string') {
      return res.status(400).json({ error: 'Missing or invalid "type" in request body' });
    }

    const isHost = type.endsWith('-hosts');
    let report;

    if (isHost) {
      if (type === 'weekly-hosts') {
        report = await generateWeeklyHostReport(new Date(), false);
      } else if (type === 'monthly-hosts') {
        report = await generateMonthlyHostReport(new Date(), false);
      } else {
        return res.status(400).json({ error: 'Invalid type. Use "weekly-hosts" or "monthly-hosts" for host reports' });
      }
    } else {
      if (type === 'weekly') {
        report = await generateWeeklyReport(new Date(), false);
      } else if (type === 'monthly') {
        report = await generateMonthlyReport(new Date(), false);
      } else {
        return res.status(400).json({ error: 'Invalid type. Use "weekly" or "monthly" for user reports' });
      }
    }

    if (!report) {
      return res.status(404).json({ error: 'Report not found' });
    }

    // Build CSV
    let csvContent;
    if (isHost) {
      const scopeVal = scope === 'all' ? 'all' : 'top';
      csvContent = formatHostReportAsCSV(report, scopeVal);
    } else {
      // Default to comprehensive for users
      csvContent = formatReportAsCSV(report, 'comprehensive');
    }

    // Prepare filename
    const base = isHost ? `${type}` : `${type}`; // type already encodes weekly/monthly and -hosts when relevant
    const scopeSuffix = isHost ? (scope === 'all' ? '-all-hosts' : '-top-hosts') : '-complete';
    const filename = `${base}-${report.period}${scopeSuffix}.csv`;

    // Headers
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-cache');

    return res.send(csvContent);
  } catch (error) {
    console.error(`Error in download endpoint: ${error.message}`);
    return res.status(500).json({ error: 'Failed to prepare download', details: 'See server logs' });
  }
});

/**
 * GET /api/reports/export/:type/:period/:format
 * Export report data in CSV format
 */
router.get('/export/:reportType/:period/:format', async (req, res) => {
  try {
    const { reportType, period, format } = req.params;
    const { view } = req.query; // 'users' or 'labs'
    
    // Validate parameters
    if (!['weekly', 'monthly'].includes(reportType)) {
      return res.status(400).json({ 
        error: 'Invalid report type. Use "weekly" or "monthly"'
      });
    }
    
    if (format !== 'csv') {
      return res.status(400).json({ 
        error: 'Invalid format. Only CSV is supported'
      });
    }

    // Default to comprehensive view (both users and labs), but allow specific views
    const viewType = view === 'labs' ? 'labs' : view === 'users' ? 'users' : 'comprehensive';
    
    // Resolve the requested period to a date (ISO week for weekly reports)
    let periodDate = new Date();
    if (reportType === 'weekly') {
      const match = period.match(/^(\d{4})-W(\d{2})$/);
      if (!match) {
        return res.status(400).json({ error: 'Invalid period format. Use YYYY-WNN (e.g., 2024-W03)' });
      }
      periodDate = getIsoWeekDate(parseInt(match[1], 10), parseInt(match[2], 10));
    } else {
      const match = period.match(/^(\d{4})-(\d{2})$/);
      if (!match) {
        return res.status(400).json({ error: 'Invalid period format. Use YYYY-MM (e.g., 2024-03)' });
      }
      const month = parseInt(match[2], 10);
      if (month < 1 || month > 12) {
        return res.status(400).json({ error: 'Month must be between 01 and 12' });
      }
      periodDate = new Date(parseInt(match[1], 10), month - 1, 1);
    }

    // Cache-only: generation happens through the POST endpoints.
    const periodKey = reportType === 'weekly'
      ? getIsoWeekString(periodDate)
      : `${periodDate.getFullYear()}-${String(periodDate.getMonth() + 1).padStart(2, '0')}`;
    let report = await loadReport(`${reportType}-${periodKey}.json`);
    
    if (!report) {
      return res.status(404).json({ 
        error: 'Report not found'
      });
    }
    
    // Convert to CSV
    const csvContent = formatReportAsCSV(report, viewType);
    
    // Set response headers for file download
    const filename = `${reportType}-${report.period}${viewType === 'comprehensive' ? '-complete' : '-' + viewType}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-cache');
    
    res.send(csvContent);
    
  } catch (error) {
    console.error(`Error exporting report: ${error.message}`);
    res.status(500).json({ 
      error: 'Failed to export report',
      details: 'See server logs'
    });
  }
});

export default router; 
