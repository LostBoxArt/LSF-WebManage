/**
 * Status Commands Module
 * Handles all status checking commands (GPU, Jobs, Hosts)
 */

const chalk = require('chalk');

/**
 * Register status-related commands with the CLI
 * @param {Object} program - Commander program instance
 * @param {Function} executeCommand - Command execution function
 * @param {Object} config - CLI configuration
 */
function registerStatusCommands(program, executeCommand, config) {

  // Check GPU status
  program
    .command('check-gpu')
    .alias('gpu')
    .description('Check GPU status across the cluster. Example: manage check-gpu')
    .option('-f, --format <format>', 'Output format (text, json, table)', 'table')
    .action(async (options) => {
      const result = await executeCommand('check_gpu', '', options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

  // Check jobs status
  program
    .command('check-jobs [user]')
    .alias('jobs')
    .description('Check job queue status. Example: manage check-jobs or manage check-jobs john')
    .option('-f, --format <format>', 'Output format (text, json, table)', 'table')
    .action(async (user, options) => {
      const args = user || 'all';
      const result = await executeCommand('check_jobs', `-u ${args}`, options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

  // Check individual host status
  program
    .command('check-host <hostname>')
    .description('Check detailed status of a specific host. Example: manage check-host node001')
    .option('-f, --format <format>', 'Output format (text, json)', 'text')
    .action(async (hostname, options) => {
      const result = await executeCommand('check_host_status', hostname, options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

  // Check all hosts status
  program
    .command('check-hosts')
    .alias('hosts')
    .description('Check status of all hosts in the cluster. Example: manage check-hosts')
    .option('-f, --format <format>', 'Output format (text, json, table)', 'table')
    .option('-s, --sort <field>', 'Sort by field (name, status, jobs)', 'name')
    .action(async (options) => {
      const args = options.sort ? `--sort ${options.sort}` : '';
      const result = await executeCommand('check_hosts', args, options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });
}

module.exports = registerStatusCommands;

