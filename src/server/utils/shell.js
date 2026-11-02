import { exec } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { quoteHostList, quoteShellArg, validateHostname , validateUsername } from './commandSafety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Get the absolute path to the bash directory
const BASH_DIR = path.resolve(process.cwd(), 'bash');
const GPFS_BIN_DIR = process.env.GPFS_BIN_DIR || '/usr/lpp/mmfs/bin';
const MMHEALTH_BIN = path.join(GPFS_BIN_DIR, 'mmhealth');
const MMSTARTUP_BIN = path.join(GPFS_BIN_DIR, 'mmstartup');
const GPFS_COMMAND_TIMEOUT_MS = 30_000;
const GPFS_EXEC_TIMEOUT_MS = 40_000;

// Verify bash directory exists silently
if (!fs.existsSync(BASH_DIR)) {
  throw new Error(`Bash directory not found at ${BASH_DIR}`);
}

/**
 * Execute a shell command with proper error handling
 * @param {string} command - The command to execute
 * @returns {Promise<string>} - The command output
 */
export const executeShellCommand = (command) => {
  return new Promise((resolve, reject) => {
    // Map command names to their script paths
    let modifiedCommand = command;
    
    // Modify commands as needed
    if (command.startsWith('check_jobs')) {
      // For check_jobs, use bjobs command with the new format
      if (command.includes('-u all')) {
        modifiedCommand = 'bjobs -o "user stat" -u all -noheader | awk \'{ jobs[$1]++; if ($2 == "RUN") running[$1]++; else if ($2 == "PEND") pending[$1]++; } END { printf "%-15s %-7s %-8s %-8s\\n", "USERNAME", "TOTAL", "RUNNING", "PENDING"; for (user in jobs) { printf "%-15s %-7d %-8d %-8d\\n", user, jobs[user], running[user]+0, pending[user]+0; } }\'';
      } else {
        // Extract username from command (format: check_jobs -u <username>)
        const userMatch = command.match(/-u\s+(\S+)/);
        const username = userMatch ? validateUsername(userMatch[1]) : 'all';
        modifiedCommand = `bjobs -o "user stat" -u ${quoteShellArg(username)} -noheader | awk '{ jobs[$1]++; if ($2 == "RUN") running[$1]++; else if ($2 == "PEND") pending[$1]++; } END { printf "%-15s %-7s %-8s %-8s\\n", "USERNAME", "TOTAL", "RUNNING", "PENDING"; for (user in jobs) { printf "%-15s %-7d %-8d %-8d\\n", user, jobs[user], running[user]+0, pending[user]+0; } }'`;
      }
    } else if (command.startsWith('check_host_status')) {
      const hostname = validateHostname(command.replace('check_host_status', '').trim());
      modifiedCommand = `${BASH_DIR}/check.sh --status ${quoteShellArg(hostname)}`;
    } else if (command.startsWith('check_closed_hosts')) {
      const closedArgs = command.replace('check_closed_hosts', '').trim();
      if (!/^(--sort\s+(name|jobs))?$/.test(closedArgs)) {
        throw new Error('Invalid check_closed_hosts arguments');
      }
      modifiedCommand = `${BASH_DIR}/check.sh --closed ${closedArgs}`;
    } else if (command.startsWith('check_unavailable_hosts')) {
      modifiedCommand = `bhosts -w -noheader | grep unavail || echo "No unavailable hosts found"`;
    } else if (command.startsWith('check_host')) {
      const hostname = validateHostname(command.replace('check_host', '').trim());
      modifiedCommand = `${BASH_DIR}/check.sh --status ${quoteShellArg(hostname)}`;
    } else if (command.startsWith('monitor_host')) {
      // Structured monitoring goes through adminMonitorHost; never splice raw text.
      throw new Error('monitor_host must use the structured action path');
    } else if (command.startsWith('manage_gpfs') || command.startsWith('gphealth')) {
      // Handle GPFS commands
      const gpfsAction = command.includes('manage_gpfs') ? 
        command.replace('manage_gpfs', '').trim().split(' ')[0] : 
        command.replace('gphealth', '').trim().split(' ')[0];
      
      const gpfsArgs = command.includes('manage_gpfs') ? 
        command.replace('manage_gpfs', '').trim().split(' ').slice(1).join(' ') : 
        command.replace('gphealth', '').trim().split(' ').slice(1).join(' ');
      
      switch (gpfsAction) {
        case 'show_health':
          modifiedCommand = `sudo ${quoteShellArg(MMHEALTH_BIN)} node show -N ${quoteHostList(gpfsArgs.split(',').map((host) => host.trim()).filter(Boolean))} 2>&1`;
          break;
        case 'resolve_event':
          {
            const [eventName, ...scopeParts] = gpfsArgs.split(' ');
            const nodeScope = scopeParts.join(' ').trim();
            const normalizedScope =
              nodeScope === 'all'
                ? quoteShellArg('all')
                : quoteHostList(nodeScope.split(',').map((host) => host.trim()).filter(Boolean));
            modifiedCommand = `sudo ${quoteShellArg(MMHEALTH_BIN)} event resolve ${quoteShellArg(eventName)} -N ${normalizedScope} 2>&1`;
          }
          break;
        case 'start_gpfs':
          modifiedCommand = `sudo ${quoteShellArg(MMSTARTUP_BIN)} -N ${quoteHostList(gpfsArgs.split(',').map((host) => host.trim()).filter(Boolean))} 2>&1`;
          break;
        default:
          throw new Error(`Unsupported GPFS action: ${gpfsAction}`);
      }
    }
    
    const isGpfsCommand = command.startsWith('manage_gpfs') || command.startsWith('gphealth');
    if (isGpfsCommand) {
      modifiedCommand = `timeout --signal=TERM --kill-after=5s ${GPFS_COMMAND_TIMEOUT_MS / 1000}s ${modifiedCommand}`;
    }

    // Verify script exists before executing if it's a bash script
    const scriptPath = modifiedCommand.split(' ')[0];
    if (scriptPath.startsWith(BASH_DIR) && !fs.existsSync(scriptPath)) {
      return reject(`Script not found: ${scriptPath}`);
    }
    
    // Execute the command
    exec(modifiedCommand, {
      maxBuffer: 1024 * 1024 * 50, // 50MB buffer (for large bjobs output)
      ...(isGpfsCommand ? { timeout: GPFS_EXEC_TIMEOUT_MS, killSignal: 'SIGTERM' } : {})
    }, (error, stdout, stderr) => {
      if (error) {
        if (isGpfsCommand && (error.code === 124 || error.killed || error.signal === 'SIGTERM')) {
          reject(new Error(`GPFS command timed out after ${GPFS_COMMAND_TIMEOUT_MS / 1000} seconds.`));
          return;
        }

        const details = (stderr || stdout || '').trim();
        reject(new Error(details || error.message));
        return;
      }
      
      let formattedOutput = stdout;
      
      // For check_unavailable_hosts, ensure we have proper output
      if (command.startsWith('check_unavailable_hosts') && !formattedOutput.includes('unavail')) {
        formattedOutput = "No unavailable hosts found.";
      }
      
      resolve(formattedOutput);
    });
  });
}; 
