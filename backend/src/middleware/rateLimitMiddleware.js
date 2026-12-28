const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * Parses a positive integer override from environment variables, falling back safely.
 *
 * @param {string} envName
 * @param {number} defaultValue
 * @returns {number}
 */
const parsePositiveInt = (envName, defaultValue) => {
  const raw = process.env[envName];
  if (!raw) return defaultValue;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : defaultValue;
};

/**
 * Builds a consistent HTTP 429 JSON response handler matching CrimePulse API conventions.
 *
 * @param {string} message
 */
const createRateLimitHandler = (message) => (req, res) => {
  return res.status(429).json({
    error: 'RATE_LIMIT_EXCEEDED',
    message
  });
};

/**
 * Key generator that scopes protected endpoints by authenticated user ID when available,
 * falling back safely to normalized client IP.
 */
const userOrIpKeyGenerator = (req) => {
  if (req.user && req.user.id) {
    return `user:${req.user.id}`;
  }
  return ipKeyGenerator(req.ip || '');
};

/**
 * Rate limiter for POST /api/auth/register (per IP).
 */
const registerLimiter = rateLimit({
  windowMs: parsePositiveInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES_MS),
  limit: parsePositiveInt('RATE_LIMIT_REGISTER_MAX', 10),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: createRateLimitHandler(
    'Too many registration attempts from this address. Please try again later.'
  )
});

/**
 * Rate limiter for POST /api/auth/login (per IP).
 */
const loginLimiter = rateLimit({
  windowMs: parsePositiveInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES_MS),
  limit: parsePositiveInt('RATE_LIMIT_LOGIN_MAX', 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: createRateLimitHandler(
    'Too many login attempts. Please wait before trying again.'
  )
});

/**
 * Rate limiter for POST /api/crime/predict (per authenticated user).
 */
const predictLimiter = rateLimit({
  windowMs: parsePositiveInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES_MS),
  limit: parsePositiveInt('RATE_LIMIT_PREDICT_MAX', 30),
  keyGenerator: userOrIpKeyGenerator,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: createRateLimitHandler(
    'Too many crime prediction requests. Please wait before submitting another prediction.'
  )
});

/**
 * Rate limiter for general analytics endpoints (per authenticated user).
 */
const analyticsLimiter = rateLimit({
  windowMs: parsePositiveInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES_MS),
  limit: parsePositiveInt('RATE_LIMIT_ANALYTICS_MAX', 120),
  keyGenerator: userOrIpKeyGenerator,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: createRateLimitHandler(
    'Too many analytics requests. Please slow down and try again shortly.'
  )
});

/**
 * Tighter rate limiter for computationally heavier OLAP and multi-location comparison queries.
 */
const heavyAnalyticsLimiter = rateLimit({
  windowMs: parsePositiveInt('RATE_LIMIT_WINDOW_MS', FIFTEEN_MINUTES_MS),
  limit: parsePositiveInt('RATE_LIMIT_HEAVY_ANALYTICS_MAX', 60),
  keyGenerator: userOrIpKeyGenerator,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: createRateLimitHandler(
    'Too many OLAP or comparison analytics requests. Please try again shortly.'
  )
});

module.exports = {
  registerLimiter,
  loginLimiter,
  predictLimiter,
  analyticsLimiter,
  heavyAnalyticsLimiter
};
