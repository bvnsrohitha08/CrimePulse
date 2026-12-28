import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Info,
  RefreshCw,
  Loader2,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import { Card, CardTitle, CardDescription } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';

function AnomalyTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0].payload;
  const deltaText =
    pt.absolute_change === null || pt.absolute_change === undefined
      ? 'N/A'
      : `${pt.absolute_change >= 0 ? '+' : ''}${Number(pt.absolute_change).toLocaleString()}`;
  const pctText =
    pt.percentage_change === null || pt.percentage_change === undefined
      ? pt.is_consecutive && pt.previous_count === 0
        ? 'N/A (prev was 0)'
        : 'N/A'
      : `${pt.percentage_change >= 0 ? '+' : ''}${Number(pt.percentage_change).toFixed(2)}%`;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-md text-xs max-w-xs space-y-1.5">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
        <span className="font-bold text-slate-900">Year {pt.year}</span>
        {pt.is_anomaly && (
          <Badge variant={pt.direction === 'increase' ? 'danger' : 'primary'} className="text-[10px] py-0 px-1.5">
            {pt.direction === 'increase' ? 'Unusual Increase' : 'Unusual Decrease'}
          </Badge>
        )}
      </div>
      <div className="space-y-0.5">
        <div className="flex justify-between gap-3">
          <span className="text-slate-500">Recorded Count:</span>
          <span className="font-mono font-bold text-slate-900">{Number(pt.count).toLocaleString()}</span>
        </div>
        {pt.is_consecutive && (
          <>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Previous ({pt.previous_year}):</span>
              <span className="font-mono text-slate-700">{Number(pt.previous_count).toLocaleString()}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">YoY Change:</span>
              <span className="font-mono font-semibold text-slate-800">
                {deltaText} ({pctText})
              </span>
            </div>
          </>
        )}
      </div>
      {pt.is_anomaly && pt.reason && (
        <p className="pt-1 border-t border-slate-100 text-[11px] text-slate-600 leading-relaxed">
          {pt.reason}
        </p>
      )}
    </div>
  );
}

function renderAnomalyDot(props) {
  const { cx, cy, payload } = props;
  if (cx === undefined || cy === undefined) return null;
  if (payload?.is_anomaly) {
    const fill = payload.direction === 'increase' ? '#e11d48' : '#0d9488';
    return (
      <circle
        key={`dot-${payload.year}`}
        cx={cx}
        cy={cy}
        r={6}
        fill={fill}
        stroke="#ffffff"
        strokeWidth={2}
      />
    );
  }
  return (
    <circle
      key={`dot-${payload?.year}`}
      cx={cx}
      cy={cy}
      r={3.5}
      fill="#0284c7"
      stroke="#ffffff"
      strokeWidth={1.5}
    />
  );
}

export function AnomalyDetectionSection({
  anomaliesData,
  isLoading,
  error,
  onRetry,
  direction,
  onDirectionChange,
}) {
  if (isLoading) {
    return (
      <Card className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center border-slate-200">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600 mb-3" />
        <h3 className="text-sm font-semibold text-slate-800">Analyzing Historical Anomalies</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">
          Computing consecutive year-over-year changes and robust IQR statistical thresholds...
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
        <h3 className="text-base font-semibold text-slate-900">Anomaly Detection Unavailable</h3>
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

  if (!anomaliesData) return null;

  const {
    insufficient_data: insufficientData,
    insufficient_data_reason: insufficientReason,
    location_type: locationType,
    state,
    district,
    category,
    start_year: startYear,
    end_year: endYear,
    thresholds,
    summary,
    series = [],
    anomalies = [],
    methodology_note: methodologyNote,
    disclaimer,
  } = anomaliesData;

  const locationScope =
    locationType === 'district'
      ? `${district}, ${state}`
      : locationType === 'state'
        ? `${state} (State Aggregate)`
        : 'All India (National Aggregate)';

  return (
    <div className="space-y-6">
      <Card className="border-slate-200 bg-white p-6 shadow-sm">
        {/* Header & Direction Filter */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100 pb-4 mb-6">
          <div>
            <CardTitle className="text-xl flex items-center gap-2">
              <Activity className="h-5 w-5 text-brand-600" />
              <span>Historical Crime Anomaly Detection ({startYear}–{endYear})</span>
            </CardTitle>
            <CardDescription className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="flex items-center gap-1 font-medium text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-brand-600" />
                {locationScope}
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-600 font-medium">{category}</span>
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="anomaly-direction-select" className="font-semibold text-slate-700">
              Direction:
            </label>
            <select
              id="anomaly-direction-select"
              value={direction}
              onChange={(e) => onDirectionChange?.(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 font-medium focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="both">Increases &amp; Decreases</option>
              <option value="increase">Unusual Increases Only</option>
              <option value="decrease">Unusual Decreases Only</option>
            </select>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Anomalies
            </span>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {summary?.total_anomalies ?? 0}
            </div>
            <span className="text-[10px] text-slate-500">
              Across {summary?.consecutive_yoy_pairs ?? 0} consecutive YoY pairs
            </span>
          </div>

          <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3.5">
            <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-rose-700">
              <TrendingUp className="h-3.5 w-3.5" />
              Increases
            </span>
            <div className="mt-1 text-2xl font-extrabold text-rose-800">
              {summary?.increase_count ?? 0}
            </div>
            <span className="text-[10px] text-rose-700/80">Above upper IQR fence</span>
          </div>

          <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3.5">
            <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-teal-700">
              <TrendingDown className="h-3.5 w-3.5" />
              Decreases
            </span>
            <div className="mt-1 text-2xl font-extrabold text-teal-800">
              {summary?.decrease_count ?? 0}
            </div>
            <span className="text-[10px] text-teal-700/80">Below lower IQR fence</span>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              IQR Fence Bounds
            </span>
            <div className="mt-1 text-xs font-mono font-bold text-slate-800">
              {thresholds?.lower_fence !== null && thresholds?.upper_fence !== null
                ? `[${Number(thresholds.lower_fence).toLocaleString()}, ${Number(thresholds.upper_fence).toLocaleString()}]`
                : 'Insufficient Data'}
            </div>
            <span className="text-[10px] text-slate-500">
              Min floor: ≥{thresholds?.min_absolute_change_floor ?? 10} cases &amp; ≥{thresholds?.min_percentage_change_floor ?? 10}%
            </span>
          </div>
        </div>

        {/* Insufficient Data Banner */}
        {insufficientData && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 flex items-start gap-2.5">
            <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-amber-900">Insufficient Historical Observations</div>
              <p className="mt-0.5 text-amber-800 leading-relaxed">{insufficientReason}</p>
            </div>
          </div>
        )}

        {/* Interactive Historical Line Chart with Highlighted Anomaly Points */}
        {series.length > 0 && (
          <div className="mb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
              <span className="font-semibold text-slate-800">
                Historical Trajectory &amp; Flagged Anomalies
              </span>
              <div className="flex items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-600" />
                  Normal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                  Unusual Increase
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
                  Unusual Decrease
                </span>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series} margin={{ top: 10, right: 24, left: 10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="year" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={(val) => {
                      if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
                      if (val >= 1000) return `${(val / 1000).toFixed(0)}k`;
                      return val;
                    }}
                  />
                  <Tooltip content={<AnomalyTooltip />} />
                  <Line
                    type="monotone"
                    dataKey="count"
                    stroke="#0284c7"
                    strokeWidth={2.5}
                    dot={renderAnomalyDot}
                    activeDot={{ r: 7 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Anomaly Results Table or Clean Empty State */}
        {!insufficientData && anomalies.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-center space-y-1.5 mb-6">
            <h4 className="text-sm font-bold text-slate-900">No Statistically Unusual Anomalies Detected</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              All consecutive year-over-year changes for {category} in {locationScope} ({startYear}–{endYear}) fell within the robust IQR thresholds or below the minimum change floor.
            </p>
          </div>
        ) : (
          anomalies.length > 0 && (
            <div className="mb-6">
              <h4 className="text-xs font-semibold text-slate-800 uppercase tracking-wider mb-3">
                Detected Historical Anomalies ({anomalies.length})
              </h4>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Year</th>
                      <th className="py-2.5 px-3 text-right">Previous</th>
                      <th className="py-2.5 px-3 text-right">Current</th>
                      <th className="py-2.5 px-3 text-right">Change</th>
                      <th className="py-2.5 px-3">Direction</th>
                      <th className="py-2.5 px-3">Statistical Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {anomalies.map((item) => (
                      <tr key={item.year} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{item.year}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                          {Number(item.previous_count).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                          {Number(item.count).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold">
                          <span className={item.direction === 'increase' ? 'text-rose-700' : 'text-teal-700'}>
                            {item.absolute_change >= 0 ? '+' : ''}
                            {Number(item.absolute_change).toLocaleString()}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {item.percentage_change !== null
                              ? `${item.percentage_change >= 0 ? '+' : ''}${Number(item.percentage_change).toFixed(2)}%`
                              : 'prev was 0'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant={item.direction === 'increase' ? 'danger' : 'primary'}>
                            {item.direction === 'increase' ? 'Increase' : 'Decrease'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-600 leading-relaxed max-w-md">
                          {item.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}

        {/* Methodology & Historical Limitations Disclaimer */}
        <div className="space-y-2.5">
          {methodologyNote && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-[11px] text-slate-600 flex items-start gap-2">
              <Info className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-slate-800">Methodology:</strong> {methodologyNote}
              </p>
            </div>
          )}
          {disclaimer && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-950 flex items-start gap-2">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-amber-900">Historical Scope Advisory:</strong> {disclaimer}
              </p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
