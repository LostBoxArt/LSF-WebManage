/**
 * Reports Commands Module
 * Handles usage reports and analytics
 */

const chalk = require('chalk');

/**
 * Register reports-related commands with the CLI
 * @param {Object} program - Commander program instance
 * @param {Function} executeCommand - Command execution function
 * @param {Object} config - CLI configuration
 */
function registerReportsCommands(program, executeCommand, config) {

  // Reports command group
  const reports = program
    .command('reports')
    .description('Usage reports and analytics');

  // Weekly report
  reports
    .command('weekly [period]')
    .description('View weekly usage report. Format: YYYY-WNN (e.g., 2025-W42). Omit for current week.')
    .option('-f, --format <format>', 'Output format (text, json)', 'text')
    .action(async (period, options) => {
      const args = period || '';
      const result = await executeCommand('reports_weekly', args, options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

  // Monthly report
  reports
    .command('monthly [period]')
    .description('View monthly usage report. Format: YYYY-MM (e.g., 2025-10). Omit for current month.')
    .option('-f, --format <format>', 'Output format (text, json)', 'text')
    .action(async (period, options) => {
      const args = period || '';
      const result = await executeCommand('reports_monthly', args, options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

  // List available reports
  reports
    .command('list')
    .alias('available')
    .description('List all available report periods')
    .option('-f, --format <format>', 'Output format (text, json)', 'text')
    .action(async (options) => {
      const result = await executeCommand('reports_list', '', options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });

  // Generate new report
  reports
    .command('generate')
    .description('Generate new usage report data')
    .action(async (options) => {
      console.log(chalk.yellow('Generating usage report data...'));
      const result = await executeCommand('reports_generate', '', options, config);
      
      if (result.success) {
        console.log(chalk.green('✓ Report data generated successfully'));
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });
}

module.exports = registerReportsCommands;

