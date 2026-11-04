/**
 * Global error handler middleware
 * @param {Error} err - Error object
 * @param {object} req - Express request object
 * @param {object} res - Express response object
 * @param {function} next - Express next function
 */
export const errorHandler = (err, req, res, _next) => {
  console.error('Server error:', err);
  res.status(err.status || err.statusCode || 500).json({ error: 'Internal Server Error' });
};

/**
 * Static file error handler middleware
 * @param {Error} err - Error object
 * @param {object} req - Express request object
 * @param {object} res - Express response object
 * @param {function} next - Express next function
 */
export const staticFileErrorHandler = (err, req, res, next) => {
  if (err) {
    console.error('Static file serving error:', err);
    return res.status(500).send('Internal Server Error');
  }
  next();
}; 