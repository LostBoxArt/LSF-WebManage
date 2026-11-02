const HOSTNAME_PATTERN = /^(?!-)[A-Za-z0-9._-]+$/;
const USERNAME_PATTERN = /^(?!-)[A-Za-z0-9._-]+$/;

const quoteSingleValue = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

const assertPattern = (value, pattern, label) => {
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new Error(`Invalid ${label}`);
  }

  return value;
};

export const validateHostname = (hostname) => assertPattern(hostname, HOSTNAME_PATTERN, 'hostname');

export const validateHostnames = (hosts) => {
  if (!Array.isArray(hosts) || hosts.length === 0) {
    throw new Error('At least one hostname is required');
  }

  return hosts.map(validateHostname);
};

export const validateUsername = (username) => assertPattern(username, USERNAME_PATTERN, 'username');

export const quoteShellArg = (value) => quoteSingleValue(value);

export const quoteHostList = (hosts) => validateHostnames(hosts).map(quoteSingleValue).join(' ');
