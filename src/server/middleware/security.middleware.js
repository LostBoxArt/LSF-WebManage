import config from '../config/security.config.js';

/**
 * Middleware to set security headers
 * @param {object} req - Express request object
 * @param {object} res - Express response object
 * @param {function} next - Express next function
 */
export const securityHeaders = (req, res, next) => {
  // Set Content-Security-Policy header
  res.setHeader(
    'Content-Security-Policy', 
    config.contentSecurityPolicy.replace(/\s+/g, ' ').trim()
  );
  
  // Set X-Content-Type-Options header
  res.setHeader('X-Content-Type-Options', config.xContentTypeOptions);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  
  // Remove X-Powered-By header
  res.removeHeader('X-Powered-By');
  
  next();
}; 