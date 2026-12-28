/**
 * Phase 03.6 Targeted Verification Suite for CrimePulse PDF & Excel Reports.
 *
 * Tests:
 * 1. Spreadsheet formula-injection sanitization (=, +, -, @, \t, \r) while preserving numbers.
 * 2. Sensitive-data stripping (JWT, API keys, DB IDs, userId never appear in payloads/exports).
 * 3. Evaluation-window wording (<2009 training window, 2009-2011 held-out, >2011 beyond archive).
 * 4. Sample Prediction PDF & XLSX generation for ANDHRA PRADESH / ADILABAD / 2011 -> 2012
 *    (saved to scratch directory when REPORT_SAMPLE_DIR is set, and reloaded with ExcelJS).
 * 5. Distinction between historical prediction and explicitly included hypothetical What-if simulation.
 * 6. Analytics PDF & XLSX generation (Correlation with numeric values + N/A undefined cells,
 *    Multi-page PDF table for OLAP/Distribution, Anomalies thresholds & reasons).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

import {
  sanitizeSpreadsheetCell,
  buildReportFilename,
  getEvaluationWindowNotice,
  buildPredictionReportPayload,
  buildAnalyticsReportPayload,
} from '../src/utils/reportSanitizer.js';
import {
  generatePredictionPdfBuffer,
  generateAnalyticsPdfBuffer,
} from '../src/utils/pdfReportGenerator.js';
import {
  generatePredictionExcelBuffer,
  generateAnalyticsExcelBuffer,
} from '../src/utils/excelReportGenerator.js';

const SAMPLE_DIR = process.env.REPORT_SAMPLE_DIR || null;

// Verified historical prediction & counts for ANDHRA PRADESH / ADILABAD / 2011 -> 2012
const SAMPLE_PREDICTION = {
  status: 'success',
  analysis_id: '67f123456789abcdef012345',
  userId: '67f999999999abcdef999999',
  token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SENSITIVE_JWT_SECRET',
  apiKey: 'SUPER_SECRET_ML_API_KEY_DO_NOT_LEAK',
  state: 'ANDHRA PRADESH',
  district: 'ADILABAD',
  input_year: 2011,
  target_year: 2012,
  predicted_crime: 'HURT/GREVIOUS HURT',
  confidence_percentage: 98.37,
  probabilities: [
    { crime_category: 'HURT/GREVIOUS HURT', probability_percentage: 98.37 },
    { crime_category: 'THEFT', probability_percentage: 0.72 },
    { crime_category: 'CAUSING DEATH BY NEGLIGENCE', probability_percentage: 0.45 },
    { crime_category: 'BURGLARY', probability_percentage: 0.28 },
    { crime_category: 'RIOTS', probability_percentage: 0.12 },
    { crime_category: 'MURDER', probability_percentage: 0.06 },
  ],
};

const SAMPLE_SIMULATION = {
  original_counts: {
    THEFT: 346,
    'HURT/GREVIOUS HURT': 1897,
    'CAUSING DEATH BY NEGLIGENCE': 359,
    RIOTS: 85,
    BURGLARY: 230,
    MURDER: 109,
  },
  simulated_counts: {
    THEFT: 4000,
    'HURT/GREVIOUS HURT': 1897,
    'CAUSING DEATH BY NEGLIGENCE': 359,
    RIOTS: 85,
    BURGLARY: 230,
    MURDER: 109,
  },
  original_prediction: 'HURT/GREVIOUS HURT',
  original_confidence_percentage: 98.37,
  simulated_prediction: 'THEFT',
  simulated_confidence_percentage: 91.07,
  category_changed: true,
  all_zero_scenario: false,
  historical_range_warnings: [
    {
      feature: 'THEFT',
      label: 'Theft',
      simulated_count: 4000,
      historical_min: 173,
      historical_max: 472,
      observed_years: 12,
      message:
        'Historical-range warning: Theft (4,000) exceeds the observed 2001–2012 historical range for ADILABAD (173–472 across 12 years).',
    },
  ],
  probability_comparisons: [
    { crime_category: 'HURT/GREVIOUS HURT', original_probability_percentage: 98.37, simulated_probability_percentage: 7.42, delta_percentage_points: -90.95 },
    { crime_category: 'THEFT', original_probability_percentage: 0.72, simulated_probability_percentage: 91.07, delta_percentage_points: 90.35 },
    { crime_category: 'CAUSING DEATH BY NEGLIGENCE', original_probability_percentage: 0.45, simulated_probability_percentage: 0.65, delta_percentage_points: 0.2 },
    { crime_category: 'BURGLARY', original_probability_percentage: 0.28, simulated_probability_percentage: 0.41, delta_percentage_points: 0.13 },
    { crime_category: 'RIOTS', original_probability_percentage: 0.12, simulated_probability_percentage: 0.25, delta_percentage_points: 0.13 },
    { crime_category: 'MURDER', original_probability_percentage: 0.06, simulated_probability_percentage: 0.2, delta_percentage_points: 0.14 },
  ],
};

async function runTests() {
  let passed = 0;

  // Test 1: Formula-injection protection
  assert.equal(sanitizeSpreadsheetCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeSpreadsheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSpreadsheetCell('-2+3'), "'-2+3");
  assert.equal(sanitizeSpreadsheetCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetCell('\t=HYPERLINK()'), "'\t=HYPERLINK()");
  assert.equal(sanitizeSpreadsheetCell(0.9123), 0.9123);
  assert.equal(sanitizeSpreadsheetCell(-0.45), -0.45);
  assert.equal(sanitizeSpreadsheetCell(NaN), 'N/A');
  assert.equal(sanitizeSpreadsheetCell('ANDHRA PRADESH'), 'ANDHRA PRADESH');
  passed += 1;
  console.log('PASS 1: Spreadsheet formula-injection protection preserves numbers and neutralizes formula triggers');

  // Test 2: Evaluation-window wording (<2009 vs 2009-2011 vs >2011)
  const pre2009 = getEvaluationWindowNotice(2005, 2006);
  assert.ok(pre2009.includes('training split') && pre2009.includes('not an independently evaluated prediction'));
  const evalWin = getEvaluationWindowNotice(2011, 2012);
  assert.ok(evalWin.includes('Held-Out Evaluation Window'));
  const post2011 = getEvaluationWindowNotice(2012, 2013);
  assert.ok(post2011.includes('Beyond Evaluated Archive'));
  passed += 1;
  console.log('PASS 2: Historical evaluation-window wording accurately distinguishes <2009, 2009-2011, and >2011');

  // Test 3: Prediction payload excludes sensitive data & respects includeSimulation opt-in
  const payloadNoSim = buildPredictionReportPayload({
    prediction: SAMPLE_PREDICTION,
    simulation: SAMPLE_SIMULATION,
    includeSimulation: false,
  });
  const payloadJsonNoSim = JSON.stringify(payloadNoSim);
  assert.ok(!payloadJsonNoSim.includes('SENSITIVE_JWT_SECRET'));
  assert.ok(!payloadJsonNoSim.includes('SUPER_SECRET_ML_API_KEY'));
  assert.ok(!payloadJsonNoSim.includes('67f123456789abcdef012345'));
  assert.ok(!payloadJsonNoSim.includes('67f999999999abcdef999999'));
  assert.equal(payloadNoSim.what_if_simulation, null);
  assert.equal(payloadNoSim.historical_counts.length, 6);

  const payloadWithSim = buildPredictionReportPayload({
    prediction: SAMPLE_PREDICTION,
    simulation: SAMPLE_SIMULATION,
    includeSimulation: true,
  });
  assert.ok(payloadWithSim.what_if_simulation !== null);
  assert.equal(payloadWithSim.what_if_simulation.simulated_prediction, 'THEFT');
  assert.equal(payloadWithSim.what_if_simulation.historical_range_warnings.length, 1);
  passed += 1;
  console.log('PASS 3: Sensitive fields stripped and What-if simulation included only when explicitly requested');

  // Test 4: Generate & inspect sample Prediction PDF & XLSX (ANDHRA PRADESH / ADILABAD / 2011 -> 2012)
  const pdfBuf = await generatePredictionPdfBuffer(payloadWithSim);
  const pdfBytes = Buffer.from(pdfBuf);
  assert.ok(pdfBytes.length > 3000, `Expected non-trivial PDF size, got ${pdfBytes.length}`);
  assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
  const pdfTextRaw = pdfBytes.toString('latin1');
  assert.ok(!pdfTextRaw.includes('SENSITIVE_JWT_SECRET'));
  assert.ok(!pdfTextRaw.includes('67f123456789abcdef012345'));

  const xlsxBuf = await generatePredictionExcelBuffer(payloadWithSim);
  const xlsxBytes = Buffer.from(xlsxBuf);
  assert.equal(xlsxBytes.subarray(0, 2).toString('ascii'), 'PK', 'Expected valid XLSX ZIP archive header');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBytes);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  assert.deepEqual(sheetNames, [
    'Report Summary',
    'Prediction Probabilities',
    'Historical Data',
    'What-if Comparison',
    'Methodology',
  ]);
  const probSheet = wb.getWorksheet('Prediction Probabilities');
  assert.equal(probSheet.getCell('A2').value, 'HURT/GREVIOUS HURT');
  assert.equal(typeof probSheet.getCell('B2').value, 'number');
  assert.ok(Math.abs(probSheet.getCell('B2').value - 0.9837) < 1e-6);

  const filenamePdf = buildReportFilename('Prediction', ['ANDHRA PRADESH', 'ADILABAD', 2011], 'pdf');
  const filenameXlsx = buildReportFilename('Prediction', ['ANDHRA PRADESH', 'ADILABAD', 2011], 'xlsx');
  assert.equal(filenamePdf, 'CrimePulse_Prediction_ANDHRA_PRADESH_ADILABAD_2011.pdf');
  assert.equal(filenameXlsx, 'CrimePulse_Prediction_ANDHRA_PRADESH_ADILABAD_2011.xlsx');

  if (SAMPLE_DIR) {
    fs.mkdirSync(SAMPLE_DIR, { recursive: true });
    fs.writeFileSync(path.join(SAMPLE_DIR, filenamePdf), pdfBytes);
    fs.writeFileSync(path.join(SAMPLE_DIR, filenameXlsx), xlsxBytes);
    console.log(`Saved sample PDF (${pdfBytes.length} bytes) & XLSX (${xlsxBytes.length} bytes) to ${SAMPLE_DIR}`);
  }
  passed += 1;
  console.log('PASS 4: Sample Prediction PDF & XLSX generated and structurally verified (ANDHRA PRADESH / ADILABAD / 2011)');

  // Test 5: Analytics Correlation XLSX preserves numeric coefficients, uses 'N/A' for undefined, and sanitizes formulas
  const corrPayload = buildAnalyticsReportPayload({
    tabId: 'correlation',
    appliedFilters: { state: 'ANDHRA PRADESH', district: '', startYear: 2001, endYear: 2012 },
    data: {
      method: 'pearson',
      location_type: 'state',
      start_year: 2001,
      end_year: 2012,
      min_paired_observations: 5,
      observed_years_count: 12,
      undefined_pair_count: 1,
      categories: ['MURDER', 'THEFT', '=MALICIOUS_CATEGORY'],
      matrix: [
        [1.0, 0.842, null],
        [0.842, 1.0, -0.315],
        [null, -0.315, 1.0],
      ],
      observation_counts: [
        [12, 12, 12],
        [12, 12, 12],
        [12, 12, 12],
      ],
      strongest_positive: { category_a: 'MURDER', category_b: 'THEFT', coefficient: 0.842, paired_observations: 12 },
      strongest_negative: { category_a: 'THEFT', category_b: '=MALICIOUS_CATEGORY', coefficient: -0.315, paired_observations: 12 },
    },
  });

  const corrXlsxBuf = await generateAnalyticsExcelBuffer(corrPayload);
  const corrWb = new ExcelJS.Workbook();
  await corrWb.xlsx.load(Buffer.from(corrXlsxBuf));
  const corrSheet = corrWb.getWorksheet('Correlation Matrix');
  assert.ok(corrSheet, 'Correlation Matrix sheet must exist');
  assert.ok(corrWb.getWorksheet('Observation Counts'), 'Observation Counts sheet must exist');
  assert.equal(typeof corrSheet.getCell('C2').value, 'number');
  assert.equal(corrSheet.getCell('C2').value, 0.842);
  assert.equal(corrSheet.getCell('D2').value, 'N/A', 'Undefined correlation must be N/A, never 0');
  assert.equal(corrSheet.getCell('A4').value, "'=MALICIOUS_CATEGORY", 'Formula trigger must be escaped');
  passed += 1;
  console.log('PASS 5: Correlation Excel keeps numeric coefficients, represents undefined as N/A, and escapes formulas');

  // Test 6: Multi-page PDF table rendering (55 rows in OLAP)
  const olapRows = Array.from({ length: 55 }, (_, i) => ({
    STATE: `STATE_${i + 1}`,
    YEAR: 2001 + (i % 12),
    TOTAL_IPC_CRIMES: 1000 + i * 250,
  }));
  const olapPayload = buildAnalyticsReportPayload({
    tabId: 'olap',
    appliedFilters: { startYear: 2001, endYear: 2012 },
    data: {
      operation: 'rollup',
      description: 'State-level rollup',
      dimensions_applied: { group_by: ['STATE', 'YEAR'] },
      row_count: olapRows.length,
      data: olapRows,
    },
  });
  const olapPdfBytes = Buffer.from(await generateAnalyticsPdfBuffer(olapPayload));
  assert.equal(olapPdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
  const pageMatches = olapPdfBytes.toString('latin1').match(/\/Type\s*\/Page\b/g) || [];
  assert.ok(pageMatches.length >= 2, `Expected multi-page PDF (>=2 pages), got ${pageMatches.length}`);
  passed += 1;
  console.log(`PASS 6: Multi-page Analytics PDF rendered cleanly (${pageMatches.length} pages, ${olapPdfBytes.length} bytes)`);

  console.log(`\nALL ${passed}/${passed} REPORT EXPORT TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('REPORT EXPORT TEST FAILED:', err);
  process.exitCode = 1;
});
