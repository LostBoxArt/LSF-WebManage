/**
 * Interactive Mode Module
 * Provides TUI-like functionality through interactive prompts
 */

const inquirer = require('inquirer');
const chalk = require('chalk');
const { executeCommand } = require('./executor');

/**
 * Start interactive mode
 * @param {Object} config - CLI configuration
 */
async function start(config) {
  let running = true;

  // Modern welcome interface with visual hierarchy
  console.clear(); // Clear screen for clean start
  
  // Header with modern styling - fixed alignment
  console.log();
  console.log(chalk.bold.cyan('╭─────────────────────────────────────────────────────────────╮'));
  console.log(chalk.bold.cyan('│') + chalk.bold.white('                    🚀 HPC Management CLI                   ') + chalk.bold.cyan('│'));
  console.log(chalk.bold.cyan('│') + chalk.gray('                    Interactive Interface                    ') + chalk.bold.cyan('│'));
  console.log(chalk.bold.cyan('╰─────────────────────────────────────────────────────────────╯'));
  console.log();
  
  // Status indicator
  console.log(chalk.green('●') + chalk.white(' Connected to HPC Infrastructure') + chalk.gray(' • Ready for commands'));
  console.log();

  // Main interactive loop
  while (running) {
    // Define menu items with proper padding calculation
    const menuItems = [
      { icon: '🔍', text: 'Check Host Status', desc: 'Query individual host information', color: 'blue', value: 'check-host' },
      { icon: '📋', text: 'List Closed Hosts', desc: 'View all currently closed hosts', color: 'yellow', value: 'list-closed' },
      { icon: '🔓', text: 'Open Hosts', desc: 'Make hosts available for jobs', color: 'green', value: 'open-hosts' },
      { icon: '🔒', text: 'Close Hosts', desc: 'Close hosts for maintenance', color: 'red', value: 'close-hosts' },
      { icon: '👁️ ', text: 'Monitor Host', desc: 'Track host status and jobs', color: 'cyan', value: 'monitor' },
      { icon: '⚠️ ', text: 'Check Unavailable Hosts', desc: 'Find unavailable hosts', color: 'magenta', value: 'check-availability' }
    ];

    const settingsItems = [
      { icon: '⚙️ ', text: 'Settings', desc: 'View configuration', color: 'gray', value: 'settings' },
      { icon: '👋', text: 'Exit', desc: 'Close the application', color: 'gray', value: 'exit' }
    ];

    // Calculate the maximum width for alignment
    const allItems = [...menuItems, ...settingsItems];
    const maxWidth = Math.max(...allItems.map(item => (item.icon + ' ' + item.text).length));

    // Build choices with proper alignment
    const choices = [
      ...menuItems.map(item => {
        const leftPart = `${item.icon} ${item.text}`;
        const padding = ' '.repeat(maxWidth - leftPart.length + 3);
        return {
          name: `${chalk[item.color](leftPart)}${padding}${chalk.gray('› ' + item.desc)}`,
          value: item.value,
          short: item.text
        };
      }),
      new inquirer.Separator(chalk.gray('─'.repeat(60))),
      ...settingsItems.map(item => {
        const leftPart = `${item.icon} ${item.text}`;
        const padding = ' '.repeat(maxWidth - leftPart.length + 3);
        return {
          name: `${chalk[item.color](leftPart)}${padding}${chalk.gray('› ' + item.desc)}`,
          value: item.value,
          short: item.text
        };
      })
    ];

    const { action } = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: chalk.bold('What would you like to do?'),
        choices: choices,
        pageSize: 15,
        loop: false
      }
    ]);

    // Add visual feedback for action selection
    console.log();
    
    switch (action) {
      case 'check-host':
        await checkHostAction(config);
        break;
      case 'list-closed':
        await listClosedAction(config);
        break;
      case 'open-hosts':
        await openHostsAction(config);
        break;
      case 'close-hosts':
        await closeHostsAction(config);
        break;
      case 'monitor':
        await monitorHostAction(config);
        break;
      case 'check-availability':
        await checkAvailabilityAction(config);
        break;
      case 'settings':
        await settingsAction(config);
        break;
      case 'exit':
        console.log();
        console.log(chalk.green('✨ Thank you for using HPC Management CLI!'));
        console.log();
        running = false;
        break;
    }

    // Add a clean separator between actions if still running
    if (running) {
      console.log();
      console.log(chalk.gray('─'.repeat(60)));
      console.log();
    }
  }
}

/**
 * Handle check host status action with modern UI
 * @param {Object} config - CLI configuration
 */
async function checkHostAction(config) {
  console.log(chalk.blue('🔍 ') + chalk.bold('Check Host Status'));
  console.log();
  
  const { hostname } = await inquirer.prompt([
    {
      type: 'input',
      name: 'hostname',
      message: chalk.white('Enter hostname to check:'),
      validate: input => input.trim() ? true : chalk.red('✗ Hostname is required'),
      filter: input => input.trim()
    }
  ]);

  const format = 'table';

  console.log();
  console.log(chalk.cyan('⏳ Checking status of host:'), chalk.bold(hostname));
  console.log();
  
  const result = await executeCommand('check_host_status', hostname, { format }, config);
  
  if (result.success) {
    console.log(result.output);
  } else {
    console.log(chalk.red('❌ Error:'), result.error);
  }
}

/**
 * Handle list closed hosts action with modern UI
 * @param {Object} config - CLI configuration
 */
async function listClosedAction(config) {
  console.log(chalk.yellow('📋 ') + chalk.bold('List Closed Hosts'));
  console.log();
  
  const { sort } = await inquirer.prompt([
    {
      type: 'list',
      name: 'sort',
      message: chalk.white('Sort results by:'),
      choices: [
        { name: `${chalk.blue('🏷️ ')} Hostname (alphabetical)`, value: 'name', short: 'Hostname' },
        { name: `${chalk.cyan('📊')} Running Jobs (count)`, value: 'jobs', short: 'Jobs' }
      ],
      default: 'name'
    }
  ]);

  const format = 'table';

  console.log();
  console.log(chalk.cyan('⏳ Retrieving closed hosts list...'));
  console.log();
  
  const args = `--sort ${sort}`;
  const result = await executeCommand('check_closed_hosts', args, { format }, config);
  
  if (result.success) {
    console.log(result.output);
  } else {
    console.log(chalk.red('❌ Error:'), result.error);
  }
}

/**
 * Handle open hosts action with modern UI
 * @param {Object} config - CLI configuration
 */
async function openHostsAction(config) {
  console.log(chalk.green('🔓 ') + chalk.bold('Open Hosts'));
  console.log(chalk.gray('Make hosts available for job scheduling'));
  console.log();
  
  const { pattern, userName } = await inquirer.prompt([
    {
      type: 'input',
      name: 'pattern',
      message: chalk.white('Enter host pattern:'),
      validate: input => input.trim() ? true : chalk.red('✗ Host pattern is required'),
      filter: input => input.trim(),
      suffix: chalk.gray(' (e.g., "node[1-5]", "node1,node2", or "node001")')
    },
    {
      type: 'input',
      name: 'userName',
      message: chalk.white('Enter your name:'),
      validate: input => input.trim() ? true : chalk.red('✗ Your name is required for logging'),
      filter: input => input.trim()
    }
  ]);

  console.log();
  console.log(chalk.cyan('⏳ Opening hosts matching pattern:'), chalk.bold(pattern));
  console.log(chalk.gray('   Requested by:'), chalk.bold(userName));
  console.log();
  
  const args = `${pattern} "${userName}"`;
  const result = await executeCommand('open_hosts', args, {}, config);
  
  if (result.success) {
    console.log(chalk.green('✅ Success!'), `Hosts matching ${chalk.bold(pattern)} are now available`);
    console.log();
    console.log(result.output);
  } else {
    console.log(chalk.red('❌ Error opening hosts:'), result.error);
  }
}

/**
 * Handle close hosts action with modern UI
 * @param {Object} config - CLI configuration
 */
async function closeHostsAction(config) {
  console.log(chalk.red('🔒 ') + chalk.bold('Close Hosts'));
  console.log(chalk.gray('Close hosts for maintenance or other purposes'));
  console.log();
  
  const { pattern, userName, reason } = await inquirer.prompt([
    {
      type: 'input',
      name: 'pattern',
      message: chalk.white('Enter host pattern:'),
      validate: input => input.trim() ? true : chalk.red('✗ Host pattern is required'),
      filter: input => input.trim(),
      suffix: chalk.gray(' (e.g., "node[1-5]", "node1,node2", or "node001")')
    },
    {
      type: 'input',
      name: 'userName',
      message: chalk.white('Enter your name:'),
      validate: input => input.trim() ? true : chalk.red('✗ Your name is required for logging'),
      filter: input => input.trim()
    },
    {
      type: 'input',
      name: 'reason',
      message: chalk.white('Enter reason for closing:'),
      validate: input => input.trim() ? true : chalk.red('✗ Reason is required for documentation'),
      filter: input => input.trim(),
      suffix: chalk.gray(' (e.g., "Scheduled maintenance", "Hardware replacement")')
    }
  ]);

  console.log();
  console.log(chalk.cyan('⏳ Closing hosts matching pattern:'), chalk.bold(pattern));
  console.log(chalk.gray('   Requested by:'), chalk.bold(userName));
  console.log(chalk.gray('   Reason:'), chalk.bold(reason));
  console.log();
  
  const args = `${pattern} "${userName}" "${reason}"`;
  const result = await executeCommand('close_hosts', args, {}, config);
  
  if (result.success) {
    console.log(chalk.yellow('✅ Success!'), `Hosts matching ${chalk.bold(pattern)} are now closed`);
    console.log();
    console.log(result.output);
  } else {
    console.log(chalk.red('❌ Error closing hosts:'), result.error);
  }
}

/**
 * Handle monitor host action with modern UI
 * @param {Object} config - CLI configuration
 */
async function monitorHostAction(config) {
  console.log(chalk.cyan('👁️  ') + chalk.bold('Monitor Host'));
  console.log(chalk.gray('Track host status and running jobs'));
  console.log();
  
  const { hostname, userName, reason } = await inquirer.prompt([
    {
      type: 'input',
      name: 'hostname',
      message: chalk.white('Enter hostname to monitor:'),
      validate: input => input.trim() ? true : chalk.red('✗ Hostname is required'),
      filter: input => input.trim()
    },
    {
      type: 'input',
      name: 'userName',
      message: chalk.white('Enter your name:'),
      validate: input => input.trim() ? true : chalk.red('✗ Your name is required for logging'),
      filter: input => input.trim()
    },
    {
      type: 'input',
      name: 'reason',
      message: chalk.white('Enter reason for monitoring:'),
      validate: input => input.trim() ? true : chalk.red('✗ Reason is required for documentation'),
      filter: input => input.trim(),
      suffix: chalk.gray(' (e.g., "Performance testing", "Troubleshooting")')
    }
  ]);

  const format = 'table';
  const args = {
    hosts: hostname.split(/\s+/).map((entry) => entry.trim()).filter(Boolean),
    username: userName,
    reason,
    reboot: false
  };

  console.log();
  console.log(chalk.cyan('⏳ Starting monitoring for host:'), chalk.bold(hostname));
  console.log(chalk.gray('   Requested by:'), chalk.bold(userName));
  console.log(chalk.gray('   Reason:'), chalk.bold(reason));
  console.log();
  
  const result = await executeCommand('monitor_host', args, { format }, config);
  
  if (result.success) {
    console.log(chalk.green('✅ Success!'), `Monitoring started for ${chalk.bold(hostname)}`);
    console.log();
    console.log(result.output);
  } else {
    console.log(chalk.red('❌ Error monitoring host:'), result.error);
  }
}

/**
 * Handle check availability action with modern UI
 * @param {Object} config - CLI configuration
 */
async function checkAvailabilityAction(config) {
  console.log(chalk.magenta('⚠️  ') + chalk.bold('Check Unavailable Hosts'));
  console.log(chalk.gray('Find hosts that are currently unavailable'));
  console.log();
  
  const format = 'table';

  console.log(chalk.cyan('⏳ Scanning for unavailable hosts...'));
  console.log();
  
  const result = await executeCommand('check_unavailable_hosts', '', { format }, config);
  
  if (result.success) {
    console.log(result.output);
  } else {
    console.log(chalk.red('❌ Error checking host availability:'), result.error);
  }
}

/**
 * Handle settings action with modern UI
 * @param {Object} config - CLI configuration
 */
async function settingsAction(config) {
  console.log(chalk.gray('⚙️  ') + chalk.bold('Configuration Settings'));
  console.log();
  
  // Modern settings display with better formatting
  const settings = [
    { label: 'Output Format', value: config.format || 'text', icon: '📄' },
    { label: 'Colors Enabled', value: config.colors ? 'Yes' : 'No', icon: '🎨' },
    { label: 'Debug Mode', value: config.debug ? 'Enabled' : 'Disabled', icon: '🐛' },
    { label: 'Log File', value: config.logFile || 'Not configured', icon: '📝' },
    { label: 'SSL Verification', value: config.rejectUnauthorized !== false ? 'Enabled' : 'Disabled', icon: '🔒' }
  ];
  
  console.log(chalk.bold('Current Configuration:'));
  console.log();
  
  settings.forEach(setting => {
    const coloredValue = setting.value === 'Enabled' || setting.value === 'Yes' ? 
      chalk.green(setting.value) : 
      setting.value === 'Disabled' || setting.value === 'No' ? 
        chalk.yellow(setting.value) : 
        chalk.cyan(setting.value);
    
    console.log(`${setting.icon} ${chalk.white(setting.label.padEnd(20))} ${coloredValue}`);
  });
  
  console.log();
  console.log(chalk.gray('💡 Tip: Modify settings in your config file or use command-line options'));
}

module.exports = {
  start
};
