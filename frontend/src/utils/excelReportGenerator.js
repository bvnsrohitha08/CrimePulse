/**
 * Lazy-loaded Excel (.xlsx) Report Generator for CrimePulse.
 *
 * Uses dynamic import of `exceljs` so the initial application bundle is not
 * inflated by workbook generation code.
 *
 * Generates real XLSX workbooks (never renamed CSV) with formatted headers,
 * frozen header rows, autoFilters, readable column widths, numeric & percentage
 * cell formats, and strict spreadsheet formula-injection protection.
 */

import {
  sanitizeSpreadsheetCell,
  buildReportFilename,
  triggerBrowserDownload,
} from './reportSanitizer.js';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' }, // slate-900
};

const HEADER_FONT = {
  bold: true,
  color: { argb: 'FFFFFFFF' },
  size: 10,
};

const SUBHEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' }, // slate-100
};

async function loadExcelJS() {
  const mod = await import('exceljs');
  return mod.default || mod;
}

function sanitizeRow(row) {
  return row.map((cell) => sanitizeSpreadsheetCell(cell));
}

function styleTableSheet(sheet, headers, rows, { columnFormats = {}, enableFilter = true } = {}) {
  const safeHeaders = sanitizeRow(headers);
  const headerRow = sheet.addRow(safeHeaders);
  headerRow.height = 22;
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });

  rows.forEach((rawRow, idx) => {
    const safeRow = sanitizeRow(rawRow);
    const r = sheet.addRow(safeRow);
    r.eachCell((cell, colNumber) => {
      const fmt = columnFormats[colNumber];
      if (fmt && typeof cell.value === 'number') {
        cell.numFmt = fmt;
      }
      if (typeof cell.value === 'number') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      }
      if (idx % 2 === 1) {
        cell.fill = SUBHEADER_FILL;
      }
    });
  });

  // Freeze header row
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  // Enable autoFilter when there are columns and data rows
  if (enableFilter && safeHeaders.length > 0 && rows.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: rows.length + 1, column: safeHeaders.length },
    };
  }

  // Auto-size columns within readable bounds
  safeHeaders.forEach((header, i) => {
    const colIdx = i + 1;
    let maxLen = String(header || '').length + 4;
    rows.forEach((row) => {
      const val = row[i];
      if (val !== null && val !== undefined) {
        const len = String(val).length + 3;
        if (len > maxLen) maxLen = len;
      }
    });
    sheet.getColumn(colIdx).width = Math.max(12, Math.min(54, maxLen));
  });
}

function addMethodologySheet(workbook, limitations, sourceAttribution) {
  const sheet = workbook.addWorksheet('Methodology');
  const rows = [
    ['Source Attribution', sourceAttribution || ''],
    ...(limitations || []).map((lim, idx) => [`Limitation / Note ${idx + 1}`, lim]),
  ];
  styleTableSheet(sheet, ['Item', 'Description'], rows, { enableFilter: false });
  sheet.getColumn(1).width = 24;
  sheet.getColumn(2).width = 96;
}

/**
 * Generates an Excel (.xlsx) ArrayBuffer for a Prediction Report.
 */
export async function generatePredictionExcelBuffer(payload) {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CrimePulse';
  workbook.created = new Date(payload.generated_at || Date.now());

  const {
    location,
    prediction,
    historical_counts,
    model_specs,
    global_feature_importance,
    local_sensitivity,
    what_if_simulation,
  } = payload;

  // 1. Report Summary
  const summarySheet = workbook.addWorksheet('Report Summary');
  const summaryRows = [
    ['Report Title', payload.title],
    ['Generated At (ISO)', payload.generated_at],
    ['Historical State / UT', location.state],
    ['Historical District', location.district],
    ['Input Observation Year (N)', location.input_year],
    ['Predicted Target Year (N+1)', location.target_year],
    ['Predicted Dominant Crime Category', prediction.predicted_crime],
    [
      'Model Leaf Confidence (Uncalibrated)',
      prediction.confidence_percentage !== null ? prediction.confidence_percentage / 100 : 'N/A',
    ],
    ['Model Algorithm', model_specs.model_type],
    ['Ensemble Trees / Max Depth', `${model_specs.n_estimators} trees / depth ${model_specs.max_depth}`],
    ['Temporal Train / Test Split', `Train ${model_specs.train_years.join('–')} | Test ${model_specs.test_years.join('–')}`],
    [
      'Held-Out Test Accuracy',
      model_specs.test_accuracy !== null ? model_specs.test_accuracy / 100 : 'Not loaded',
    ],
    ['Includes What-if Simulation?', what_if_simulation ? 'Yes (User Included — Hypothetical)' : 'No'],
  ];
  styleTableSheet(summarySheet, ['Field', 'Value'], summaryRows, {
    columnFormats: { 2: '0.00%' },
    enableFilter: false,
  });
  // Fix non-percentage integer year rows in col 2
  summarySheet.getCell('B5').numFmt = '0';
  summarySheet.getCell('B6').numFmt = '0';
  summarySheet.getColumn(1).width = 34;
  summarySheet.getColumn(2).width = 52;

  // 2. Prediction Probabilities
  const probSheet = workbook.addWorksheet('Prediction Probabilities');
  styleTableSheet(
    probSheet,
    ['Crime Category', 'Model Probability', 'Classification Role'],
    prediction.probabilities.map((p) => [
      p.crime_category,
      p.probability_percentage / 100,
      p.crime_category === prediction.predicted_crime ? 'Predicted Dominant Class' : 'Alternative Class',
    ]),
    { columnFormats: { 2: '0.00%' } }
  );

  // 3. Historical Data (Actual counts if available)
  if (Array.isArray(historical_counts) && historical_counts.length > 0) {
    const histSheet = workbook.addWorksheet('Historical Data');
    styleTableSheet(
      histSheet,
      ['Crime Feature (Actual Historical NCRB Record)', 'Observation Year', 'Recorded Count'],
      historical_counts.map((item) => [
        item.label || item.category,
        location.input_year,
        item.count,
      ]),
      { columnFormats: { 2: '0', 3: '#,##0' } }
    );
  }

  // 4. Global Feature Importance (when available)
  if (global_feature_importance && global_feature_importance.features.length > 0) {
    const fiSheet = workbook.addWorksheet('Feature Importance');
    styleTableSheet(
      fiSheet,
      ['Feature', 'Method', 'Split-Frequency Share', 'Split Count'],
      global_feature_importance.features.map((f) => [
        f.label,
        global_feature_importance.method_label,
        f.importance_percentage / 100,
        f.split_count,
      ]),
      { columnFormats: { 3: '0.00%', 4: '#,##0' } }
    );
  }

  // 5. Local Input Sensitivity (when available)
  if (local_sensitivity && local_sensitivity.sensitivities.length > 0) {
    const sensSheet = workbook.addWorksheet('Input Sensitivity');
    styleTableSheet(
      sensSheet,
      [
        'Feature',
        'Baseline Count',
        'Decreased Prob.',
        'Delta on Decrease (pp)',
        'Increased Prob.',
        'Delta on Increase (pp)',
        'Max Abs Shift (pp)',
        'Flips Prediction?',
        'Summary',
      ],
      local_sensitivity.sensitivities.map((s) => [
        s.label,
        s.baseline_count,
        s.decreased_probability_percentage / 100,
        s.delta_on_decrease,
        s.increased_probability_percentage / 100,
        s.delta_on_increase,
        s.max_abs_delta,
        s.flips_prediction ? `Yes (${s.flipped_to_category})` : 'No',
        s.summary,
      ]),
      {
        columnFormats: {
          2: '#,##0',
          3: '0.00%',
          4: '+0.00;-0.00;0.00',
          5: '0.00%',
          6: '+0.00;-0.00;0.00',
          7: '0.00',
        },
      }
    );
  }

  // 6. What-if Comparison (ONLY when explicitly included by user)
  if (what_if_simulation) {
    const wfSheet = workbook.addWorksheet('What-if Comparison');
    const wfRows = [
      ...what_if_simulation.probability_comparisons.map((r) => [
        'Class Probability (Hypothetical vs Original)',
        r.crime_category,
        r.original_probability_percentage / 100,
        r.simulated_probability_percentage / 100,
        r.delta_percentage_points,
        what_if_simulation.category_changed
          ? `Dominant changed: ${what_if_simulation.original_prediction} -> ${what_if_simulation.simulated_prediction}`
          : 'Dominant unchanged',
      ]),
      ...what_if_simulation.counts_comparison.map((c) => [
        'Crime Count Input (Actual vs Hypothetical)',
        c.category,
        c.original_count,
        c.simulated_count,
        c.delta,
        c.delta === 0 ? 'Unchanged' : 'User modified (Hypothetical)',
      ]),
    ];

    styleTableSheet(
      wfSheet,
      ['Section', 'Crime Category / Feature', 'Original', 'Simulated (Hypothetical)', 'Difference', 'Notes'],
      wfRows,
      { enableFilter: true }
    );

    // Apply percentage formatting to probability rows and integer formatting to count rows
    const probRowCount = what_if_simulation.probability_comparisons.length;
    for (let rIdx = 2; rIdx <= probRowCount + 1; rIdx += 1) {
      wfSheet.getCell(rIdx, 3).numFmt = '0.00%';
      wfSheet.getCell(rIdx, 4).numFmt = '0.00%';
      wfSheet.getCell(rIdx, 5).numFmt = '+0.00;-0.00;0.00';
    }
    for (let rIdx = probRowCount + 2; rIdx <= wfRows.length + 1; rIdx += 1) {
      wfSheet.getCell(rIdx, 3).numFmt = '#,##0';
      wfSheet.getCell(rIdx, 4).numFmt = '#,##0';
      wfSheet.getCell(rIdx, 5).numFmt = '+#,##0;-#,##0;0';
    }
  }

  // 7. Methodology
  addMethodologySheet(workbook, payload.limitations, payload.source_attribution);

  return workbook.xlsx.writeBuffer();
}

/**
 * Generates an Excel (.xlsx) ArrayBuffer for any Analytics Tab Report.
 */
export async function generateAnalyticsExcelBuffer(payload) {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CrimePulse';
  workbook.created = new Date(payload.generated_at || Date.now());

  const { tab_id, filters, data } = payload;

  // 1. Report Summary
  const summarySheet = workbook.addWorksheet('Report Summary');
  const summaryRows = [
    ['Report Title', payload.title],
    ['Analytics Section', tab_id.toUpperCase()],
    ['Generated At (ISO)', payload.generated_at],
    ...Object.entries(filters)
      .filter(([, v]) => v !== undefined && v !== null && String(v) !== '')
      .map(([k, v]) => [
        k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        typeof v === 'object' ? JSON.stringify(v) : v,
      ]),
  ];
  styleTableSheet(summarySheet, ['Parameter', 'Value'], summaryRows, { enableFilter: false });
  summarySheet.getColumn(1).width = 30;
  summarySheet.getColumn(2).width = 58;

  // 2. Tab-specific worksheets
  if (tab_id === 'trends') {
    const sheet = workbook.addWorksheet('Historical Data');
    styleTableSheet(
      sheet,
      ['Year', 'Crime Category', 'Recorded Count'],
      data.series.map((pt) => [pt.year, data.category, pt.count]),
      { columnFormats: { 1: '0', 3: '#,##0' } }
    );
  } else if (tab_id === 'distribution') {
    const sheet = workbook.addWorksheet('Historical Data');
    styleTableSheet(
      sheet,
      ['Crime Category', 'Year', 'Recorded Count', 'Share of Category Total'],
      data.categories.map((c) => [c.category, data.year, c.count, c.percentage / 100]),
      { columnFormats: { 2: '0', 3: '#,##0', 4: '0.00%' } }
    );
  } else if (tab_id === 'comparison') {
    const sheet = workbook.addWorksheet('Historical Data');
    const locCols = data.locations || [];
    const formats = { 1: '0' };
    locCols.forEach((_, idx) => {
      formats[idx + 2] = '#,##0';
    });
    styleTableSheet(
      sheet,
      ['Year', ...locCols],
      data.yearly_comparison.map((row) => [
        Number(row.year),
        ...locCols.map((loc) => (row[loc] !== undefined && row[loc] !== null ? Number(row[loc]) : 'N/A')),
      ]),
      { columnFormats: formats }
    );
  } else if (tab_id === 'olap') {
    const sheet = workbook.addWorksheet('OLAP Data');
    if (data.rows.length > 0) {
      const cols = Object.keys(data.rows[0]);
      const formats = {};
      cols.forEach((col, idx) => {
        if (typeof data.rows[0][col] === 'number' && col.toLowerCase() !== 'year') {
          formats[idx + 1] = '#,##0';
        }
      });
      styleTableSheet(
        sheet,
        cols,
        data.rows.map((r) => cols.map((col) => (r[col] === null || r[col] === undefined ? 'N/A' : r[col]))),
        { columnFormats: formats }
      );
    }
  } else if (tab_id === 'anomalies') {
    const anomSheet = workbook.addWorksheet('Detected Anomalies');
    styleTableSheet(
      anomSheet,
      ['Year', 'Previous Year', 'Previous Count', 'Current Count', 'Absolute Change', 'Pct Change (%)', 'Direction', 'Explanation'],
      data.anomalies.map((a) => [
        a.year,
        a.previous_year ?? 'N/A',
        a.previous_count ?? 'N/A',
        a.count,
        a.absolute_change ?? 'N/A',
        a.percentage_change !== null && a.percentage_change !== undefined ? a.percentage_change / 100 : 'N/A',
        a.direction || '',
        a.reason || '',
      ]),
      {
        columnFormats: {
          1: '0',
          2: '0',
          3: '#,##0',
          4: '#,##0',
          5: '+#,##0;-#,##0;0',
          6: '+0.00%;-0.00%;0.00%',
        },
      }
    );

    const seriesSheet = workbook.addWorksheet('Historical Data');
    styleTableSheet(
      seriesSheet,
      ['Year', 'Recorded Count', 'Previous Count', 'Absolute Change', 'Pct Change (%)', 'Is Anomaly?'],
      data.series.map((s) => [
        s.year,
        s.count,
        s.previous_count ?? 'N/A',
        s.absolute_change ?? 'N/A',
        s.percentage_change !== null && s.percentage_change !== undefined ? s.percentage_change / 100 : 'N/A',
        s.is_anomaly ? `Yes (${s.direction})` : 'No',
      ]),
      {
        columnFormats: {
          1: '0',
          2: '#,##0',
          3: '#,##0',
          4: '+#,##0;-#,##0;0',
          5: '+0.00%;-0.00%;0.00%',
        },
      }
    );
  } else if (tab_id === 'correlation') {
    // Keep correlation coefficients strictly numeric; represent undefined as 'N/A' (never 0)
    const corrSheet = workbook.addWorksheet('Correlation Matrix');
    const corrFormats = {};
    data.categories.forEach((_, idx) => {
      corrFormats[idx + 2] = '0.000';
    });
    styleTableSheet(
      corrSheet,
      ['Crime Category', ...data.categories],
      data.categories.map((cat, rIdx) => [
        cat,
        ...(data.matrix[rIdx] || []).map((val) =>
          val === null || val === undefined || !Number.isFinite(Number(val)) ? 'N/A' : Number(val)
        ),
      ]),
      { columnFormats: corrFormats, enableFilter: false }
    );

    const obsSheet = workbook.addWorksheet('Observation Counts');
    const obsFormats = {};
    data.categories.forEach((_, idx) => {
      obsFormats[idx + 2] = '#,##0';
    });
    styleTableSheet(
      obsSheet,
      ['Crime Category', ...data.categories],
      data.categories.map((cat, rIdx) => [
        cat,
        ...(data.observation_counts[rIdx] || []).map((n) => Number(n)),
      ]),
      { columnFormats: obsFormats, enableFilter: false }
    );
  } else if (tab_id === 'evaluation') {
    if (data.feature_importances && Array.isArray(data.feature_importances.features)) {
      const fiSheet = workbook.addWorksheet('Feature Importance');
      styleTableSheet(
        fiSheet,
        ['Feature', 'Split-Frequency Share', 'Split Count'],
        data.feature_importances.features.map((f) => [
          f.label || f.feature,
          Number(f.importance_percentage ?? Number(f.importance || 0) * 100) / 100,
          Number(f.split_count ?? 0),
        ]),
        { columnFormats: { 2: '0.00%', 3: '#,##0' } }
      );
    }

    if (data.classes.length > 0 && data.confusion_matrix.length > 0) {
      const cmSheet = workbook.addWorksheet('Confusion Matrix');
      const cmFormats = {};
      data.classes.forEach((_, idx) => {
        cmFormats[idx + 2] = '#,##0';
      });
      styleTableSheet(
        cmSheet,
        ['Actual \\ Predicted', ...data.classes],
        data.classes.map((cls, rIdx) => [
          cls,
          ...(data.confusion_matrix[rIdx] || []).map((n) => Number(n)),
        ]),
        { columnFormats: cmFormats, enableFilter: false }
      );
    }
  }

  // 3. Methodology
  addMethodologySheet(workbook, payload.limitations, payload.source_attribution);

  return workbook.xlsx.writeBuffer();
}

export async function downloadPredictionExcel(payload) {
  const buffer = await generatePredictionExcelBuffer(payload);
  const { location } = payload;
  const filename = buildReportFilename(
    'Prediction',
    [location.state, location.district, location.input_year],
    'xlsx'
  );
  triggerBrowserDownload(buffer, filename, XLSX_MIME);
  return filename;
}

export async function downloadAnalyticsExcel(payload) {
  const buffer = await generateAnalyticsExcelBuffer(payload);
  const { tab_id, filters } = payload;
  const scopePart = filters.district || filters.state || 'All_India';
  const yearPart = filters.year ? String(filters.year) : `${filters.start_year || 2001}-${filters.end_year || 2012}`;
  const filename = buildReportFilename(`Analytics_${tab_id}`, [scopePart, yearPart], 'xlsx');
  triggerBrowserDownload(buffer, filename, XLSX_MIME);
  return filename;
}
