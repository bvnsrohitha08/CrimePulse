import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  BrainCircuit,
  Sparkles,
  MapPin,
  Calendar,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { PredictionExplanationPanel } from '../components/PredictionExplanationPanel';
import { WhatIfSimulatorPanel } from '../components/WhatIfSimulatorPanel';
import { ReportExportControls } from '../components/ui/ReportExportControls';
import { buildPredictionReportPayload } from '../utils/reportSanitizer';
import { downloadPredictionPdf } from '../utils/pdfReportGenerator';
import { downloadPredictionExcel } from '../utils/excelReportGenerator';
import { useAuth } from '../hooks/useAuth';
import { predictCrime, getAnalyticsMetadata, ApiError } from '../services/apiService';
import { validatePredictionForm } from '../utils/validation';
import {
  applyStateSelection,
  applyDistrictSelection,
  getTargetYear,
  isPredictionSelectionValid,
} from '../utils/predictionSelection';
import { filterSelectableDistricts } from '../utils/analyticsState';

export function Predict() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Monotonic request IDs to discard stale metadata responses on rapid changes
  const statesReqIdRef = useRef(0);
  const districtsReqIdRef = useRef(0);
  const yearsReqIdRef = useRef(0);

  // Form inputs state (exact NCRB dataset identifiers)
  const [formData, setFormData] = useState({
    state: '',
    district: '',
    year: '',
  });

  // Dependent metadata options state
  const [states, setStates] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [availableYears, setAvailableYears] = useState([]);
  const [excludedAggDistricts, setExcludedAggDistricts] = useState([]);

  const [isLoadingStates, setIsLoadingStates] = useState(true);
  const [isLoadingDistricts, setIsLoadingDistricts] = useState(false);
  const [isLoadingYears, setIsLoadingYears] = useState(false);
  const [optionsError, setOptionsError] = useState(null);

  // Submission UI state
  const [errors, setErrors] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [result, setResult] = useState(null);

  // Optional loaded XAI / What-if data for user-initiated report exports (never silently refetched)
  const [loadedExplanation, setLoadedExplanation] = useState(null);
  const [loadedSimulation, setLoadedSimulation] = useState(null);
  const [hasCustomSimulation, setHasCustomSimulation] = useState(false);
  const [includeSimulationInReport, setIncludeSimulationInReport] = useState(false);

  const handleExplanationLoaded = useCallback((data) => {
    setLoadedExplanation(data);
  }, []);

  const handleSimulationChange = useCallback((simData, isCustom) => {
    setLoadedSimulation(simData);
    setHasCustomSimulation(Boolean(isCustom));
    if (!isCustom) {
      setIncludeSimulationInReport(false);
    }
  }, []);

  const buildCurrentPredictionPayload = () =>
    buildPredictionReportPayload({
      prediction: result,
      explanation: loadedExplanation,
      simulation: loadedSimulation,
      includeSimulation: Boolean(includeSimulationInReport && hasCustomSimulation && loadedSimulation),
    });

  const handleExportPredictionPdf = async () => {
    const payload = buildCurrentPredictionPayload();
    return downloadPredictionPdf(payload);
  };

  const handleExportPredictionExcel = async () => {
    const payload = buildCurrentPredictionPayload();
    return downloadPredictionExcel(payload);
  };

  // Load valid prediction-eligible states on mount
  const loadStates = useCallback(async () => {
    const reqId = ++statesReqIdRef.current;
    setIsLoadingStates(true);
    setOptionsError(null);
    try {
      const data = await getAnalyticsMetadata({ prediction_only: true });
      if (!isMountedRef.current || reqId !== statesReqIdRef.current) return;
      setStates(data.states || []);
      setExcludedAggDistricts(data.excluded_aggregate_districts || []);
    } catch (err) {
      if (!isMountedRef.current || reqId !== statesReqIdRef.current) return;
      setOptionsError(err.message || 'Failed to load valid NCRB states for prediction.');
    } finally {
      if (isMountedRef.current && reqId === statesReqIdRef.current) {
        setIsLoadingStates(false);
      }
    }
  }, []);

  useEffect(() => {
    loadStates();
  }, [loadStates]);

  // Fetch prediction-eligible districts for a selected state
  const loadDistrictsForState = useCallback(
    async (selectedState) => {
      const reqId = ++districtsReqIdRef.current;
      // Invalidate any pending year requests whenever state changes
      yearsReqIdRef.current += 1;
      setAvailableYears([]);
      setIsLoadingYears(false);

      if (!selectedState) {
        setDistricts([]);
        setIsLoadingDistricts(false);
        return [];
      }

      setIsLoadingDistricts(true);
      setOptionsError(null);
      try {
        const data = await getAnalyticsMetadata({ state: selectedState, prediction_only: true });
        if (!isMountedRef.current || reqId !== districtsReqIdRef.current) return [];
        const cleanDistricts = filterSelectableDistricts(
          data.districts || [],
          data.excluded_aggregate_districts || excludedAggDistricts
        );
        setDistricts(cleanDistricts);
        return cleanDistricts;
      } catch (err) {
        if (!isMountedRef.current || reqId !== districtsReqIdRef.current) return [];
        setDistricts([]);
        setOptionsError(err.message || `Failed to load districts for ${selectedState}.`);
        return [];
      } finally {
        if (isMountedRef.current && reqId === districtsReqIdRef.current) {
          setIsLoadingDistricts(false);
        }
      }
    },
    [excludedAggDistricts]
  );

  // Fetch exact available historical years for a selected (state, district) pair
  const loadYearsForDistrict = useCallback(async (selectedState, selectedDistrict) => {
    const reqId = ++yearsReqIdRef.current;
    if (!selectedState || !selectedDistrict) {
      setAvailableYears([]);
      setIsLoadingYears(false);
      return [];
    }

    setIsLoadingYears(true);
    setOptionsError(null);
    try {
      const data = await getAnalyticsMetadata({
        state: selectedState,
        district: selectedDistrict,
        prediction_only: true,
      });
      if (!isMountedRef.current || reqId !== yearsReqIdRef.current) return [];
      const yrs = Array.isArray(data.available_years) ? data.available_years : [];
      setAvailableYears(yrs);
      return yrs;
    } catch (err) {
      if (!isMountedRef.current || reqId !== yearsReqIdRef.current) return [];
      setAvailableYears([]);
      setOptionsError(err.message || `Failed to load available years for ${selectedDistrict}.`);
      return [];
    } finally {
      if (isMountedRef.current && reqId === yearsReqIdRef.current) {
        setIsLoadingYears(false);
      }
    }
  }, []);

  const handleStateChange = (nextState) => {
    setFormData((prev) => applyStateSelection(prev, nextState));
    setErrors({});
    setApiError(null);
    setResult(null);
    loadDistrictsForState(nextState);
  };

  const handleDistrictChange = (nextDistrict) => {
    setFormData((prev) => applyDistrictSelection(prev, nextDistrict));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.district;
      delete next.year;
      return next;
    });
    setApiError(null);
    setResult(null);
    loadYearsForDistrict(formData.state, nextDistrict);
  };

  const handleYearChange = (nextYear) => {
    setFormData((prev) => ({ ...prev, year: nextYear }));
    if (errors.year) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.year;
        return next;
      });
    }
    if (apiError) setApiError(null);
  };

  // Quick sample loader for evaluator convenience (ANDHRA PRADESH / ADILABAD / 2011)
  const handleLoadSample = async () => {
    const sampleState = 'ANDHRA PRADESH';
    const sampleDistrict = 'ADILABAD';
    const sampleYear = '2011';

    setErrors({});
    setApiError(null);
    setResult(null);
    setFormData({ state: sampleState, district: '', year: '' });

    const loadedDistricts = await loadDistrictsForState(sampleState);
    if (!isMountedRef.current || !loadedDistricts.includes(sampleDistrict)) return;

    setFormData({ state: sampleState, district: sampleDistrict, year: '' });
    const loadedYears = await loadYearsForDistrict(sampleState, sampleDistrict);
    if (!isMountedRef.current || !loadedYears.includes(Number(sampleYear))) return;

    setFormData({ state: sampleState, district: sampleDistrict, year: sampleYear });
  };

  const handleReset = () => {
    districtsReqIdRef.current += 1;
    yearsReqIdRef.current += 1;
    setFormData({
      state: '',
      district: '',
      year: '',
    });
    setDistricts([]);
    setAvailableYears([]);
    setIsLoadingDistricts(false);
    setIsLoadingYears(false);
    setErrors({});
    setApiError(null);
    setResult(null);
  };

  const targetYearPreview = getTargetYear(formData.year);
  const isSelectionComplete = isPredictionSelectionValid({
    state: formData.state,
    district: formData.district,
    year: formData.year,
    validStates: states,
    validDistricts: districts,
    validYears: availableYears,
  });

  const isPreSubmitTrainingWindow =
    formData.year !== '' && Number(formData.year) < 2009;
  const isPreSubmitBeyondArchive =
    formData.year !== '' && Number(formData.year) > 2011;
  const isPreSubmitAmbiguousRecord =
    formData.state === 'JAMMU & KASHMIR' &&
    formData.district === 'RAILWAYS' &&
    Number(formData.year) === 2010;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return; // Prevent duplicate submissions

    // Validate form parameters & exact dataset membership
    const validation = validatePredictionForm(formData);
    if (!validation.isValid || !isSelectionComplete) {
      const nextErrors = { ...validation.errors };
      if (!nextErrors.state && !states.includes(formData.state)) {
        nextErrors.state = 'Please select a valid State or Union Territory from the list.';
      }
      if (!nextErrors.district && (!formData.district || !districts.includes(formData.district))) {
        nextErrors.district = 'Please select a valid District for the chosen State.';
      }
      if (!nextErrors.year && (!formData.year || !availableYears.includes(Number(formData.year)))) {
        nextErrors.year = 'Please select an available historical observation year for this district.';
      }
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setApiError(null);
    setIsLoading(true);

    try {
      const response = await predictCrime({
        state: formData.state.trim(),
        district: formData.district.trim(),
        year: Number(formData.year),
      });

      if (isMountedRef.current) {
        setResult(response);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      if (err instanceof ApiError) {
        if (err.status === 401 && err.code === 'UNAUTHORIZED') {
          logout();
          navigate('/login', {
            state: {
              from: location,
              message: 'Your session has expired. Please sign in again to continue.',
            },
          });
          return;
        }

        // Contextual error explanation
        let friendlyMessage = err.message;
        if (err.code === 'RECORD_NOT_FOUND' || err.status === 404) {
          friendlyMessage = `No historical crime record was found for State "${formData.state}", District "${formData.district}", and Year ${formData.year}. The model requires an existing historical baseline to compute next-year forecasting.`;
        } else if (err.code === 'UNSEEN_STATE') {
          friendlyMessage = `The state "${formData.state}" was not present in the model's historical training data. Please select a State/UT from the dropdown.`;
        } else if (err.code === 'UNSEEN_DISTRICT') {
          friendlyMessage = `The district "${formData.district}" was not present in the model's historical training data. Please select an eligible district from the dropdown.`;
        }

        setApiError({
          code: err.code,
          status: err.status,
          message: friendlyMessage,
        });
      } else {
        setApiError({
          code: 'UNEXPECTED_ERROR',
          status: 500,
          message: 'An unexpected error occurred while processing the prediction.',
        });
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Badge variant="primary">Prediction Console</Badge>
          <span className="text-xs text-slate-400">•</span>
          <span className="text-xs font-medium text-slate-500">Authenticated ML Pipeline</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Historical Crime Pattern Forecasting
        </h1>
        <p className="text-sm text-slate-500 mt-1 max-w-3xl leading-relaxed">
          Analyze historical NCRB district-wise IPC crime data (2001–2012) to forecast the dominant
          crime category for the next historical year (Input Year + 1) using our pre-trained Random
          Forest model. This tool performs historical pattern classification and does not predict
          present-day crime conditions.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Input Parameters Form Card */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle>Forecast Input Parameters</CardTitle>
                  <CardDescription>
                    Select a historical State/UT, District, and available observation year from the NCRB archive.
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLoadSample}
                  type="button"
                  disabled={isLoading || isLoadingStates}
                  className="text-xs self-start sm:self-auto"
                >
                  <Sparkles className="h-3.5 w-3.5 text-brand-600" />
                  <span>Load Sample (Andhra Pradesh, 2011)</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {/* Options loading failure alert */}
              {optionsError && (
                <div
                  role="alert"
                  className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                    <span>{optionsError}</span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={loadStates}
                    className="text-xs border-rose-300 text-rose-900 hover:bg-rose-100 self-start sm:self-auto shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry</span>
                  </Button>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {/* Searchable State Selector */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="predict-state-input"
                    className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                  >
                    <MapPin className="h-3.5 w-3.5 text-slate-500" />
                    State / Union Territory
                  </label>
                  <SearchableSelect
                    id="predict-state-input"
                    options={states}
                    value={formData.state}
                    onChange={handleStateChange}
                    placeholder="Search State or Union Territory (e.g. ANDHRA PRADESH)..."
                    disabled={isLoading || isLoadingStates}
                    isLoading={isLoadingStates}
                    emptyMessage="No matching historical State or Union Territory found."
                    hasError={!!errors.state}
                    ariaDescribedBy={errors.state ? 'state-error' : undefined}
                    ariaLabel="State or Union Territory"
                  />
                  {errors.state ? (
                    <p id="state-error" role="alert" className="text-xs text-rose-600 font-medium">
                      {errors.state}
                    </p>
                  ) : (
                    <span className="text-[11px] text-slate-400 block">
                      Historical NCRB State/UT boundaries (2001–2012, pre-2014). {states.length > 0 ? `${states.length} eligible states available.` : ''}
                    </span>
                  )}
                </div>

                {/* Dependent Searchable District Selector */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="predict-district-input"
                    className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                  >
                    <MapPin className="h-3.5 w-3.5 text-slate-500" />
                    District
                  </label>
                  <SearchableSelect
                    id="predict-district-input"
                    options={districts}
                    value={formData.district}
                    onChange={handleDistrictChange}
                    placeholder={
                      formData.state
                        ? `Search eligible district in ${formData.state}...`
                        : 'Select a State / UT first...'
                    }
                    disabled={isLoading || !formData.state || isLoadingDistricts}
                    isLoading={isLoadingDistricts}
                    emptyMessage={
                      formData.state
                        ? `No matching eligible district in ${formData.state}.`
                        : 'Select a State first.'
                    }
                    hasError={!!errors.district}
                    ariaDescribedBy={errors.district ? 'district-error' : undefined}
                    ariaLabel="District"
                  />
                  {errors.district ? (
                    <p id="district-error" role="alert" className="text-xs text-rose-600 font-medium">
                      {errors.district}
                    </p>
                  ) : (
                    <span className="text-[11px] text-slate-400 block">
                      {!formData.state
                        ? 'Disabled until a State/UT is selected.'
                        : isLoadingDistricts
                          ? 'Loading model-eligible historical districts...'
                          : `${districts.length} model-eligible historical districts in ${formData.state} (aggregate totals excluded).`}
                    </span>
                  )}
                </div>

                {/* Dynamic Available Historical Year Selector */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="predict-year-input"
                      className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                    >
                      <Calendar className="h-3.5 w-3.5 text-slate-500" />
                      Historical Observation Year
                    </label>
                    {targetYearPreview && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 border border-brand-200 px-2.5 py-0.5 text-[11px] font-semibold text-brand-800">
                        <span>Input {formData.year}</span>
                        <ArrowRight className="h-3 w-3 text-brand-600" />
                        <span>Target {targetYearPreview}</span>
                      </span>
                    )}
                  </div>

                  <div className="relative">
                    <select
                      id="predict-year-input"
                      value={formData.year}
                      onChange={(e) => handleYearChange(e.target.value)}
                      disabled={
                        isLoading || !formData.district || isLoadingYears || availableYears.length === 0
                      }
                      aria-invalid={!!errors.year}
                      aria-describedby={errors.year ? 'year-error' : undefined}
                      className={`flex h-10 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:border-brand-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 transition-shadow ${
                        errors.year ? 'border-rose-400 focus-visible:ring-rose-500' : 'border-slate-300'
                      }`}
                    >
                      <option value="">
                        {!formData.district
                          ? 'Select a District first...'
                          : isLoadingYears
                            ? 'Loading available years...'
                            : availableYears.length === 0
                              ? 'No historical years available'
                              : 'Select an available historical year...'}
                      </option>
                      {availableYears.map((yr) => (
                        <option key={yr} value={String(yr)}>
                          {yr} (Forecasts Target Year {yr + 1})
                        </option>
                      ))}
                    </select>
                  </div>

                  {errors.year ? (
                    <p id="year-error" role="alert" className="text-xs text-rose-600 font-medium">
                      {errors.year}
                    </p>
                  ) : (
                    <span className="text-[11px] text-slate-400 block">
                      {!formData.district
                        ? 'Displays only historical years recorded for the selected State and District.'
                        : isLoadingYears
                          ? 'Retrieving available historical observation years...'
                          : `${availableYears.length} recorded historical years available (${availableYears[0] ?? '-'}–${availableYears[availableYears.length - 1] ?? '-'}). Model evaluation covers input years 2009–2011.`}
                    </span>
                  )}
                </div>

                {/* Pre-submission historical scope & duplicate-record advisories */}
                {isPreSubmitTrainingWindow && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Training-Window Input:</strong> Input year {formData.year} (target year {targetYearPreview}) falls inside the model&apos;s historical training split (input years 2001–2008), not the independently held-out evaluation split (2009–2011 → 2010–2012).
                    </p>
                  </div>
                )}

                {isPreSubmitBeyondArchive && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Beyond Evaluated Test Window:</strong> Selecting input year {formData.year} forecasts target year {targetYearPreview}, which lies beyond the held-out historical evaluation split (input years 2009–2011 → target years 2010–2012) and is not independently evaluated against NCRB outcomes.
                    </p>
                  </div>
                )}

                {isPreSubmitAmbiguousRecord && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Known Source Record Ambiguity:</strong> The NCRB 2010 dataset contains two separate records for <code>JAMMU &amp; KASHMIR</code> / <code>RAILWAYS</code> / <code>2010</code>. The predictor deterministically evaluates the first matching record.
                    </p>
                  </div>
                )}

                {/* API Error Alert Area */}
                {apiError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 space-y-1"
                  >
                    <div className="flex items-center gap-2 font-semibold text-rose-900">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        {apiError.code === 'RECORD_NOT_FOUND'
                          ? 'Historical Record Unavailable'
                          : 'Prediction Request Failed'}
                      </span>
                    </div>
                    <p className="leading-relaxed pl-6">{apiError.message}</p>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="pt-4 border-t border-slate-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleReset}
                    disabled={isLoading}
                    className="w-full sm:w-auto text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Clear Form</span>
                  </Button>

                  <Button
                    type="submit"
                    variant="primary"
                    disabled={isLoading || !isSelectionComplete}
                    className="w-full sm:w-auto text-sm"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Processing Prediction...</span>
                      </>
                    ) : (
                      <>
                        <BrainCircuit className="h-4 w-4" />
                        <span>Execute Prediction</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Model Specs Card */}
        <div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <BrainCircuit className="h-4 w-4 text-brand-600" />
                Inference Engine Specs
              </CardTitle>
              <CardDescription>Architecture & configuration</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Algorithm</span>
                <span className="font-semibold text-slate-800">Random Forest</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Estimators</span>
                <span className="font-semibold text-slate-800">300 Trees</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Max Tree Depth</span>
                <span className="font-semibold text-slate-800">15</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Input Feature Count</span>
                <span className="font-semibold text-slate-800">15 Features</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Target Categories</span>
                <span className="font-semibold text-slate-800">6 Major Crime Classes</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-500">Historical Archive</span>
                <span className="font-semibold text-slate-800">NCRB IPC (2001–2012)</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Prediction Result Section */}
      {result && (
        <div className="space-y-6 pt-2">
          {/* Main Result Card */}
          <Card className="border-brand-200 bg-gradient-to-br from-white to-brand-50/30 shadow-md">
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="success">Classification Successful</Badge>
                    {result.analysis_id && (
                      <Badge variant="default" className="font-mono text-[10px]">
                        ID: {result.analysis_id}
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="text-xl sm:text-2xl text-slate-900">
                    Forecast Analysis Results
                  </CardTitle>
                </div>
                <div className="flex flex-col sm:items-end gap-2">
                  <div className="text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{result.state}</span> • {result.district}
                  </div>
                  <ReportExportControls
                    onExportPdf={handleExportPredictionPdf}
                    onExportExcel={handleExportPredictionExcel}
                    disabled={!result || !result.predicted_crime}
                    disabledReason="Complete a prediction first to export reports."
                  />
                  {hasCustomSimulation && loadedSimulation && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeSimulationInReport}
                        onChange={(e) => setIncludeSimulationInReport(e.target.checked)}
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                      <span>Include current hypothetical What-if simulation in export</span>
                    </label>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-6">
              {/* Highlight Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Predicted Crime Category */}
                <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-4 space-y-1 sm:col-span-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-brand-700 block">
                    Predicted Dominant Crime Category
                  </span>
                  <div className="text-2xl sm:text-3xl font-extrabold text-brand-900 tracking-tight">
                    {result.predicted_crime}
                  </div>
                  <p className="text-xs text-brand-700/80 pt-1">
                    Forecasted for Target Year{' '}
                    <span className="font-bold text-brand-900">{result.target_year}</span> based on{' '}
                    <span className="font-bold text-brand-900">{result.input_year}</span> historical baseline.
                  </p>
                </div>

                {/* Model Classification Confidence */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 block">
                    Model Classification Confidence
                  </span>
                  <div className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                    {typeof result.confidence_percentage === 'number'
                      ? `${result.confidence_percentage.toFixed(2)}%`
                      : `${result.confidence_percentage}%`}
                  </div>
                  <p className="text-[11px] text-slate-500 pt-1">
                    Random Forest ensemble leaf proportion (not necessarily a calibrated real-world probability).
                  </p>
                </div>
              </div>

              {/* Temporal & Spatial Parameters Overview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-400 block font-medium">State / UT</span>
                  <span className="font-semibold text-slate-800">{result.state}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">District</span>
                  <span className="font-semibold text-slate-800">{result.district}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Input Year (N)</span>
                  <span className="font-semibold text-slate-800">{result.input_year}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Target Forecast (N+1)</span>
                  <span className="font-semibold text-slate-800">{result.target_year}</span>
                </div>
              </div>

              {/* Multi-Class Probability Distribution */}
              {Array.isArray(result.probabilities) && result.probabilities.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <span>Category Probability Distribution</span>
                      <span className="text-xs font-normal text-slate-500">
                        ({result.probabilities.length} Target Classes)
                      </span>
                    </h4>
                    <span className="text-[11px] text-slate-400">Class Percentage</span>
                  </div>

                  <div className="space-y-2.5">
                    {result.probabilities.map((item) => {
                      const isDominant = item.crime_category === result.predicted_crime;
                      const percentage =
                        typeof item.probability_percentage === 'number'
                          ? item.probability_percentage
                          : parseFloat(item.probability_percentage) || 0;

                      return (
                        <div
                          key={item.crime_category}
                          className={`p-3 rounded-lg border transition-all ${
                            isDominant
                              ? 'border-brand-300 bg-brand-50/50 shadow-sm'
                              : 'border-slate-100 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                            <span className="flex items-center gap-2 text-slate-800">
                              {isDominant && (
                                <CheckCircle2 className="h-3.5 w-3.5 text-brand-600 shrink-0" />
                              )}
                              <span className={isDominant ? 'font-bold text-brand-900' : ''}>
                                {item.crime_category}
                              </span>
                              {isDominant && (
                                <Badge variant="primary" className="text-[10px] py-0 px-1.5">
                                  Dominant
                                </Badge>
                              )}
                            </span>
                            <span
                              className={`font-mono text-xs ${
                                isDominant ? 'font-bold text-brand-800' : 'text-slate-600'
                              }`}
                            >
                              {percentage.toFixed(2)}%
                            </span>
                          </div>

                          {/* CSS Accessible Horizontal Bar Chart */}
                          <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                isDominant ? 'bg-brand-600' : 'bg-slate-400'
                              }`}
                              style={{ width: `${Math.max(percentage, 0.5)}%` }}
                              role="progressbar"
                              aria-valuenow={percentage}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`${item.crime_category} probability: ${percentage.toFixed(2)}%`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Expandable Local Input Sensitivity Explanation */}
              <PredictionExplanationPanel
                state={result.state}
                district={result.district}
                inputYear={result.input_year}
                predictedCrime={result.predicted_crime}
                onExplanationLoaded={handleExplanationLoaded}
              />

              {/* Expandable What-if Prediction Simulator */}
              <WhatIfSimulatorPanel
                state={result.state}
                district={result.district}
                inputYear={result.input_year}
                targetYear={result.target_year}
                predictedCrime={result.predicted_crime}
                confidencePercentage={result.confidence_percentage}
                onSimulationChange={handleSimulationChange}
              />

              {/* Conditional Historical Scope & Known Ambiguity Advisories */}
              {Number(result.input_year) < 2009 && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/80 p-3.5 text-xs text-sky-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Training-Window Input (Not Independently Evaluated):</strong> Input year {result.input_year} (target year{' '}
                    {result.target_year}) falls within the model&apos;s historical training split (input years 2001–2008), rather than the independently held-out evaluation split (input years 2009–2011 → target years 2010–2012).
                  </p>
                </div>
              )}

              {Number(result.input_year) > 2011 && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/80 p-3.5 text-xs text-sky-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Beyond Evaluated Test Window:</strong> Input year {result.input_year} forecasts target year{' '}
                    {result.target_year}, which lies beyond the held-out historical evaluation split (input years 2009–2011 → target years 2010–2012) and was not empirically verified against ground-truth NCRB outcomes.
                  </p>
                </div>
              )}

              {String(result.state || '').toUpperCase() === 'JAMMU & KASHMIR' &&
                String(result.district || '').toUpperCase() === 'RAILWAYS' &&
                Number(result.input_year) === 2010 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Known Source Record Ambiguity:</strong> The historical NCRB 2010 dataset contains two distinct records for{' '}
                      <code>JAMMU &amp; KASHMIR</code> / <code>RAILWAYS</code> / <code>2010</code>. To preserve the original trained model contract, the predictor deterministically evaluates the first matching source record.
                    </p>
                  </div>
                )}

              {/* Responsible Interpretation & Ethical Disclaimer */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5 text-amber-950 text-xs space-y-2 mt-4">
                <div className="flex items-center gap-2 font-semibold text-amber-900 text-sm">
                  <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Responsible Interpretation & Model Advisory</span>
                </div>
                <ul className="space-y-1.5 text-amber-800/90 list-disc list-inside leading-relaxed text-[11px] sm:text-xs">
                  <li>
                    <strong className="text-amber-950">Historical Model Classification:</strong> The output
                    reflects a statistical classification derived from historical district-wise crime data and does not
                    constitute a guarantee, certainty, or live report of future real-world crime events.
                  </li>
                  <li>
                    <strong className="text-amber-950">Model Confidence Metric:</strong> The reported
                    output probabilities describe the Random Forest classifier&apos;s ensemble decision leaf
                    proportions for this feature vector and are not necessarily calibrated real-world
                    probabilities that a crime will occur.
                  </li>
                  <li>
                    <strong className="text-amber-950">Non-Discriminatory Use:</strong> This prediction is
                    designed strictly for academic research and spatial trend analytics. It must not be
                    used as the sole basis for decisions regarding individuals, communities, or law
                    enforcement profiling.
                  </li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
