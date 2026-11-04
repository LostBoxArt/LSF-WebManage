/**
 * Configuration handling for the LSF-WebManage CLI
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const Conf = require('conf');

// Default configuration
const defaultConfig = {
  apiEndpoint: "http://localhost:3001/api/execute",
  logFile: path.join(os.homedir(), ".lsf-webmanage.log"),
  certificatePath: '', // optional CA bundle for servers using a private CA
  refreshInterval: 5000, // milliseconds
  format: "text", // default output format (text, json, table)
  colors: true, // use colors in terminal output
  debug: false, // enable with --debug or the config file
  rejectUnauthorized: true, // verify TLS; opt out per site for self-signed certs
  clientType: 'tui', // identify as TUI client
  clientToken: '' // shared secret; also read from TUI_CLIENT_TOKEN
};

// Create config store
const configStore = new Conf({
  projectName: 'lsf-webmanage-cli',
  defaults: defaultConfig
});

/**
 * Load configuration from default location or custom path
 * @param {string} customPath - Optional path to custom config file
 * @returns {Object} Merged configuration
 */
function loadConfig(customPath) {
  let customConfig = {};

  // Try to load custom config if provided
  if (customPath) {
    try {
      const configFile = path.resolve(customPath);
      if (fs.existsSync(configFile)) {
        customConfig = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      } else {
        console.warn(`Warning: Config file ${configFile} not found, using default config.`);
      }
    } catch (error) {
      console.error(`Error loading config file: ${error.message}`);
      console.warn('Using default configuration');
    }
  }

  // Try to load user config
  const userConfigPath = path.join(os.homedir(), '.lsf-webmanage.json');
  let userConfig = {};
  
  try {
    if (fs.existsSync(userConfigPath)) {
      userConfig = JSON.parse(fs.readFileSync(userConfigPath, 'utf8'));
    }
  } catch (error) {
    console.warn(`Warning: Could not load user config: ${error.message}`);
  }

  // Merge configs with precedence: customConfig > userConfig > storedConfig > defaultConfig
  const merged = {
    ...defaultConfig,
    ...configStore.store,
    ...userConfig,
    ...customConfig
  };

  // Environment wins over files so the service account can inject the token
  if (process.env.TUI_CLIENT_TOKEN) {
    merged.clientToken = process.env.TUI_CLIENT_TOKEN;
  }

  return merged;
}

/**
 * Save configuration to user's config file
 * @param {Object} config - Configuration to save
 */
function saveConfig(config) {
  // Update the config store
  Object.entries(config).forEach(([key, value]) => {
    configStore.set(key, value);
  });

  // Also save to user config file for access by other tools
  const userConfigPath = path.join(os.homedir(), '.lsf-webmanage.json');
  try {
    fs.writeFileSync(userConfigPath, JSON.stringify(configStore.store, null, 2));
  } catch (error) {
    console.error(`Error saving user config: ${error.message}`);
  }
}

/**
 * Reset configuration to defaults
 */
function resetConfig() {
  configStore.clear();
  const userConfigPath = path.join(os.homedir(), '.lsf-webmanage.json');
  
  try {
    if (fs.existsSync(userConfigPath)) {
      fs.unlinkSync(userConfigPath);
    }
  } catch (error) {
    console.error(`Error removing user config: ${error.message}`);
  }
}

module.exports = {
  loadConfig,
  saveConfig,
  resetConfig,
  getDefaultConfig: () => defaultConfig
}; 