import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Info,
  ArrowDown,
  ArrowUp,
} from 'lucide-react';
import { Button } from './ui/Button';
import { Badge } from './ui/Badge';
import { explainCrimePrediction } from '../services/apiService';

/**
 * Expandable "Understand This Prediction" panel showing read-only local
 * input sensitivity analysis for the current prediction result.
 */
export function PredictionExplanationPanel({
  state,
  district,
  inputYear,
  predictedCrime,
  onExplanationLoaded,
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [explanation, setExplanation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Reset explanation state whenever the underlying prediction changes
  useEffect(() => {
    reqIdRef.current += 1;
    setIsExpanded(false);
    setExplanation(null);
    onExplanationLoaded?.(null);
    setError(null);
    setIsLoading(false);
  }, [state, district, inputYear, predictedCrime, onExplanationLoaded]);

  const fetchExplanation = async () => {
    const reqId = ++reqIdRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const data = await explainCrimePrediction({
        state,
        district,
        year: inputYear,
      });
      if (!isMountedRef.current || reqId !== reqIdRef.current) return;
      setExplanation(data);
      onExplanationLoaded?.(data);
    } catch (err) {
      if (!isMountedRef.current || reqId !== reqIdRef.current) return;
      setError(err.message || 'Unable to compute local input sensitivity explanation.');
    } finally {
      if (isMountedRef.current && reqId === reqIdRef.current) {
        setIsLoading(false);
      }
    }
  };

  const handleToggle = () => {
    const nextExpanded = !isExpanded;
    setIsExpanded(nextExpanded);
    if (nextExpanded && !explanation && !isLoading) {
      fetchExplanation();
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
            <HelpCircle className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">Understand This Prediction</div>
            <div className="text-[11px] text-slate-500">
              Inspect how sensitive this forecast is to changes in historical crime counts
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="default" className="hidden sm:inline-flex text-[10px]">
            Input Sensitivity
          </Badge>
          {isExpanded ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="border-t border-slate-100 p-4 sm:p-5 space-y-4 bg-slate-50/40">
          {isLoading && (
            <div className="flex items-center justify-center gap-2.5 py-6 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
              <span>Running local input sensitivity perturbations on the trained model...</span>
            </div>
          )}

          {!isLoading && error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchExplanation}
                className="text-xs border-rose-300 text-rose-900 hover:bg-rose-100 self-start sm:self-auto"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {!isLoading && !error && explanation && Array.isArray(explanation.sensitivities) && explanation.sensitivities.length === 0 && (
            <div className="py-4 text-center text-xs text-slate-500">
              No sensitivity breakdown is available for this historical input.
            </div>
          )}

          {!isLoading && !error && explanation && Array.isArray(explanation.sensitivities) && explanation.sensitivities.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-800">
                  Baseline Confidence for{' '}
                  <span className="text-brand-700">{explanation.predicted_crime}</span>:{' '}
                  <span className="font-mono">{Number(explanation.baseline_confidence_percentage).toFixed(2)}%</span>
                </span>
                <span className="text-[11px] text-slate-500">
                  {explanation.perturbed_samples_evaluated} simulated perturbations • Read-only (not saved to history)
                </span>
              </div>

              <div className="space-y-2.5">
                {explanation.sensitivities.map((item) => (
                  <div
                    key={item.feature}
                    className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{item.label}</span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          Baseline: {Number(item.baseline_count).toLocaleString()}
                        </span>
                        {item.flips_prediction && (
                          <Badge variant="warning" className="text-[10px] py-0 px-1.5">
                            Flips to {item.flipped_to_category}
                          </Badge>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600">
                        Max shift: <span className="font-mono text-brand-700">{Number(item.max_abs_delta).toFixed(2)} pp</span>
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{item.summary}</p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                      <div className="flex items-center justify-between rounded-md bg-slate-50 border border-slate-100 px-2.5 py-1.5">
                        <span className="flex items-center gap-1 text-slate-600">
                          <ArrowDown className="h-3 w-3 text-slate-400" />
                          <span>Decrease ({item.decrease_label})</span>
                        </span>
                        <span className="font-mono font-semibold text-slate-800">
                          {Number(item.decreased_probability_percentage).toFixed(2)}%{' '}
                          <span className={item.delta_on_decrease < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                            ({item.delta_on_decrease >= 0 ? '+' : ''}
                            {Number(item.delta_on_decrease).toFixed(2)} pp)
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between rounded-md bg-slate-50 border border-slate-100 px-2.5 py-1.5">
                        <span className="flex items-center gap-1 text-slate-600">
                          <ArrowUp className="h-3 w-3 text-slate-400" />
                          <span>Increase ({item.increase_label})</span>
                        </span>
                        <span className="font-mono font-semibold text-slate-800">
                          {Number(item.increased_probability_percentage).toFixed(2)}%{' '}
                          <span className={item.delta_on_increase < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                            ({item.delta_on_increase >= 0 ? '+' : ''}
                            {Number(item.delta_on_increase).toFixed(2)} pp)
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-600 flex items-start gap-2">
                <Info className="h-3.5 w-3.5 text-brand-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong className="text-slate-800">Methodology &amp; Limitations:</strong>{' '}
                  {explanation.methodology_note}
                </p>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
