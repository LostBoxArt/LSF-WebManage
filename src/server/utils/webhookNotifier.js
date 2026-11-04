import config from '../config/server.config.js';

/**
 * Send webhook notification to external monitoring servers
 * @param {string} host - The host affected
 * @param {string} action - The action that was performed
 * @param {string} user - The user who performed the action
 * @param {string} result - The result of the action
 * @param {Date} timestamp - When the error occurred
 * @returns {Promise<void>}
 */
export const sendWebhookNotification = async (host, action, user, result, timestamp) => {
  if (!config.webhook.enabled || !config.webhook.urls || config.webhook.urls.length === 0) {
    console.log('Webhook notifications are disabled or no URLs configured');
    return;
  }

  const payload = {
    timestamp: timestamp.toISOString(),
    host: host,
    action: action,
    user: user,
    result: result,
    severity: result.includes('ERROR') ? 'error' : 'info',
    source: 'lsf-webmanage',
    server: process.env.HOSTNAME || 'unknown'
  };

  // Send to all configured webhook URLs
  const promises = config.webhook.urls.map(url => 
    sendToWebhook(url, payload)
  );

  try {
    await Promise.allSettled(promises);
  } catch (error) {
    console.error('Error sending webhook notifications:', error);
  }
};

/**
 * Send webhook to a specific URL with retries
 * @param {string} url - The webhook URL
 * @param {object} payload - The payload to send
 * @returns {Promise<void>}
 */
const sendToWebhook = async (url, payload) => {
  let attempts = 0;
  const maxAttempts = config.webhook.retries + 1;

  while (attempts < maxAttempts) {
    try {
      console.log(`Sending webhook to ${url} (attempt ${attempts + 1}/${maxAttempts})`);
      
      const response = await fetch(url, {
        method: 'POST',
      signal: AbortSignal.timeout(config.webhook?.timeout || 5000),
        headers: config.webhook.headers,
        body: JSON.stringify(payload),
        timeout: config.webhook.timeout
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      console.log(`Webhook sent successfully to ${url}`);
      return; // Success - exit retry loop
    } catch (error) {
      attempts++;
      console.error(`Webhook attempt ${attempts} failed for ${url}:`, error.message);
      
      if (attempts >= maxAttempts) {
        console.error(`All webhook attempts failed for ${url}`);
        return;
      }
      
      // Wait before retrying (exponential backoff)
      const delay = Math.pow(2, attempts - 1) * 1000; // 1s, 2s, 4s, etc.
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}; 