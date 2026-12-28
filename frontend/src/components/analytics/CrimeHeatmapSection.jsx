import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from 'recharts';
import {
  Map as MapIcon,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Loader2,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  Info,
  BarChart2,
  Calendar,
  TrendingUp,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import indiaMapData from '../../data/indiaStates2011.json';
import {
  mapRegionsWithHeatmapData,
  getSequentialChoroplethColor,
  buildColorLegendStops,
  HEATMAP_UNAVAILABLE_FILL,
} from '../../utils/heatmapUtils';

function formatCount(value, isAverage = false) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'Data Unavailable';
  }
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: isAverage ? 1 : 0,
    maximumFractionDigits: isAverage ? 1 : 0,
  });
}

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
      <div className="font-bold text-slate-900">Year {label}</div>
      <div className="font-mono text-brand-700 font-semibold">
        {Number(payload[0].value).toLocaleString()} recorded cases
      </div>
    </div>
  );
}

/**
 * Interactive State-Level Historical Crime Heatmap of India (NCRB 2001–2012).
 * Lazy-loaded via React.lazy inside Analytics.jsx along with indiaStates2011.json.
 */
export function CrimeHeatmapSection({
  heatmapData,
  isLoading,
  error,
  onRetry,
  selectedState,
  onSelectState,
  metric,
  onMetricChange,
  onResetFilters,
}) {
  const [hoveredRegion, setHoveredRegion] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);

  const isAverage = metric === 'average';

  const {
    mappedRegions,
    unmatchedGeoRegions,
    unmatchedDataStates,
    minValue,
    maxValue,
  } = useMemo(
    () => mapRegionsWithHeatmapData(indiaMapData.regions, heatmapData?.states || [], metric),
    [heatmapData?.states, metric]
  );

  const legendStops = useMemo(
    () => buildColorLegendStops(minValue, maxValue),
    [minValue, maxValue]
  );

  const selectedStateRecord = useMemo(() => {
    if (!selectedState || !heatmapData?.states) return null;
    const target = String(selectedState).trim().toUpperCase();
    return heatmapData.states.find((s) => String(s.state).trim().toUpperCase() === target) || null;
  }, [selectedState, heatmapData?.states]);

  const activeStats = selectedState
    ? selectedStateRecord
    : heatmapData?.national_summary || null;

  const activeScopeTitle = selectedState || 'All India (National Summary)';

  const handleZoomIn = () => setZoom((z) => Math.min(2.6, Number((z + 0.35).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))));
  const handleResetView = () => setZoom(1);

  const handleRegionClick = (region) => {
    if (!region.ncrbState) return;
    if (selectedState && selectedState.toUpperCase() === region.ncrbState) {
      onSelectState?.('');
    } else {
      onSelectState?.(region.ncrbState);
    }
  };

  const handleRegionKeyDown = (e, region) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRegionClick(region);
    }
  };

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltipPos({
      x: Math.min(rect.width - 230, Math.max(12, e.clientX - rect.left + 14)),
      y: Math.max(12, e.clientY - rect.top - 12),
    });
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-16 flex flex-col items-center justify-center text-center space-y-3">
          <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
          <div className="text-sm font-semibold text-slate-800">
            Aggregating Historical State-Level Crime Counts...
          </div>
          <p className="text-xs text-slate-500 max-w-sm">
            Computing recorded crime totals and observed-year averages across all 35 historical States &amp; UTs.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="py-12 flex flex-col items-center justify-center text-center space-y-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-100 text-rose-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="text-sm font-bold text-slate-900">Unable to Load Geographical Crime Heatmap</div>
          <p className="text-xs text-slate-600 max-w-md">{error}</p>
          <Button type="button" variant="primary" size="sm" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!heatmapData || !Array.isArray(heatmapData.states) || heatmapData.states.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-2">
          <MapIcon className="h-8 w-8 text-slate-300 mx-auto" />
          <div className="text-sm font-semibold text-slate-800">No Historical Records Available</div>
          <p className="text-xs text-slate-500">
            No recorded NCRB observations matched the selected year range and crime category.
          </p>
        </CardContent>
      </Card>
    );
  }

  const baseW = indiaMapData.metadata.width || 600;
  const baseH = indiaMapData.metadata.height || 631;
  const vbW = baseW / zoom;
  const vbH = baseH / zoom;
  const vbX = (baseW - vbW) / 2;
  const vbY = (baseH - vbH) / 2;

  return (
    <div className="space-y-6">
      {/* Top Controls Bar: Metric Switcher + Active Scope + Reset */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <CardTitle className="text-lg flex items-center gap-2">
                  <MapIcon className="h-5 w-5 text-brand-600" />
                  <span>India Historical Crime Heatmap (State / UT Level)</span>
                </CardTitle>
                <Badge variant="primary" className="text-[11px]">
                  {heatmapData.category}
                </Badge>
                <Badge variant="default" className="text-[11px]">
                  {heatmapData.start_year}–{heatmapData.end_year}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Click any State or Union Territory on the map to inspect its historical recorded crime counts and trend.
                Metric uses actual observed years (missing years are never treated as zero).
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Display metric"
                className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onMetricChange?.('total')}
                  className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    !isAverage
                      ? 'bg-white text-brand-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Total Recorded Cases
                </button>
                <button
                  type="button"
                  onClick={() => onMetricChange?.('average')}
                  className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    isAverage
                      ? 'bg-white text-brand-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Average Annual Cases
                </button>
              </div>

              {selectedState && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onSelectState?.('')}
                  className="text-xs"
                >
                  Show All India
                </Button>
              )}

              {onResetFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onResetFilters}
                  className="text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filters</span>
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Interactive SVG Choropleth Map */}
            <div className="lg:col-span-7 space-y-3">
              <div
                className="relative rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden"
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setHoveredRegion(null)}
              >
                {/* Map Zoom Controls */}
                <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-xs">
                  <button
                    type="button"
                    onClick={handleZoomIn}
                    aria-label="Zoom in map"
                    title="Zoom in"
                    className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleZoomOut}
                    aria-label="Zoom out map"
                    title="Zoom out"
                    className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetView}
                    aria-label="Reset map zoom"
                    title="Reset view"
                    className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* SVG Choropleth Canvas */}
                <svg
                  viewBox={`${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`}
                  role="img"
                  aria-label={`Historical India crime choropleth map for ${heatmapData.category}, ${heatmapData.start_year} to ${heatmapData.end_year}`}
                  className="w-full h-auto max-h-[540px] select-none block"
                >
                  <g>
                    {mappedRegions.map((region) => {
                      const isSelected =
                        Boolean(selectedState) &&
                        region.ncrbState === String(selectedState).trim().toUpperCase();
                      const isHovered = hoveredRegion?.id === region.id;
                      const fill = getSequentialChoroplethColor(
                        region.metricValue,
                        minValue,
                        maxValue
                      );
                      const ariaDesc = region.stateRecord
                        ? `${region.ncrbState}: ${formatCount(region.metricValue, isAverage)} ${
                            isAverage ? 'average annual' : 'total'
                          } recorded cases (${region.stateRecord.observed_years} observed years)`
                        : `${region.geoName}: Data unavailable`;

                      return (
                        <g key={region.id}>
                          <path
                            d={region.d}
                            fill={fill}
                            stroke={isSelected ? '#0f172a' : isHovered ? '#0369a1' : '#ffffff'}
                            strokeWidth={isSelected ? 2.2 / zoom : isHovered ? 1.5 / zoom : 0.7 / zoom}
                            tabIndex={0}
                            role="button"
                            aria-label={ariaDesc}
                            aria-pressed={isSelected}
                            onClick={() => handleRegionClick(region)}
                            onKeyDown={(e) => handleRegionKeyDown(e, region)}
                            onMouseEnter={() => setHoveredRegion(region)}
                            onFocus={() => setHoveredRegion(region)}
                            onBlur={() => setHoveredRegion(null)}
                            className="cursor-pointer transition-opacity duration-150 focus:outline-none"
                            style={{
                              opacity: selectedState && !isSelected ? 0.72 : 1,
                            }}
                          />
                          {/* Accessible clickable marker for small UTs */}
                          {region.isSmallUT && (
                            <circle
                              cx={region.cx}
                              cy={region.cy}
                              r={isSelected ? 5.5 / zoom : 4 / zoom}
                              fill={fill}
                              stroke={isSelected ? '#0f172a' : '#334155'}
                              strokeWidth={isSelected ? 1.8 / zoom : 0.9 / zoom}
                              onClick={() => handleRegionClick(region)}
                              onMouseEnter={() => setHoveredRegion(region)}
                              className="cursor-pointer"
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                </svg>

                {/* Hover / Focus Tooltip */}
                {hoveredRegion && (
                  <div
                    style={{ left: `${tooltipPos.x}px`, top: `${tooltipPos.y}px` }}
                    className="pointer-events-none absolute z-20 w-56 rounded-lg border border-slate-200 bg-white/95 p-3 shadow-lg text-xs space-y-1"
                  >
                    <div className="font-bold text-slate-900">
                      {hoveredRegion.ncrbState || hoveredRegion.geoName}
                    </div>
                    {hoveredRegion.ncrbState &&
                      hoveredRegion.geoName.toUpperCase() !== hoveredRegion.ncrbState && (
                        <div className="text-[10px] text-slate-400">
                          Map Boundary: {hoveredRegion.geoName} (2011)
                        </div>
                      )}
                    <div className="text-[11px] text-slate-500">{heatmapData.category}</div>
                    {hoveredRegion.stateRecord ? (
                      <div className="pt-1 border-t border-slate-100 space-y-0.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">
                            {isAverage ? 'Avg / Year:' : 'Total Cases:'}
                          </span>
                          <span className="font-mono font-bold text-brand-700">
                            {formatCount(hoveredRegion.metricValue, isAverage)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-500">Period:</span>
                          <span className="font-mono text-slate-700">
                            {heatmapData.start_year}–{heatmapData.end_year}
                          </span>
                        </div>
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-500">Observed Years:</span>
                          <span className="font-mono text-slate-700">
                            {hoveredRegion.stateRecord.observed_years}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-500 italic">
                        No recorded data available for selected filters.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Numerical Sequential Colour Legend */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800">
                    {isAverage ? 'Average Annual Recorded Cases' : 'Total Recorded Cases'} Scale
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    Min: {formatCount(minValue, isAverage)} • Max: {formatCount(maxValue, isAverage)}
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {legendStops.map((stop, idx) => (
                    <div key={idx} className="space-y-1">
                      <div
                        className="h-3 rounded-xs border border-slate-200/70"
                        style={{ backgroundColor: stop.color }}
                        title={`${formatCount(stop.startVal, isAverage)} – ${formatCount(stop.endVal, isAverage)}`}
                      />
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {idx === 0
                          ? formatCount(stop.startVal, isAverage)
                          : idx === legendStops.length - 1
                            ? formatCount(stop.endVal, isAverage)
                            : ''}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-3 w-3 rounded-xs border border-slate-300"
                      style={{ backgroundColor: HEATMAP_UNAVAILABLE_FILL }}
                    />
                    <span>Unavailable / No Recorded Observations (never shown as 0)</span>
                  </div>
                  <span className="font-mono text-[10px]">
                    {heatmapData.states_with_data} / {indiaMapData.metadata.regionCount} regions matched
                  </span>
                </div>
              </div>

              {/* Explicit Unmatched Regions Report (if any) */}
              {(unmatchedGeoRegions.length > 0 || unmatchedDataStates.length > 0) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong>Unmatched Regions Detected:</strong>{' '}
                  {unmatchedGeoRegions.length > 0 && (
                    <span>Map boundaries without mapping: {unmatchedGeoRegions.join(', ')}. </span>
                  )}
                  {unmatchedDataStates.length > 0 && (
                    <span>Dataset states without map geometry: {unmatchedDataStates.join(', ')}.</span>
                  )}
                </div>
              )}
            </div>

            {/* Selected-State / National Statistics Panel */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">
                      {selectedState ? 'Selected State / UT Statistics' : 'National Historical Summary'}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">{activeScopeTitle}</h3>
                    <p className="text-xs text-slate-500">
                      {heatmapData.category} • {heatmapData.start_year}–{heatmapData.end_year}
                    </p>
                  </div>
                  <Badge variant={selectedState ? 'primary' : 'default'} className="text-[10px]">
                    {selectedState ? 'State / UT' : 'All India'}
                  </Badge>
                </div>

                {activeStats ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <BarChart2 className="h-3 w-3 text-brand-600" />
                          <span>Total Recorded Cases</span>
                        </div>
                        <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
                          {formatCount(activeStats.total_count, false)}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <TrendingUp className="h-3 w-3 text-brand-600" />
                          <span>Avg. Annual Cases</span>
                        </div>
                        <div className="text-lg font-extrabold font-mono text-brand-800 mt-1">
                          {formatCount(activeStats.average_annual_count, true)}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-slate-500" />
                          <span>Observed Years</span>
                        </div>
                        <div className="text-base font-bold font-mono text-slate-900 mt-1">
                          {activeStats.observed_years}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            / {heatmapData.end_year - heatmapData.start_year + 1}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <div className="text-[11px] text-slate-500">Highest Recorded Year</div>
                        <div className="text-base font-bold font-mono text-slate-900 mt-1">
                          {activeStats.highest_year ? activeStats.highest_year.year : 'N/A'}
                        </div>
                        {activeStats.highest_year && (
                          <div className="text-[11px] font-mono text-slate-500">
                            {formatCount(activeStats.highest_year.count, false)} cases
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Historical Trend Chart for Selected State or All India */}
                    {Array.isArray(activeStats.series) && activeStats.series.length > 0 && (
                      <div className="pt-2">
                        <div className="text-xs font-semibold text-slate-800 mb-2">
                          Historical Trend — {activeScopeTitle}
                        </div>
                        <div className="h-52 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                              data={activeStats.series}
                              margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                            >
                              <defs>
                                <linearGradient id="heatmapTrendGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#0284c7" stopOpacity={0.3} />
                                  <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                              <XAxis dataKey="year" stroke="#64748b" fontSize={11} tickLine={false} />
                              <YAxis
                                stroke="#64748b"
                                fontSize={10}
                                tickLine={false}
                                width={52}
                                tickFormatter={(v) =>
                                  v >= 1000000
                                    ? `${(v / 1000000).toFixed(1)}M`
                                    : v >= 1000
                                      ? `${(v / 1000).toFixed(0)}k`
                                      : v
                                }
                              />
                              <RechartsTooltip content={<TrendTooltip />} />
                              <Area
                                type="monotone"
                                dataKey="count"
                                stroke="#0284c7"
                                strokeWidth={2}
                                fill="url(#heatmapTrendGrad)"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No recorded NCRB observations available for <strong>{selectedState}</strong> in{' '}
                    {heatmapData.start_year}–{heatmapData.end_year}.
                  </div>
                )}
              </div>

              {/* Mandatory Historical Data & Boundary Disclaimer */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-amber-900">
                  <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Historical Data Disclaimer</span>
                </div>
                <p className="leading-relaxed text-amber-900/90">
                  This map visualizes historical recorded crime counts from NCRB data (2001–2012). It does
                  not represent current crime conditions, population-adjusted crime rates or regional
                  safety rankings.
                </p>
                <div className="flex items-start gap-1.5 pt-1 border-t border-amber-200/70 text-[11px] text-amber-800/90 leading-relaxed">
                  <Info className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>Historical Boundaries (2001–2012):</strong> Displays pre-2014 unified Andhra Pradesh
                    (Andhra Pradesh &amp; Telangana polygons grouped without redistributing counts), undivided
                    Jammu &amp; Kashmir, and historically separate Dadra &amp; Nagar Haveli and Daman &amp; Diu.
                    Map data:{' '}
                    <a
                      href={indiaMapData.metadata.sourceUrl || 'https://github.com/datameet/maps'}
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-medium hover:text-amber-950"
                    >
                      India State Boundaries by DataMeet India community
                    </a>{' '}
                    (
                    <a
                      href={indiaMapData.metadata.licenseUrl || 'https://creativecommons.org/licenses/by/4.0/'}
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-medium hover:text-amber-950"
                    >
                      CC BY 4.0
                    </a>
                    ).
                  </span>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default CrimeHeatmapSection;
