/**
 * Command Executor Module
 * Handles execution of commands via API
 */

const axios = require('axios');
const fs = require('fs');
const https = require('https');
const chalk = require('chalk');
const ora = require('ora');
const { formatOutput } = require('./formatter');

/**
 * Check if server is reachable
 * @param {string} endpoint - API endpoint URL
 * @param {Object} httpsAgent - Optional HTTPS agent with certificates
 * @returns {Promise<boolean>} True if server is reachable
 */
async function checkServerConnectivity(endpoint, httpsAgent) {
  try {
    await axios({
      method: 'head',
      url: endpoint,
      httpsAgent,
      timeout: 5000 // 5 seconds timeout for connectivity check
    });
    return true;
  } catch (error) {
    // If we get any response from server (even error), it's reachable
    if (error.response) {
      return true;
    }
    return false;
  }
}

/**
 * Execute a command via the API
 * @param {string} command - Command to execute
 * @param {string} args - Command arguments
 * @param {Object} options - Command options
 * @param {Object} config - CLI configuration
 * @returns {Promise<Object>} Command result
 */
const expandHostRanges = (value) => {
  const match = String(value).match(/^(.*?)\[(\d+)-(\d+)\]$/);
  if (!match) return [value];
  const [, prefix, start, end] = match;
  const from = Number(start);
  const to = Number(end);
  if (!Number.isInteger(from) || !Number.isInteger(to) || to < from || to - from > 256) return [value];
  const pad = String(start).length;
  return Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(pad, '0')}`);
};

async function executeCommand(command, args = '', options = {}, config) {
  // Start spinner for loading indication
  const spinner = ora('Executing command...').start();
  
  try {
    // Configure HTTPS agent with certificate if needed
    let httpsAgent;
    
    // If endpoint uses HTTPS
    if (config.apiEndpoint.startsWith('https://')) {
      const httpsOptions = {};
      
      // If certificate path is provided and file exists
      if (config.certificatePath && fs.existsSync(config.certificatePath)) {
        try {
          const caCert = fs.readFileSync(config.certificatePath);
          httpsOptions.ca = caCert;
        } catch (error) {
          spinner.warn('Certificate warning: Could not load certificate file');
          if (config.debug) {
            console.warn(chalk.yellow(`Certificate error: ${error.message}`));
          }
        }
      }
      
      // Set rejectUnauthorized based on config or default to true (secure)
      httpsOptions.rejectUnauthorized = config.rejectUnauthorized !== false;
      
      // Create HTTPS agent with options
      httpsAgent = new https.Agent(httpsOptions);
      
      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] SSL verification: ${httpsOptions.rejectUnauthorized ? 'Enabled' : 'Disabled'}`));
      }
    }

    // Check server connectivity before executing command
    spinner.text = 'Checking server connectivity...';
    const isServerReachable = await checkServerConnectivity(config.apiEndpoint, httpsAgent);
    if (!isServerReachable) {
      spinner.fail('Server unreachable');
      process.exitCode = 1;
      return {
        success: false,
        error: `Cannot connect to server at ${config.apiEndpoint}\nPlease check:\n- Network connectivity\n- Server status\n- Certificate configuration\n- API endpoint in your config file`
      };
    }
    
    // Enable logging if in debug mode
    if (config.debug) {
      const logMessage = `Executing: ${command} ${args}`;
      console.debug(chalk.gray(`[DEBUG] ${logMessage}`));
      try {
        fs.appendFileSync(config.logFile, `${new Date().toISOString()} - ${logMessage}\n`);
      } catch (error) {
        console.warn(chalk.yellow(`Warning: Could not write to log file ${config.logFile}: ${error.message}`));
      }
    }

    // Build the request - use proper endpoints for different command types
    let requestConfig;
    
    // Map commands to their API endpoints
    const baseUrl = config.apiEndpoint.replace('/execute', '');
    const directEndpoints = {
      'check_gpu': { method: 'get', url: `${baseUrl}/check-gpu` },
      'check_hosts': { method: 'get', url: `${baseUrl}/check-hosts` },
      'host_monitoring_status': { method: 'get', url: `${baseUrl}/host-monitoring` },
      'host_monitoring_start': { method: 'post', url: `${baseUrl}/host-monitoring/start` },
      'host_monitoring_stop': { method: 'post', url: `${baseUrl}/host-monitoring/stop` },
      'reports_weekly': { method: 'get', url: `${baseUrl}/reports/weekly/${args || ''}` },
      'reports_monthly': { method: 'get', url: `${baseUrl}/reports/monthly/${args || ''}` },
      'reports_list': { method: 'get', url: `${baseUrl}/reports/available` },
      'reports_generate': { method: 'post', url: `${baseUrl}/reports/generate` }
    };
    
    if (directEndpoints[command]) {
      // Use direct API endpoint
      const endpoint = directEndpoints[command];
      requestConfig = {
        method: endpoint.method,
        url: endpoint.url,
        httpsAgent,
        headers: {
          'Content-Type': 'application/json',
          'x-client-type': 'tui',
          'User-Agent': 'LSF-WebManage-TUI/1.0'
        },
        timeout: 30000
      };
      
      // Add data for POST requests
      if (endpoint.method === 'post') {
        const argObj = {};
        if (command === 'reports_generate') {
          argObj.type = 'current';
        }
        // Parse --interval argument for monitoring start
        if (args && args.includes('--interval')) {
          const match = args.match(/--interval\s+(\d+)/);
          if (match) {
            argObj.interval = parseInt(match[1], 10);
          }
        }
        requestConfig.data = argObj;
      }
      
      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] Using direct endpoint: ${endpoint.method.toUpperCase()} ${endpoint.url}`));
      }
    } else if (command === 'open_hosts' || command === 'close_hosts') {
      // Convert legacy TUI commands to structured format like web GUI uses
      const argParts = args.split(' ');
      const hostPattern = argParts[0];
      const userName = argParts[1] ? argParts[1].replace(/['"]/g, '') : 'Unknown'; // Remove quotes
      const reason = argParts.slice(2).join(' ').replace(/['"]/g, ''); // For close_hosts
      
      // Expand host ranges like node[1-5] before building the payload.
      // Parse host pattern into array (basic implementation)
      let hosts = [];
      if (hostPattern) {
        // Simple comma-separated or single host
        hosts = hostPattern.split(',').map(h => h.trim()).filter(h => h).flatMap(expandHostRanges);
        
        // If no comma separation, treat as single host
        if (hosts.length === 0) {
          hosts = [hostPattern];
        }
      }
      
      const payload = {
        actionType: command === 'open_hosts' ? 'OPEN_HOSTS_STRUCTURED' : 'CLOSE_HOSTS_STRUCTURED',
        payload: {
          hosts: hosts,
          username: userName,
          ...(command === 'close_hosts' && reason && { reason: reason })
        }
      };
      
      requestConfig = {
        method: 'post',
        url: config.apiEndpoint,
        data: payload,
        httpsAgent,
        headers: {
          'Content-Type': 'application/json',
          'x-client-type': 'tui',
          'User-Agent': 'LSF-WebManage-TUI/1.0'
        },
        timeout: 30000
      };
      
      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] Converted to structured command: ${JSON.stringify(payload, null, 2)}`));
      }
    } else if (command === 'monitor_host' && typeof args === 'object' && args !== null) {
      const payload = {
        actionType: 'MONITOR_HOST_STRUCTURED',
        payload: {
          hosts: Array.isArray(args.hosts) ? args.hosts : [],
          username: args.username,
          reason: args.reason,
          reboot: Boolean(args.reboot),
          openAfterReboot: args.openAfterReboot !== undefined ? Boolean(args.openAfterReboot) : true
        }
      };

      requestConfig = {
        method: 'post',
        url: config.apiEndpoint,
        data: payload,
        httpsAgent,
        headers: {
          'Content-Type': 'application/json',
          'x-client-type': 'tui',
          'User-Agent': 'LSF-WebManage-TUI/1.0'
        },
        timeout: 30000
      };

      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] Converted monitor command to structured payload: ${JSON.stringify(payload, null, 2)}`));
      }
    } else {
      // For other commands, use the legacy string format via /api/execute
      // This includes: monitor_host, check_host_status, check_closed_hosts, check_unavailable_hosts, etc.
      const payload = {
        command: `${command} ${args}`.trim()
      };
      
      requestConfig = {
        method: 'post',
        url: config.apiEndpoint,
        data: payload,
        httpsAgent,
        headers: {
          'Content-Type': 'application/json',
          'x-client-type': 'tui',
          'User-Agent': 'LSF-WebManage-TUI/1.0'
        },
        timeout: 30000
      };
      
      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] Using legacy string command: ${payload.command}`));
      }
    }

    // Make API request
    spinner.text = 'Sending request to server...';
    // TUI auth: client type plus the shared secret from TUI_CLIENT_TOKEN
    requestConfig.headers = {
      ...(requestConfig.headers || {}),
      'x-client-type': 'tui',
      ...(config.clientToken ? { 'x-client-token': config.clientToken } : {})
    };

    requestConfig.maxRedirects = 0;
    const response = await axios(requestConfig);

    // Process successful response
    spinner.succeed('Command executed');
    
    if (!response.data) {
      return { 
        success: false, 
        error: 'No data received from server' 
      };
    }

    // Format based on requested output format
    const format = options.format || config.format || 'text';
    const formattedOutput = formatOutput(response.data, format);
    
    return {
      success: true,
      data: response.data,
      output: formattedOutput
    };
  } catch (error) {
    // Handle errors
    process.exitCode = 1;
    spinner.fail('Command failed');
    
    let errorMessage = 'Unknown error occurred';
    
    if (error.response) {
      // Server responded with error
      errorMessage = error.response.data?.error || `Server error: ${error.response.status}`;
      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] Server responded with status: ${error.response.status}`));
        console.debug(chalk.gray(`[DEBUG] Response data: ${JSON.stringify(error.response.data || {}, null, 2)}`));
      }
    } else if (error.request) {
      // No response from server
      if (error.code === 'ECONNREFUSED') {
        errorMessage = `Connection refused. The server at ${config.apiEndpoint} is not accepting connections.`;
      } else if (error.code === 'ENOTFOUND') {
        errorMessage = `DNS lookup failed. Cannot resolve hostname in ${config.apiEndpoint}`;
      } else if (error.code === 'CERT_HAS_EXPIRED' || error.code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || 
                error.code === 'ERR_TLS_CERT_ALTNAME_INVALID' || error.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') {
        errorMessage = `SSL certificate error: ${error.code}.\nCheck the server hostname and configure certificatePath for your trusted CA.`;
      } else {
        errorMessage = `No response received from server. Check if the server at ${config.apiEndpoint} is running.`;
      }
      
      if (config.debug) {
        console.debug(chalk.gray(`[DEBUG] Request error code: ${error.code}`));
      }
    } else {
      // Error in request setup
      errorMessage = error.message;
    }

    // Log error if in debug mode
    if (config.debug) {
      console.error(chalk.red('[ERROR]'), error.message);
      if (error.stack) {
        console.debug(chalk.gray('[DEBUG] Stack trace:'));
        console.debug(chalk.gray(error.stack));
      }
      
      try {
        fs.appendFileSync(
          config.logFile, 
          `${new Date().toISOString()} - ERROR: ${errorMessage}\n${error.stack || ''}\n`
        );
      } catch (logError) {
        console.warn(chalk.yellow(`Warning: Could not write to log file ${config.logFile}: ${logError.message}`));
      }
    }

    return {
      success: false,
      error: errorMessage
    };
  }
}

module.exports = {
  executeCommand,
  checkServerConnectivity,
  expandHostRanges
}; 
