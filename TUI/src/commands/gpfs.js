/**
 * GPFS Commands Module
 * Handles GPFS management commands
 */

const chalk = require('chalk');
const inquirer = require('inquirer');

/**
 * Register GPFS-related commands with the CLI
 * @param {Object} program - Commander program instance
 * @param {Function} executeCommand - Command execution function
 * @param {Object} config - CLI configuration
 */
function registerGPFSCommands(program, executeCommand, config) {

  // GPFS management command
  program
    .command('gpfs <action>')
    .description('Manage GPFS filesystem. Actions: show_health, resolve_event, start_gpfs')
    .option('--nodes <scope>', 'Comma-separated hosts or all (required for changes)')
    .option('-e, --event <id>', 'Event ID for resolve_event action')
    .action(async (action, options) => {
      const validActions = ['show_health', 'resolve_event', 'start_gpfs'];
      
      if (!validActions.includes(action)) {
        console.error(chalk.red(`Invalid action: ${action}`));
        console.log(chalk.yellow(`Valid actions: ${validActions.join(', ')}`));
        process.exit(1);
      }

      if (action !== 'show_health' && !options.nodes) {
        console.error('Specify --nodes with hostnames or all for a GPFS change.');
        process.exitCode = 1;
        return;
      }
      let args = action;
      
      // Handle resolve_event which needs an event ID
      if (action === 'resolve_event') {
        let eventId = options.event;
        
        if (!eventId) {
          const answers = await inquirer.prompt([
            {
              type: 'input',
              name: 'eventId',
              message: 'Enter event ID to resolve:',
              validate: input => input.trim() ? true : 'Event ID is required'
            }
          ]);
          eventId = answers.eventId;
        }
        
        args = `${action} ${eventId}`;
      }

      const result = await executeCommand('manage_gpfs', args + ' ' + (options.nodes || 'all'), options, config);
      
      if (result.success) {
        console.log(chalk.green(`✓ GPFS ${action} completed`));
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });
}

module.exports = registerGPFSCommands;

