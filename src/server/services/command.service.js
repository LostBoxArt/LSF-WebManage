import { executeShellCommand } from '../utils/shell.js';
import { logAction, logDebug, logInfo, logError } from '../utils/logger.js';
import config from '../config/server.config.js';
import { appendJobUsageSnapshot } from '../utils/jobUsageStorage.js';
import { appendHostUsageSnapshot } from '../utils/hostUsageStorage.js';
import { updateLabCache, shouldDoDailyLabCacheUpdate } from '../utils/labCache.js';
import { isStateModifyingAction, extractActionFromCommand } from '../utils/actions.js';
import hostMonitoringManager from '../utils/hostMonitoringManager.js';
import { spawn } from 'child_process'; // Import spawn
import fs from 'fs';
import path from 'path';
import https from 'https';
import { getHostStatus, getAllHostsStatus, getGpuHosts, getUserJobStats, adminOpenHost, adminCloseHost } from '../utils/lsfCommands.js';
// Helper function to introduce delays
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Helper function to escape quotes for shell commands
const escapeShellQuotes = (str) => {
  // Escape double quotes by replacing them with \"
  return str.replace(/"/g, '\\"');
};

// Helper function to parse monitor_host commands with escaped quotes
const parseMonitorHostCommand = (commandString) => {
  // Remove leading/trailing whitespace
  const trimmed = commandString.trim();
  
  // Check if it starts with monitor_host
  if (!trimmed.startsWith('monitor_host ')) {
    return null;
  }
  
  // Check for --reboot flag and remove it for parsing
  const hasRebootFlag = trimmed.includes(' --reboot');
  const cleanedCommand = hasRebootFlag ? trimmed.replace(' --reboot', '') : trimmed;
  
  // Remove the 'monitor_host ' prefix
  const argsString = cleanedCommand.substring(13); // 'monitor_host '.length = 13
  
  // Parse quoted arguments first to determine where hostnames end
  const quotedParts = [];
  let currentPart = '';
  let inQuotes = false;
  let escaped = false;
  let quotedStartIndex = -1;
  
  for (let i = 0; i < argsString.length; i++) {
    const char = argsString[i];
    
    if (escaped) {
      currentPart += char;
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === '"') {
      if (inQuotes) {
        // End of quoted string
        quotedParts.push(currentPart);
        currentPart = '';
        inQuotes = false;
      } else {
        // Start of quoted string
        if (quotedStartIndex === -1) {
          quotedStartIndex = i; // Mark where first quote starts
        }
        inQuotes = true;
      }
    } else if (inQuotes) {
      currentPart += char;
    }
  }
  
  // Check if we have exactly 2 quoted parts
  if (quotedParts.length !== 2) {
    return null;
  }
  
  // Extract hostnames (everything before the first quote)
  const hostname = argsString.substring(0, quotedStartIndex).trim();
  if (!hostname) {
    return null;
  }
  
  return {
    hostname: hostname,
    username: quotedParts[0],
    reason: quotedParts[1],
    reboot: hasRebootFlag
  };
};

// Helper function to trigger Tower Automation reboot
const triggerTowerReboot = async (hostname) => {
  if (!config.tower.enabled) {
    throw new Error('Tower Automation is not enabled in configuration');
  }

  const towerUrl = `${config.tower.baseUrl}/api/controller/v2/workflow_job_templates/${config.tower.workflowTemplateId}/launch/`;
  
  // Prepare the full hostname (add domain if configured and not already present)
  const hostDomain = config.cluster?.hostDomain || '';
  const fullHostname = !hostname.includes('.') && hostDomain ? `${hostname}.${hostDomain}` : hostname;
  
  const payload = {
    extra_vars: {
      target_host: fullHostname,
      callback_url: config.tower.callbackUrl
    }
  };

  const postData = JSON.stringify(payload);
  
  const options = {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.tower.token}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData)
    },
    timeout: config.tower.timeout,
    // Allow self-signed certificates (using -k flag equivalent)
    rejectUnauthorized: false
  };

  return new Promise((resolve, reject) => {
    logDebug(`🔄 Sending Tower reboot request for ${fullHostname}...`);
    
    const req = https.request(towerUrl, options, (res) => {
      let responseData = '';
      
      res.on('data', (chunk) => {
        responseData += chunk;
      });
      
      res.on('end', () => {
        try {
          const response = JSON.parse(responseData);
          
          if (res.statusCode >= 200 && res.statusCode < 300) {
            logInfo(`✅ Tower reboot request successful for ${fullHostname}`);
            logDebug(`📋 Workflow Job ID: ${response.workflow_job || response.id}`);
            logDebug(`📊 Status: ${response.status}`);
            
            resolve({
              success: true,
              workflowJobId: response.workflow_job || response.id,
              status: response.status,
              message: `Tower reboot job initiated successfully (Job ID: ${response.workflow_job || response.id})`
            });
          } else {
            logError(`❌ Tower API error (${res.statusCode}):`, responseData);
            reject(new Error(`Tower API returned ${res.statusCode}: ${responseData}`));
          }
        } catch (parseError) {
          logError('❌ Error parsing Tower API response:', parseError);
          reject(new Error(`Invalid JSON response from Tower API: ${responseData}`));
        }
      });
    });

    req.on('error', (error) => {
      logError(`❌ Tower API request failed for ${fullHostname}:`, error);
      reject(new Error(`Tower API request failed: ${error.message}`));
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Tower API request timed out after ${config.tower.timeout}ms`));
    });

    req.write(postData);
    req.end();
  });
};

// Helper function to execute SSH command with timeout and retries
const executeSshWithRetry = async (host, command, retries = 2, timeout = 20000, initialDelay = 4000) => {
  const sshCommand = `ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=no ${host} "sleep ${initialDelay / 1000}; ${command}"`;
  
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const result = await Promise.race([
        executeShellCommand(sshCommand),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after ${timeout}ms`)), timeout)
        )
      ]);
      return result;
    } catch (error) {
      if (attempt === retries) {
        throw new Error(`Failed to retrieve data from ${host}: ${error.message}`);
      }
      await delay(2000);
    }
  }
  throw new Error(`Failed to retrieve data from ${host}`);
};


// Helper function to wait for host to come back online after reboot
const waitForHostOnline = async (host, timeoutMs = 300000) => {
  const startTime = Date.now();
  const pollInterval = 30000; // Check every 30 seconds
  
  while (Date.now() - startTime < timeoutMs) {
    try {
      logDebug(`🔍 Checking if host ${host} is back online...`);
      // Use new JSON-based query for reliable checking
      const hostStatus = await getHostStatus(host);
      
      // If we get a valid response, the host is back in LSF
      if (hostStatus && hostStatus.hostname) {
        logInfo(`📡 Host ${host} is responding to LSF commands (status: ${hostStatus.status})`);
        return true;
      }
    } catch (error) {
      logDebug(`⏳ Host ${host} not yet responding: ${error.message}`);
    }
    
    // Wait before next check
    await delay(pollInterval);
  }
  
  logError(`⏰ Timeout waiting for host ${host} to come back online`);
  return false;
};

// Helper function to verify host status is "ok"
const verifyHostStatus = async (host) => {
  try {
    // Use new JSON-based query for reliable status checking
    const hostStatus = await getHostStatus(host);
    logDebug(`🔍 Host ${host} current status: ${hostStatus.status}`);
    return hostStatus.status;
  } catch (error) {
    logError(`Error checking host ${host} status:`, error.message);
    return 'unknown';
  }
};

// Monitoring is now handled by the HostMonitoringManager

// Job usage monitoring system
let jobUsageMonitoringInterval = null;
let monitoringCycleCount = 0;

/**
 * Parse job data from check_jobs -u all output (much more efficient than bjobs!)
 * @param {string} jobOutput - Formatted check_jobs output
 * @returns {Object} User statistics object {username: {total, running, pending}}
 */
const parseCheckJobsOutput = (jobOutput) => {
  const lines = jobOutput.split('\n');
  const userStats = {};

  // Look for data lines after the header
  let inDataSection = false;
  
  for (const line of lines) {
    const trimmed = line.trim();
    
    // Skip until we find the separator line
    if (trimmed.includes('===================')) {
      inDataSection = true;
      continue;
    }
    
    // Skip header and empty lines
    if (!inDataSection || !trimmed || trimmed.includes('USERNAME')) {
      continue;
    }
    
    // Parse data line: USERNAME TOTAL RUNNING PENDING
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 4) {
      const username = parts[0];
      const total = parseInt(parts[1]) || 0;
      const running = parseInt(parts[2]) || 0;
      const pending = parseInt(parts[3]) || 0;
      
      userStats[username] = { total, running, pending };
    }
  }
  
  return userStats;
};

/**
 * Check if lab cache needs daily updating and update it if necessary
 * @param {string[]} currentUsers - List of currently active users
 */
const checkAndUpdateLabCache = async (currentUsers) => {
  try {
    const needsUpdate = await shouldDoDailyLabCacheUpdate();
    
    if (needsUpdate) {
      logInfo('🌅 Daily lab cache update starting (off-peak hours)...');
      await updateLabCache(currentUsers);
      logInfo('✅ Daily lab cache update completed successfully');
    }
  } catch (error) {
    logError(`❌ Error in daily lab cache update: ${error.message}`);
  }
};

/**
 * Start background job usage monitoring
 * Captures job statistics every 15 minutes and stores them for reporting
 */
const startJobUsageMonitoring = () => {
  if (jobUsageMonitoringInterval) {
    return; // Already running
  }

  logInfo('Starting job usage monitoring...');
  
  jobUsageMonitoringInterval = setInterval(async () => {
    try {
      // Get current job data using optimized JSON query
      const userStats = await getUserJobStats();
      
      // Get current host usage data using optimized JSON query
      let hostStats = [];
      try {
        hostStats = await getAllHostsStatus({ includeUtilization: true });
        
        // Map to legacy format for compatibility with storage
        hostStats = hostStats.map(host => ({
          hostname: host.hostname,
          status: host.status,
          jobLU: '', // Not available in JSON output, but not critical
          maxJobs: host.max,
          runningJobs: host.running,
          utilization: host.utilization,
          additionalInfo: '' // Not needed for monitoring
        }));
        
        // Host data collected silently
      } catch (hostError) {
        logError('Error collecting host stats:', hostError.message);
        hostStats = []; // Ensure it's an array even if empty
      }
      
      // Store user data if we have any
      if (Object.keys(userStats).length > 0) {
        await appendJobUsageSnapshot(userStats);
      }
      
      // Always store host data if we have any hosts (even if they have 0 jobs)
      if (hostStats.length > 0) {
        await appendHostUsageSnapshot(hostStats);
      }
      
      // Log monitoring status every hour (every 4th cycle)
      monitoringCycleCount++;
      if (monitoringCycleCount % 4 === 0) {
        logDebug(`📊 Monitoring: Captured data for ${Object.keys(userStats).length} users and ${hostStats.length} hosts`);
      }

      // Check if lab cache needs daily updating (during off-peak hours) - run asynchronously
      if (Object.keys(userStats).length > 0) {
        checkAndUpdateLabCache(Object.keys(userStats)).catch(error => {
          logError('❌ Error updating daily lab cache:', error.message);
        });
      }
      // Remove "no jobs" logging to reduce noise
      
    } catch (error) {
      logError(`❌ Error in job usage monitoring: ${error.message}`);
      // Don't throw error - just log it and continue monitoring
    }
  }, 15 * 60 * 1000); // Every 15 minutes
  
  logInfo('Job usage monitoring started (15-minute intervals)');
};

/**
 * Stop job usage monitoring
 */
const stopJobUsageMonitoring = () => {
  if (jobUsageMonitoringInterval) {
    clearInterval(jobUsageMonitoringInterval);
    jobUsageMonitoringInterval = null;
    logInfo('Job usage monitoring stopped');
  }
};

/**
 * Get job usage monitoring status
 */
const getJobUsageMonitoringStatus = () => {
  return {
    active: jobUsageMonitoringInterval !== null,
    interval: '15 minutes',
    nextCapture: jobUsageMonitoringInterval ? 'Unknown' : 'Not active'
  };
};


export class CommandService {
  // ... (keep existing checkGpuStatus, formatOutput, shouldLogAction, isStateModifyingAction, extractActionFromCommand) ...

  async executeStructuredHostAction(commandOrPayload, username) {
    const action = commandOrPayload.actionType;
    const { hosts, reason } = commandOrPayload.payload;

    if (!hosts || !Array.isArray(hosts) || hosts.length === 0) {
      throw new Error('No hosts provided for the action.');
    }

    const operationOutputMessages = [];
    const successMessages = [];
    const errorMessages = [];
    const allHostNames = hosts.join(' ');

    if (action === 'OPEN_HOSTS_STRUCTURED') {
      for (const singleHost of hosts) {
        try {
          await adminOpenHost(singleHost);
          const successMsg = `Host ${singleHost} opened by ${username}.`;
          operationOutputMessages.push(successMsg);
          successMessages.push(successMsg);
        } catch (error) {
          const errorMsg = `Failed to open host ${singleHost}: ${error.message}`;
          operationOutputMessages.push(errorMsg);
          errorMessages.push(errorMsg);
        }
      }

      const finalMessage = successMessages.concat(errorMessages).join('\n');
      await logAction(allHostNames, 'open_hosts', username, `${errorMessages.length > 0 ? 'PARTIAL_SUCCESS' : 'SUCCESS'} - ${finalMessage}`);
    } else if (action === 'CLOSE_HOSTS_STRUCTURED') {
      if (!reason) {
        throw new Error('Reason is required for closing hosts.');
      }

      for (const singleHost of hosts) {
        try {
          await adminCloseHost(singleHost, reason, username);
          const successMsg = `Host ${singleHost} closed by ${username}. Reason: ${reason}.`;
          operationOutputMessages.push(successMsg);
          successMessages.push(successMsg);
        } catch (error) {
          const errorMsg = `Failed to close host ${singleHost}: ${error.message}`;
          operationOutputMessages.push(errorMsg);
          errorMessages.push(errorMsg);
        }
      }

      const finalMessage = successMessages.concat(errorMessages).join('\n');
      await logAction(allHostNames, 'close_hosts', username, `${errorMessages.length > 0 ? 'PARTIAL_SUCCESS' : 'SUCCESS'} - ${finalMessage}`);
    } else {
      throw new Error(`Unsupported structured action: ${action}`);
    }

    return this.formatOutput(commandOrPayload, operationOutputMessages.join('\n') || 'No action taken or no output produced.');
  }

  async executeStructuredMonitorAction(payload, username, hostParam = 'localhost') {
    const { hosts, reason, reboot = false, openAfterReboot = true } = payload || {};

    if (!hosts || !Array.isArray(hosts) || hosts.length === 0) {
      throw new Error('No hosts provided for monitoring.');
    }

    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      throw new Error('Reason is required for monitoring.');
    }

    const closeErrors = [];
    const monitoredHosts = [];

    for (const singleHost of hosts) {
      try {
        let currentStatus = '';
        try {
          const hostStatus = await getHostStatus(singleHost);
          currentStatus = hostStatus.status;
        } catch (statusError) {
          logError(`Failed to get status for ${singleHost}:`, statusError);
          await logAction(singleHost, 'monitor_status_check_failed', username, `ERROR - ${statusError.message}`);
          closeErrors.push(`${singleHost}: Failed to check status (${statusError.message})`);
          continue;
        }

        if (currentStatus === 'closed_Adm') {
          const rebootStatus = reboot ? ` (Reboot enabled${openAfterReboot ? ', reopen enabled' : ', reopen disabled'})` : '';
          await logAction(singleHost, 'monitor_host', username, `INFO - Host already closed${rebootStatus}. Reason: ${reason}`);
        } else {
          await adminCloseHost(singleHost, reason, username);
          const rebootStatus = reboot ? ` (Reboot enabled${openAfterReboot ? ', reopen enabled' : ', reopen disabled'})` : '';
          await logAction(singleHost, 'monitor_host', username, `SUCCESS - Host closed for monitoring${rebootStatus}. Reason: ${reason}`);
        }

        try {
          hostMonitoringManager.startMonitoring(singleHost, username, reason, reboot, true, { openAfterReboot });
          monitoredHosts.push(singleHost);
        } catch (monitorError) {
          logError(`Failed to start monitoring for ${singleHost}:`, monitorError);
          await logAction(singleHost, 'monitor_host', username, `ERROR - Failed to start monitoring: ${monitorError.message}`);
          closeErrors.push(`${singleHost}: Failed to start monitoring (${monitorError.message})`);
        }
      } catch (error) {
        logError(`Failed to close host ${singleHost} for monitoring:`, error);
        await logAction(singleHost, 'monitor_host', username, `ERROR - Failed to close host for monitoring: ${error.message}`);
        closeErrors.push(`${singleHost}: ${error.message}`);
      }
    }

    let responseMessage = '';
    if (monitoredHosts.length > 0) {
      const rebootSummary = reboot
        ? openAfterReboot
          ? ' (with reboot enabled; host will reopen after reboot)'
          : ' (with reboot enabled; host will remain closed after reboot)'
        : '';
      responseMessage += `Monitoring initiated for host(s): ${monitoredHosts.join(', ')}${rebootSummary}. `;
    }
    if (closeErrors.length > 0) {
      responseMessage += `Errors encountered: ${closeErrors.join('; ')}.`;
    }
    if (monitoredHosts.length === 0 && closeErrors.length === 0) {
      responseMessage = 'No valid hosts provided or found for monitoring.';
    } else if (monitoredHosts.length === 0 && closeErrors.length > 0) {
      responseMessage = `Failed to initiate monitoring for any hosts. Errors: ${closeErrors.join('; ')}.`;
      await logAction(hostParam, 'monitor_host', username, `ERROR - ${responseMessage}`);
      throw new Error(responseMessage);
    }

    return responseMessage;
  }

  /**
   * Execute a command and log the action
   * @param {string} commandOrPayload - The command or structured payload to execute
   * @param {string} username - The username of the user executing the command
   * @param {string} hostParam - The host context (often localhost for the server)
   * @returns {Promise<string>} - The command output or confirmation message
   */
  async executeCommand(commandOrPayload, username, hostParam = 'localhost') {
    let action;

    if (typeof commandOrPayload === 'object' && commandOrPayload.actionType && 
        (commandOrPayload.actionType === 'OPEN_HOSTS_STRUCTURED' ||
          commandOrPayload.actionType === 'CLOSE_HOSTS_STRUCTURED')) {
      return this.executeStructuredHostAction(commandOrPayload, username);
    } else if (typeof commandOrPayload === 'object' && commandOrPayload.actionType === 'MONITOR_HOST_STRUCTURED') {
      return this.executeStructuredMonitorAction(commandOrPayload.payload, username, hostParam);

    } else if (typeof commandOrPayload === 'string') {
      // ===== BEGIN PRESERVED STRING COMMAND LOGIC (from original file) =====
      const originalCommandString = commandOrPayload; // Keep original string for clarity
      action = extractActionFromCommand(originalCommandString);

      if (action === 'monitor_host') {
        // Handle monitor_host command
        const parsedCommand = parseMonitorHostCommand(originalCommandString);
        if (!parsedCommand) {
            logAction(hostParam, action, username, `ERROR - Invalid monitor_host command format: ${originalCommandString}`); // Log original for debugging
            throw new Error('Invalid monitor_host command format.');
        }
        const { hostname, username: commandUsername, reason, reboot } = parsedCommand;

        if (commandUsername !== username) {
           logAction(hostParam, action, username, `ERROR - Mismatched user in monitor_host command: ${commandUsername} vs ${username}`);
           throw new Error('Command user mismatch.');
        }

        return this.executeStructuredMonitorAction({
          hosts: hostname.split(/\s+/).filter(h => h),
          reason,
          reboot
        }, username, hostParam);
      }

      // --- Original executeCommand logic for other string commands ---
      try {
        const output = await executeShellCommand(originalCommandString); // Call shell.js
        
        if (this.shouldLogAction(originalCommandString)) {
          const legacyAction = extractActionFromCommand(originalCommandString);
          let targetHost = hostParam;
          
          if (legacyAction === 'open_hosts' || legacyAction === 'close_hosts') {
            // This logging will eventually be fully handled by the structured path
            const parts = originalCommandString.split(' ');
            if (parts.length > 1) {
              targetHost = parts[1].split(',')[0];
            }
          }
          
          if (isStateModifyingAction(legacyAction)) {
            await logAction(targetHost, legacyAction, username, `SUCCESS - ${output.trim()}`);
          }
        }
        
        return this.formatOutput(originalCommandString, output);
      } catch (error) {
        if (this.shouldLogAction(originalCommandString)) {
          const legacyActionForError = extractActionFromCommand(originalCommandString);
          await logAction(hostParam, legacyActionForError, username, `ERROR - ${error.message}`);
        }
        throw error;
      }
      // ===== END PRESERVED STRING COMMAND LOGIC =====
    } else {
      throw new Error('Invalid command or payload structure.');
    }
  }


  // --- Methods that should be INSIDE the class ---

  /**
   * Fetches GPU status from all relevant nodes, filtering out hosts that cause errors.
   * @returns {Promise<Array<object>>} - Array of host GPU data or error objects.
   */
  async checkGpuStatus() {
    let allHosts = [];
    try {
      // Use new JSON-based query to get GPU hosts
      const gpuHostsData = await getGpuHosts();
      allHosts = gpuHostsData.map(host => host.hostname);

      if (!allHosts.length) {
        return []; // Return empty array directly
      }
    } catch (error) {
      logError("Failed to retrieve GPU host list:", error);
      throw new Error(`Failed to retrieve GPU host list: ${error.message}`);
    }

    // Process all hosts
    const hostsToProcess = allHosts;

    if (!hostsToProcess.length) {
        return [];
    }

    const nvidiaSmiCommand = 'nvidia-smi --query-gpu=index,utilization.gpu,memory.used,memory.free,memory.total --format=csv,noheader,nounits';

    const results = await Promise.allSettled(
      hostsToProcess.map(host => executeSshWithRetry(host, nvidiaSmiCommand))
    );

    const processedData = results.reduce((acc, result, index) => {
      const host = hostsToProcess[index]; 

      if (result.status === 'fulfilled') {
        try {
          const rawOutput = result.value; 
          if (typeof rawOutput !== 'string') {
            return acc; // Skip silently
          }
          const lines = rawOutput.trim().split('\n').filter(line => line.trim() !== '');

          if (lines.length === 0) {
            acc.push({ host, gpus: [] });
            return acc;
          }

          const gpus = lines.map(line => {
            const parts = line.split(',').map(s => s.trim());
            if (parts.length !== 5) {
              return null; // Skip malformed lines silently
            }
            const [gpu_id_str, util_str, mem_used_str, mem_free_str, mem_total_str] = parts;

            const gpu_id = parseInt(gpu_id_str, 10);
            const utilization_percent = parseInt(util_str, 10);
            const memory_used_mb = parseInt(mem_used_str, 10);
            const memory_free_mb = parseInt(mem_free_str, 10);
            const total_memory_mb = parseInt(mem_total_str, 10);

            if (isNaN(gpu_id) || isNaN(utilization_percent) || isNaN(memory_used_mb) || isNaN(memory_free_mb) || isNaN(total_memory_mb)) {
              return null; // Skip invalid data silently
            }

            return {
              gpu_id, utilization_percent, memory_used_mb, memory_free_mb, total_memory_mb,
            };
          }).filter(gpu => gpu !== null);

          if (gpus.length > 0) {
            acc.push({ host, gpus });
          }
          // Skip hosts with no valid GPU data silently
        } catch (parseError) {
          // Skip hosts with parsing errors silently
        }
      } else { // result.status === 'rejected'
        // Skip failed hosts silently
      }
      return acc;
    }, []);
    
    // Return the array of processed data directly
    return processedData; 
  }

  /**
   * Fetches host status from all nodes using bhosts -w, providing job count information.
   * @returns {Promise<Array<object>>} - Array of host status data with job counts.
   */
  async checkHostsStatus() {
    try {
      // Use new JSON-based query for reliable parsing
      const hostStats = await getAllHostsStatus({ includeUtilization: true });
      
      // Map to expected format (maintaining compatibility with frontend)
      const hostData = hostStats.map(host => ({
        hostname: host.hostname,
        status: host.status,
        jobLU: '', // Not available in JSON output, but not critical for display
        maxJobs: host.max,
        runningJobs: host.running,
        utilization: host.utilization,
        additionalInfo: '' // Admin comments require separate -l query
      }));

      return hostData;

    } catch (error) {
      logError("Failed to retrieve host status:", error);
      throw new Error(`Failed to retrieve host status: ${error.message}`);
    }
  }


  /**
   * Format the output based on the command
   * @param {string} commandOrPayload - The command or structured payload that was executed
   * @param {string} output - The raw output from the command
   * @returns {string} - The formatted output
   */
  formatOutput(commandOrPayload, output) {
    let commandString = '';
    if (typeof commandOrPayload === 'string') {
      commandString = commandOrPayload;
    } else if (typeof commandOrPayload === 'object' && commandOrPayload.actionType) {
      // For new structured commands, the 'output' is already the aggregated multi-line string.
      return output; 
    }

    // === Existing formatOutput logic for string commands (copied from original file) ===
    if (commandString.startsWith('check_jobs')) {
        try {
          const lines = output.split('\n');
          let result = 'LSF Jobs Summary:\n\n';
          
          if (lines.length > 0 && lines[0].includes("USERNAME")) {
            result += lines[0] + '\n';
            result += '='.repeat(lines[0].length > 50 ? lines[0].length : 50) + '\n';
            for (let i = 1; i < lines.length; i++) {
              const line = lines[i].trim();
              if (!line) continue;
              result += line + '\n';
            }
          } else {
             result = output; 
          }
          return result;
        } catch (parseError) {
          logError('Error parsing job data for formatting:', parseError);
          return output; 
        }
    }
    if (commandString.includes('check_unavailable_hosts') && !output.includes('unavail')) {
        return "No unavailable hosts found.";
    }
    // For all commands, ensure the output is plain text (not HTML) - this was in original file
    // This might be too aggressive or not needed if output is purely from shell.
    // output = output.replace(/<[^>]*>/g, ''); 
    
    // For GPFS commands, handle special formatting - from original
    if (commandString.includes('manage_gpfs') || commandString.includes('gphealth')) {
      if (!output.trim()) {
        return "No GPFS information available.";
      }
    }
    // === End existing formatOutput logic ===
    return output; 
  }

  /**
   * Check if a command should be logged
   * @param {string} commandOrPayload - The command or structured payload to check
   * @returns {boolean} - Whether the command should be logged
   */
  shouldLogAction(commandOrPayload) {
    let actionToEvaluate = '';
    if (typeof commandOrPayload === 'string') {
      actionToEvaluate = extractActionFromCommand(commandOrPayload);
    } else if (typeof commandOrPayload === 'object' && commandOrPayload.actionType) {
      if (commandOrPayload.actionType === 'OPEN_HOSTS_STRUCTURED') {
        actionToEvaluate = 'open_hosts';
      } else if (commandOrPayload.actionType === 'CLOSE_HOSTS_STRUCTURED') {
        actionToEvaluate = 'close_hosts';
      }
      // Add other mappings if new structured commands are added
    }
    // Original logic: return isStateModifyingAction(actionToEvaluate) || actionToEvaluate.includes('ERROR');
    // Using config.logs.actionsToLog as per previous attempt and common practice:
    return config.logs.actionsToLog.includes(actionToEvaluate);
  }

} // End of CommandService class

export default new CommandService();

// Export job usage monitoring functions
export {
  startJobUsageMonitoring,
  stopJobUsageMonitoring,
  getJobUsageMonitoringStatus,
  delay,
  verifyHostStatus
};
