/**
 * Lazy-loaded PDF Report Generator for CrimePulse.
 *
 * Uses dynamic imports for `jspdf` and `jspdf-autotable` so the initial
 * application bundle is never inflated by PDF rendering code.
 *
 * Generates structured, selectable text, multi-page auto-repeating tables,
 * crisp vector bar charts, CrimePulse branding, page numbers, and source/limitation notices.
 */

import { buildReportFilename, triggerBrowserDownload } from './reportSanitizer.js';

const BRAND_NAVY = [15, 23, 42];     // slate-900
const BRAND_BLUE = [2, 132, 199];    // brand-600
const BRAND_LIGHT = [240, 249, 255]; // brand-50
const SLATE_TEXT = [51, 65, 85];     // slate-700
const SLATE_MUTED = [100, 116, 139]; // slate-500
const SLATE_BORDER = [226, 232, 240];// slate-200
const AMBER_BG = [255, 251, 235];    // amber-50
const AMBER_TEXT = [146, 64, 14];    // amber-800

function formatTimestamp(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return String(iso || '');
  }
}

function fmtNum(val, decimals = 0) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return 'N/A';
  return Number(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtPct(val, decimals = 2) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return 'N/A';
  return `${Number(val).toFixed(decimals)}%`;
}

async function loadPdfLibs() {
  const [{ jsPDF }, autoTableMod] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableMod.default || autoTableMod.autoTable;
  return { jsPDF, autoTable };
}

function ensureSpace(doc, y, neededHeight, margin = 14) {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + neededHeight > pageHeight - 18) {
    doc.addPage();
    return margin + 4;
  }
  return y;
}

function drawReportHeader(doc, title, subtitle, generatedAt) {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Top dark header banner
  doc.setFillColor(...BRAND_NAVY);
  doc.rect(0, 0, pageWidth, 28, 'F');
  // Accent stripe
  doc.setFillColor(...BRAND_BLUE);
  doc.rect(0, 28, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('CRIMEPULSE', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Generated: ${formatTimestamp(generatedAt)}`, pageWidth - 14, 11, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(String(title || 'CrimePulse Report'), 14, 19);

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(String(subtitle).slice(0, 115), 14, 24.5);
  }

  return 35;
}

function drawSectionHeading(doc, y, title) {
  const nextY = ensureSpace(doc, y, 12);
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...BRAND_NAVY);
  doc.text(String(title), 14, nextY);
  doc.setDrawColor(...BRAND_BLUE);
  doc.setLineWidth(0.4);
  doc.line(14, nextY + 1.8, pageWidth - 14, nextY + 1.8);
  return nextY + 6.5;
}

function drawKpiBoxes(doc, y, items) {
  if (!Array.isArray(items) || items.length === 0) return y;
  const startY = ensureSpace(doc, y, 22);
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableWidth = pageWidth - 28;
  const gap = 3;
  const boxWidth = (usableWidth - gap * (items.length - 1)) / items.length;
  const boxHeight = 18;

  items.forEach((item, idx) => {
    const x = 14 + idx * (boxWidth + gap);
    doc.setFillColor(...(item.highlight ? BRAND_LIGHT : [248, 250, 252]));
    doc.setDrawColor(...(item.highlight ? BRAND_BLUE : SLATE_BORDER));
    doc.setLineWidth(0.3);
    doc.roundedRect(x, startY, boxWidth, boxHeight, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(String(item.label || '').toUpperCase().slice(0, 34), x + 3, startY + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...(item.highlight ? BRAND_BLUE : BRAND_NAVY));
    const valLines = doc.splitTextToSize(String(item.value ?? 'N/A'), boxWidth - 6);
    doc.text(valLines[0] || 'N/A', x + 3, startY + 12);

    if (item.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(String(item.sub).slice(0, 38), x + 3, startY + 16);
    }
  });

  return startY + boxHeight + 6;
}

/**
 * Draws a crisp vector horizontal bar chart inside the PDF (no DOM screenshots).
 */
function drawHorizontalBarChart(doc, y, title, bars, { maxValue = null, unit = '%' } = {}) {
  if (!Array.isArray(bars) || bars.length === 0) return y;
  const rowHeight = 6.5;
  const chartHeight = 10 + bars.length * rowHeight + 4;
  let curY = ensureSpace(doc, y, chartHeight);

  const pageWidth = doc.internal.pageSize.getWidth();
  const labelWidth = 54;
  const valueWidth = 22;
  const barAreaX = 14 + labelWidth;
  const barMaxWidth = pageWidth - 28 - labelWidth - valueWidth - 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(String(title), 14, curY);
  curY += 5;

  const computedMax =
    maxValue !== null
      ? maxValue
      : Math.max(...bars.map((b) => Math.abs(Number(b.value) || 0)), 1);

  bars.forEach((bar) => {
    const val = Number(bar.value) || 0;
    const ratio = Math.max(0, Math.min(1, val / (computedMax || 1)));

    doc.setFont('helvetica', bar.highlight ? 'bold' : 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...(bar.highlight ? BRAND_NAVY : SLATE_TEXT));
    const labelStr = String(bar.label || '').slice(0, 32);
    doc.text(labelStr, 14, curY + 3.5);

    // Track background
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(barAreaX, curY + 0.5, barMaxWidth, 4, 1, 1, 'F');

    // Value bar
    const fillW = Math.max(ratio * barMaxWidth, val > 0 ? 1.2 : 0);
    doc.setFillColor(...(bar.color || (bar.highlight ? BRAND_BLUE : [148, 163, 184])));
    if (fillW > 0) {
      doc.roundedRect(barAreaX, curY + 0.5, fillW, 4, 1, 1, 'F');
    }

    // Value label
    doc.setFont('helvetica', bar.highlight ? 'bold' : 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_TEXT);
    const valText =
      unit === '%'
        ? `${val.toFixed(2)}%`
        : `${fmtNum(val, Number.isInteger(val) ? 0 : 2)}${unit ? ` ${unit}` : ''}`;
    doc.text(valText, pageWidth - 14, curY + 3.5, { align: 'right' });

    curY += rowHeight;
  });

  return curY + 4;
}

function drawLimitationsFooterBox(doc, y, limitations, sourceAttribution) {
  let curY = drawSectionHeading(doc, y, 'Methodology, Limitations & Source Attribution');
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxTextWidth = pageWidth - 34;

  const lines = [];
  (limitations || []).forEach((item) => {
    const wrapped = doc.splitTextToSize(`• ${String(item)}`, maxTextWidth);
    lines.push(...wrapped);
  });
  if (sourceAttribution) {
    lines.push(...doc.splitTextToSize(String(sourceAttribution), maxTextWidth));
  }

  const lineH = 4.2;
  const boxHeight = Math.max(14, lines.length * lineH + 7);
  curY = ensureSpace(doc, curY, Math.min(boxHeight, 60));

  doc.setFillColor(...AMBER_BG);
  doc.setDrawColor(253, 230, 138);
  doc.setLineWidth(0.3);

  // If the limitations block fits on current page, draw box around it; otherwise render paginated text
  const pageHeight = doc.internal.pageSize.getHeight();
  if (curY + boxHeight <= pageHeight - 16) {
    doc.roundedRect(14, curY, pageWidth - 28, boxHeight, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...AMBER_TEXT);
    let ty = curY + 5;
    lines.forEach((line) => {
      doc.text(line, 17, ty);
      ty += lineH;
    });
    return curY + boxHeight + 4;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...AMBER_TEXT);
  lines.forEach((line) => {
    curY = ensureSpace(doc, curY, lineH + 2);
    doc.text(line, 14, curY);
    curY += lineH;
  });
  return curY + 4;
}

function addPageNumbers(doc) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...SLATE_BORDER);
    doc.setLineWidth(0.25);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(
      'CrimePulse • Historical NCRB IPC Crime Analytics (2001–2012) • For Academic & Analytical Use',
      14,
      pageHeight - 7.5
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 7.5, { align: 'right' });
  }
}

function tableBaseOptions(startY) {
  return {
    startY,
    margin: { left: 14, right: 14, bottom: 18 },
    showHead: 'everyPage',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.2,
      textColor: SLATE_TEXT,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: BRAND_NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  };
}

/**
 * Generates a structured PDF ArrayBuffer for a Prediction Report.
 */
export async function generatePredictionPdfBuffer(payload) {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const { location, prediction, historical_counts, model_specs, global_feature_importance, local_sensitivity, what_if_simulation } = payload;

  let y = drawReportHeader(
    doc,
    payload.title,
    `${location.district}, ${location.state} • Input Year ${location.input_year} → Target Year ${location.target_year}`,
    payload.generated_at
  );

  // Executive Summary KPI Cards
  y = drawKpiBoxes(doc, y, [
    {
      label: 'Predicted Dominant Crime',
      value: prediction.predicted_crime || 'N/A',
      sub: `Target Year ${location.target_year} (from ${location.input_year})`,
      highlight: true,
    },
    {
      label: 'Model Leaf Confidence',
      value: fmtPct(prediction.confidence_percentage),
      sub: 'Uncalibrated RF leaf proportion',
    },
    {
      label: 'Historical Location',
      value: location.district,
      sub: location.state,
    },
  ]);

  // 1. Prediction Probabilities Chart + Table
  y = drawSectionHeading(doc, y, '1. Historical Model Prediction Probabilities (6 Target Classes)');
  y = drawHorizontalBarChart(
    doc,
    y,
    'Class Probability Distribution (%)',
    prediction.probabilities.map((p) => ({
      label: p.crime_category,
      value: p.probability_percentage,
      highlight: p.crime_category === prediction.predicted_crime,
    })),
    { maxValue: 100, unit: '%' }
  );

  autoTable(doc, {
    ...tableBaseOptions(y),
    head: [['Crime Category', 'Model Probability (%)', 'Classification Role']],
    body: prediction.probabilities.map((p) => [
      p.crime_category,
      fmtPct(p.probability_percentage),
      p.crime_category === prediction.predicted_crime ? 'Predicted Dominant Class' : 'Alternative Class',
    ]),
    columnStyles: {
      1: { halign: 'right' },
    },
  });
  y = doc.lastAutoTable.finalY + 7;

  // 2. Original Historical Crime Counts (if available)
  if (Array.isArray(historical_counts) && historical_counts.length > 0) {
    y = drawSectionHeading(
      doc,
      y,
      `2. Actual Historical Crime Counts (${location.district}, ${location.input_year})`
    );
    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [['Crime Feature (Actual Historical NCRB Record)', 'Recorded Count']],
      body: historical_counts.map((item) => [item.label || item.category, fmtNum(item.count)]),
      columnStyles: {
        1: { halign: 'right' },
      },
    });
    y = doc.lastAutoTable.finalY + 7;
  }

  // 3. Model Information & Global Split-Frequency Importance
  y = drawSectionHeading(doc, y, 'Model Specifications & Evaluation Summary');
  const specRows = [
    ['Classifier Algorithm', model_specs.model_type],
    ['Ensemble Configuration', `${model_specs.n_estimators} Trees, Max Depth ${model_specs.max_depth}`],
    ['Input Features / Target Classes', `${model_specs.feature_count} Features / ${model_specs.class_count} Major IPC Classes`],
    ['Temporal Split', `Train: ${model_specs.train_years.join('–')} | Held-Out Test: ${model_specs.test_years.join('–')}`],
    [
      'Held-Out Test Accuracy',
      model_specs.test_accuracy !== null ? fmtPct(model_specs.test_accuracy) : 'Not loaded in this view',
    ],
  ];
  autoTable(doc, {
    ...tableBaseOptions(y),
    head: [['Specification', 'Value']],
    body: specRows,
  });
  y = doc.lastAutoTable.finalY + 7;

  if (global_feature_importance && global_feature_importance.features.length > 0) {
    y = drawSectionHeading(doc, y, `Global Feature Importance (${global_feature_importance.method_label})`);
    const topFeatures = global_feature_importance.features.slice(0, 10);
    y = drawHorizontalBarChart(
      doc,
      y,
      'Top 10 Features by Split-Frequency Share (%)',
      topFeatures.map((f, idx) => ({
        label: f.label,
        value: f.importance_percentage,
        highlight: idx < 3,
      })),
      { unit: '%' }
    );
    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [['Feature', 'Split-Frequency Share (%)', 'Split Count']],
      body: global_feature_importance.features.map((f) => [
        f.label,
        fmtPct(f.importance_percentage),
        fmtNum(f.split_count),
      ]),
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
      },
    });
    y = doc.lastAutoTable.finalY + 7;
  }

  // 4. Local Input Sensitivity Analysis (if loaded)
  if (local_sensitivity && local_sensitivity.sensitivities.length > 0) {
    y = drawSectionHeading(doc, y, `Individual Prediction Sensitivity (${local_sensitivity.method_label})`);
    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [
        ['Feature', 'Baseline Count', 'Decrease Shift', 'Increase Shift', 'Max Shift', 'Flips Class?'],
      ],
      body: local_sensitivity.sensitivities.map((s) => [
        s.label,
        fmtNum(s.baseline_count),
        `${fmtPct(s.decreased_probability_percentage)} (${s.delta_on_decrease >= 0 ? '+' : ''}${s.delta_on_decrease.toFixed(2)} pp)`,
        `${fmtPct(s.increased_probability_percentage)} (${s.delta_on_increase >= 0 ? '+' : ''}${s.delta_on_increase.toFixed(2)} pp)`,
        `${s.max_abs_delta.toFixed(2)} pp`,
        s.flips_prediction ? `Yes (${s.flipped_to_category})` : 'No',
      ]),
      columnStyles: {
        1: { halign: 'right' },
        4: { halign: 'right' },
      },
    });
    y = doc.lastAutoTable.finalY + 7;
  }

  // 5. Hypothetical What-if Simulation (ONLY when explicitly included)
  if (what_if_simulation) {
    y = drawSectionHeading(doc, y, 'Hypothetical What-if Scenario Simulation (Not Historical Data)');
    y = drawKpiBoxes(doc, y, [
      {
        label: 'Original Historical Prediction',
        value: what_if_simulation.original_prediction,
        sub: fmtPct(what_if_simulation.original_confidence_percentage),
      },
      {
        label: 'Hypothetical Simulated Prediction',
        value: what_if_simulation.simulated_prediction,
        sub: fmtPct(what_if_simulation.simulated_confidence_percentage),
        highlight: true,
      },
      {
        label: 'Dominant Category Changed?',
        value: what_if_simulation.category_changed ? 'YES' : 'NO',
        sub: what_if_simulation.all_zero_scenario ? 'All-zero simulated input' : 'Hypothetical comparison',
      },
    ]);

    if (what_if_simulation.counts_comparison.length > 0) {
      autoTable(doc, {
        ...tableBaseOptions(y),
        head: [['Crime Feature', 'Actual Historical Count', 'Hypothetical Simulated Count', 'Change']],
        body: what_if_simulation.counts_comparison.map((r) => [
          r.category,
          fmtNum(r.original_count),
          fmtNum(r.simulated_count),
          `${r.delta >= 0 ? '+' : ''}${fmtNum(r.delta)}`,
        ]),
        columnStyles: {
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right' },
        },
      });
      y = doc.lastAutoTable.finalY + 5;
    }

    if (what_if_simulation.probability_comparisons.length > 0) {
      autoTable(doc, {
        ...tableBaseOptions(y),
        head: [['Crime Category', 'Original Prob. (%)', 'Simulated Prob. (%)', 'Delta (pp)']],
        body: what_if_simulation.probability_comparisons.map((r) => [
          r.crime_category,
          fmtPct(r.original_probability_percentage),
          fmtPct(r.simulated_probability_percentage),
          `${r.delta_percentage_points >= 0 ? '+' : ''}${r.delta_percentage_points.toFixed(2)} pp`,
        ]),
        columnStyles: {
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right' },
        },
      });
      y = doc.lastAutoTable.finalY + 5;
    }

    if (what_if_simulation.historical_range_warnings.length > 0) {
      autoTable(doc, {
        ...tableBaseOptions(y),
        head: [['Historical-Range Warnings (Informational — Not a Validated OOD Detector)']],
        body: what_if_simulation.historical_range_warnings.map((w) => [w.message]),
        headStyles: { fillColor: [3, 105, 161], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
      });
      y = doc.lastAutoTable.finalY + 7;
    }
  }

  // Final Methodology & Limitations Box
  drawLimitationsFooterBox(doc, y, payload.limitations, payload.source_attribution);
  addPageNumbers(doc);

  return doc.output('arraybuffer');
}

/**
 * Generates a structured PDF ArrayBuffer for any Analytics Tab Report.
 */
export async function generateAnalyticsPdfBuffer(payload) {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const isWideTab = payload.tab_id === 'correlation' || payload.tab_id === 'olap' || payload.tab_id === 'comparison';
  const doc = new jsPDF({
    orientation: isWideTab ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const { filters, data, tab_id } = payload;

  let y = drawReportHeader(
    doc,
    payload.title,
    `Scope: ${filters.scope || 'All India'} • Years: ${filters.start_year ?? ''}${filters.end_year ? `–${filters.end_year}` : filters.year || ''}`,
    payload.generated_at
  );

  // Applied Filters Table
  const filterEntries = Object.entries(filters)
    .filter(([, v]) => v !== undefined && v !== null && String(v) !== '')
    .map(([k, v]) => [
      k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      typeof v === 'object' ? JSON.stringify(v) : String(v),
    ]);

  if (filterEntries.length > 0) {
    y = drawSectionHeading(doc, y, 'Selected Report Scope & Filters');
    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [['Filter Parameter', 'Applied Value']],
      body: filterEntries,
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 55 } },
    });
    y = doc.lastAutoTable.finalY + 7;
  }

  // Tab-Specific Sections
  if (tab_id === 'trends') {
    const s = data.summary || {};
    y = drawKpiBoxes(doc, y, [
      { label: 'Total Reported Incidents', value: fmtNum(s.total_count), highlight: true },
      { label: 'Annual Average', value: fmtNum(s.avg_count, 1) },
      { label: 'Minimum Annual Count', value: fmtNum(s.min_count) },
      { label: 'Maximum Annual Count', value: fmtNum(s.max_count) },
    ]);

    y = drawSectionHeading(doc, y, `Annual Crime Trend (${data.category})`);
    y = drawHorizontalBarChart(
      doc,
      y,
      'Recorded Counts by Year',
      data.series.map((pt) => ({
        label: String(pt.year),
        value: pt.count,
        highlight: pt.count === s.max_count,
      })),
      { unit: '' }
    );

    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [['Year', 'Recorded Crime Count']],
      body: data.series.map((pt) => [String(pt.year), fmtNum(pt.count)]),
      columnStyles: { 1: { halign: 'right' } },
    });
    y = doc.lastAutoTable.finalY + 7;
  } else if (tab_id === 'distribution') {
    y = drawKpiBoxes(doc, y, [
      { label: 'Calculated Category Total', value: fmtNum(data.calculated_category_total ?? data.total_recorded_crimes), highlight: true },
      { label: 'Reported TOTAL IPC CRIMES', value: fmtNum(data.reported_total_ipc_crimes) },
      { label: 'Selected Year', value: String(data.year) },
      { label: 'Mutually Exclusive Categories', value: String(data.categories.length) },
    ]);

    y = drawSectionHeading(doc, y, `Crime Category Distribution (${data.year})`);
    y = drawHorizontalBarChart(
      doc,
      y,
      'Top 10 Crime Categories (% Share)',
      data.categories.slice(0, 10).map((c, idx) => ({
        label: c.category,
        value: c.percentage,
        highlight: idx === 0,
      })),
      { maxValue: 100, unit: '%' }
    );

    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [['Crime Category', 'Recorded Count', 'Share of Category Total (%)']],
      body: data.categories.map((c) => [c.category, fmtNum(c.count), fmtPct(c.percentage)]),
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
    });
    y = doc.lastAutoTable.finalY + 7;
  } else if (tab_id === 'comparison') {
    y = drawSectionHeading(doc, y, `Location Totals Comparison (${data.category})`);
    y = drawHorizontalBarChart(
      doc,
      y,
      'Cumulative Counts by Location',
      data.series.map((s, idx) => ({
        label: s.location,
        value: s.total,
        highlight: idx === 0,
      })),
      { unit: '' }
    );

    const locCols = data.locations || [];
    if (data.yearly_comparison.length > 0 && locCols.length > 0) {
      autoTable(doc, {
        ...tableBaseOptions(y),
        head: [['Year', ...locCols]],
        body: data.yearly_comparison.map((row) => [
          String(row.year),
          ...locCols.map((loc) => fmtNum(row[loc])),
        ]),
      });
      y = doc.lastAutoTable.finalY + 7;
    }
  } else if (tab_id === 'olap') {
    y = drawSectionHeading(doc, y, `OLAP Operation Results: ${data.operation.toUpperCase()}`);
    if (data.rows.length > 0) {
      const cols = Object.keys(data.rows[0]);
      autoTable(doc, {
        ...tableBaseOptions(y),
        head: [cols],
        body: data.rows.map((r) =>
          cols.map((col) => (typeof r[col] === 'number' ? fmtNum(r[col]) : String(r[col] ?? '')))
        ),
      });
      y = doc.lastAutoTable.finalY + 7;
    }
  } else if (tab_id === 'anomalies') {
    const sum = data.summary || {};
    const thr = data.thresholds || {};
    y = drawKpiBoxes(doc, y, [
      { label: 'Total Anomalies', value: String(sum.total_anomalies ?? 0), highlight: true },
      { label: 'Unusual Increases', value: String(sum.increase_count ?? 0) },
      { label: 'Unusual Decreases', value: String(sum.decrease_count ?? 0) },
      { label: 'Consecutive YoY Pairs', value: String(sum.consecutive_yoy_pairs ?? 0) },
    ]);

    y = drawSectionHeading(doc, y, 'Statistical Thresholds (Tukey 1.5×IQR)');
    autoTable(doc, {
      ...tableBaseOptions(y),
      head: [['Parameter', 'Value']],
      body: [
        ['Method', String(thr.method || 'Tukey 1.5xIQR on consecutive YoY changes')],
        ['Q1 / Median / Q3', `${fmtNum(thr.q1, 2)} / ${fmtNum(thr.median, 2)} / ${fmtNum(thr.q3, 2)}`],
        ['IQR', fmtNum(thr.iqr, 2)],
        ['Lower / Upper Fence', `${fmtNum(thr.lower_fence, 2)} / ${fmtNum(thr.upper_fence, 2)}`],
        ['Min Abs / Pct Change Floors', `${fmtNum(thr.min_absolute_change_floor)} cases / ${fmtPct(thr.min_percentage_change_floor, 1)}`],
      ],
    });
    y = doc.lastAutoTable.finalY + 6;

    y = drawSectionHeading(doc, y, 'Detected Historical Anomalies');
    if (data.anomalies.length > 0) {
      autoTable(doc, {
        ...tableBaseOptions(y),
        head: [['Year', 'Prev Count', 'Count', 'Abs Change', 'Pct Change', 'Direction', 'Explanation']],
        body: data.anomalies.map((a) => [
          String(a.year),
          fmtNum(a.previous_count),
          fmtNum(a.count),
          `${a.absolute_change >= 0 ? '+' : ''}${fmtNum(a.absolute_change)}`,
          a.percentage_change !== null && a.percentage_change !== undefined
            ? `${a.percentage_change >= 0 ? '+' : ''}${Number(a.percentage_change).toFixed(2)}%`
            : 'N/A',
          String(a.direction || ''),
          String(a.reason || ''),
        ]),
      });
      y = doc.lastAutoTable.finalY + 7;
    } else {
      y = drawKpiBoxes(doc, y, [
        {
          label: 'Anomaly Detection Status',
          value: data.insufficient_data ? 'Insufficient Historical Data' : 'No Anomalies Detected',
          sub: data.insufficient_data_reason || 'All consecutive YoY changes fell within normal IQR thresholds.',
        },
      ]);
    }
  } else if (tab_id === 'correlation') {
    y = drawKpiBoxes(doc, y, [
      { label: 'Correlation Method', value: data.method.toUpperCase(), highlight: true },
      { label: 'Observed Years', value: String(data.observed_years_count) },
      {
        label: 'Strongest Positive',
        value: data.strongest_positive ? Number(data.strongest_positive.coefficient).toFixed(3) : 'N/A',
        sub: data.strongest_positive
          ? `${data.strongest_positive.category_a} & ${data.strongest_positive.category_b}`
          : 'None defined',
      },
      {
        label: 'Strongest Negative',
        value: data.strongest_negative ? Number(data.strongest_negative.coefficient).toFixed(3) : 'N/A',
        sub: data.strongest_negative
          ? `${data.strongest_negative.category_a} & ${data.strongest_negative.category_b}`
          : 'None defined',
      },
    ]);

    if (data.categories.length > 0 && data.matrix.length > 0) {
      y = drawSectionHeading(doc, y, `Correlation Matrix (${data.method.toUpperCase()}, -1.000 to +1.000)`);
      const shortHeaders = data.categories.map((c) => (c.length > 14 ? `${c.slice(0, 12)}…` : c));
      autoTable(doc, {
        ...tableBaseOptions(y),
        styles: { ...tableBaseOptions(y).styles, fontSize: 7, cellPadding: 1.8 },
        headStyles: { ...tableBaseOptions(y).headStyles, fontSize: 7 },
        head: [['Category', ...shortHeaders]],
        body: data.categories.map((cat, rIdx) => [
          cat,
          ...data.matrix[rIdx].map((val) =>
            val === null || val === undefined || !Number.isFinite(Number(val))
              ? 'N/A'
              : Number(val).toFixed(3)
          ),
        ]),
      });
      y = doc.lastAutoTable.finalY + 6;

      y = drawSectionHeading(doc, y, 'Paired Annual Observation Counts (n)');
      autoTable(doc, {
        ...tableBaseOptions(y),
        styles: { ...tableBaseOptions(y).styles, fontSize: 7, cellPadding: 1.8 },
        headStyles: { ...tableBaseOptions(y).headStyles, fontSize: 7 },
        head: [['Category', ...shortHeaders]],
        body: data.categories.map((cat, rIdx) => [
          cat,
          ...(data.observation_counts[rIdx] || []).map((n) => String(n)),
        ]),
      });
      y = doc.lastAutoTable.finalY + 7;
    }
  } else if (tab_id === 'evaluation') {
    y = drawKpiBoxes(doc, y, [
      { label: 'Model Type', value: data.model_type, sub: `${data.n_estimators} Trees` },
      { label: 'Held-Out Accuracy', value: fmtPct(data.test_accuracy), highlight: true },
      { label: 'Train Samples', value: fmtNum(data.train_samples), sub: `Years ${data.train_years.join('–')}` },
      { label: 'Test Samples', value: fmtNum(data.test_samples), sub: `Years ${data.test_years.join('–')}` },
    ]);

    if (data.feature_importances && Array.isArray(data.feature_importances.features)) {
      y = drawSectionHeading(doc, y, 'Global Feature Split-Frequency Importance');
      y = drawHorizontalBarChart(
        doc,
        y,
        'Top 10 Features by Split-Frequency Share (%)',
        data.feature_importances.features.slice(0, 10).map((f, idx) => ({
          label: f.label || f.feature,
          value: Number(f.importance_percentage ?? Number(f.importance || 0) * 100),
          highlight: idx < 3,
        })),
        { unit: '%' }
      );
    }

    if (data.classes.length > 0 && data.confusion_matrix.length > 0) {
      y = drawSectionHeading(doc, y, 'Held-Out Confusion Matrix (Actual Rows vs. Predicted Columns)');
      const shortCls = data.classes.map((c) => (c.length > 14 ? `${c.slice(0, 12)}…` : c));
      autoTable(doc, {
        ...tableBaseOptions(y),
        styles: { ...tableBaseOptions(y).styles, fontSize: 7.5 },
        head: [['Actual \\ Predicted', ...shortCls]],
        body: data.classes.map((cls, rIdx) => [
          cls,
          ...(data.confusion_matrix[rIdx] || []).map((n) => fmtNum(n)),
        ]),
      });
      y = doc.lastAutoTable.finalY + 7;
    }
  }

  drawLimitationsFooterBox(doc, y, payload.limitations, payload.source_attribution);
  addPageNumbers(doc);

  return doc.output('arraybuffer');
}

export async function downloadPredictionPdf(payload) {
  const buffer = await generatePredictionPdfBuffer(payload);
  const { location } = payload;
  const filename = buildReportFilename(
    'Prediction',
    [location.state, location.district, location.input_year],
    'pdf'
  );
  triggerBrowserDownload(buffer, filename, 'application/pdf');
  return filename;
}

export async function downloadAnalyticsPdf(payload) {
  const buffer = await generateAnalyticsPdfBuffer(payload);
  const { tab_id, filters } = payload;
  const scopePart = filters.district || filters.state || 'All_India';
  const yearPart = filters.year ? String(filters.year) : `${filters.start_year || 2001}-${filters.end_year || 2012}`;
  const filename = buildReportFilename(`Analytics_${tab_id}`, [scopePart, yearPart], 'pdf');
  triggerBrowserDownload(buffer, filename, 'application/pdf');
  return filename;
}
