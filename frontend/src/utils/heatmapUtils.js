/**
 * Pure historical state-name mapping, color scale, and aggregation helpers
 * for the CrimePulse 2001–2012 India Geographical Crime Heatmap.
 *
 * Boundary Reference: DataMeet India community (datameet/maps States/Admin2.shp, commit 0fa9fd85, CC BY 4.0).
 * Explicit 1:1 mapping prevents silent misassignment or redistribution across modern boundaries.
 */

export const GEO_TO_NCRB_STATE_MAP = Object.freeze({
  'Andaman and Nicobar': 'A & N ISLANDS',
  'Andhra Pradesh': 'ANDHRA PRADESH',
  'Arunachal Pradesh': 'ARUNACHAL PRADESH',
  Assam: 'ASSAM',
  Bihar: 'BIHAR',
  Chandigarh: 'CHANDIGARH',
  Chhattisgarh: 'CHHATTISGARH',
  'Dadra and Nagar Haveli': 'D & N HAVELI',
  'Daman and Diu': 'DAMAN & DIU',
  Delhi: 'DELHI UT',
  Goa: 'GOA',
  Gujarat: 'GUJARAT',
  Haryana: 'HARYANA',
  'Himachal Pradesh': 'HIMACHAL PRADESH',
  'Jammu and Kashmir': 'JAMMU & KASHMIR',
  Jharkhand: 'JHARKHAND',
  Karnataka: 'KARNATAKA',
  Kerala: 'KERALA',
  Lakshadweep: 'LAKSHADWEEP',
  'Madhya Pradesh': 'MADHYA PRADESH',
  Maharashtra: 'MAHARASHTRA',
  Manipur: 'MANIPUR',
  Meghalaya: 'MEGHALAYA',
  Mizoram: 'MIZORAM',
  Nagaland: 'NAGALAND',
  Odisha: 'ODISHA',
  Orissa: 'ODISHA',
  Puducherry: 'PUDUCHERRY',
  Punjab: 'PUNJAB',
  Rajasthan: 'RAJASTHAN',
  Sikkim: 'SIKKIM',
  'Tamil Nadu': 'TAMIL NADU',
  Tripura: 'TRIPURA',
  'Uttar Pradesh': 'UTTAR PRADESH',
  Uttarakhand: 'UTTARAKHAND',
  Uttaranchal: 'UTTARAKHAND',
  'West Bengal': 'WEST BENGAL',
});

// Sequential CrimePulse sky/brand-blue palette (light -> dark) + neutral unavailable fill
export const HEATMAP_UNAVAILABLE_FILL = '#e2e8f0'; // slate-200
export const HEATMAP_COLOR_PALETTE = [
  '#e0f2fe', // sky-100
  '#bae6fd', // sky-200
  '#7dd3fc', // sky-300
  '#38bdf8', // sky-400
  '#0284c7', // brand-600
  '#0369a1', // sky-700
  '#0c4a6e', // sky-900
];

/**
 * Resolves a geographical feature name to its exact historical NCRB STATE/UT identifier.
 * Returns null if unmatched (never silently guesses or reassigns).
 */
export function resolveNcrbStateName(geoName) {
  if (!geoName || typeof geoName !== 'string') return null;
  const trimmed = geoName.trim();
  if (Object.prototype.hasOwnProperty.call(GEO_TO_NCRB_STATE_MAP, trimmed)) {
    return GEO_TO_NCRB_STATE_MAP[trimmed];
  }
  return null;
}

/**
 * Maps sequential metric values onto CrimePulse's blue choropleth scale.
 * Returns neutral HEATMAP_UNAVAILABLE_FILL when data is null/undefined/NaN
 * (missing data is never represented as zero).
 */
export function getSequentialChoroplethColor(value, minValue, maxValue) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return HEATMAP_UNAVAILABLE_FILL;
  }
  const num = Number(value);
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
    return HEATMAP_COLOR_PALETTE[0];
  }
  if (maxValue <= minValue) {
    return HEATMAP_COLOR_PALETTE[Math.floor(HEATMAP_COLOR_PALETTE.length / 2)];
  }
  const ratio = Math.max(0, Math.min(1, (num - minValue) / (maxValue - minValue)));
  const idx = Math.min(
    HEATMAP_COLOR_PALETTE.length - 1,
    Math.floor(ratio * HEATMAP_COLOR_PALETTE.length)
  );
  return HEATMAP_COLOR_PALETTE[idx];
}

/**
 * Builds numerical legend stops synchronized with the choropleth color palette.
 */
export function buildColorLegendStops(minValue, maxValue) {
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
    return [];
  }
  const steps = HEATMAP_COLOR_PALETTE.length;
  const span = Math.max(0, maxValue - minValue);
  return HEATMAP_COLOR_PALETTE.map((color, idx) => {
    const startVal = minValue + (span * idx) / steps;
    const endVal = minValue + (span * (idx + 1)) / steps;
    return { color, startVal, endVal };
  });
}

/**
 * Joins geographical regions with API heatmap state data and explicitly reports
 * any unmatched geographical regions or unmatched dataset states.
 */
export function mapRegionsWithHeatmapData(regions = [], statesData = [], metric = 'total') {
  const byState = new Map();
  (Array.isArray(statesData) ? statesData : []).forEach((item) => {
    if (item && item.state) {
      byState.set(String(item.state).trim().toUpperCase(), item);
    }
  });

  const matchedNcrbKeys = new Set();
  const unmatchedGeoRegions = [];
  const validValues = [];

  const mappedRegions = (Array.isArray(regions) ? regions : []).map((region) => {
    const ncrbState = resolveNcrbStateName(region.geoName);
    if (!ncrbState) {
      unmatchedGeoRegions.push(region.geoName);
      return {
        ...region,
        ncrbState: null,
        stateRecord: null,
        metricValue: null,
        isUnmatchedBoundary: true,
      };
    }

    const record = byState.get(ncrbState) || null;
    if (record) {
      matchedNcrbKeys.add(ncrbState);
    }

    const metricValue = record
      ? metric === 'average'
        ? Number(record.average_annual_count)
        : Number(record.total_count)
      : null;

    if (metricValue !== null && Number.isFinite(metricValue)) {
      validValues.push(metricValue);
    }

    return {
      ...region,
      ncrbState,
      stateRecord: record,
      metricValue,
      isUnmatchedBoundary: false,
    };
  });

  const unmatchedDataStates = [];
  byState.forEach((_, key) => {
    if (!matchedNcrbKeys.has(key)) {
      unmatchedDataStates.push(key);
    }
  });

  const minValue = validValues.length > 0 ? Math.min(...validValues) : null;
  const maxValue = validValues.length > 0 ? Math.max(...validValues) : null;

  return {
    mappedRegions,
    unmatchedGeoRegions,
    unmatchedDataStates,
    minValue,
    maxValue,
  };
}
