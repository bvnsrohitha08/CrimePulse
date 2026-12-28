import React, { useState, useEffect, useRef } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Sliders,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  Loader2,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  ArrowRight,
  Info,
} from 'lucide-react';
import { Button } from './ui/Button';
import { Badge } from './ui/Badge';
import { simulateCrimePrediction } from '../services/apiService';

const CRIME_FIELDS = [
  { key: 'THEFT', label: 'Theft' },
  { key: 'HURT/GREVIOUS HURT', label: 'Hurt / Grievous Hurt' },
  { key: 'CAUSING DEATH BY NEGLIGENCE', label: 'Causing Death by Negligence' },
  { key: 'RIOTS', label: 'Riots' },
  { key: 'BURGLARY', label: 'Burglary' },
  { key: 'MURDER', label: 'Murder' },
];

const MAX_COUNT = 1000000;

function ComparisonChartTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const orig = payload.find((p) => p.dataKey === 'original_probability_percentage')?.value ?? 0;
  const sim = payload.find((p) => p.dataKey === 'simulated_probability_percentage')?.value ?? 0;
  const delta = Number((sim - orig).toFixed(2));
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-md text-xs space-y-1">
      <p className="font-bold text-slate-900">{label}</p>
      <div className="flex justify-between gap-4">
        <span className="text-slate-500">Original:</span>
        <span className="font-mono font-semibold text-slate-800">{Number(orig).toFixed(2)}%</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-500">Simulated:</span>
        <span className="font-mono font-semibold text-brand-700">{Number(sim).toFixed(2)}%</span>
      </div>
      <div className="flex justify-between gap-4 border-t border-slate-100 pt-1">
        <span className="text-slate-500">Difference:</span>
        <span className={`font-mono font-bold ${delta > 0 ? 'text-emerald-700' : delta < 0 ? 'text-rose-600' : 'text-slate-600'}`}>
          {delta >= 0 ? '+' : ''}
          {delta.toFixed(2)} pp
        </span>
      </div>
    </div>
  );
}

/**
 * Expandable "What-if Analysis" interactive scenario simulator available
 * after a successful historical prediction. Read-only (never persisted to history).
 */
export function WhatIfSimulatorPanel({
  state,
  district,
  inputYear,
  targetYear,
  predictedCrime,
  confidencePercentage,
  onSimulationChange,
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [originalCounts, setOriginalCounts] = useState(null);
  const [draftCounts, setDraftCounts] = useState({});
  const [simulationResult, setSimulationResult] = useState(null);
  const [hasRunCustomSimulation, setHasRunCustomSimulation] = useState(false);

  const [isLoadingBaseline, setIsLoadingBaseline] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [validationError, setValidationError] = useState(null);
  const [apiError, setApiError] = useState(null);

  const reqIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Reset all scenario state whenever the underlying prediction changes
  useEffect(() => {
    reqIdRef.current += 1;
    setIsExpanded(false);
    setOriginalCounts(null);
    setDraftCounts({});
    setSimulationResult(null);
    setHasRunCustomSimulation(false);
    onSimulationChange?.(null, false);
    setIsLoadingBaseline(false);
    setIsRunning(false);
    setValidationError(null);
    setApiError(null);
  }, [state, district, inputYear, predictedCrime, onSimulationChange]);

  const loadBaselineCounts = async () => {
    const reqId = ++reqIdRef.current;
    setIsLoadingBaseline(true);
    setApiError(null);
    try {
      const data = await simulateCrimePrediction({
        state,
        district,
        year: inputYear,
      });
      if (!isMountedRef.current || reqId !== reqIdRef.current) return;
      setOriginalCounts(data.original_counts);
      setDraftCounts({ ...data.original_counts });
      setSimulationResult(data);
      setHasRunCustomSimulation(false);
      onSimulationChange?.(data, false);
    } catch (err) {
      if (!isMountedRef.current || reqId !== reqIdRef.current) return;
      setApiError(err.message || 'Failed to initialize baseline historical crime counts.');
    } finally {
      if (isMountedRef.current && reqId === reqIdRef.current) {
        setIsLoadingBaseline(false);
      }
    }
  };

  const handleToggle = () => {
    const nextExpanded = !isExpanded;
    setIsExpanded(nextExpanded);
    if (nextExpanded && !originalCounts && !isLoadingBaseline) {
      loadBaselineCounts();
    }
  };

  const handleNumericChange = (key, rawValue) => {
    setValidationError(null);
    setApiError(null);
    if (rawValue === '') {
      setDraftCounts((prev) => ({ ...prev, [key]: '' }));
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDraftCounts((prev) => ({ ...prev, [key]: 0 }));
      return;
    }
    setDraftCounts((prev) => ({ ...prev, [key]: Math.min(MAX_COUNT, Math.round(parsed)) }));
  };

  const handleSliderChange = (key, pctAdjustment) => {
    setValidationError(null);
    setApiError(null);
    const base = originalCounts?.[key] ?? 0;
    const pct = Number(pctAdjustment);
    const nextVal = base > 0
      ? Math.min(MAX_COUNT, Math.max(0, Math.round(base * (1 + pct / 100))))
      : Math.max(0, Math.round(pct > 0 ? pct : 0));
    setDraftCounts((prev) => ({ ...prev, [key]: nextVal }));
  };

  const getSliderValue = (key) => {
    const base = originalCounts?.[key] ?? 0;
    const current = Number(draftCounts[key] ?? base);
    if (!Number.isFinite(current)) return 0;
    if (base > 0) {
      const pct = Math.round(((current - base) / base) * 100);
      return Math.max(-100, Math.min(200, pct));
    }
    return Math.max(0, Math.min(200, current));
  };

  const handleReset = () => {
    if (!originalCounts) return;
    setDraftCounts({ ...originalCounts });
    setValidationError(null);
    setApiError(null);
    setHasRunCustomSimulation(false);
    // Restore baseline comparison immediately if already loaded
    if (simulationResult) {
      const restored = {
        ...simulationResult,
        simulated_counts: { ...originalCounts },
        simulated_prediction: simulationResult.original_prediction,
        simulated_confidence_percentage: simulationResult.original_confidence_percentage,
        simulated_probabilities: simulationResult.original_probabilities,
        probability_comparisons: simulationResult.probability_comparisons.map((c) => ({
          ...c,
          simulated_probability_percentage: c.original_probability_percentage,
          delta_percentage_points: 0,
        })),
        category_changed: false,
        all_zero_scenario: Object.values(originalCounts).every((v) => Number(v) === 0),
        historical_range_warnings: [],
      };
      setSimulationResult(restored);
      onSimulationChange?.(restored, false);
    }
  };

  const handleRunSimulation = async () => {
    if (isRunning || !originalCounts) return;

    // Validate all 6 scenario counts before sending
    const scenarioPayload = {};
    for (const field of CRIME_FIELDS) {
      const raw = draftCounts[field.key];
      if (raw === '' || raw === undefined || raw === null) {
        setValidationError(`Please enter a valid non-negative integer for ${field.label}.`);
        return;
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_COUNT) {
        setValidationError(
          `Count for ${field.label} must be an integer between 0 and ${MAX_COUNT.toLocaleString()}.`
        );
        return;
      }
      scenarioPayload[field.key] = num;
    }

    const reqId = ++reqIdRef.current;
    setValidationError(null);
    setApiError(null);
    setIsRunning(true);

    try {
      const data = await simulateCrimePrediction({
        state,
        district,
        year: inputYear,
        scenario_counts: scenarioPayload,
      });
      if (!isMountedRef.current || reqId !== reqIdRef.current) return;
      setSimulationResult(data);
      setHasRunCustomSimulation(true);
      onSimulationChange?.(data, true);
    } catch (err) {
      if (!isMountedRef.current || reqId !== reqIdRef.current) return;
      setApiError(err.message || 'Failed to execute What-if scenario simulation.');
    } finally {
      if (isMountedRef.current && reqId === reqIdRef.current) {
        setIsRunning(false);
      }
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isExpanded}
        className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-slate-50/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            <Sliders className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">What-if Prediction Simulator</div>
            <div className="text-[11px] text-slate-500">
              Adjust historical crime counts simultaneously and compare hypothetical model predictions
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="default" className="hidden sm:inline-flex text-[10px]">
            Hypothetical Scenario
          </Badge>
          {isExpanded ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="border-t border-slate-100 p-4 sm:p-5 space-y-5 bg-slate-50/40">
          {/* Context Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Baseline Scope: <strong className="text-slate-900">{district}, {state}</strong> (Input{' '}
              <strong>{inputYear}</strong> → Target <strong>{targetYear}</strong>)
            </span>
            <span>
              Original: <strong className="text-brand-800">{predictedCrime}</strong> (
              {typeof confidencePercentage === 'number' ? `${confidencePercentage.toFixed(2)}%` : `${confidencePercentage}%`})
            </span>
          </div>

          {isLoadingBaseline && (
            <div className="flex items-center justify-center gap-2.5 py-6 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
              <span>Loading original historical crime counts for {district} ({inputYear})...</span>
            </div>
          )}

          {!isLoadingBaseline && apiError && !originalCounts && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{apiError}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadBaselineCounts}
                className="text-xs border-rose-300 text-rose-900 hover:bg-rose-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {!isLoadingBaseline && originalCounts && (
            <>
              {/* Six Editable Controls with Synchronized Sliders */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {CRIME_FIELDS.map((field) => {
                  const baseVal = originalCounts[field.key] ?? 0;
                  const currentVal = draftCounts[field.key] ?? baseVal;
                  const sliderVal = getSliderValue(field.key);
                  const diff = Number(currentVal || 0) - baseVal;

                  return (
                    <div
                      key={field.key}
                      className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`whatif-${field.key}`}
                          className="text-xs font-bold text-slate-900"
                        >
                          {field.label}
                        </label>
                        <span className="text-[11px] font-mono text-slate-500">
                          Original: {baseVal.toLocaleString()}
                          {diff !== 0 && (
                            <span className={diff > 0 ? ' text-rose-600 font-semibold' : ' text-teal-700 font-semibold'}>
                              {' '}({diff > 0 ? '+' : ''}{diff.toLocaleString()})
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={baseVal > 0 ? -100 : 0}
                          max={200}
                          step={5}
                          value={sliderVal}
                          disabled={isRunning}
                          aria-label={`${field.label} percentage adjustment slider`}
                          onChange={(e) => handleSliderChange(field.key, e.target.value)}
                          className="flex-1 accent-brand-600 cursor-pointer"
                        />
                        <input
                          id={`whatif-${field.key}`}
                          type="number"
                          min={0}
                          max={MAX_COUNT}
                          step={1}
                          value={currentVal}
                          disabled={isRunning}
                          onChange={(e) => handleNumericChange(field.key, e.target.value)}
                          className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-right font-mono text-xs text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                        />
                      </div>
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span>{baseVal > 0 ? '-100%' : '0'}</span>
                        <span>{baseVal > 0 ? `${sliderVal >= 0 ? '+' : ''}${sliderVal}%` : `+${sliderVal} cases`}</span>
                        <span>{baseVal > 0 ? '+200%' : '+200'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {validationError && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              {apiError && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>{apiError}</span>
                </div>
              )}

              {/* Action Controls */}
              <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  disabled={isRunning}
                  className="w-full sm:w-auto text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset to Original</span>
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleRunSimulation}
                  disabled={isRunning}
                  className="w-full sm:w-auto text-xs"
                >
                  {isRunning ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Simulating Scenario...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>Run Simulation</span>
                    </>
                  )}
                </Button>
              </div>

              {/* Side-by-Side Original vs Simulated Comparison */}
              {simulationResult && (
                <div className="space-y-4 pt-3 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      {hasRunCustomSimulation ? 'Simulated Scenario Comparison' : 'Baseline Comparison (Adjust Inputs & Click Run Simulation)'}
                    </h4>
                    {simulationResult.category_changed ? (
                      <Badge variant="warning" className="text-[11px]">
                        Dominant Category Changed: {simulationResult.original_prediction} → {simulationResult.simulated_prediction}
                      </Badge>
                    ) : (
                      <Badge variant="default" className="text-[11px]">
                        Dominant Category Unchanged
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Original Historical Prediction ({simulationResult.target_year})
                      </span>
                      <div className="text-base font-extrabold text-slate-900">
                        {simulationResult.original_prediction}
                      </div>
                      <div className="text-xs font-mono text-slate-600">
                        Confidence: {Number(simulationResult.original_confidence_percentage).toFixed(2)}%
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border p-3.5 space-y-1 ${
                        simulationResult.category_changed
                          ? 'border-amber-300 bg-amber-50/50'
                          : 'border-brand-200 bg-brand-50/40'
                      }`}
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-700 flex items-center gap-1">
                        <span>Hypothetical Simulated Prediction ({simulationResult.target_year})</span>
                        <ArrowRight className="h-3 w-3" />
                      </span>
                      <div className="text-base font-extrabold text-brand-900">
                        {simulationResult.simulated_prediction}
                      </div>
                      <div className="text-xs font-mono text-brand-800">
                        Confidence: {Number(simulationResult.simulated_confidence_percentage).toFixed(2)}%
                      </div>
                    </div>
                  </div>

                  {/* Grouped Bar Chart Comparing All 6 Class Probabilities */}
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="text-xs font-semibold text-slate-800 mb-3">
                      Class Probability Comparison — Original vs. Simulated (%)
                    </div>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={simulationResult.probability_comparisons}
                          margin={{ top: 5, right: 16, left: 0, bottom: 28 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis
                            dataKey="crime_category"
                            stroke="#64748b"
                            fontSize={10}
                            tickLine={false}
                            angle={-18}
                            textAnchor="end"
                            interval={0}
                            tickFormatter={(s) => (s.length > 16 ? `${s.slice(0, 14)}…` : s)}
                          />
                          <YAxis stroke="#64748b" fontSize={11} tickLine={false} domain={[0, 100]} unit="%" />
                          <Tooltip content={<ComparisonChartTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Bar
                            dataKey="original_probability_percentage"
                            name="Original (%)"
                            fill="#94a3b8"
                            radius={[3, 3, 0, 0]}
                          />
                          <Bar
                            dataKey="simulated_probability_percentage"
                            name="Simulated (%)"
                            fill="#0284c7"
                            radius={[3, 3, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    {/* Compact Delta Table */}
                    <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
                      <table className="w-full text-left text-[11px]">
                        <thead className="text-slate-500 font-semibold border-b border-slate-100">
                          <tr>
                            <th className="py-1.5 pr-2">Crime Category</th>
                            <th className="py-1.5 px-2 text-right">Original</th>
                            <th className="py-1.5 px-2 text-right">Simulated</th>
                            <th className="py-1.5 pl-2 text-right">Difference</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {simulationResult.probability_comparisons.map((row) => (
                            <tr key={row.crime_category}>
                              <td className="py-1.5 pr-2 font-medium text-slate-800">{row.crime_category}</td>
                              <td className="py-1.5 px-2 text-right font-mono text-slate-600">
                                {Number(row.original_probability_percentage).toFixed(2)}%
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono font-semibold text-slate-900">
                                {Number(row.simulated_probability_percentage).toFixed(2)}%
                              </td>
                              <td
                                className={`py-1.5 pl-2 text-right font-mono font-semibold ${
                                  row.delta_percentage_points > 0
                                    ? 'text-emerald-700'
                                    : row.delta_percentage_points < 0
                                      ? 'text-rose-600'
                                      : 'text-slate-400'
                                }`}
                              >
                                {row.delta_percentage_points >= 0 ? '+' : ''}
                                {Number(row.delta_percentage_points).toFixed(2)} pp
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* All-Zero & Historical-Range Interpretability Warnings */}
              {simulationResult?.all_zero_scenario && (
                <div
                  role="status"
                  className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2"
                >
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>All-Zero Simulated Crime Counts:</strong> All six hypothetical crime counts are set to{' '}
                    <code>0</code>. Dependent crime ratios are evaluated safely as <code>0.0</code>, and the model
                    responds using its historical location/year splits under an all-zero count vector.
                  </p>
                </div>
              )}

              {Array.isArray(simulationResult?.historical_range_warnings) &&
                simulationResult.historical_range_warnings.length > 0 && (
                  <div
                    role="status"
                    className="rounded-lg border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-950 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 font-semibold text-sky-900">
                      <AlertTriangle className="h-4 w-4 text-sky-600 shrink-0" />
                      <span>
                        Historical-Range Warning ({simulationResult.historical_range_warnings.length}{' '}
                        {simulationResult.historical_range_warnings.length === 1 ? 'feature' : 'features'} above observed district range)
                      </span>
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-[11px] text-sky-900/90 leading-relaxed">
                      {simulationResult.historical_range_warnings.map((w) => (
                        <li key={w.feature}>{w.message}</li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-sky-800/80">
                      Note: This is a descriptive historical-range check against observed 2001–2012 counts for{' '}
                      <strong>{district}</strong>, not a statistically validated out-of-distribution detector. Valid
                      hypothetical inputs are still evaluated normally.
                    </p>
                  </div>
                )}

              {/* Hypothetical Scenario Disclaimer */}
              <div className="space-y-2">
                {simulationResult?.methodology_note && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-600 flex items-start gap-2">
                    <Info className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong className="text-slate-800">Simulation Method:</strong> {simulationResult.methodology_note}
                    </p>
                  </div>
                )}
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-950 flex items-start gap-2">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-amber-900">Hypothetical Scenario Disclaimer:</strong>{' '}
                    {simulationResult?.disclaimer ||
                      'What-if simulations show hypothetical responses of the historical NCRB (2001–2012) Random Forest model. Output probabilities are ensemble leaf proportions and are not necessarily calibrated real-world probabilities. Simulations do not represent causal effects or real-world future crime forecasts and are never saved to your prediction history.'}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
