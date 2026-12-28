/**
 * Pure helper utilities for CrimePulse's smart dependent prediction selectors
 * (State -> District -> Available Historical Years).
 */

/**
 * Performs case-insensitive search over dataset option strings while
 * preserving exact NCRB dataset identifiers.
 *
 * @param {Array<string>} options
 * @param {string} query
 * @returns {Array<string>}
 */
export function filterOptions(options = [], query = '') {
  if (!Array.isArray(options)) return [];
  const normalizedQuery = String(query || '').trim().toLowerCase();
  if (!normalizedQuery) return options;
  return options.filter((opt) => String(opt).toLowerCase().includes(normalizedQuery));
}

/**
 * Resets dependent district and year whenever the selected state changes.
 *
 * @param {{ state: string, district: string, year: string }} prevForm
 * @param {string} nextState
 * @returns {{ state: string, district: string, year: string }}
 */
export function applyStateSelection(prevForm, nextState) {
  const normalized = typeof nextState === 'string' ? nextState : '';
  if (prevForm.state === normalized) return prevForm;
  return {
    state: normalized,
    district: '',
    year: '',
  };
}

/**
 * Resets dependent year whenever the selected district changes.
 *
 * @param {{ state: string, district: string, year: string }} prevForm
 * @param {string} nextDistrict
 * @returns {{ state: string, district: string, year: string }}
 */
export function applyDistrictSelection(prevForm, nextDistrict) {
  const normalized = typeof nextDistrict === 'string' ? nextDistrict : '';
  if (prevForm.district === normalized) return prevForm;
  return {
    ...prevForm,
    district: normalized,
    year: '',
  };
}

/**
 * Computes the next-year forecast target year (Input Year + 1).
 *
 * @param {number|string} inputYear
 * @returns {number|null}
 */
export function getTargetYear(inputYear) {
  if (inputYear === '' || inputYear === null || inputYear === undefined) return null;
  const parsed = Number(inputYear);
  return Number.isInteger(parsed) && parsed > 0 ? parsed + 1 : null;
}

/**
 * Validates that the current State, District, and Year selections all belong
 * to the verified dataset/model-eligible option lists.
 *
 * @param {Object} params
 * @param {string} params.state
 * @param {string} params.district
 * @param {string|number} params.year
 * @param {Array<string>} params.validStates
 * @param {Array<string>} params.validDistricts
 * @param {Array<number>} params.validYears
 * @returns {boolean}
 */
export function isPredictionSelectionValid({
  state,
  district,
  year,
  validStates = [],
  validDistricts = [],
  validYears = [],
}) {
  if (!state || !district || year === '' || year === null || year === undefined) {
    return false;
  }
  const parsedYear = Number(year);
  if (!Number.isInteger(parsedYear)) return false;

  return (
    validStates.includes(state) &&
    validDistricts.includes(district) &&
    validYears.includes(parsedYear)
  );
}
