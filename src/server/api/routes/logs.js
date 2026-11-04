import express from 'express';
import logService from '../../services/log.service.js';
import { requireAuth } from '../../middleware/auth.middleware.js';

const router = express.Router();

/**
 * Stream logs endpoint
 * GET /api/logs/stream
 */
router.get('/stream', requireAuth, (req, res) => {
  // Set headers for SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  
  // Flag to track connection status
  let isConnectionActive = true;
  
  // Send initial log entries
  const sendLogEntries = async () => {
    if (!isConnectionActive) {
      return;
    }

    try {
      const entries = await logService.getLastLogEntries(50);
      res.write(`data: ${JSON.stringify({ type: 'history', entries })}\n\n`);
    } catch (error) {
      console.error('Error sending log entries:', error);
      res.write(`data: ${JSON.stringify({ type: 'error', message: 'Error retrieving log entries' })}\n\n`);
    }
  };

  // Send initial log entries
  sendLogEntries();

  // Set up log file watcher; a fresh install may not have the file yet.
  let logWatcher = null;
  try {
    logWatcher = logService.watchLogFile(async () => {
      await sendLogEntries();
    });
  } catch (error) {
    console.error('Log watcher unavailable:', error.message);
  }

  // Set up keep-alive interval
  const keepAliveInterval = setInterval(() => {
    if (isConnectionActive) {
      res.write(`data: ${JSON.stringify({ type: 'keepalive', timestamp: new Date().toISOString() })}\n\n`);
    }
  }, 30000); // 30 seconds

  // Handle client disconnect
  req.on('close', () => {
    console.log('Client disconnected from history watch');
    isConnectionActive = false;
    if (logWatcher) logWatcher.close();
    clearInterval(keepAliveInterval);
    res.end();
  });

  // Handle errors
  req.on('error', (error) => {
    console.error('SSE connection error:', error);
    isConnectionActive = false;
    if (logWatcher) logWatcher.close();
    clearInterval(keepAliveInterval);
    res.end();
  });

  // Handle server errors
  res.on('error', (error) => {
    console.error('SSE response error:', error);
    isConnectionActive = false;
    if (logWatcher) logWatcher.close();
    clearInterval(keepAliveInterval);
  });
});

/**
 * Get action history endpoint
 * GET /api/logs/history
 */
router.get('/history', requireAuth, async (req, res) => {
  try {
    const entries = await logService.getLastLogEntries(50);
    res.json(entries);
  } catch (error) {
    console.error('Error getting action history:', error);
    res.status(500).json({ error: 'Failed to get action history' });
  }
});

/**
 * Get recent errors endpoint (for external monitoring servers)
 * GET /api/logs/errors
 * 
 * Requires an authenticated session (or trusted TUI client).
 */
router.get('/errors', requireAuth, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const hours = parseInt(req.query.hours) || 24;
    
    // Get log entries and filter for errors
    const allEntries = await logService.getLastLogEntries(limit * 2); // Get more to ensure we have enough errors
    
    // Filter for error entries
    const errorEntries = allEntries.filter(entry => 
      entry.result && entry.result.includes('ERROR')
    );
    
    // Filter by time if requested
    const cutoffTime = new Date();
    cutoffTime.setHours(cutoffTime.getHours() - hours);
    
    const recentErrors = errorEntries.filter(entry => {
      try {
        // Try to parse the timestamp
        let entryTime = new Date(entry.timestamp);
        
        // If parsing fails, try to handle the format "YYYY-DD-MM HH:MM:SS"
        if (isNaN(entryTime.getTime())) {
          // The logs use format "YYYY-DD-MM HH:MM:SS" but we need "YYYY-MM-DD HH:MM:SS"
          // So we need to swap the day and month positions
          const fixedTimestamp = entry.timestamp.replace(
            /^(\d{4})-(\d{2})-(\d{2})(.*)/, 
            '$1-$3-$2$4'
          );
          entryTime = new Date(fixedTimestamp);
        }
        
        // If still invalid, include it anyway (don't filter out due to date parsing issues)
        // This ensures errors are always shown regardless of timestamp format issues
        if (isNaN(entryTime.getTime())) {
          return true;
        }
        
        return entryTime >= cutoffTime;
      } catch (error) {
        // If any parsing error occurs, include the entry anyway
        return true;
      }
    }).slice(0, limit);
    
    // Format response for external monitoring
    const response = {
      timestamp: new Date().toISOString(),
      server: process.env.HOSTNAME || 'lsf-webmanage',
      error_count: recentErrors.length,
      time_range_hours: hours,
      errors: recentErrors.map(entry => ({
        timestamp: entry.timestamp,
        host: entry.host,
        action: entry.action,
        user: entry.user,
        error: entry.result,
        severity: 'error'
      }))
    };
    
    res.json(response);
  } catch (error) {
    console.error('Error getting recent errors:', error);
    res.status(500).json({ 
      error: 'Failed to get recent errors',
      timestamp: new Date().toISOString(),
      server: process.env.HOSTNAME || 'lsf-webmanage'
    });
  }
});

export default router; 