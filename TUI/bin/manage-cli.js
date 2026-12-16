#!/usr/bin/env node

/**
 * LSF-WebManage CLI Tool
 * Modern command-line interface for HPC infrastructure management
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const { program } = require('commander');
const chalk = require('chalk');
const { version } = require('../package.json');
const { executeCommand } = require('../src/executor');
const { loadConfig } = require('../src/config');
const interactive = require('../src/interactive');

// Resolve paths relative to the script location
const scriptDir = path.dirname(require.resolve('../package.json'));

// Try to load config from locations that actually exist
const configLocations = [
  process.env.LSF_WEBMANAGE_CONFIG || process.env.WEB_MANAGE_CONFIG,
  '/etc/lsf-webmanage/config.json',
  path.join(scriptDir, 'config.json'),
  path.join(os.homedir(), '.lsf-webmanage.json')
].filter((location) => location && fs.existsSync(location));

// Load configuration first (account for custom config path argument)
let configPath = null;
for (let i = 0; i < process.argv.length; i++) {
  if ((process.argv[i] === '-c' || process.argv[i] === '--config') && i + 1 < process.argv.length) {
    configPath = process.argv[i + 1];
    break;
  }
}

// Try each config location until one works
let config = null;
if (configPath) {
  config = loadConfig(configPath);
} else {
  for (const loc of configLocations) {
    if (!loc) continue;
    try {
      config = loadConfig(loc);
      if (config) break;
    } catch (e) {
      // Continue to next location
    }
  }
}

// If no config found, use default
if (!config) {
  config = loadConfig();
}

// Check if running without arguments or with interactive flag
const shouldRunInteractive = process.argv.length <= 2 || 
                            process.argv.includes('--interactive') || 
                            process.argv[2] === '-i' ||
                            process.argv.includes('interactive');

// If no arguments or interactive mode requested, skip commander setup and go straight to interactive mode
if (shouldRunInteractive) {
  // Clean professional header
  console.log(chalk.bold.cyan(`HPC Management CLI v${version}`));
  console.log(chalk.gray('Infrastructure Management • Unified Architecture'));
  console.log();
  
  // Start interactive mode immediately
  interactive.start(config);
} else {
  // Only set up command processing if not in interactive mode
  
  // Main program setup
  program
    .name('manage')
    .description('HPC infrastructure management command-line interface')
    .version(version, '-v, --version', 'Display CLI version')
    // Subcommand options such as -f/--format and -i/--interval must not be captured by global flags
    .enablePositionalOptions()
    .option('-i, --interactive', 'Run in interactive mode')
    .option('-c, --config <path>', 'Use custom config file')
    .option('--debug', 'Enable debug output');

  // Register command modules
  require('../src/commands/host')(program, executeCommand, config);
  require('../src/commands/monitor')(program, executeCommand, config);
  require('../src/commands/status')(program, executeCommand, config);
  require('../src/commands/gpfs')(program, executeCommand, config);
  require('../src/commands/reports')(program, executeCommand, config);

  // Add interactive command
  program
    .command('interactive')
    .description('Start interactive TUI mode. Example: manage interactive')
    .action(() => {
      interactive.start(config);
    });

  // Error handler for unknown commands
  program.on('command:*', () => {
    console.error(chalk.red('Invalid command'));
    console.log(`Use ${chalk.yellow('manage --help')} to see available commands`);
    process.exit(1);
  });

  // Parse arguments and show help if needed
  program.parse(process.argv);
  
  // Show help if no command provided but arguments exist
  if (program.args.length === 0) {
    program.help();
  }
}
