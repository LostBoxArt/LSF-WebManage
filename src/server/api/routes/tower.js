import express from 'express';
import { logAction } from '../../utils/logger.js';

const router = express.Router();

/**
 * Tower Automation callback endpoint
 * Receives workflow job status updates from Tower
 */
router.post('/callback', async (req, res) => {
  try {
    const callbackData = req.body;
    
    // Log the callback for debugging
    console.log('📡 Received Tower callback:', JSON.stringify(callbackData, null, 2));
    
    // Extract relevant information
    const {
      id,
      name,
      status,
      workflow_job,
      extra_vars,
      started,
      finished,
      failed,
      elapsed
    } = callbackData;
    
    // Parse extra_vars if it's a string
    let parsedExtraVars = {};
    try {
      if (typeof extra_vars === 'string') {
        parsedExtraVars = JSON.parse(extra_vars);
      } else {
        parsedExtraVars = extra_vars || {};
      }
    } catch (parseError) {
      console.warn('⚠️ Could not parse extra_vars:', extra_vars);
    }
    
    const targetHost = parsedExtraVars.target_host || 'unknown';
    const workflowJobId = workflow_job || id;
    
    // Log the Tower workflow status
    let logMessage = '';
    let logLevel = 'INFO';
    
    switch (status) {
      case 'pending':
        logMessage = `Tower workflow ${workflowJobId} is pending for host ${targetHost}`;
        break;
      case 'waiting':
        logMessage = `Tower workflow ${workflowJobId} is waiting for host ${targetHost}`;
        break;
      case 'running':
        logMessage = `Tower workflow ${workflowJobId} is running on host ${targetHost}`;
        break;
      case 'successful':
        logMessage = `Tower workflow ${workflowJobId} completed successfully for host ${targetHost} (elapsed: ${elapsed}s)`;
        logLevel = 'SUCCESS';
        break;
      case 'failed':
        logMessage = `Tower workflow ${workflowJobId} failed for host ${targetHost} (elapsed: ${elapsed}s)`;
        logLevel = 'ERROR';
        break;
      case 'error':
        logMessage = `Tower workflow ${workflowJobId} encountered an error for host ${targetHost}`;
        logLevel = 'ERROR';
        break;
      case 'canceled':
        logMessage = `Tower workflow ${workflowJobId} was canceled for host ${targetHost}`;
        logLevel = 'WARN';
        break;
      default:
        logMessage = `Tower workflow ${workflowJobId} status: ${status} for host ${targetHost}`;
    }
    
    // Log to our system
    await logAction(
      targetHost, 
      'tower_callback', 
      'tower-system', 
      `${logLevel} - ${logMessage}`
    );
    
    // Store callback data for potential future use
    // You could store this in a database or file for tracking
    console.log(`📋 Tower Job ${workflowJobId}: ${status} - ${targetHost}`);
    
    // Respond to Tower that we received the callback
    res.status(200).json({
      message: 'Callback received successfully',
      job_id: workflowJobId,
      target_host: targetHost,
      status: status,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ Error processing Tower callback:', error);
    
    // Still respond with 200 to avoid Tower retries
    res.status(200).json({
      message: 'Callback received with errors',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * Health check endpoint for Tower callbacks
 */
router.get('/callback/health', (req, res) => {
  res.status(200).json({
    message: 'Tower callback endpoint is healthy',
    timestamp: new Date().toISOString()
  });
});

export default router;
