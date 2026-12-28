/**
 * Pure state-management helpers for CrimePulse Analytics caching,
 * filter-change invalidation, and retry-loop prevention.
 */

/**
 * Generates a deterministic cache key for Historical Trends queries.
 * @param {Object} filters
 * @returns {string}
 */
export function buildTrendsFilterKey(filters = {}) {
  return [
    filters.startYear ?? '',
    filters.endYear ?? '',
    filters.state ?? '',
    filters.district ?? '',
    filters.category ?? '',
  ].join('|');
}

/**
 * Generates a deterministic cache key for Category Distribution queries.
 * @param {number|string} year
 * @param {Object} filters
 * @param {boolean} includeSummaries
 * @returns {string}
 */
export function buildDistributionFilterKey(year, filters = {}, includeSummaries = false) {
  return [
    year ?? '',
    filters.state ?? '',
    filters.district ?? '',
    includeSummaries ? '1' : '0',
  ].join('|');
}

/**
 * Generates a deterministic cache key for Historical Anomaly Detection queries.
 * @param {Object} filters
 * @param {string} direction
 * @returns {string}
 */
export function buildAnomaliesFilterKey(filters = {}, direction = 'both') {
  return [
    filters.startYear ?? '',
    filters.endYear ?? '',
    filters.state ?? '',
    filters.district ?? '',
    filters.category ?? '',
    direction ?? 'both',
  ].join('|');
}

/**
 * Generates a deterministic cache key for Historical Crime Correlation Analysis queries.
 * @param {Object} filters
 * @param {string} method
 * @param {Array<string>} categories
 * @returns {string}
 */
export function buildCorrelationFilterKey(filters = {}, method = 'pearson', categories = []) {
  const catsKey = Array.isArray(categories) ? [...categories].sort().join(',') : '';
  return [
    filters.startYear ?? '',
    filters.endYear ?? '',
    filters.state ?? '',
    filters.district ?? '',
    method ?? 'pearson',
    catsKey,
  ].join('|');
}

/**
 * Generates a deterministic cache key for State-Level Geographical Crime Heatmap queries.
 * Note: State selection is highlighted client-side from the national state map payload,
 * so the API cache key depends only on startYear, endYear, and category.
 * @param {Object} filters
 * @returns {string}
 */
export function buildHeatmapFilterKey(filters = {}) {
  return [
    filters.startYear ?? '',
    filters.endYear ?? '',
    filters.category ?? '',
  ].join('|');
}

/**
 * Determines whether an analytics tab should automatically initiate a fetch.
 * Explicitly prevents infinite retry loops when `hasError` is true.
 *
 * @param {Object} params
 * @param {boolean} params.hasMetadata
 * @param {string|null} params.cachedKey
 * @param {string} params.targetKey
 * @param {boolean} params.isLoading
 * @param {boolean} params.hasError
 * @returns {boolean}
 */
export function shouldAutoFetchTab({
  hasMetadata,
  cachedKey,
  targetKey,
  isLoading,
  hasError,
}) {
  if (!hasMetadata) return false;
  if (isLoading) return false;
  if (hasError) return false;
  return cachedKey !== targetKey;
}

/**
 * Filters out aggregate district labels (e.g. 'DELHI UT TOTAL') defensively
 * so they are never offered as ordinary geographic districts.
 *
 * @param {Array<string>} districts
 * @param {Array<string>} excludedAggregateDistricts
 * @returns {Array<string>}
 */
export function filterSelectableDistricts(districts = [], excludedAggregateDistricts = []) {
  if (!Array.isArray(districts)) return [];
  const excludedSet = new Set(
    (Array.isArray(excludedAggregateDistricts) ? excludedAggregateDistricts : []).map((d) =>
      String(d).trim().toUpperCase()
    )
  );
  return districts.filter((d) => !excludedSet.has(String(d).trim().toUpperCase()));
}
