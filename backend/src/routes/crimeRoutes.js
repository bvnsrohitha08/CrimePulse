const express = require('express');
const {
  getCrimePrediction,
  explainCrimePrediction,
  simulateCrimePrediction
} = require('../controllers/crimeController');
const { authenticate } = require('../middleware/authMiddleware');
const { predictLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

router.post('/crime/predict', authenticate, predictLimiter, getCrimePrediction);
router.post('/crime/explain', authenticate, predictLimiter, explainCrimePrediction);
router.post('/crime/simulate', authenticate, predictLimiter, simulateCrimePrediction);

module.exports = router;

