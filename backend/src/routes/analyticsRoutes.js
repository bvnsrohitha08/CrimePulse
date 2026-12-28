const express = require('express');
const {
  getMetadata,
  getTrends,
  getCategoryDistribution,
  getComparison,
  getOlap,
  getAnomalies,
  getCorrelation,
  getHeatmap,
  getModelEvaluation
} = require('../controllers/analyticsController');
const { authenticate } = require('../middleware/authMiddleware');
const { analyticsLimiter, heavyAnalyticsLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// Enforce JWT authentication and user-scoped rate limiting on all analytics gateway endpoints
router.use(authenticate);
router.use(analyticsLimiter);

// Mounted under /api/analytics
router.get('/metadata', getMetadata);
router.get('/trends', getTrends);
router.get('/category-distribution', getCategoryDistribution);
router.get('/comparison', heavyAnalyticsLimiter, getComparison);
router.get('/olap', heavyAnalyticsLimiter, getOlap);
router.get('/anomalies', getAnomalies);
router.get('/correlation', getCorrelation);
router.get('/heatmap', getHeatmap);
router.get('/model-evaluation', getModelEvaluation);

module.exports = router;
