/**
 * LSF Command Utilities - Optimized wrappers for LSF commands
 * 
 * This module provides robust, JSON-based interfaces to LSF commands (bhosts, bjobs, etc.)
 * Uses modern LSF 10.1+ features:
 * - JSON output for reliable parsing
 * - Custom field selection with -o flag
 * - Resource requirement filtering with -R flag
 * - Proper error handling
 * 
 * Supported commands: bhosts, bjobs, bqueues
 * Admin commands: badmin (no JSON support, simple wrappers)
 * 
 * @module lsfCommands
 */

import { executeShellCommand } from './shell.js';
import { logDebug, logError, logWarn } from './logger.js';
import { quoteHostList, quoteShellArg, validateHostname } from './commandSafety.js';

/**
 * Parse JSON output from LSF commands with error handling
 * @private
 */
const parseLSFJson = (output, commandName) => {
  try {
    const parsed = JSON.parse(output);
    return parsed;
  } catch (error) {
    logError(`Failed to parse ${commandName} JSON output:`, error);
    throw new Error(`Invalid JSON from ${commandName}: ${error.message}`);
  }
};

/**
 * Execute bhosts command with JSON output
 * 
 * @param {Object} options - Query options
 * @param {string|string[]} [options.hosts] - Specific host name(s) or 'all' for all hosts
 * @param {string[]} [options.fields] - Fields to retrieve. Use 'all' or specific fields like ['HOST_NAME', 'STATUS', 'RUN', 'MAX']
 * @param {string} [options.resourceReq] - Resource requirement string (e.g., "status==ok", "ngpus>0")
 * @param {boolean} [options.useJson=true] - Use JSON output (requires fields to be specified)
 * @param {boolean} [options.gpu] - Show GPU information
 * @param {boolean} [options.detailed] - Use -l for detailed output (forces text mode)
 * @returns {Promise<Object|string>} Parsed JSON object with host data or raw text output
 * 
 * @example
 * // Get specific host with running job count
 * const host = await queryBhosts({ 
 *   hosts: 'node001', 
 *   fields: ['HOST_NAME', 'STATUS', 'RUN', 'MAX'] 
 * });
 * 
 * @example
 * // Get all hosts with GPUs
 * const gpuHosts = await queryBhosts({ 
 *   resourceReq: 'ngpus>0',
 *   fields: ['HOST_NAME', 'STATUS', 'NGPUS', 'NGPUS_ALLOC']
 * });
 * 
 * @example
 * // Get closed admin hosts with no jobs
 * const emptyHosts = await queryBhosts({
 *   resourceReq: 'status==closed_Adm && run==0',
 *   fields: ['HOST_NAME', 'RUN', 'MAX']
 * });
 */
export const queryBhosts = async (options = {}) => {
  const {
    hosts = null,
    fields = ['HOST_NAME', 'STATUS', 'RUN', 'MAX', 'NJOBS'],
    resourceReq = null,
    useJson = true,
    gpu = false,
    detailed = false
  } = options;

  let command = 'bhosts';
  
  // Add resource requirement filter
  if (resourceReq) {
    command += ` -R "${resourceReq}"`;
  }
  
  // Handle detailed mode (text output only)
  if (detailed) {
    command += ' -l';
    if (gpu) {
      command += ' -gpu';
    }
    if (hosts) {
      const hostList = Array.isArray(hosts) ? hosts.join(' ') : hosts;
      command += ` ${hostList}`;
    }
    
    const output = await executeShellCommand(command);
    return output; // Return raw text for detailed output
  }
  
  // Handle JSON mode
  if (useJson && fields) {
    const fieldList = Array.isArray(fields) && fields.length === 1 && fields[0] === 'all' 
      ? 'all' 
      : Array.isArray(fields) ? fields.join(' ') : fields;
    
    command += ` -o "${fieldList}" -json`;
    if (gpu) {
      command += ' -gpu';
    }
  } else {
    // Fallback to -w with -noheader for text parsing
    command += ' -w -noheader';
    if (gpu) {
      command += ' -gpu';
    }
  }
  
  // Add host filter
  if (hosts && hosts !== 'all') {
    const hostList = Array.isArray(hosts)
      ? quoteHostList(hosts)
      : quoteShellArg(validateHostname(hosts));
    command += ` ${hostList}`;
  }
  
  logDebug(`Executing bhosts: ${command}`);
  
  try {
    const output = await executeShellCommand(command);
    
    if (useJson && fields) {
      return parseLSFJson(output, 'bhosts');
    }
    
    return output; // Return raw text output
  } catch (error) {
    logError(`bhosts command failed: ${command}`, error);
    throw error;
  }
};

/**
 * Get host status with running job count (optimized for monitoring)
 * 
 * @param {string} hostname - The hostname to query
 * @returns {Promise<Object>} Host status object with { hostname, status, running, max, njobs, utilization }
 * 
 * @example
 * const status = await getHostStatus('node001');
 * console.log(`${status.hostname}: ${status.running}/${status.max} jobs (${status.utilization}%)`);
 */
export const getHostStatus = async (hostname) => {
  try {
    const result = await queryBhosts({
      hosts: hostname,
      fields: ['HOST_NAME', 'STATUS', 'RUN', 'MAX', 'NJOBS'],
      useJson: true
    });
    
    if (!result.RECORDS || result.RECORDS.length === 0) {
      throw new Error(`Host ${hostname} not found`);
    }
    
    const record = result.RECORDS[0];
    const running = parseInt(record.RUN, 10) || 0;
    const max = parseInt(record.MAX, 10) || 0;
    const njobs = parseInt(record.NJOBS, 10) || 0;
    const utilization = max > 0 ? Math.round((running / max) * 100) : 0;
    
    return {
      hostname: record.HOST_NAME,
      status: record.STATUS,
      running,
      max,
      njobs,
      utilization
    };
  } catch (error) {
    logError(`Failed to get status for host ${hostname}:`, error);
    throw error;
  }
};

/**
 * Get all hosts status (optimized for dashboard/monitoring)
 * 
 * @param {Object} options - Query options
 * @param {string} [options.statusFilter] - Filter by status (e.g., 'ok', 'closed_Adm', 'closed_Full')
 * @param {boolean} [options.includeUtilization=true] - Calculate utilization percentage
 * @returns {Promise<Array>} Array of host status objects
 * 
 * @example
 * // Get all closed admin hosts
 * const closedHosts = await getAllHostsStatus({ statusFilter: 'closed_Adm' });
 */
export const getAllHostsStatus = async (options = {}) => {
  const { statusFilter = null, includeUtilization = true } = options;
  
  try {
    // Build resource requirement if status filter provided
    let resourceReq = null;
    if (statusFilter) {
      resourceReq = `status==${statusFilter}`;
    }
    
    const result = await queryBhosts({
      fields: ['HOST_NAME', 'STATUS', 'RUN', 'MAX', 'NJOBS', 'SSUSP', 'USUSP', 'RSV'],
      resourceReq,
      useJson: true
    });
    
    if (!result.RECORDS) {
      return [];
    }
    
    return result.RECORDS.map(record => {
      const running = parseInt(record.RUN, 10) || 0;
      const max = parseInt(record.MAX, 10) || 0;
      const njobs = parseInt(record.NJOBS, 10) || 0;
      const ssusp = parseInt(record.SSUSP, 10) || 0;
      const ususp = parseInt(record.USUSP, 10) || 0;
      const rsv = parseInt(record.RSV, 10) || 0;
      
      const hostData = {
        hostname: record.HOST_NAME,
        status: record.STATUS,
        running,
        max,
        njobs,
        ssusp,
        ususp,
        rsv
      };
      
      if (includeUtilization) {
        hostData.utilization = max > 0 ? Math.round((running / max) * 100) : 0;
      }
      
      return hostData;
    });
  } catch (error) {
    logError('Failed to get all hosts status:', error);
    throw error;
  }
};

/**
 * Get GPU hosts with GPU allocation information
 * 
 * @returns {Promise<Array>} Array of GPU host information
 * 
 * @example
 * const gpuHosts = await getGpuHosts();
 * gpuHosts.forEach(host => {
 *   console.log(`${host.hostname}: ${host.ngpus_alloc}/${host.ngpus} GPUs allocated`);
 * });
 */
export const getGpuHosts = async () => {
  try {
    // Use -w -gpu to match bhosts -w -gpu behavior (text mode, as JSON may not be supported with -gpu)
    // The -gpu flag changes output format to show GPU information per GPU line
    const output = await queryBhosts({
      gpu: true,
      useJson: false  // Use text mode since -gpu may not support JSON
    });
    
    // Parse text output: bhosts -w -gpu format
    // Format: HOST_NAME   STATUS   GPU_ID   MODEL   MUSED   MRSV   NJOBS   RUN   SUSP   RSV   VENDOR
    const lines = output.trim().split('\n').filter(line => line.trim());
    
    if (lines.length === 0) {
      return [];
    }
    
    // Group by hostname since each GPU appears on a separate line
    const hostMap = new Map();
    
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 3) continue;
      
      const hostname = parts[0];
      const status = parts[1];
      
      // Initialize host entry if not exists
      if (!hostMap.has(hostname)) {
        hostMap.set(hostname, {
          hostname: hostname,
          status: status,
          ngpus: 0,
          ngpus_alloc: 0,
          ngpus_excl_alloc: 0,
          ngpus_shared_alloc: 0,
          running: 0,
          max: 0,
          gpu_ids: []
        });
      }
      
      const host = hostMap.get(hostname);
      host.ngpus += 1; // Count GPUs per host
      
      // Try to extract GPU allocation info if available
      // RUN column (index 7) shows running jobs using this GPU
      if (parts.length > 7) {
        const run = parseInt(parts[7], 10) || 0;
        if (run > 0) {
          host.ngpus_alloc += 1;
        }
      }
      
      // Track GPU IDs
      if (parts.length > 2 && parts[2]) {
        host.gpu_ids.push(parts[2]);
      }
    }
    
    // Convert map to array and try to get additional host info
    const gpuHosts = Array.from(hostMap.values());
    
    // For each GPU host, get additional host-level info (MAX slots, etc.)
    // by querying without -gpu flag
    if (gpuHosts.length > 0) {
      const hostnames = gpuHosts.map(h => h.hostname);
      try {
        const hostInfoResult = await queryBhosts({
          hosts: hostnames,
          fields: ['HOST_NAME', 'STATUS', 'RUN', 'MAX', 'NGPUS', 'NGPUS_ALLOC'],
          useJson: true
        });
        
        if (hostInfoResult.RECORDS) {
          const hostInfoMap = new Map();
          hostInfoResult.RECORDS.forEach(record => {
            hostInfoMap.set(record.HOST_NAME, {
              max: parseInt(record.MAX, 10) || 0,
              running: parseInt(record.RUN, 10) || 0,
              ngpus: parseInt(record.NGPUS, 10) || 0,
              ngpus_alloc: parseInt(record.NGPUS_ALLOC, 10) || 0
            });
          });
          
          // Merge host info into GPU hosts
          gpuHosts.forEach(host => {
            const info = hostInfoMap.get(host.hostname);
            if (info) {
              host.max = info.max;
              host.running = info.running;
              // Use the more accurate NGPUS from the non-GPU query if available
              if (info.ngpus > 0) {
                host.ngpus = info.ngpus;
                host.ngpus_alloc = info.ngpus_alloc;
              }
            }
          });
        }
      } catch (infoError) {
        // If we can't get additional info, use what we have from -gpu output
        logDebug(`Could not fetch additional host info for GPU hosts: ${infoError.message}`);
      }
    }
    
    return gpuHosts;
  } catch (error) {
    // Handle case where no GPU hosts are available - return empty array instead of throwing
    if (error.message && (
      error.message.includes('Not enough host') || 
      error.message.includes('currently eligible') ||
      error.message.includes('No matching host') ||
      error.message.includes('Invalid JSON')
    )) {
      logDebug('No GPU hosts currently available or GPU query format issue');
      return [];
    }
    logError('Failed to get GPU hosts:', error);
    throw error;
  }
};

/**
 * Get detailed host information including admin comments
 * Uses bhosts -l for detailed information (text output)
 * 
 * @param {string} hostname - The hostname to query
 * @returns {Promise<string>} Detailed host information as text
 */
export const getHostDetails = async (hostname) => {
  try {
    return await queryBhosts({
      hosts: hostname,
      detailed: true
    });
  } catch (error) {
    logError(`Failed to get details for host ${hostname}:`, error);
    throw error;
  }
};

/**
 * Find hosts matching specific criteria
 * 
 * @param {Object} criteria - Search criteria
 * @param {string} [criteria.status] - Host status to match
 * @param {number} [criteria.minRunning] - Minimum running jobs
 * @param {number} [criteria.maxRunning] - Maximum running jobs
 * @param {boolean} [criteria.hasGpus] - Must have GPUs
 * @param {boolean} [criteria.isEmpty] - Must have zero running jobs
 * @returns {Promise<Array>} Array of matching hosts
 * 
 * @example
 * // Find closed admin hosts with no running jobs
 * const emptyClosedHosts = await findHosts({
 *   status: 'closed_Adm',
 *   isEmpty: true
 * });
 */
export const findHosts = async (criteria) => {
  const { status, minRunning, maxRunning, hasGpus, isEmpty } = criteria;
  
  // Build resource requirement string
  const conditions = [];
  
  if (status) {
    conditions.push(`status==${status}`);
  }
  
  if (isEmpty) {
    conditions.push('run==0');
  } else {
    if (minRunning !== undefined) {
      conditions.push(`run>=${minRunning}`);
    }
    if (maxRunning !== undefined) {
      conditions.push(`run<=${maxRunning}`);
    }
  }
  
  if (hasGpus) {
    conditions.push('ngpus>0');
  }
  
  const resourceReq = conditions.length > 0 ? conditions.join(' && ') : null;
  
  try {
    const result = await queryBhosts({
      fields: ['HOST_NAME', 'STATUS', 'RUN', 'MAX', 'NGPUS'],
      resourceReq,
      useJson: true
    });
    
    if (!result.RECORDS) {
      return [];
    }
    
    return result.RECORDS.map(record => ({
      hostname: record.HOST_NAME,
      status: record.STATUS,
      running: parseInt(record.RUN, 10) || 0,
      max: parseInt(record.MAX, 10) || 0,
      ngpus: parseInt(record.NGPUS, 10) || 0
    }));
  } catch (error) {
    logError('Failed to find hosts:', error);
    throw error;
  }
};

/**
 * Verify if a host is online and responding
 * 
 * @param {string} hostname - The hostname to verify
 * @returns {Promise<boolean>} True if host is found and responding
 */
export const isHostOnline = async (hostname) => {
  try {
    const result = await queryBhosts({
      hosts: hostname,
      fields: ['HOST_NAME', 'STATUS'],
      useJson: true
    });
    
    return result.RECORDS && result.RECORDS.length > 0;
  } catch (error) {
    logDebug(`Host ${hostname} verification failed:`, error);
    return false;
  }
};

/**
 * Get memory information for hosts
 * 
 * @param {string|string[]} [hosts] - Specific host(s) or null for all
 * @returns {Promise<Array>} Array of host memory information
 */
export const getHostMemoryInfo = async (hosts = null) => {
  try {
    const result = await queryBhosts({
      hosts,
      fields: ['HOST_NAME', 'STATUS', 'TOTAL_MEM', 'RESERVED_MEM', 'AVAILABLE_MEM'],
      useJson: true
    });
    
    if (!result.RECORDS) {
      return [];
    }
    
    return result.RECORDS.map(record => ({
      hostname: record.HOST_NAME,
      status: record.STATUS,
      total_mem: record.TOTAL_MEM,
      reserved_mem: record.RESERVED_MEM,
      available_mem: record.AVAILABLE_MEM
    }));
  } catch (error) {
    logError('Failed to get host memory info:', error);
    throw error;
  }
};

/**
 * ==================== BJOBS UTILITIES ====================
 * Job query functions with JSON output support
 */

/**
 * Query bjobs with JSON output
 * 
 * @param {Object} options - Query options
 * @param {string[]} [options.fields] - Fields to retrieve (e.g., ['user', 'stat', 'jobid'])
 * @param {string} [options.user] - Filter by user ('all' for all users)
 * @param {string} [options.host] - Filter by execution host
 * @param {string} [options.queue] - Filter by queue
 * @param {string} [options.state] - Filter by state: 'pend', 'run', 'susp', 'done', 'exit'
 * @param {boolean} [options.useJson=true] - Use JSON output
 * @returns {Promise<Object|string>} Parsed JSON object with job data or raw text
 * 
 * @example
 * // Get all jobs with user and status
 * const result = await queryBjobs({
 *   fields: ['user', 'stat', 'jobid'],
 *   user: 'all'
 * });
 */
export const queryBjobs = async (options = {}) => {
  const {
    fields = ['user', 'stat', 'jobid'],
    user = null,
    host = null,
    queue = null,
    state = null,
    useJson = true
  } = options;

  let command = 'bjobs';
  
  // Add user filter
  if (user) {
    command += ` -u ${user}`;
  }

  // Add host filter
  if (host) {
    command += ` -m ${quoteShellArg(validateHostname(host))}`;
  }
  
  // Add queue filter
  if (queue) {
    command += ` -q ${queue}`;
  }
  
  // Add state filter
  if (state) {
    const stateFlags = {
      'pend': '-p',
      'run': '-r',
      'susp': '-s',
      'done': '-d',
      'exit': '-d'
    };
    if (stateFlags[state]) {
      command += ` ${stateFlags[state]}`;
    }
  }
  
  // Add output format
  if (useJson && fields) {
    const fieldList = Array.isArray(fields) ? fields.join(' ') : fields;
    command += ` -o "${fieldList}" -json`;
  } else {
    command += ' -noheader';
  }
  
  logDebug(`Executing bjobs: ${command}`);
  
  try {
    const output = await executeShellCommand(command);
    
    if (useJson && fields) {
      return parseLSFJson(output, 'bjobs');
    }
    
    return output;
  } catch (error) {
    logError(`bjobs command failed: ${command}`, error);
    throw error;
  }
};

/**
 * Get job statistics by user (optimized for monitoring)
 * Returns aggregated counts per user
 * 
 * @returns {Promise<Object>} User statistics { username: { total, running, pending } }
 * 
 * @example
 * const stats = await getUserJobStats();
 * console.log(`User alice: ${stats.alice.running} running, ${stats.alice.pending} pending`);
 */
export const getUserJobStats = async () => {
  try {
    const result = await queryBjobs({
      fields: ['user', 'stat'],
      user: 'all',
      useJson: true
    });
    
    if (!result.RECORDS) {
      return {};
    }
    
    // Aggregate by user
    const userStats = {};
    
    result.RECORDS.forEach(job => {
      const user = job.USER;
      const stat = job.STAT;
      
      if (!userStats[user]) {
        userStats[user] = { total: 0, running: 0, pending: 0 };
      }
      
      userStats[user].total++;
      
      if (stat === 'RUN') {
        userStats[user].running++;
      } else if (stat === 'PEND') {
        userStats[user].pending++;
      }
    });
    
    return userStats;
  } catch (error) {
    logError('Failed to get user job stats:', error);
    throw error;
  }
};

/**
 * Get jobs for a specific user
 * 
 * @param {string} username - Username to query
 * @param {Object} [options] - Additional options
 * @param {string} [options.state] - Filter by state
 * @returns {Promise<Array>} Array of job objects
 */
export const getUserJobs = async (username, options = {}) => {
  try {
    const result = await queryBjobs({
      fields: ['jobid', 'user', 'stat', 'queue', 'job_name', 'start_time'],
      user: username,
      state: options.state,
      useJson: true
    });
    
    if (!result.RECORDS) {
      return [];
    }
    
    return result.RECORDS.map(job => ({
      jobid: job.JOBID,
      user: job.USER,
      stat: job.STAT,
      queue: job.QUEUE,
      job_name: job.JOB_NAME,
      start_time: job.START_TIME
    }));
  } catch (error) {
    logError(`Failed to get jobs for user ${username}:`, error);
    throw error;
  }
};

/**
 * Get count of running jobs on a specific host
 * 
 * @param {string} hostname - Hostname to query
 * @returns {Promise<number>} Number of running jobs on the host
 */
export const getHostJobCount = async (hostname) => {
  try {
    const result = await queryBjobs({
      fields: ['jobid', 'exec_host'],
      state: 'run',
      useJson: true
    });
    
    if (!result.RECORDS) {
      return 0;
    }
    
    // Count jobs running on this host
    const count = result.RECORDS.filter(job => {
      const execHost = job.EXEC_HOST || '';
      return execHost.includes(hostname);
    }).length;
    
    return count;
  } catch (error) {
    logDebug(`Failed to get job count for host ${hostname}:`, error);
    return 0;
  }
};

/**
 * ==================== BADMIN UTILITIES ====================
 * Admin command wrappers (no JSON support)
 */

/**
 * Open a host (make it available for jobs)
 * 
 * @param {string|string[]} hosts - Host name(s) to open
 * @param {string} [comment] - Optional comment
 * @returns {Promise<string>} Command output
 */
export const adminOpenHost = async (hosts, comment = null) => {
  const hostList = Array.isArray(hosts)
    ? quoteHostList(hosts)
    : quoteShellArg(validateHostname(hosts));
  let command = `badmin hopen`;
  
  if (comment) {
    command += ` -C ${quoteShellArg(comment)}`;
  }
  
  command += ` ${hostList}`;
  
  try {
    return await executeShellCommand(command);
  } catch (error) {
    logError(`Failed to open host(s) ${hostList}:`, error);
    throw error;
  }
};

/**
 * Close a host (make it unavailable for jobs)
 * 
 * @param {string|string[]} hosts - Host name(s) to close
 * @param {string} reason - Reason for closing (required)
 * @param {string} [user] - User performing the action
 * @returns {Promise<string>} Command output
 */
export const adminCloseHost = async (hosts, reason, user = null) => {
  const hostList = Array.isArray(hosts)
    ? quoteHostList(hosts)
    : quoteShellArg(validateHostname(hosts));
  const fullReason = user ? `${reason} (Executed by: ${user})` : reason;
  
  const command = `badmin hclose -C ${quoteShellArg(fullReason)} ${hostList}`;
  
  try {
    return await executeShellCommand(command);
  } catch (error) {
    logError(`Failed to close host(s) ${hostList}:`, error);
    throw error;
  }
};

/**
 * ==================== BQUEUES UTILITIES ====================
 * Queue query functions with JSON output support
 */

/**
 * Query bqueues with JSON output
 * 
 * @param {Object} options - Query options
 * @param {string[]} [options.fields] - Fields to retrieve (e.g., ['QUEUE_NAME', 'STATUS', 'PRIORITY', 'MAX', 'NJOBS', 'PEND', 'RUN', 'SUSP', 'PJOBS'])
 * @param {string} [options.queue] - Filter by specific queue name
 * @param {boolean} [options.useJson=true] - Use JSON output
 * @returns {Promise<Object|string>} Parsed JSON object with queue data or raw text
 * 
 * @example
 * // Get all queues with status and job counts
 * const result = await queryBqueues({
 *   fields: ['QUEUE_NAME', 'STATUS', 'PRIORITY', 'MAX', 'NJOBS', 'PEND', 'RUN', 'SUSP']
 * });
 */
export const queryBqueues = async (options = {}) => {
  const {
    fields = ['QUEUE_NAME', 'STATUS', 'PRIORITY', 'MAX', 'NJOBS', 'PEND', 'RUN', 'SUSP', 'PJOBS'],
    queue = null,
    useJson = true
  } = options;

  let command = 'bqueues';
  
  // Add queue filter
  if (queue) {
    command += ` ${queue}`;
  }
  
  // Add output format
  if (useJson && fields) {
    const fieldList = Array.isArray(fields) ? fields.join(' ') : fields;
    command += ` -o "${fieldList}" -json`;
  } else {
    command += ' -noheader';
  }
  
  logDebug(`Executing bqueues: ${command}`);
  
  try {
    const output = await executeShellCommand(command);
    
    if (useJson && fields) {
      return parseLSFJson(output, 'bqueues');
    }
    
    return output;
  } catch (error) {
    logError(`bqueues command failed: ${command}`, error);
    throw error;
  }
};

/**
 * Get all queues with status and job counts
 * 
 * @returns {Promise<Array>} Array of queue objects with status and job information
 * 
 * @example
 * const queues = await getAllQueuesStatus();
 * // Returns: [{ queue_name, status, priority, max, njobs, pend, run, susp, pjobs, utilization }, ...]
 */
export const getAllQueuesStatus = async () => {
  try {
    const result = await queryBqueues({
      fields: ['QUEUE_NAME', 'STATUS', 'PRIORITY', 'MAX', 'NJOBS', 'PEND', 'RUN', 'SUSP', 'PJOBS'],
      useJson: true
    });
    
    if (!result.RECORDS) {
      return [];
    }
    
    return result.RECORDS.map(queue => {
      const max = parseInt(queue.MAX) || 0;
      const run = parseInt(queue.RUN) || 0;
      const utilization = max > 0 ? Math.round((run / max) * 100 * 100) / 100 : 0;
      
      return {
        queue_name: queue.QUEUE_NAME,
        status: queue.STATUS,
        priority: parseInt(queue.PRIORITY) || 0,
        max: max,
        njobs: parseInt(queue.NJOBS) || 0,
        pend: parseInt(queue.PEND) || 0,
        run: run,
        susp: parseInt(queue.SUSP) || 0,
        pjobs: parseInt(queue.PJOBS) || 0,
        utilization: utilization
      };
    });
  } catch (error) {
    logError('Failed to get all queues status:', error);
    throw error;
  }
};

export default {
  // bhosts functions
  queryBhosts,
  getHostStatus,
  getAllHostsStatus,
  getGpuHosts,
  getHostDetails,
  findHosts,
  isHostOnline,
  getHostMemoryInfo,
  // bjobs functions
  queryBjobs,
  getUserJobStats,
  getUserJobs,
  getHostJobCount,
  // bqueues functions
  queryBqueues,
  getAllQueuesStatus,
  // badmin functions
  adminOpenHost,
  adminCloseHost
};
