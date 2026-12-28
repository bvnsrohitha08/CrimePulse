import React, { useState } from 'react';
import {
  Grid3X3,
  AlertTriangle,
  Info,
  RefreshCw,
  Loader2,
  MapPin,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  RotateCcw,
} from 'lucide-react';
import { Card, CardTitle, CardDescription } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';

export const DEFAULT_CORRELATION_CATEGORIES = [
  'THEFT',
  'HURT/GREVIOUS HURT',
  'BURGLARY',
  'RIOTS',
  'CAUSING DEATH BY NEGLIGENCE',
  'MURDER',
  'ROBBERY',
  'CHEATING',
];

function getCellStyle(val, isDiagonal) {
  if (val === null || val === undefined) {
    return { backgroundColor: '#f1f5f9', color: '#64748b' };
  }
  if (isDiagonal) {
    return { backgroundColor: '#e2e8f0', color: '#334155' };
  }
  const abs = Math.min(1, Math.abs(val));
  if (val > 0) {
    // Diverging positive scale: white -> rose-600
    const alpha = Math.max(0.08, abs * 0.85);
    return {
      backgroundColor: `rgba(225, 29, 72, ${alpha.toFixed(2)})`,
      color: abs >= 0.55 ? '#ffffff' : '#881337',
    };
  }
  if (val < 0) {
    // Diverging negative scale: white -> teal-600
    const alpha = Math.max(0.08, abs * 0.85);
    return {
      backgroundColor: `rgba(13, 148, 136, ${alpha.toFixed(2)})`,
      color: abs >= 0.55 ? '#ffffff' : '#134e4a',
    };
  }
  return { backgroundColor: '#ffffff', color: '#475569' };
}

function describeStrength(val) {
  if (val === null || val === undefined) return 'Undefined (constant series or insufficient paired years)';
  const abs = Math.abs(val);
  const dir = val >= 0 ? 'positive' : 'negative';
  if (abs >= 0.8) return `Very strong ${dir} association`;
  if (abs >= 0.6) return `Strong ${dir} association`;
  if (abs >= 0.4) return `Moderate ${dir} association`;
  if (abs >= 0.2) return `Weak ${dir} association`;
  return 'Negligible linear/monotonic association';
}

function shortLabel(name) {
  if (!name) return '';
  return name.length > 18 ? `${name.slice(0, 16)}…` : name;
}

export function CorrelationAnalysisSection({
  correlationData,
  isLoading,
  error,
  onRetry,
  availableCategories = [],
  selectedCategories = [],
  onCategoriesChange,
  method,
  onMethodChange,
}) {
  const [hoveredCell, setHoveredCell] = useState(null);

  const toggleCategory = (cat) => {
    const exists = selectedCategories.includes(cat);
    if (exists) {
      if (selectedCategories.length <= 2) return; // Keep minimum 2
      onCategoriesChange?.(selectedCategories.filter((c) => c !== cat));
    } else {
      if (selectedCategories.length >= 15) return; // Cap at 15
      onCategoriesChange?.([...selectedCategories, cat]);
    }
  };

  if (isLoading) {
    return (
      <Card className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center border-slate-200">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600 mb-3" />
        <h3 className="text-sm font-semibold text-slate-800">Computing Crime Correlation Matrix</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">
          Calculating {method === 'spearman' ? 'Spearman rank' : 'Pearson linear'} coefficients across selected mutually exclusive crime categories...
        </p>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="flex min-h-[380px] flex-col items-center justify-center p-8 text-center border-rose-200 bg-rose-50/20">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 mb-4">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h3 className="text-base font-semibold text-slate-900">Correlation Analysis Unavailable</h3>
        <p className="mt-1 text-sm text-slate-600 max-w-md">{error}</p>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Retry Query
          </Button>
        )}
      </Card>
    );
  }

  const categories = correlationData?.categories || [];
  const matrix = correlationData?.matrix || [];
  const obsCounts = correlationData?.observation_counts || [];

  const locationScope =
    correlationData?.location_type === 'district'
      ? `${correlationData.district}, ${correlationData.state}`
      : correlationData?.location_type === 'state'
        ? `${correlationData.state} (State Aggregate)`
        : 'All India (National Aggregate)';

  return (
    <div className="space-y-6">
      <Card className="border-slate-200 bg-white p-6 shadow-sm">
        {/* Header & Method Selector */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100 pb-4 mb-5">
          <div>
            <CardTitle className="text-xl flex items-center gap-2">
              <Grid3X3 className="h-5 w-5 text-brand-600" />
              <span>
                Historical Crime Correlation Matrix ({correlationData?.start_year || 2001}–{correlationData?.end_year || 2012})
              </span>
            </CardTitle>
            <CardDescription className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="flex items-center gap-1 font-medium text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-brand-600" />
                {locationScope}
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-600">
                {correlationData?.observed_years_count ?? 0} observed years •{' '}
                {categories.length} mutually exclusive categories
              </span>
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="correlation-method-select" className="font-semibold text-slate-700">
              Method:
            </label>
            <select
              id="correlation-method-select"
              value={method}
              onChange={(e) => onMethodChange?.(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 font-medium focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="pearson">Pearson (Linear)</option>
              <option value="spearman">Spearman (Rank / Monotonic)</option>
            </select>
          </div>
        </div>

        {/* Multi-Category Selector (Mutually Exclusive Only) */}
        <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              Selected Mutually Exclusive Categories ({selectedCategories.length}/15, min 2)
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onCategoriesChange?.(
                  DEFAULT_CORRELATION_CATEGORIES.filter((c) => availableCategories.includes(c))
                )
              }
              className="text-[11px] h-7 px-2.5"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Default (8)</span>
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availableCategories.map((cat) => {
              const active = selectedCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleCategory(cat)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-brand-500 bg-brand-600 text-white shadow-2xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Insufficient Data Banner */}
        {correlationData?.insufficient_data && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 flex items-start gap-2.5">
            <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-amber-900">Insufficient Paired Annual Observations</div>
              <p className="mt-0.5 text-amber-800 leading-relaxed">
                {correlationData.insufficient_data_reason}
              </p>
            </div>
          </div>
        )}

        {/* Strongest Positive & Negative Summary Cards */}
        {correlationData && !correlationData.insufficient_data && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Strongest Positive Association
                </span>
                {correlationData.strongest_positive && (
                  <Badge variant="danger" className="font-mono text-[11px]">
                    r = +{correlationData.strongest_positive.coefficient.toFixed(2)}
                  </Badge>
                )}
              </div>
              {correlationData.strongest_positive ? (
                <>
                  <div className="text-xs font-bold text-slate-900 pt-1">
                    {correlationData.strongest_positive.category_a} ↔ {correlationData.strongest_positive.category_b}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {describeStrength(correlationData.strongest_positive.coefficient)} across{' '}
                    {correlationData.strongest_positive.paired_observations} paired annual observations.
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 pt-1">No positive off-diagonal correlations found.</p>
              )}
            </div>

            <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-700">
                  <TrendingDown className="h-3.5 w-3.5" />
                  Strongest Negative Association
                </span>
                {correlationData.strongest_negative && (
                  <Badge variant="primary" className="font-mono text-[11px]">
                    r = {correlationData.strongest_negative.coefficient.toFixed(2)}
                  </Badge>
                )}
              </div>
              {correlationData.strongest_negative ? (
                <>
                  <div className="text-xs font-bold text-slate-900 pt-1">
                    {correlationData.strongest_negative.category_a} ↔ {correlationData.strongest_negative.category_b}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {describeStrength(correlationData.strongest_negative.coefficient)} across{' '}
                    {correlationData.strongest_negative.paired_observations} paired annual observations.
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 pt-1">No negative off-diagonal correlations found.</p>
              )}
            </div>
          </div>
        )}

        {/* Color Scale Legend & Active Cell Inspector */}
        {categories.length > 0 && (
          <div className="mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 text-slate-600">
              <span className="font-semibold text-slate-700">Scale:</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: 'rgba(13, 148, 136, 0.85)' }} />
                -1.0
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-sm border border-slate-200 bg-white" />
                0.0
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: 'rgba(225, 29, 72, 0.85)' }} />
                +1.0
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-sm bg-slate-100 border border-slate-200" />
                N/A (Undefined)
              </span>
            </div>

            {hoveredCell ? (
              <div className="rounded-md border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-slate-800">
                <strong>{hoveredCell.rowCat}</strong> vs <strong>{hoveredCell.colCat}</strong>:{' '}
                <span className="font-mono font-bold">
                  {hoveredCell.value !== null ? hoveredCell.value.toFixed(2) : 'N/A'}
                </span>{' '}
                (n={hoveredCell.n}) — {describeStrength(hoveredCell.value)}
              </div>
            ) : (
              <span className="text-slate-400">Hover any matrix cell to inspect details</span>
            )}
          </div>
        )}

        {/* Horizontally Scrollable CSS Heatmap Matrix */}
        {categories.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 mb-6">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-50 border-b border-r border-slate-200 p-2 text-left font-semibold text-slate-700 min-w-[150px]">
                    Crime Category
                  </th>
                  {categories.map((cat) => (
                    <th
                      key={cat}
                      title={cat}
                      className="bg-slate-50 border-b border-slate-200 p-2 text-center font-semibold text-slate-700 min-w-[82px]"
                    >
                      <span className="block truncate max-w-[80px] mx-auto">{shortLabel(cat)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {categories.map((rowCat, rIdx) => (
                  <tr key={rowCat}>
                    <th
                      title={rowCat}
                      className="sticky left-0 z-10 bg-slate-50 border-r border-b border-slate-200 px-2.5 py-2 text-left font-semibold text-slate-800 whitespace-nowrap"
                    >
                      {shortLabel(rowCat)}
                    </th>
                    {categories.map((colCat, cIdx) => {
                      const val = matrix[rIdx]?.[cIdx] ?? null;
                      const n = obsCounts[rIdx]?.[cIdx] ?? 0;
                      const isDiag = rIdx === cIdx;
                      const style = getCellStyle(val, isDiag);
                      return (
                        <td
                          key={colCat}
                          style={style}
                          onMouseEnter={() => setHoveredCell({ rowCat, colCat, value: val, n })}
                          onMouseLeave={() => setHoveredCell(null)}
                          title={`${rowCat} vs ${colCat}: ${val !== null ? val.toFixed(4) : 'N/A'} (n=${n})`}
                          className="border-b border-r border-slate-200/70 p-2 text-center font-mono font-semibold cursor-default transition-opacity hover:opacity-90"
                        >
                          {val !== null ? val.toFixed(2) : 'N/A'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Methodology & Non-Causation Disclaimer */}
        <div className="space-y-2.5">
          {correlationData?.methodology_note && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-[11px] text-slate-600 flex items-start gap-2">
              <Info className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-slate-800">Methodology:</strong> {correlationData.methodology_note}
              </p>
            </div>
          )}
          {correlationData?.disclaimer && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-950 flex items-start gap-2">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-amber-900">Important Statistical Notice:</strong> {correlationData.disclaimer}
              </p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
