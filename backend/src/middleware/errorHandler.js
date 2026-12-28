/**
 * Central Express Error Handler Middleware
 * Ensures sensitive database connection strings, API keys, or tokens are never leaked.
 */
const sanitizeErrorMessage = (msg) => {
  if (!msg || typeof msg !== 'string') return 'An unexpected error occurred on the server.';

  let sanitized = msg
    .replace(/mongodb(\+srv)?:\/\/[^\s@]+@[^\s/]+/gi, 'mongodb://[REDACTED]')
    .replace(/(bearer\s+)[a-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
    .replace(/(x-api-key['":\s=]+)[^\s'",}]+/gi, '$1[REDACTED]');

  const configuredMlKey = typeof process.env.ML_API_KEY === 'string' ? process.env.ML_API_KEY.trim() : '';
  if (configuredMlKey && sanitized.includes(configuredMlKey)) {
    sanitized = sanitized.split(configuredMlKey).join('[REDACTED]');
  }

  return sanitized;
};

const errorHandler = (err, req, res, next) => {
  const isMalformedJson =
    err instanceof SyntaxError && err.status === 400 && Object.prototype.hasOwnProperty.call(err, 'body');

  const statusCode = isMalformedJson
    ? 400
    : err.statusCode || err.status || (res.statusCode && res.statusCode !== 200 ? res.statusCode : 500);

  const errorCode = isMalformedJson
    ? 'INVALID_JSON'
    : err.code || err.name || 'INTERNAL_SERVER_ERROR';

  const isDevelopment = String(process.env.NODE_ENV || '').toLowerCase() === 'development';

  const responseMessage = isMalformedJson
    ? 'Malformed JSON request payload.'
    : statusCode >= 500 && !isDevelopment
      ? 'An unexpected error occurred on the server.'
      : sanitizeErrorMessage(err.message);

  res.status(statusCode).json({
    error: errorCode,
    message: responseMessage,
    ...(isDevelopment && err.stack && { stack: sanitizeErrorMessage(err.stack) })
  });
};

module.exports = errorHandler;

