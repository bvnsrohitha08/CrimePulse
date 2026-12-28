const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const crimeRoutes = require('./routes/crimeRoutes');
const analysisRoutes = require('./routes/analysisRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const errorHandler = require('./middleware/errorHandler');

const app = express();

/**
 * Configure Express proxy trust safely for reverse-proxy hosting (e.g. Render).
 * Avoids `trust proxy: true` which blindly trusts arbitrary X-Forwarded-For headers.
 */
const resolveTrustProxy = () => {
  const raw = process.env.TRUST_PROXY;
  if (raw !== undefined && raw !== '') {
    const trimmed = String(raw).trim().toLowerCase();
    if (trimmed === 'false' || trimmed === '0') return false;
    const hops = Number(trimmed);
    if (Number.isInteger(hops) && hops > 0 && hops <= 5) return hops;
  }
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production' ? 1 : false;
};

app.set('trust proxy', resolveTrustProxy());

// Security HTTP headers
app.use(helmet());

/**
 * Builds an explicit environment-driven CORS origin allowlist.
 * Unrestricted wildcard origins ('*') are explicitly ignored/rejected.
 */
const getAllowedOrigins = () => {
  const rawOrigins =
    process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || process.env.FRONTEND_URL || '';

  const configured = rawOrigins
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin && origin !== '*');

  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  if (isProd) {
    return Array.from(new Set(configured));
  }

  const devDefaults = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5000',
    'http://127.0.0.1:5000'
  ];

  return Array.from(new Set([...configured, ...devDefaults]));
};

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.trim().replace(/\/+$/, '');
      const allowedOrigins = getAllowedOrigins();

      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      const corsError = new Error('Origin is not allowed by CORS policy.');
      corsError.statusCode = 403;
      corsError.code = 'CORS_ORIGIN_DENIED';
      return callback(corsError);
    },
    credentials: true
  })
);

// JSON body parser with 1MB limit
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Mount Routes
app.use('/api', healthRoutes);
app.use('/api', authRoutes);
app.use('/api', crimeRoutes);
app.use('/api', analysisRoutes);
app.use('/api/analytics', analyticsRoutes);

// Consistent JSON 404 handler for unknown routes
app.use((req, res) => {
  return res.status(404).json({
    error: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found.`
  });
});

// Centralized error handler
app.use(errorHandler);

app.getAllowedOrigins = getAllowedOrigins;

module.exports = app;
