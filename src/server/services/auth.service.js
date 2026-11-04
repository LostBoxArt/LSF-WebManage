import { localAdmin } from '../../config/localAuth.js';
import config from '../config/server.config.js';
import { executeShellCommand } from '../utils/shell.js';
import { spawn } from 'child_process';
import { quoteShellArg, validateUsername } from '../utils/commandSafety.js';

export class AuthService {
  /**
   * Verify local admin credentials
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<boolean>} - Whether authentication was successful
   */
  async verifyLocalAdmin(username, password) {
    return await localAdmin.verify(username, password);
  }

  /**
   * Verify LDAP credentials
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<boolean>} - Whether authentication was successful
   */
  async verifyLdap(username, password) {
    try {
      const safeUsername = validateUsername(username);
      // Check if user exists in LDAP
      const checkUser = `getent passwd ${safeUsername}`;
      await executeShellCommand(checkUser);
      
      // Check if user is a member of the configured admin group
      const adminGroup = config.auth?.adminGroup || 'admins';
      const groupCheck = `id -Gn ${safeUsername} | grep -qw ${quoteShellArg(adminGroup)}`;
      try {
        await executeShellCommand(groupCheck);
      } catch (error) {
        console.error('Group check failed:', error);
        throw new Error(`Access denied: Must be a member of ${adminGroup} group`);
      }
      
      // su cannot be trusted as root (pam_rootok skips the password prompt)
      if (typeof process.geteuid === 'function' && process.geteuid() === 0) {
        console.error('Refusing system-account authentication while running as root; run the service as an unprivileged user.');
        return false;
      }

      // User exists and is in the admin group, now try to authenticate
      // Use a more secure method that doesn't expose the password
      return await this.authenticateSecurely(safeUsername, password);
    } catch (error) {
      console.error('LDAP authentication error:', error);
      return false;
    }
  }

  /**
   * Authenticate a user securely without exposing the password
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<boolean>} - Whether authentication was successful
   */
  authenticateSecurely(username, password) {
    return new Promise((resolve, reject) => {
      // Use spawn instead of exec to avoid showing the password in process list
      const su = spawn('su', [username, '-c', 'exit']);
      
      // Write password to stdin and close it
      su.stdin.write(password + '\n');
      su.stdin.end();
      
      // Never let a hung PAM/NSS lookup block the request.
      const timer = setTimeout(() => {
        su.kill('SIGKILL');
        resolve(false);
      }, 10000);

      // Handle process exit
      su.on('close', (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
      
      // Handle errors
      su.on('error', (err) => {
        clearTimeout(timer);
        console.error('Authentication process error:', err);
        reject(err);
      });
    });
  }

  /**
   * Create a session for the user
   * @param {object} req - Express request object
   * @param {string} username - Username
   * @param {boolean} isLocalAdmin - Whether the user is a local admin
   */
  async createSession(req, username, isLocalAdmin) {
    // Rotate the session id so a planted cookie cannot survive login.
    await new Promise((resolve) => {
      req.session.regenerate((regenerateError) => {
        if (regenerateError) {
          console.error('Session regeneration error:', regenerateError);
        }
        resolve();
      });
    });

    req.session.user = { username, isLocalAdmin };

    await new Promise((resolve) => {
      req.session.save((err) => {
        if (err) {
          console.error('Session save error:', err);
        }
        resolve();
      });
    });
  }

  /**
   * Destroy the user's session
   * @param {object} req - Express request object
   */
  destroySession(req) {
    if (req.session) {
      req.session.destroy();
    }
  }

  /**
   * Check if the user is authenticated
   * @param {object} req - Express request object
   * @returns {boolean} - Whether the user is authenticated
   */
  isAuthenticated(req) {
    return req.session && req.session.user;
  }

  /**
   * Get the current user from the session
   * @param {object} req - Express request object
   * @returns {object|null} - The current user or null if not authenticated
   */
  getCurrentUser(req) {
    return this.isAuthenticated(req) ? req.session.user : null;
  }
}

export default new AuthService(); 
