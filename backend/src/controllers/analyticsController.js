const mlService = require('../services/mlService');

/**
 * Standard error responder for ML service exceptions.
 */
const handleMLServiceError = (res, error, next) => {
  if (error instanceof mlService.MLServiceError) {
    return res.status(error.statusCode || 500).json({
      error: error.code || 'ML_SERVICE_ERROR',
      message: error.message
    });
  }
  return next(error);
};

/**
 * GET /api/analytics/metadata
 * Proxies dataset metadata request to FastAPI ML service.
 */
const getMetadata = async (req, res, next) => {
  try {
    const data = await mlService.getAnalyticsMetadata(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/trends
 * Proxies historical crime trend query to FastAPI ML service.
 */
const getTrends = async (req, res, next) => {
  try {
    const data = await mlService.getAnalyticsTrends(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/category-distribution
 * Proxies category distribution query to FastAPI ML service.
 */
const getCategoryDistribution = async (req, res, next) => {
  try {
    const { year } = req.query;
    if (year === undefined || year === null || year === '') {
      return res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Year query parameter is required.'
      });
    }

    const data = await mlService.getAnalyticsCategoryDistribution(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/comparison
 * Proxies multi-location comparison query to FastAPI ML service.
 */
const getComparison = async (req, res, next) => {
  try {
    const { comparison_type, locations } = req.query;
    if (!comparison_type || (comparison_type !== 'state' && comparison_type !== 'district')) {
      return res.status(400).json({
        error: 'INVALID_COMPARISON_TYPE',
        message: "comparison_type parameter is required and must be either 'state' or 'district'."
      });
    }

    if (!locations || (Array.isArray(locations) && locations.length === 0)) {
      return res.status(400).json({
        error: 'INVALID_LOCATIONS',
        message: 'locations parameter is required.'
      });
    }

    const data = await mlService.getAnalyticsComparison(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/olap
 * Proxies multidimensional OLAP operation to FastAPI ML service.
 */
const getOlap = async (req, res, next) => {
  try {
    const { operation } = req.query;
    const validOps = ['rollup', 'drilldown', 'slice', 'dice', 'pivot'];
    if (!operation || !validOps.includes(String(operation).toLowerCase().trim())) {
      return res.status(400).json({
        error: 'UNSUPPORTED_OPERATION',
        message: `operation parameter is required and must be one of: ${validOps.join(', ')}.`
      });
    }

    const data = await mlService.getAnalyticsOlap(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/anomalies
 * Proxies historical IQR crime anomaly detection query to FastAPI ML service.
 */
const getAnomalies = async (req, res, next) => {
  try {
    const { direction } = req.query;
    if (direction !== undefined && direction !== null && direction !== '') {
      const normalized = String(direction).toLowerCase().trim();
      if (!['both', 'increase', 'decrease'].includes(normalized)) {
        return res.status(400).json({
          error: 'INVALID_DIRECTION',
          message: "direction parameter must be one of: 'both', 'increase', 'decrease'."
        });
      }
    }

    const data = await mlService.getAnalyticsAnomalies(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/correlation
 * Proxies historical Pearson/Spearman crime correlation matrix query to FastAPI ML service.
 */
const getCorrelation = async (req, res, next) => {
  try {
    const { method } = req.query;
    if (method !== undefined && method !== null && method !== '') {
      const normalized = String(method).toLowerCase().trim();
      if (!['pearson', 'spearman'].includes(normalized)) {
        return res.status(400).json({
          error: 'INVALID_METHOD',
          message: "method parameter must be either 'pearson' or 'spearman'."
        });
      }
    }

    const data = await mlService.getAnalyticsCorrelation(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/heatmap
 * Proxies state-level historical crime heatmap aggregation to FastAPI ML service.
 */
const getHeatmap = async (req, res, next) => {
  try {
    const { start_year, end_year } = req.query;
    if (start_year !== undefined && start_year !== '') {
      const sy = Number(start_year);
      if (!Number.isInteger(sy) || sy < 2001 || sy > 2012) {
        return res.status(400).json({
          error: 'INVALID_YEAR_RANGE',
          message: 'start_year must be an integer between 2001 and 2012.'
        });
      }
    }
    if (end_year !== undefined && end_year !== '') {
      const ey = Number(end_year);
      if (!Number.isInteger(ey) || ey < 2001 || ey > 2012) {
        return res.status(400).json({
          error: 'INVALID_YEAR_RANGE',
          message: 'end_year must be an integer between 2001 and 2012.'
        });
      }
    }
    if (start_year && end_year && Number(start_year) > Number(end_year)) {
      return res.status(400).json({
        error: 'INVALID_YEAR_RANGE',
        message: 'start_year cannot be greater than end_year.'
      });
    }

    const data = await mlService.getAnalyticsHeatmap(req.query);
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

/**
 * GET /api/analytics/model-evaluation
 * Proxies verified Random Forest model evaluation metadata to FastAPI ML service.
 */
const getModelEvaluation = async (req, res, next) => {
  try {
    const data = await mlService.getAnalyticsModelEvaluation();
    return res.status(200).json(data);
  } catch (error) {
    return handleMLServiceError(res, error, next);
  }
};

module.exports = {
  getMetadata,
  getTrends,
  getCategoryDistribution,
  getComparison,
  getOlap,
  getAnomalies,
  getCorrelation,
  getHeatmap,
  getModelEvaluation
};
