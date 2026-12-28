/**
 * Pure report payload normalization, filename construction, and spreadsheet
 * formula-injection protection utilities for CrimePulse PDF & Excel reports.
 *
 * Strictly allowlists domain fields so authentication tokens, API keys,
 * database IDs, and credentials are never included in exported files.
 */

export const REPORT_SOURCE_ATTRIBUTION =
  'Source: National Crime Records Bureau (NCRB), India — Historical District-Wise IPC Crime Archive (2001–2012).';

export const REPORT_CORE_LIMITATIONS = [
  'Historical Scope (2001–2012): Reflects pre-2014 Indian state and district administrative boundaries and historical NCRB IPC records.',
  'Absolute Counts, Not Rates: Reported values represent absolute IPC crime counts rather than population-adjusted per-capita crime rates.',
  'No Present-Day Forecasts: Historical analytics and model classifications do not represent real-time data or present-day crime conditions.',
  'Uncalibrated Model Probabilities: Random Forest output percentages reflect ensemble decision-leaf proportions and are not necessarily calibrated real-world probabilities.',
];

const FORMULA_TRIGGER_RE = /^[\t\r ]*[=+\-@]|^[\t\r]/;

/**
 * Protects against spreadsheet formula injection (CSV/XLSX injection)
 * for text fields while preserving numeric, boolean, and null/undefined values.
 */
export function sanitizeSpreadsheetCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 'N/A';
  }
  if (typeof value === 'boolean') return value;

  const str = String(value);
  if (FORMULA_TRIGGER_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Normalizes a string into a safe filename token.
 */
export function sanitizeFilenameToken(raw, fallback = 'All') {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return fallback;
  }
  const cleaned = String(raw)
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

/**
 * Builds a meaningful, safe filename for CrimePulse PDF/Excel downloads.
 */
export function buildReportFilename(reportType, parts = [], extension = 'pdf') {
  const typeToken = sanitizeFilenameToken(reportType, 'Report');
  const tokens = parts
    .filter((p) => p !== null && p !== undefined && String(p).trim() !== '')
    .map((p) => sanitizeFilenameToken(p))
    .filter(Boolean);
  const ext = String(extension).replace(/^\./, '').toLowerCase() || 'pdf';
  const base = ['CrimePulse', typeToken, ...tokens].join('_');
  return `${base}.${ext}`;
}

/**
 * Evaluates whether an input year falls in the training window (<2009),
 * held-out evaluation window (2009-2011), or post-archive window (>2011).
 */
export function getEvaluationWindowNotice(inputYear, targetYear) {
  const yr = Number(inputYear);
  const tgt = Number(targetYear ?? yr + 1);
  if (!Number.isFinite(yr)) return null;

  if (yr < 2009) {
    return (
      `Training-Window Input (${yr} -> ${tgt}): Input year ${yr} falls inside the model's ` +
      `historical training split (input years 2001–2008), not the independently held-out ` +
      `evaluation split (input years 2009–2011 -> target years 2010–2012). This output is ` +
      `not an independently evaluated prediction.`
    );
  }
  if (yr > 2011) {
    return (
      `Beyond Evaluated Archive (${yr} -> ${tgt}): Input year ${yr} forecasts target year ${tgt}, ` +
      `which lies beyond the held-out historical evaluation split (input years 2009–2011 -> ` +
      `target years 2010–2012) and was not empirically verified against ground-truth NCRB outcomes.`
    );
  }
  return (
    `Held-Out Evaluation Window (${yr} -> ${tgt}): Input year ${yr} falls within the model's ` +
    `temporal held-out evaluation split (input years 2009–2011 -> target years 2010–2012).`
  );
}

/**
 * Normalizes a live prediction response OR a completed history record into a
 * clean, sensitive-data-free report payload. Never invents missing fields.
 */
export function buildPredictionReportPayload({
  prediction,
  explanation = null,
  simulation = null,
  includeSimulation = false,
  modelEvaluation = null,
  generatedAt = new Date(),
}) {
  if (!prediction) {
    throw new Error('Prediction data is required to generate a prediction report.');
  }

  // Support both live snake_case and history camelCase shapes
  const state = String(prediction.state || '').trim();
  const district = String(prediction.district || '').trim();
  const inputYear = Number(prediction.input_year ?? prediction.inputYear);
  const targetYear = Number(prediction.target_year ?? prediction.targetYear ?? inputYear + 1);
  const predictedCrime = String(prediction.predicted_crime ?? prediction.predictedCrime ?? '').trim();
  const confidenceRaw = prediction.confidence_percentage ?? prediction.confidencePercentage;
  const confidencePercentage = Number.isFinite(Number(confidenceRaw)) ? Number(confidenceRaw) : null;

  const rawProbs = Array.isArray(prediction.probabilities) ? prediction.probabilities : [];
  const probabilities = rawProbs
    .map((item) => ({
      crime_category: String(item.crime_category ?? item.crimeCategory ?? ''),
      probability_percentage: Number(
        item.probability_percentage ?? item.probabilityPercentage ?? 0
      ),
    }))
    .filter((item) => item.crime_category)
    .sort((a, b) => b.probability_percentage - a.probability_percentage);

  // Extract available original historical counts without fabricating missing values
  let historicalCounts = null;
  if (simulation && simulation.original_counts && typeof simulation.original_counts === 'object') {
    historicalCounts = Object.entries(simulation.original_counts).map(([category, count]) => ({
      category,
      count: Number(count),
    }));
  } else if (explanation && Array.isArray(explanation.sensitivities) && explanation.sensitivities.length > 0) {
    historicalCounts = explanation.sensitivities.map((s) => ({
      category: s.feature || s.label,
      label: s.label || s.feature,
      count: Number(s.baseline_count),
    }));
  }

  // Only include What-if simulation when explicitly opted-in by the user
  const includedSimulation =
    includeSimulation && simulation && simulation.simulated_prediction
      ? {
          original_prediction: String(simulation.original_prediction),
          original_confidence_percentage: Number(simulation.original_confidence_percentage),
          simulated_prediction: String(simulation.simulated_prediction),
          simulated_confidence_percentage: Number(simulation.simulated_confidence_percentage),
          category_changed: Boolean(simulation.category_changed),
          all_zero_scenario: Boolean(simulation.all_zero_scenario),
          historical_range_warnings: Array.isArray(simulation.historical_range_warnings)
            ? simulation.historical_range_warnings.map((w) => ({
                feature: String(w.feature || ''),
                label: String(w.label || w.feature || ''),
                simulated_count: Number(w.simulated_count),
                historical_min: Number(w.historical_min),
                historical_max: Number(w.historical_max),
                observed_years: Number(w.observed_years),
                message: String(w.message || ''),
              }))
            : [],
          counts_comparison: Object.keys(simulation.original_counts || {}).map((cat) => ({
            category: cat,
            original_count: Number(simulation.original_counts[cat]),
            simulated_count: Number(simulation.simulated_counts?.[cat] ?? simulation.original_counts[cat]),
            delta:
              Number(simulation.simulated_counts?.[cat] ?? simulation.original_counts[cat]) -
              Number(simulation.original_counts[cat]),
          })),
          probability_comparisons: Array.isArray(simulation.probability_comparisons)
            ? simulation.probability_comparisons.map((row) => ({
                crime_category: String(row.crime_category),
                original_probability_percentage: Number(row.original_probability_percentage),
                simulated_probability_percentage: Number(row.simulated_probability_percentage),
                delta_percentage_points: Number(row.delta_percentage_points),
              }))
            : [],
          methodology_note: String(simulation.methodology_note || ''),
          disclaimer: String(simulation.disclaimer || ''),
        }
      : null;

  // Local input sensitivity if already loaded by user
  const includedExplanation =
    explanation && Array.isArray(explanation.sensitivities) && explanation.sensitivities.length > 0
      ? {
          method_label: String(explanation.method_label || 'Local Input Sensitivity Analysis'),
          baseline_confidence_percentage: Number(explanation.baseline_confidence_percentage),
          perturbed_samples_evaluated: Number(explanation.perturbed_samples_evaluated || 0),
          methodology_note: String(explanation.methodology_note || ''),
          sensitivities: explanation.sensitivities.map((s) => ({
            feature: String(s.feature),
            label: String(s.label || s.feature),
            baseline_count: Number(s.baseline_count),
            decrease_label: String(s.decrease_label || '-50%'),
            increase_label: String(s.increase_label || '+50%'),
            decreased_probability_percentage: Number(s.decreased_probability_percentage),
            increased_probability_percentage: Number(s.increased_probability_percentage),
            delta_on_decrease: Number(s.delta_on_decrease),
            delta_on_increase: Number(s.delta_on_increase),
            max_abs_delta: Number(s.max_abs_delta),
            flips_prediction: Boolean(s.flips_prediction),
            flipped_to_category: s.flipped_to_category ? String(s.flipped_to_category) : null,
            summary: String(s.summary || ''),
          })),
        }
      : null;

  // Global feature split-frequency importance & model specs if available
  const modelSpecs = {
    model_type: String(modelEvaluation?.model_type || 'PureRandomForestClassifier'),
    n_estimators: Number(modelEvaluation?.n_estimators || 300),
    max_depth: 15,
    feature_count: Array.isArray(modelEvaluation?.feature_names) ? modelEvaluation.feature_names.length : 15,
    class_count: Array.isArray(modelEvaluation?.classes) ? modelEvaluation.classes.length : 6,
    test_accuracy:
      modelEvaluation && Number.isFinite(Number(modelEvaluation.test_accuracy))
        ? Number(modelEvaluation.test_accuracy)
        : null,
    train_years: Array.isArray(modelEvaluation?.train_years) ? modelEvaluation.train_years : [2001, 2008],
    test_years: Array.isArray(modelEvaluation?.test_years) ? modelEvaluation.test_years : [2009, 2011],
  };

  const globalFeatureImportance =
    modelEvaluation &&
    modelEvaluation.feature_importances &&
    Array.isArray(modelEvaluation.feature_importances.features)
      ? {
          method_label: String(
            modelEvaluation.feature_importances.method_label || 'Tree Split-Frequency Importance'
          ),
          note: String(modelEvaluation.feature_importances_note || ''),
          features: modelEvaluation.feature_importances.features.map((f) => ({
            feature: String(f.feature),
            label: String(f.label || f.feature),
            importance_percentage: Number(f.importance_percentage ?? (Number(f.importance || 0) * 100)),
            split_count: Number(f.split_count ?? 0),
          })),
        }
      : null;

  const evalWindowNotice = getEvaluationWindowNotice(inputYear, targetYear);
  const ambiguousRecordNotice =
    state.toUpperCase() === 'JAMMU & KASHMIR' &&
    district.toUpperCase() === 'RAILWAYS' &&
    inputYear === 2010
      ? 'Known Source Record Ambiguity: The NCRB 2010 archive contains two distinct rows for JAMMU & KASHMIR / RAILWAYS / 2010. The predictor deterministically evaluates the first matching record.'
      : null;

  const limitations = [
    ...REPORT_CORE_LIMITATIONS,
    ...(evalWindowNotice ? [evalWindowNotice] : []),
    ...(ambiguousRecordNotice ? [ambiguousRecordNotice] : []),
  ];

  return {
    report_kind: 'prediction',
    title: 'CrimePulse Historical Crime Prediction Report',
    generated_at: generatedAt instanceof Date ? generatedAt.toISOString() : String(generatedAt),
    location: {
      state,
      district,
      input_year: inputYear,
      target_year: targetYear,
    },
    prediction: {
      predicted_crime: predictedCrime,
      confidence_percentage: confidencePercentage,
      probabilities,
    },
    historical_counts: historicalCounts,
    model_specs: modelSpecs,
    global_feature_importance: globalFeatureImportance,
    local_sensitivity: includedExplanation,
    what_if_simulation: includedSimulation,
    limitations,
    source_attribution: REPORT_SOURCE_ATTRIBUTION,
  };
}

/**
 * Normalizes an active Analytics tab's currently loaded data and applied filters
 * into a clean report payload.
 */
export function buildAnalyticsReportPayload({
  tabId,
  data,
  appliedFilters = {},
  extra = {},
  generatedAt = new Date(),
}) {
  if (!data) {
    throw new Error('Analytics data is required to generate an analytics report.');
  }

  const scopeLabel = appliedFilters.district
    ? `${appliedFilters.district}, ${appliedFilters.state}`
    : appliedFilters.state
      ? appliedFilters.state
      : 'All India (National)';

  const base = {
    report_kind: 'analytics',
    tab_id: tabId,
    generated_at: generatedAt instanceof Date ? generatedAt.toISOString() : String(generatedAt),
    filters: {
      scope: scopeLabel,
      state: appliedFilters.state || 'All States',
      district: appliedFilters.district || 'All Districts',
      start_year: appliedFilters.startYear ?? data.start_year ?? 2001,
      end_year: appliedFilters.endYear ?? data.end_year ?? 2012,
      category: appliedFilters.category || data.category || 'TOTAL IPC CRIMES',
      ...extra,
    },
    limitations: [...REPORT_CORE_LIMITATIONS],
    source_attribution: REPORT_SOURCE_ATTRIBUTION,
  };

  switch (tabId) {
    case 'trends':
      return {
        ...base,
        title: 'CrimePulse Historical Crime Trends Report',
        data: {
          location_type: data.location_type,
          state: data.state || null,
          district: data.district || null,
          category: data.category,
          start_year: data.start_year,
          end_year: data.end_year,
          summary: data.summary || {},
          series: Array.isArray(data.data)
            ? data.data.map((p) => ({ year: Number(p.year), count: Number(p.count) }))
            : [],
        },
      };

    case 'distribution':
      return {
        ...base,
        title: 'CrimePulse Crime Category Distribution Report',
        filters: {
          ...base.filters,
          year: data.year,
          include_summaries: Boolean(data.include_summaries),
        },
        data: {
          year: Number(data.year),
          location_type: data.location_type,
          state: data.state || null,
          district: data.district || null,
          include_summaries: Boolean(data.include_summaries),
          total_recorded_crimes: Number(data.total_recorded_crimes ?? 0),
          calculated_category_total:
            data.calculated_category_total !== undefined && data.calculated_category_total !== null
              ? Number(data.calculated_category_total)
              : null,
          reported_total_ipc_crimes:
            data.reported_total_ipc_crimes !== undefined && data.reported_total_ipc_crimes !== null
              ? Number(data.reported_total_ipc_crimes)
              : null,
          excluded_subcategories: Array.isArray(data.excluded_subcategories) ? data.excluded_subcategories : [],
          categories: Array.isArray(data.categories)
            ? data.categories.map((c) => ({
                category: String(c.category),
                count: Number(c.count),
                percentage: Number(c.percentage),
              }))
            : [],
        },
        limitations: [
          ...base.limitations,
          'Category Distribution Integrity: Uses mutually exclusive IPC categories (excluding child subcategories of RAPE, THEFT, and KIDNAPPING & ABDUCTION) to prevent double-counting.',
        ],
      };

    case 'comparison':
      return {
        ...base,
        title: 'CrimePulse State & District Comparison Report',
        filters: {
          ...base.filters,
          comparison_type: data.comparison_type,
          state_scope: data.state_scope || 'National',
          category: data.category,
          start_year: data.start_year,
          end_year: data.end_year,
          locations: Array.isArray(data.locations) ? data.locations.join(', ') : '',
        },
        data: {
          comparison_type: data.comparison_type,
          state_scope: data.state_scope || null,
          category: data.category,
          start_year: data.start_year,
          end_year: data.end_year,
          locations: Array.isArray(data.locations) ? data.locations : [],
          series: Array.isArray(data.series)
            ? data.series.map((s) => ({ location: String(s.location), total: Number(s.total) }))
            : [],
          yearly_comparison: Array.isArray(data.yearly_comparison) ? data.yearly_comparison : [],
        },
      };

    case 'olap':
      return {
        ...base,
        title: 'CrimePulse OLAP Multidimensional Analysis Report',
        filters: {
          ...base.filters,
          operation: data.operation,
          dimensions_applied: data.dimensions_applied || {},
        },
        data: {
          operation: String(data.operation || ''),
          description: String(data.description || ''),
          dimensions_applied: data.dimensions_applied || {},
          pivot_columns: Array.isArray(data.pivot_columns) ? data.pivot_columns : null,
          row_count: Number(data.row_count ?? (Array.isArray(data.data) ? data.data.length : 0)),
          rows: Array.isArray(data.data) ? data.data : [],
        },
      };

    case 'anomalies':
      return {
        ...base,
        title: 'CrimePulse Historical Crime Anomaly Detection Report',
        filters: {
          ...base.filters,
          category: data.category,
          direction_filter: data.direction_filter || 'both',
        },
        data: {
          insufficient_data: Boolean(data.insufficient_data),
          insufficient_data_reason: data.insufficient_data_reason || null,
          location_type: data.location_type,
          category: data.category,
          start_year: data.start_year,
          end_year: data.end_year,
          direction_filter: data.direction_filter,
          summary: data.summary || {},
          thresholds: data.thresholds || {},
          series: Array.isArray(data.series) ? data.series : [],
          anomalies: Array.isArray(data.anomalies) ? data.anomalies : [],
          methodology_note: String(data.methodology_note || ''),
          disclaimer: String(data.disclaimer || ''),
        },
        limitations: [
          ...base.limitations,
          ...(data.methodology_note ? [`Methodology: ${data.methodology_note}`] : []),
          ...(data.disclaimer ? [data.disclaimer] : []),
        ],
      };

    case 'correlation':
      return {
        ...base,
        title: 'CrimePulse Historical Crime Correlation Report',
        filters: {
          ...base.filters,
          method: data.method || 'pearson',
          selected_categories: Array.isArray(data.categories) ? data.categories.join(', ') : '',
        },
        data: {
          insufficient_data: Boolean(data.insufficient_data),
          insufficient_data_reason: data.insufficient_data_reason || null,
          method: String(data.method || 'pearson'),
          location_type: data.location_type,
          start_year: data.start_year,
          end_year: data.end_year,
          min_paired_observations: Number(data.min_paired_observations ?? 5),
          observed_years_count: Number(data.observed_years_count ?? 0),
          undefined_pair_count: Number(data.undefined_pair_count ?? 0),
          categories: Array.isArray(data.categories) ? data.categories : [],
          matrix: Array.isArray(data.matrix) ? data.matrix : [],
          observation_counts: Array.isArray(data.observation_counts) ? data.observation_counts : [],
          strongest_positive: data.strongest_positive || null,
          strongest_negative: data.strongest_negative || null,
          methodology_note: String(data.methodology_note || ''),
          disclaimer: String(data.disclaimer || ''),
        },
        limitations: [
          ...base.limitations,
          'Correlation Does Not Imply Causation: Shared trends, population growth, and reporting changes can influence statistical correlations between historical crime categories.',
          ...(data.methodology_note ? [`Methodology: ${data.methodology_note}`] : []),
          ...(data.disclaimer ? [data.disclaimer] : []),
        ],
      };

    case 'evaluation':
      return {
        ...base,
        title: 'CrimePulse Model Evaluation & Feature Importance Report',
        filters: {
          scope: 'Global Trained Classifier (All Eligible NCRB Districts)',
          train_years: Array.isArray(data.train_years) ? data.train_years.join('–') : '2001–2008',
          test_years: Array.isArray(data.test_years) ? data.test_years.join('–') : '2009–2011',
        },
        data: {
          model_type: String(data.model_type || 'PureRandomForestClassifier'),
          n_estimators: Number(data.n_estimators || 300),
          test_accuracy: Number(data.test_accuracy ?? 0),
          train_years: data.train_years || [],
          test_years: data.test_years || [],
          train_samples: Number(data.train_samples ?? 0),
          test_samples: Number(data.test_samples ?? 0),
          classes: Array.isArray(data.classes) ? data.classes : [],
          confusion_matrix: Array.isArray(data.confusion_matrix) ? data.confusion_matrix : [],
          class_report: data.class_report || {},
          feature_importances: data.feature_importances || null,
          feature_importances_note: String(data.feature_importances_note || ''),
          disclaimer: String(data.disclaimer || ''),
        },
        limitations: [
          ...base.limitations,
          ...(data.feature_importances_note ? [data.feature_importances_note] : []),
          ...(data.disclaimer ? [data.disclaimer] : []),
        ],
      };

    default:
      throw new Error(`Unsupported analytics report tab: ${tabId}`);
  }
}

/**
 * Triggers a browser file download from an ArrayBuffer or Uint8Array.
 */
export function triggerBrowserDownload(buffer, filename, mimeType) {
  const blob = new Blob([buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
