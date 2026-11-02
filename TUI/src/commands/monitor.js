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
    .description('Monitor host(s) for job completion with optional reboot. Example: manage monitor-host node001 node002 --user john --reason "Linger user" --reboot')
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
      
      // For single execution mode (no auto-refresh)
      if (!options.autoRefresh) {
        const result = await executeCommand('monitor_host', args, options, config);
        
        if (result.success) {
          console.log(chalk.green(`✓ Successfully started monitoring ${hostname}`));
          if (options.reboot) {
            console.log(
              chalk.yellow(
                `   Tower reboot will be triggered when jobs reach 0${options.openAfterReboot ? ' and the host will reopen afterward' : ' and the host will remain closed afterward'}`
              )
            );
          }
          console.log(result.output);
        } else {
          console.error(chalk.red(`Error monitoring host: ${result.error}`));
        }
        return;
      }
      
      // Auto-refresh mode
      console.log(chalk.cyan(`Monitoring ${hostname}. Press Ctrl+C to stop.`));
      
      const interval = parseInt(options.interval, 10) * 1000;
      let lastOutput = '';
      
      // Initial execution
      await runMonitor();
      
      // Set up refresh interval
      const refreshTimer = setInterval(runMonitor, interval);
      
      // Handle graceful shutdown
      process.on('SIGINT', () => {
        clearInterval(refreshTimer);
        console.log(chalk.yellow('\nMonitoring stopped.'));
        process.exit(0);
      });
      
      // Execute monitor command and update display
      async function runMonitor() {
        try {
          process.stdout.write('\x1Bc'); // Clear console
          console.log(chalk.cyan(`=== Monitoring ${hostname} (Refreshes every ${options.interval}s) ===`));
          console.log(chalk.cyan(`User: ${userName} | Reason: ${reason}`));
          console.log(chalk.cyan('Press Ctrl+C to stop monitoring\n'));
          
          const result = await executeCommand('monitor_host', args, options, config);
          
          if (result.success) {
            // Only display if output has changed
            if (lastOutput !== result.output) {
              lastOutput = result.output;
              console.log(result.output);
            } else {
              console.log(lastOutput);
            }
          } else {
            console.error(chalk.red(`Error: ${result.error}`));
          }
          
          // Show last refresh time
          const now = new Date();
          const timeString = now.toLocaleTimeString();
          console.log(chalk.gray(`\nLast refresh: ${timeString}`));
        } catch (error) {
          console.error(chalk.red(`Monitoring error: ${error.message}`));
        }
      }
    });

  // Host availability monitoring service control
  program
    .command('monitoring <action>')
    .description('Control host availability monitoring service. Actions: start, stop, status')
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
        console.log(chalk.green(`✓ Monitoring ${action} completed`));
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

}

module.exports = registerMonitorCommands;
