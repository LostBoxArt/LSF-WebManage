/**
 * Host Commands Module
 * Handles all host-related commands
 */

const chalk = require('chalk');
const inquirer = require('inquirer');

/**
 * Register host-related commands with the CLI
 * @param {Object} program - Commander program instance
 * @param {Function} executeCommand - Command execution function
 * @param {Object} config - CLI configuration
 */
function registerHostCommands(program, executeCommand, config) {

  // List closed hosts command
  program
    .command('list-closed')
    .alias('lc')
    .description('List all currently closed hosts. Example: manage list-closed --sort jobs')
    .option('-s, --sort <field>', 'Sort by field (name, jobs)', 'name')
    .option('-f, --format <format>', 'Output format (text, json, table)', 'table')
    .action(async (options) => {
      const args = options.sort ? `--sort ${options.sort}` : '';
      const result = await executeCommand('check_closed_hosts', args, options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });


  // Open hosts command
  program
    .command('open-hosts')
    .alias('oh')
    .description('Open specified hosts for use. Example: manage oh node[1-10] -u john')
    .argument('<pattern>', 'Host pattern (e.g., "node[1-5]" or "node1,node2")')
    .option('-u, --user <name>', 'Your name for logging', '')
    .action(async (pattern, options) => {
      let userName = options.user;
      
      // If no username provided, prompt for it
      if (!userName) {
        const answers = await inquirer.prompt([
          {
            type: 'input',
            name: 'userName',
            message: 'Enter your name:',
            validate: input => input.trim() ? true : 'Name is required'
          }
        ]);
        userName = answers.userName;
      }
      
      const args = `${pattern} "${userName}"`;
      const result = await executeCommand('open_hosts', args, options, config);
      
      if (result.success) {
        console.log(chalk.green(`✓ Successfully opened hosts matching ${pattern}`));
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error opening hosts: ${result.error}`));
      }
    });

  // Close hosts command
  program
    .command('close-hosts')
    .alias('ch')
    .description('Close specified hosts for maintenance. Example: manage ch node[1-10] -u john -r "Maintenance"')
    .argument('<pattern>', 'Host pattern (e.g., "node[1-5]" or "node1,node2")')
    .option('-u, --user <name>', 'Your name for logging', '')
    .option('-r, --reason <reason>', 'Reason for closing hosts', '')
    .action(async (pattern, options) => {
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
          message: 'Enter reason for closing:',
          validate: input => input.trim() ? true : 'Reason is required'
        });
      }
      
      if (prompts.length > 0) {
        const answers = await inquirer.prompt(prompts);
        userName = userName || answers.userName;
        reason = reason || answers.reason;
      }
      
      const args = `${pattern} "${userName}" "${reason}"`;
      const result = await executeCommand('close_hosts', args, options, config);
      
      if (result.success) {
        console.log(chalk.yellow(`✓ Successfully closed hosts matching ${pattern}`));
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error closing hosts: ${result.error}`));
      }
    });

  // Check availability command
  program
    .command('check-availability')
    .alias('cu')
    .description('Check for unavailable hosts. Example: manage cu')
    .option('-f, --format <format>', 'Output format (text, json, table)', 'table')
    .action(async (options) => {
      const result = await executeCommand('check_unavailable_hosts', '', options, config);
      
      if (result.success) {
        console.log(result.output);
      } else {
        console.error(chalk.red(`Error: ${result.error}`));
      }
    });
}

module.exports = registerHostCommands;
