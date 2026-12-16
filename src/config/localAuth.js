import bcrypt from 'bcrypt';

function parseExtraLocalAdminUsers(rawValue) {
  if (!rawValue) {
    return {};
  }

  return rawValue
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce((users, entry) => {
      const separatorIndex = entry.indexOf(':');

      if (separatorIndex <= 0) {
        return users;
      }

      const username = entry.slice(0, separatorIndex).trim();
      const passwordHash = entry.slice(separatorIndex + 1).trim();

      if (!username || !passwordHash) {
        return users;
      }

      users[username] = passwordHash;
      return users;
    }, {});
}

// Local admin credentials come from the environment. Without both values no
// local admin exists and only LDAP/AD group auth is available.
// WEB_MANAGE_* names are accepted from installs before 0.0.7-alpha.4.
export const localAdmin = {
  username: process.env.LOCAL_ADMIN_USERNAME || process.env.WEB_MANAGE_LOCAL_ADMIN_USERNAME || '',
  passwordHash: process.env.LOCAL_ADMIN_PASSWORD_HASH || process.env.WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH || '',
  extraUsers: parseExtraLocalAdminUsers(process.env.LOCAL_ADMIN_EXTRA_USERS),

  getPasswordHashes() {
    const users = { ...this.extraUsers };

    if (this.username && this.passwordHash) {
      users[this.username] = this.passwordHash;
    }

    return users;
  },

  isLocalAdminUsername(username) {
    return Boolean(this.getPasswordHashes()[username]);
  },
  
  // Function to verify local admin credentials
  async verify(username, password) {
    const passwordHash = this.getPasswordHashes()[username];

    // Compare against a dummy hash for unknown users so response time does not
    // reveal which local admin accounts exist.
    const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.6r1HfQ7M9vAq0n9K7i6o5xW9V5e';
    const hash = passwordHash || DUMMY_HASH;
    const matches = await bcrypt.compare(password, hash);

    return Boolean(passwordHash) && matches;
  },
  
  // Function to update password
  async updatePassword(newPassword, username = this.username) {
    if (!username) {
      return false;
    }

    const nextHash = await bcrypt.hash(newPassword, 10);

    if (username === this.username) {
      this.passwordHash = nextHash;
      return true;
    }

    this.extraUsers = {
      ...this.extraUsers,
      [username]: nextHash
    };

    return true;
  }
};
