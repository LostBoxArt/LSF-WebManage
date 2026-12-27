/**
 * Monitor Commands Module
 * Handles all monitoring-related commands
 */

const chalk = require('chalk');
const inquirer = require('inquirer');

/**
 * Register monitoring-related commands with the CLI
 * @param {Object} program - Commander program instance
 * @param {Function} executeCommand - Command execution function
 * @param {Object} config - CLI configuration
 */
function registerMonitorCommands(program, executeCommand, config) {
  // Monitor host command
  program
    .command('monitor-host <hosts...>')
    .description('Monitor host(s) for job completion with optional reboot. Example: manage monitor-host node001 node002 --user operator --reason "Maintenance" --reboot')
    .option('-u, --user <name>', 'Your name for logging', '')
    .option('-r, --reason <reason>', 'Reason for monitoring', '')
    .option('--reboot', 'Trigger Tower reboot when jobs reach 0')
    .option('--no-open-after-reboot', 'Keep host closed after reboot completes')
    .option('-i, --interval <seconds>', 'Refresh interval in seconds', '5')
    .option('--no-auto-refresh', 'Disable auto-refresh')
    .action(async (hosts, options) => {
      const hostname = hosts.join(' ');
      let userName = options.user;
      let reason = options.reason;
      
      // Interactive prompts if information is missing
      const prompts = [];
      
      if (!userName) {
        prompts.push({
          type: 'input',
          name: 'userName',
          message: 'Enter your name:',
          validate: input => input.trim() ? true : 'Name is required'
        });
      }
      
      if (!reason) {
        prompts.push({
          type: 'input',
          name: 'reason',
          message: 'Enter reason for monitoring:',
          validate: input => input.trim() ? true : 'Reason is required'
        });
      }
      
      if (prompts.length > 0) {
        const answers = await inquirer.prompt(prompts);
        userName = userName || answers.userName;
        reason = reason || answers.reason;
      }
      
      const args = {
        hosts,
        username: userName,
        reason,
        reboot: Boolean(options.reboot),
        openAfterReboot: Boolean(options.openAfterReboot)
      };
      
      const result = await executeCommand('monitor_host', args, options, config);
      if (!result.success) {
        console.error(chalk.red('Monitoring request failed: ' + result.error));
        return;
      }
      console.log(result.output);
      if (!options.autoRefresh) return;

      // Submitting the action again would replace the session and could trigger another reboot.
      const interval = Math.max(5, Number.parseInt(options.interval, 10) || 5) * 1000;
      console.log(chalk.cyan('Watching ' + hostname + '. Ctrl+C stops this display only.'));
      while (true) {
        await new Promise(resolve => setTimeout(resolve, interval));
        const status = await executeCommand('host_monitoring_status', '', options, config);
        if (!status.success) {
          console.error(chalk.red('Status unavailable: ' + status.error));
          return;
        }
        if (!Array.isArray(status.data?.sessions)) {
          console.error(chalk.red('Status unavailable: invalid monitoring response.'));
          return;
        }
        const active = status.data.sessions.filter(session => hosts.some(host => {
          const requested = host.toLowerCase();
          const reported = session.host.toLowerCase();
          return requested === reported || (!requested.includes('.') && reported.startsWith(requested + '.')) ||
            (!reported.includes('.') && requested.startsWith(reported + '.'));
        }));
        if (!active.length) {
          console.log('No matching active sessions. Check history for the outcome.');
          return;
        }
        console.table(active, ['host', 'status', 'jobCount']);
      }
    });

  // Host availability monitoring service control
  program
    .command('monitoring <action>')
    .description('Control host availability monitoring service. Actions: start, stop, status')
    .option('-f, --format <format>', 'Output format (text or json)')
    .option('-i, --interval <minutes>', 'Check interval in minutes (for start action)', '15')
    .action(async (action, options) => {
      const validActions = ['start', 'stop', 'status'];
      
      if (!validActions.includes(action)) {
        console.error(chalk.red(`Invalid action: ${action}`));
        console.log(chalk.yellow(`Valid actions: ${validActions.join(', ')}`));
        process.exit(1);
      }

      let result;
      
      if (action === 'start') {
        const interval = parseInt(options.interval, 10);
        result = await executeCommand('host_monitoring_start', `--interval ${interval}`, options, config);
      } else if (action === 'stop') {
        result = await executeCommand('host_monitoring_stop', '', options, config);
      } else { // status
        result = await executeCommand('host_monitoring_status', '', options, config);
      }

      if (result.success) {
        console.log(result.output);
      } else {
        process.exitCode = 1;
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

}

module.exports = registerMonitorCommands;
