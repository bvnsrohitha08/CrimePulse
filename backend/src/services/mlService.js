/**
 * Dedicated ML Service Client for CrimePulse FastAPI Microservice.
 * Handles communication, response parsing, timeouts, and error handling.
 */

const DEFAULT_TIMEOUT_MS = 60000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 300000;

/**
 * Resolves and validates the ML microservice timeout in milliseconds.
 * Priority: explicit per-call override -> process.env.ML_SERVICE_TIMEOUT_MS -> 60000ms default.
 *
 * @param {number|string} [overrideMs]
 * @returns {number}
 */
const resolveTimeoutMs = (overrideMs) => {
  const candidate =
    overrideMs !== undefined && overrideMs !== null && overrideMs !== ''
      ? overrideMs
      : process.env.ML_SERVICE_TIMEOUT_MS;

  if (candidate === undefined || candidate === null || candidate === '') {
    return DEFAULT_TIMEOUT_MS;
  }

  const parsed = Number(candidate);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < MIN_TIMEOUT_MS || parsed > MAX_TIMEOUT_MS) {
    console.warn(
      `⚠️ Invalid ML_SERVICE_TIMEOUT_MS value. Expected integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}ms; falling back to ${DEFAULT_TIMEOUT_MS}ms.`
    );
    return DEFAULT_TIMEOUT_MS;
  }

  return parsed;
};

/**
 * Builds internal authentication headers for FastAPI ML service requests.
 * Fails safely in production if ML_API_KEY is not configured.
 *
 * @returns {Object}
 */
const getInternalAuthHeaders = () => {
  const apiKey = typeof process.env.ML_API_KEY === 'string' ? process.env.ML_API_KEY.trim() : '';
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';

  if (!apiKey) {
    if (isProd) {
      throw new MLServiceError(
        'Internal ML service authentication is not configured.',
        503,
        'ML_AUTH_MISCONFIGURED'
      );
    }
    return {};
  }

  return {
    'X-API-Key': apiKey
  };
};

/**
 * Custom error class for ML service failures.
 */
class MLServiceError extends Error {
  constructor(message, statusCode = 500, code = 'ML_SERVICE_ERROR', details = null) {
    super(message);
    this.name = 'MLServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Sends a prediction request to the FastAPI ML microservice.
 *
 * @param {Object} params
 * @param {string} params.state - State or Union Territory name (e.g. "ANDHRA PRADESH")
 * @param {string} params.district - District name (e.g. "ADILABAD")
 * @param {number|string} params.year - Historical observation year (e.g. 2011)
 * @param {Object} [options]
 * @param {number} [options.timeout] - Custom request timeout in milliseconds
 * @returns {Promise<Object>} FastAPI PredictionResponse schema object
 */
const predictCrime = async ({ state, district, year }, options = {}) => {
  const baseUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
  const url = `${baseUrl.replace(/\/+$/, '')}/predict-crime`;
  const timeoutMs = resolveTimeoutMs(options.timeout);
  const authHeaders = getInternalAuthHeaders();

  // Client-side parameter validation
  if (!state || typeof state !== 'string' || !state.trim()) {
    throw new MLServiceError('State parameter is required and must be a non-empty string.', 400, 'INVALID_INPUT');
  }
  if (!district || typeof district !== 'string' || !district.trim()) {
    throw new MLServiceError('District parameter is required and must be a non-empty string.', 400, 'INVALID_INPUT');
  }
  const parsedYear = Number(year);
  if (isNaN(parsedYear) || !Number.isInteger(parsedYear)) {
    throw new MLServiceError('Year parameter is required and must be a valid integer.', 400, 'INVALID_INPUT');
  }

  const payload = {
    state: state.trim(),
    district: district.trim(),
    year: parsedYear
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...authHeaders
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timer);

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      throw new MLServiceError(
        'Invalid JSON response received from ML service.',
        response.status || 500,
        'INVALID_RESPONSE'
      );
    }

    if (!response.ok) {
      let errorCode = 'ML_SERVICE_ERROR';
      let errorMessage = `ML service returned status ${response.status}`;
      let errorDetails = data;

      if (data && data.detail) {
        if (typeof data.detail === 'object' && !Array.isArray(data.detail)) {
          errorCode = data.detail.error || errorCode;
          errorMessage = data.detail.message || errorMessage;
        } else if (typeof data.detail === 'string') {
          errorMessage = data.detail;
        } else if (Array.isArray(data.detail)) {
          errorCode = 'VALIDATION_ERROR';
          errorMessage = 'ML service request validation failed.';
        }
      }

      if (response.status === 401 || response.status === 403) {
        throw new MLServiceError(
          'Internal ML service authentication failed.',
          502,
          'ML_AUTH_ERROR',
          errorDetails
        );
      }

      throw new MLServiceError(errorMessage, response.status, errorCode, errorDetails);
    }

    return data;
  } catch (error) {
    clearTimeout(timer);

    if (error instanceof MLServiceError) {
      throw error;
    }

    if (error.name === 'AbortError') {
      throw new MLServiceError(
        `ML service request timed out after ${timeoutMs}ms.`,
        504,
        'TIMEOUT'
      );
    }

    throw new MLServiceError(
      `Failed to connect to ML service: ${error.message}`,
      503,
      'NETWORK_ERROR'
    );
  }
};

/**
 * Generic GET helper for forwarding analytics queries to the FastAPI ML service.
 *
 * @param {string} endpoint - Path under /analytics (e.g. '/analytics/metadata')
 * @param {Object} [queryParams={}] - Key-value map of query parameters
 * @param {Object} [options={}] - Options such as timeout
 * @returns {Promise<Object>} Upstream JSON response
 */
const fetchAnalytics = async (endpoint, queryParams = {}, options = {}) => {
  const baseUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const urlObj = new URL(`${cleanBase}${cleanEndpoint}`);
  const timeoutMs = resolveTimeoutMs(options.timeout);
  const authHeaders = getInternalAuthHeaders();

  if (queryParams && typeof queryParams === 'object') {
    Object.entries(queryParams).forEach(([key, val]) => {
      if (val === undefined || val === null || val === '') return;
      if (Array.isArray(val)) {
        val.forEach((item) => {
          if (item !== undefined && item !== null && item !== '') {
            urlObj.searchParams.append(key, String(item));
          }
        });
      } else {
        urlObj.searchParams.append(key, String(val));
      }
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(urlObj.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        ...authHeaders
      },
      signal: controller.signal
    });

    clearTimeout(timer);

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      throw new MLServiceError(
        'Invalid JSON response received from ML service.',
        response.status || 500,
        'INVALID_RESPONSE'
      );
    }

    if (!response.ok) {
      let errorCode = 'ML_SERVICE_ERROR';
      let errorMessage = `ML service returned status ${response.status}`;
      let errorDetails = data;

      if (data && data.detail) {
        if (typeof data.detail === 'object' && !Array.isArray(data.detail)) {
          errorCode = data.detail.error || errorCode;
          errorMessage = data.detail.message || errorMessage;
        } else if (typeof data.detail === 'string') {
          errorMessage = data.detail;
        } else if (Array.isArray(data.detail)) {
          errorCode = 'VALIDATION_ERROR';
          errorMessage = 'ML service request validation failed.';
        }
      }

      if (response.status === 401 || response.status === 403) {
        throw new MLServiceError(
          'Internal ML service authentication failed.',
          502,
          'ML_AUTH_ERROR',
          errorDetails
        );
      }

      throw new MLServiceError(errorMessage, response.status, errorCode, errorDetails);
    }

    return data;
  } catch (error) {
    clearTimeout(timer);

    if (error instanceof MLServiceError) {
      throw error;
    }

    if (error.name === 'AbortError') {
      throw new MLServiceError(
        `ML service request timed out after ${timeoutMs}ms.`,
        504,
        'TIMEOUT'
      );
    }

    throw new MLServiceError(
      `Failed to connect to ML service: ${error.message}`,
      503,
      'NETWORK_ERROR'
    );
  }
};

const getAnalyticsMetadata = (queryParams, options) =>
  fetchAnalytics('/analytics/metadata', queryParams, options);

const getAnalyticsTrends = (queryParams, options) =>
  fetchAnalytics('/analytics/trends', queryParams, options);

const getAnalyticsCategoryDistribution = (queryParams, options) =>
  fetchAnalytics('/analytics/category-distribution', queryParams, options);

const getAnalyticsComparison = (queryParams, options) =>
  fetchAnalytics('/analytics/comparison', queryParams, options);

const getAnalyticsOlap = (queryParams, options) =>
  fetchAnalytics('/analytics/olap', queryParams, options);

const getAnalyticsAnomalies = (queryParams, options) =>
  fetchAnalytics('/analytics/anomalies', queryParams, options);

const getAnalyticsCorrelation = (queryParams, options) =>
  fetchAnalytics('/analytics/correlation', queryParams, options);

const getAnalyticsHeatmap = (queryParams, options) =>
  fetchAnalytics('/analytics/heatmap', queryParams, options);

const getAnalyticsModelEvaluation = (options) =>
  fetchAnalytics('/analytics/model-evaluation', {}, options);

/**
 * Sends a read-only local input sensitivity explanation request to the FastAPI ML microservice.
 *
 * @param {Object} params
 * @param {string} params.state
 * @param {string} params.district
 * @param {number|string} params.year
 * @param {Object} [options]
 * @returns {Promise<Object>} FastAPI PredictionExplanationResponse object
 */
const explainCrime = async ({ state, district, year }, options = {}) => {
  const baseUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
  const url = `${baseUrl.replace(/\/+$/, '')}/explain-prediction`;
  const timeoutMs = resolveTimeoutMs(options.timeout);
  const authHeaders = getInternalAuthHeaders();

  if (!state || typeof state !== 'string' || !state.trim()) {
    throw new MLServiceError('State parameter is required and must be a non-empty string.', 400, 'INVALID_INPUT');
  }
  if (!district || typeof district !== 'string' || !district.trim()) {
    throw new MLServiceError('District parameter is required and must be a non-empty string.', 400, 'INVALID_INPUT');
  }
  const parsedYear = Number(year);
  if (isNaN(parsedYear) || !Number.isInteger(parsedYear)) {
    throw new MLServiceError('Year parameter is required and must be a valid integer.', 400, 'INVALID_INPUT');
  }

  const payload = {
    state: state.trim(),
    district: district.trim(),
    year: parsedYear
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...authHeaders
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timer);

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      throw new MLServiceError(
        'Invalid JSON response received from ML service.',
        response.status || 500,
        'INVALID_RESPONSE'
      );
    }

    if (!response.ok) {
      let errorCode = 'ML_SERVICE_ERROR';
      let errorMessage = `ML service returned status ${response.status}`;
      let errorDetails = data;

      if (data && data.detail) {
        if (typeof data.detail === 'object' && !Array.isArray(data.detail)) {
          errorCode = data.detail.error || errorCode;
          errorMessage = data.detail.message || errorMessage;
        } else if (typeof data.detail === 'string') {
          errorMessage = data.detail;
        } else if (Array.isArray(data.detail)) {
          errorCode = 'VALIDATION_ERROR';
          errorMessage = 'ML service request validation failed.';
        }
      }

      if (response.status === 401 || response.status === 403) {
        throw new MLServiceError(
          'Internal ML service authentication failed.',
          502,
          'ML_AUTH_ERROR',
          errorDetails
        );
      }

      throw new MLServiceError(errorMessage, response.status, errorCode, errorDetails);
    }

    return data;
  } catch (error) {
    clearTimeout(timer);

    if (error instanceof MLServiceError) {
      throw error;
    }

    if (error.name === 'AbortError') {
      throw new MLServiceError(
        `ML service request timed out after ${timeoutMs}ms.`,
        504,
        'TIMEOUT'
      );
    }

    throw new MLServiceError(
      `Failed to connect to ML service: ${error.message}`,
      503,
      'NETWORK_ERROR'
    );
  }
};

/**
 * Sends a read-only What-if scenario simulation request to the FastAPI ML microservice.
 *
 * @param {Object} params
 * @param {string} params.state
 * @param {string} params.district
 * @param {number|string} params.year
 * @param {Object} [params.scenario_counts]
 * @param {Object} [options]
 * @returns {Promise<Object>} FastAPI SimulationResponse object
 */
const simulateCrime = async ({ state, district, year, scenario_counts }, options = {}) => {
  const baseUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
  const url = `${baseUrl.replace(/\/+$/, '')}/simulate-crime`;
  const timeoutMs = resolveTimeoutMs(options.timeout);
  const authHeaders = getInternalAuthHeaders();

  if (!state || typeof state !== 'string' || !state.trim()) {
    throw new MLServiceError('State parameter is required and must be a non-empty string.', 400, 'INVALID_INPUT');
  }
  if (!district || typeof district !== 'string' || !district.trim()) {
    throw new MLServiceError('District parameter is required and must be a non-empty string.', 400, 'INVALID_INPUT');
  }
  const parsedYear = Number(year);
  if (isNaN(parsedYear) || !Number.isInteger(parsedYear)) {
    throw new MLServiceError('Year parameter is required and must be a valid integer.', 400, 'INVALID_INPUT');
  }

  const payload = {
    state: state.trim(),
    district: district.trim(),
    year: parsedYear,
    ...(scenario_counts !== undefined ? { scenario_counts } : {})
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...authHeaders
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timer);

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      throw new MLServiceError(
        'Invalid JSON response received from ML service.',
        response.status || 500,
        'INVALID_RESPONSE'
      );
    }

    if (!response.ok) {
      let errorCode = 'ML_SERVICE_ERROR';
      let errorMessage = `ML service returned status ${response.status}`;
      let errorDetails = data;

      if (data && data.detail) {
        if (typeof data.detail === 'object' && !Array.isArray(data.detail)) {
          errorCode = data.detail.error || errorCode;
          errorMessage = data.detail.message || errorMessage;
        } else if (typeof data.detail === 'string') {
          errorMessage = data.detail;
        } else if (Array.isArray(data.detail)) {
          errorCode = 'VALIDATION_ERROR';
          errorMessage = 'ML service request validation failed.';
        }
      }

      if (response.status === 401 || response.status === 403) {
        throw new MLServiceError(
          'Internal ML service authentication failed.',
          502,
          'ML_AUTH_ERROR',
          errorDetails
        );
      }

      throw new MLServiceError(errorMessage, response.status, errorCode, errorDetails);
    }

    return data;
  } catch (error) {
    clearTimeout(timer);

    if (error instanceof MLServiceError) {
      throw error;
    }

    if (error.name === 'AbortError') {
      throw new MLServiceError(
        `ML service request timed out after ${timeoutMs}ms.`,
        504,
        'TIMEOUT'
      );
    }

    throw new MLServiceError(
      `Failed to connect to ML service: ${error.message}`,
      503,
      'NETWORK_ERROR'
    );
  }
};

module.exports = {
  predictCrime,
  explainCrime,
  simulateCrime,
  fetchAnalytics,
  getAnalyticsMetadata,
  getAnalyticsTrends,
  getAnalyticsCategoryDistribution,
  getAnalyticsComparison,
  getAnalyticsOlap,
  getAnalyticsAnomalies,
  getAnalyticsCorrelation,
  getAnalyticsHeatmap,
  getAnalyticsModelEvaluation,
  resolveTimeoutMs,
  DEFAULT_TIMEOUT_MS,
  MLServiceError
};

