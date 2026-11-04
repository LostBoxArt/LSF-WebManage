/**
 * API Key Authentication Middleware
 * Validates API key for external integrations (e.g., Zabbix)
 */

import config from '../config/server.config.js';
import { logWarn, logError } from '../utils/logger.js';
import zabbixKeyStore from '../utils/zabbixKeyStore.js';

/**
 * Middleware to validate API key from request headers
 * Expects: X-API-Key header
 */
export const requireApiKey = (req, res, next) => {
  // Check if Zabbix integration is enabled
  if (!config.zabbix?.enabled) {
    logWarn('Zabbix API endpoint called but integration is disabled');
    return res.status(503).json({
      error: 'Service unavailable',
      message: 'Zabbix integration is not enabled'
    });
  }

  // Get API key from header
  const apiKey = req.headers['x-api-key'];

  if (!apiKey) {
    logWarn('API request rejected: Missing API key');
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'API key is required. Provide X-API-Key header.'
    });
  }

  // Validate API key (legacy config key or stored keys)
  if (!zabbixKeyStore.isValidKey(apiKey, config.zabbix.apiKey)) {
    logError(`API request rejected: Invalid API key from IP ${req.ip}`);
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Invalid API key'
    });
  }

  // API key is valid, proceed
  next();
};

/**
 * Optional: Rate limiting middleware for API endpoints
 * Simple in-memory rate limiter
 */
const requestCounts = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 minute
const MAX_REQUESTS = 100; // Max 100 requests per minute

export const rateLimitApiKey = (req, res, next) => {
  const apiKey = req.headers['x-api-key'];
  const now = Date.now();

  // Bound the map: drop keys whose last request is outside the window.
  if (requestCounts.size > 1000) {
    for (const [oldKey, timestamps] of requestCounts) {
      if (!timestamps.length || now - timestamps[timestamps.length - 1] > RATE_LIMIT_WINDOW) {
        requestCounts.delete(oldKey);
      }
    }
  }

  if (!requestCounts.has(apiKey)) {
    requestCounts.set(apiKey, []);
  }

  const requests = requestCounts.get(apiKey);
  
  // Remove old requests outside the window
  const recentRequests = requests.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW);
  
  if (recentRequests.length >= MAX_REQUESTS) {
    logWarn(`Rate limit exceeded for API key from IP ${req.ip}`);
    return res.status(429).json({
      error: 'Too Many Requests',
      message: `Rate limit exceeded. Max ${MAX_REQUESTS} requests per minute.`
    });
  }

  // Add current request
  recentRequests.push(now);
  requestCounts.set(apiKey, recentRequests);

  next();
};
