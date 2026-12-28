import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import {
  TrendingUp,
  BarChart3,
  GitCompare,
  Boxes,
  Activity,
  Grid3X3,
  Map as MapIcon,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Database,
  Info,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { ReportExportControls } from '../components/ui/ReportExportControls';
import { AnalyticsFilterBar } from '../components/analytics/AnalyticsFilterBar';
import { buildAnalyticsReportPayload } from '../utils/reportSanitizer';
import { downloadAnalyticsPdf } from '../utils/pdfReportGenerator';
import { downloadAnalyticsExcel } from '../utils/excelReportGenerator';
import { TrendsSection } from '../components/analytics/TrendsSection';
import { CategoryDistributionSection } from '../components/analytics/CategoryDistributionSection';
import { ComparisonSection } from '../components/analytics/ComparisonSection';
import { OlapSection } from '../components/analytics/OlapSection';
import { AnomalyDetectionSection } from '../components/analytics/AnomalyDetectionSection';
import {
  CorrelationAnalysisSection,
  DEFAULT_CORRELATION_CATEGORIES,
} from '../components/analytics/CorrelationAnalysisSection';
import { ModelEvaluationSection } from '../components/analytics/ModelEvaluationSection';

const CrimeHeatmapSection = lazy(() =>
  import('../components/analytics/CrimeHeatmapSection')
);

import {
  getAnalyticsMetadata,
  getAnalyticsTrends,
  getAnalyticsCategoryDistribution,
  getAnalyticsComparison,
  getAnalyticsOlap,
  getAnalyticsAnomalies,
  getAnalyticsCorrelation,
  getAnalyticsHeatmap,
  getAnalyticsModelEvaluation,
} from '../services/apiService';
import {
  buildTrendsFilterKey,
  buildDistributionFilterKey,
  buildAnomaliesFilterKey,
  buildCorrelationFilterKey,
  buildHeatmapFilterKey,
  shouldAutoFetchTab,
  filterSelectableDistricts,
} from '../utils/analyticsState';

const TABS = [
  { id: 'trends', label: 'Historical Trends', icon: TrendingUp },
  { id: 'distribution', label: 'Category Distribution', icon: BarChart3 },
  { id: 'heatmap', label: 'Crime Heatmap', icon: MapIcon },
  { id: 'comparison', label: 'State & District Comparison', icon: GitCompare },
  { id: 'olap', label: 'OLAP Explorer', icon: Boxes },
  { id: 'anomalies', label: 'Anomaly Detection', icon: Activity },
  { id: 'correlation', label: 'Correlation Analysis', icon: Grid3X3 },
  { id: 'evaluation', label: 'Model Evaluation', icon: ShieldCheck },
];

export function Analytics() {
  const [activeTab, setActiveTab] = useState('trends');
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Monotonic request IDs to discard stale responses and prevent race conditions
  const metadataReqIdRef = useRef(0);
  const districtsReqIdRef = useRef(0);
  const trendsReqIdRef = useRef(0);
  const distReqIdRef = useRef(0);
  const comparisonReqIdRef = useRef(0);
  const olapReqIdRef = useRef(0);
  const anomaliesReqIdRef = useRef(0);
  const correlationReqIdRef = useRef(0);
  const heatmapReqIdRef = useRef(0);
  const modelEvalReqIdRef = useRef(0);

  // In-flight deduplication refs
  const trendsInFlightKeyRef = useRef(null);
  const distInFlightKeyRef = useRef(null);
  const anomaliesInFlightKeyRef = useRef(null);
  const correlationInFlightKeyRef = useRef(null);
  const heatmapInFlightKeyRef = useRef(null);
  const modelEvalInFlightRef = useRef(false);

  // Metadata state
  const [metadata, setMetadata] = useState(null);
  const [districts, setDistricts] = useState([]);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(true);
  const [isLoadingDistricts, setIsLoadingDistricts] = useState(false);
  const [metadataError, setMetadataError] = useState(null);

  // Filter Form State (staged inputs)
  const [filters, setFilters] = useState({
    startYear: 2001,
    endYear: 2012,
    state: '',
    district: '',
    category: 'TOTAL IPC CRIMES',
  });

  // Applied Filters State (active query parameters)
  const [appliedFilters, setAppliedFilters] = useState({
    startYear: 2001,
    endYear: 2012,
    state: '',
    district: '',
    category: 'TOTAL IPC CRIMES',
  });

  const [isApplyingFilters, setIsApplyingFilters] = useState(false);

  // Tab data states + filter-associated cache keys
  // 1. Trends
  const [trendsData, setTrendsData] = useState(null);
  const [trendsCacheKey, setTrendsCacheKey] = useState(null);
  const [isLoadingTrends, setIsLoadingTrends] = useState(false);
  const [trendsError, setTrendsError] = useState(null);

  // 2. Category Distribution
  const [distYear, setDistYear] = useState(2012);
  const [distIncludeSummaries, setDistIncludeSummaries] = useState(false);
  const [categoryDistData, setCategoryDistData] = useState(null);
  const [distCacheKey, setDistCacheKey] = useState(null);
  const [isLoadingDist, setIsLoadingDist] = useState(false);
  const [distError, setDistError] = useState(null);

  // 3. Comparison
  const [comparisonData, setComparisonData] = useState(null);
  const [isLoadingComparison, setIsLoadingComparison] = useState(false);
  const [comparisonError, setComparisonError] = useState(null);

  // 4. OLAP
  const [olapData, setOlapData] = useState(null);
  const [isLoadingOlap, setIsLoadingOlap] = useState(false);
  const [olapError, setOlapError] = useState(null);

  // 5. Anomaly Detection
  const [anomalyDirection, setAnomalyDirection] = useState('both');
  const [anomaliesData, setAnomaliesData] = useState(null);
  const [anomaliesCacheKey, setAnomaliesCacheKey] = useState(null);
  const [isLoadingAnomalies, setIsLoadingAnomalies] = useState(false);
  const [anomaliesError, setAnomaliesError] = useState(null);

  // 6. Correlation Analysis
  const [correlationMethod, setCorrelationMethod] = useState('pearson');
  const [correlationCategories, setCorrelationCategories] = useState(DEFAULT_CORRELATION_CATEGORIES);
  const [correlationData, setCorrelationData] = useState(null);
  const [correlationCacheKey, setCorrelationCacheKey] = useState(null);
  const [isLoadingCorrelation, setIsLoadingCorrelation] = useState(false);
  const [correlationError, setCorrelationError] = useState(null);

  // 6b. Geographical Crime Heatmap
  const [heatmapMetric, setHeatmapMetric] = useState('total');
  const [heatmapData, setHeatmapData] = useState(null);
  const [heatmapCacheKey, setHeatmapCacheKey] = useState(null);
  const [isLoadingHeatmap, setIsLoadingHeatmap] = useState(false);
  const [heatmapError, setHeatmapError] = useState(null);

  // 7. Model Evaluation
  const [modelEvalData, setModelEvalData] = useState(null);
  const [isLoadingModelEval, setIsLoadingModelEval] = useState(false);
  const [modelEvalError, setModelEvalError] = useState(null);

  // Load Metadata on initial mount (or explicit retry)
  const loadMetadata = useCallback(async () => {
    const reqId = ++metadataReqIdRef.current;
    setIsLoadingMetadata(true);
    setMetadataError(null);
    try {
      const data = await getAnalyticsMetadata();
      if (!isMountedRef.current || reqId !== metadataReqIdRef.current) return;

      setMetadata(data);

      const minYear = data.year_range?.min_year || 2001;
      const maxYear = data.year_range?.max_year || 2012;

      setFilters((prev) => ({
        ...prev,
        startYear: minYear,
        endYear: maxYear,
      }));
      setAppliedFilters((prev) => ({
        ...prev,
        startYear: minYear,
        endYear: maxYear,
      }));
      setDistYear(maxYear);
    } catch (err) {
      if (!isMountedRef.current || reqId !== metadataReqIdRef.current) return;
      setMetadataError(err.message || 'Failed to load historical analytics metadata.');
    } finally {
      if (isMountedRef.current && reqId === metadataReqIdRef.current) {
        setIsLoadingMetadata(false);
      }
    }
  }, []);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  // Load districts dynamically when staged state filter changes
  useEffect(() => {
    const reqId = ++districtsReqIdRef.current;
    if (!filters.state) {
      setDistricts([]);
      setIsLoadingDistricts(false);
      setFilters((prev) => (prev.district ? { ...prev, district: '' } : prev));
      return;
    }

    setIsLoadingDistricts(true);
    getAnalyticsMetadata({ state: filters.state })
      .then((data) => {
        if (!isMountedRef.current || reqId !== districtsReqIdRef.current) return;
        const cleanDistricts = filterSelectableDistricts(
          data.districts || [],
          data.excluded_aggregate_districts || metadata?.excluded_aggregate_districts || []
        );
        setDistricts(cleanDistricts);
        setIsLoadingDistricts(false);
      })
      .catch(() => {
        if (!isMountedRef.current || reqId !== districtsReqIdRef.current) return;
        setDistricts([]);
        setIsLoadingDistricts(false);
      });
  }, [filters.state, metadata?.excluded_aggregate_districts]);

  // Fetch Trends data with race-condition protection & deduplication
  const fetchTrends = useCallback(async (currentFilters, { force = false } = {}) => {
    const targetKey = buildTrendsFilterKey(currentFilters);
    if (!force && trendsInFlightKeyRef.current === targetKey) {
      return;
    }

    const reqId = ++trendsReqIdRef.current;
    trendsInFlightKeyRef.current = targetKey;
    setIsLoadingTrends(true);
    setTrendsError(null);

    try {
      const data = await getAnalyticsTrends({
        start_year: currentFilters.startYear,
        end_year: currentFilters.endYear,
        state: currentFilters.state || undefined,
        district: currentFilters.district || undefined,
        category: currentFilters.category,
      });
      if (!isMountedRef.current || reqId !== trendsReqIdRef.current) return;
      setTrendsData(data);
      setTrendsCacheKey(targetKey);
    } catch (err) {
      if (!isMountedRef.current || reqId !== trendsReqIdRef.current) return;
      setTrendsError(err.message || 'Failed to fetch historical trends.');
    } finally {
      if (reqId === trendsReqIdRef.current) {
        trendsInFlightKeyRef.current = null;
        if (isMountedRef.current) {
          setIsLoadingTrends(false);
        }
      }
    }
  }, []);

  // Fetch Category Distribution data with race-condition protection & deduplication
  const fetchCategoryDistribution = useCallback(
    async (year, currentFilters, includeSummaries, { force = false } = {}) => {
      const targetKey = buildDistributionFilterKey(year, currentFilters, includeSummaries);
      if (!force && distInFlightKeyRef.current === targetKey) {
        return;
      }

      const reqId = ++distReqIdRef.current;
      distInFlightKeyRef.current = targetKey;
      setIsLoadingDist(true);
      setDistError(null);

      try {
        const data = await getAnalyticsCategoryDistribution({
          year,
          state: currentFilters.state || undefined,
          district: currentFilters.district || undefined,
          include_summaries: includeSummaries,
        });
        if (!isMountedRef.current || reqId !== distReqIdRef.current) return;
        setCategoryDistData(data);
        setDistCacheKey(targetKey);
      } catch (err) {
        if (!isMountedRef.current || reqId !== distReqIdRef.current) return;
        setDistError(err.message || 'Failed to fetch category distribution.');
      } finally {
        if (reqId === distReqIdRef.current) {
          distInFlightKeyRef.current = null;
          if (isMountedRef.current) {
            setIsLoadingDist(false);
          }
        }
      }
    },
    []
  );

  // Fetch Comparison data
  const handleExecuteComparison = useCallback(async (params) => {
    const reqId = ++comparisonReqIdRef.current;
    setIsLoadingComparison(true);
    setComparisonError(null);
    try {
      const data = await getAnalyticsComparison(params);
      if (!isMountedRef.current || reqId !== comparisonReqIdRef.current) return;
      setComparisonData(data);
    } catch (err) {
      if (!isMountedRef.current || reqId !== comparisonReqIdRef.current) return;
      setComparisonError(err.message || 'Failed to execute comparison query.');
    } finally {
      if (isMountedRef.current && reqId === comparisonReqIdRef.current) {
        setIsLoadingComparison(false);
      }
    }
  }, []);

  // Fetch OLAP data
  const handleExecuteOlap = useCallback(async (params) => {
    const reqId = ++olapReqIdRef.current;
    setIsLoadingOlap(true);
    setOlapError(null);
    try {
      const data = await getAnalyticsOlap(params);
      if (!isMountedRef.current || reqId !== olapReqIdRef.current) return;
      setOlapData(data);
    } catch (err) {
      if (!isMountedRef.current || reqId !== olapReqIdRef.current) return;
      setOlapError(err.message || 'Failed to execute OLAP query.');
    } finally {
      if (isMountedRef.current && reqId === olapReqIdRef.current) {
        setIsLoadingOlap(false);
      }
    }
  }, []);

  // Fetch Anomaly Detection data with race-condition protection & deduplication
  const fetchAnomalies = useCallback(async (currentFilters, direction, { force = false } = {}) => {
    const targetKey = buildAnomaliesFilterKey(currentFilters, direction);
    if (!force && anomaliesInFlightKeyRef.current === targetKey) {
      return;
    }

    const reqId = ++anomaliesReqIdRef.current;
    anomaliesInFlightKeyRef.current = targetKey;
    setIsLoadingAnomalies(true);
    setAnomaliesError(null);

    try {
      const data = await getAnalyticsAnomalies({
        start_year: currentFilters.startYear,
        end_year: currentFilters.endYear,
        state: currentFilters.state || undefined,
        district: currentFilters.district || undefined,
        category: currentFilters.category,
        direction,
      });
      if (!isMountedRef.current || reqId !== anomaliesReqIdRef.current) return;
      setAnomaliesData(data);
      setAnomaliesCacheKey(targetKey);
    } catch (err) {
      if (!isMountedRef.current || reqId !== anomaliesReqIdRef.current) return;
      setAnomaliesError(err.message || 'Failed to detect historical crime anomalies.');
    } finally {
      if (reqId === anomaliesReqIdRef.current) {
        anomaliesInFlightKeyRef.current = null;
        if (isMountedRef.current) {
          setIsLoadingAnomalies(false);
        }
      }
    }
  }, []);

  // Fetch Correlation Matrix data with race-condition protection & deduplication
  const fetchCorrelation = useCallback(
    async (currentFilters, methodVal, categoriesVal, { force = false } = {}) => {
      const targetKey = buildCorrelationFilterKey(currentFilters, methodVal, categoriesVal);
      if (!force && correlationInFlightKeyRef.current === targetKey) {
        return;
      }

      const reqId = ++correlationReqIdRef.current;
      correlationInFlightKeyRef.current = targetKey;
      setIsLoadingCorrelation(true);
      setCorrelationError(null);

      try {
        const data = await getAnalyticsCorrelation({
          start_year: currentFilters.startYear,
          end_year: currentFilters.endYear,
          state: currentFilters.state || undefined,
          district: currentFilters.district || undefined,
          method: methodVal,
          categories: categoriesVal,
        });
        if (!isMountedRef.current || reqId !== correlationReqIdRef.current) return;
        setCorrelationData(data);
        setCorrelationCacheKey(targetKey);
      } catch (err) {
        if (!isMountedRef.current || reqId !== correlationReqIdRef.current) return;
        setCorrelationError(err.message || 'Failed to compute historical crime correlations.');
      } finally {
        if (reqId === correlationReqIdRef.current) {
          correlationInFlightKeyRef.current = null;
          if (isMountedRef.current) {
            setIsLoadingCorrelation(false);
          }
        }
      }
    },
    []
  );

  // Fetch State-Level Geographical Crime Heatmap with race-condition protection & deduplication
  const fetchHeatmap = useCallback(async (currentFilters, { force = false } = {}) => {
    const targetKey = buildHeatmapFilterKey(currentFilters);
    if (!force && heatmapInFlightKeyRef.current === targetKey) {
      return;
    }

    const reqId = ++heatmapReqIdRef.current;
    heatmapInFlightKeyRef.current = targetKey;
    setIsLoadingHeatmap(true);
    setHeatmapError(null);

    try {
      const data = await getAnalyticsHeatmap({
        start_year: currentFilters.startYear,
        end_year: currentFilters.endYear,
        category: currentFilters.category,
      });
      if (!isMountedRef.current || reqId !== heatmapReqIdRef.current) return;
      setHeatmapData(data);
      setHeatmapCacheKey(targetKey);
    } catch (err) {
      if (!isMountedRef.current || reqId !== heatmapReqIdRef.current) return;
      setHeatmapError(err.message || 'Failed to load geographical crime heatmap.');
    } finally {
      if (reqId === heatmapReqIdRef.current) {
        heatmapInFlightKeyRef.current = null;
        if (isMountedRef.current) {
          setIsLoadingHeatmap(false);
        }
      }
    }
  }, []);

  // Fetch Model Evaluation data (cached once loaded; explicit retry bypasses error state)
  const fetchModelEvaluation = useCallback(async ({ force = false } = {}) => {
    if (!force && (modelEvalData || modelEvalInFlightRef.current)) return;
    const reqId = ++modelEvalReqIdRef.current;
    modelEvalInFlightRef.current = true;
    setIsLoadingModelEval(true);
    setModelEvalError(null);
    try {
      const data = await getAnalyticsModelEvaluation();
      if (!isMountedRef.current || reqId !== modelEvalReqIdRef.current) return;
      setModelEvalData(data);
    } catch (err) {
      if (!isMountedRef.current || reqId !== modelEvalReqIdRef.current) return;
      setModelEvalError(err.message || 'Failed to load model evaluation data.');
    } finally {
      if (reqId === modelEvalReqIdRef.current) {
        modelEvalInFlightRef.current = false;
        if (isMountedRef.current) {
          setIsLoadingModelEval(false);
        }
      }
    }
  }, [modelEvalData]);

  // Lazy tab-on-demand loader: strictly guarded against error retry loops & stale caches
  useEffect(() => {
    if (!metadata) return;

    if (activeTab === 'trends') {
      const targetKey = buildTrendsFilterKey(appliedFilters);
      if (
        shouldAutoFetchTab({
          hasMetadata: true,
          cachedKey: trendsCacheKey,
          targetKey,
          isLoading: isLoadingTrends,
          hasError: Boolean(trendsError),
        })
      ) {
        fetchTrends(appliedFilters);
      }
    } else if (activeTab === 'distribution') {
      const targetKey = buildDistributionFilterKey(distYear, appliedFilters, distIncludeSummaries);
      if (
        shouldAutoFetchTab({
          hasMetadata: true,
          cachedKey: distCacheKey,
          targetKey,
          isLoading: isLoadingDist,
          hasError: Boolean(distError),
        })
      ) {
        fetchCategoryDistribution(distYear, appliedFilters, distIncludeSummaries);
      }
    } else if (activeTab === 'anomalies') {
      const targetKey = buildAnomaliesFilterKey(appliedFilters, anomalyDirection);
      if (
        shouldAutoFetchTab({
          hasMetadata: true,
          cachedKey: anomaliesCacheKey,
          targetKey,
          isLoading: isLoadingAnomalies,
          hasError: Boolean(anomaliesError),
        })
      ) {
        fetchAnomalies(appliedFilters, anomalyDirection);
      }
    } else if (activeTab === 'correlation') {
      const targetKey = buildCorrelationFilterKey(appliedFilters, correlationMethod, correlationCategories);
      if (
        shouldAutoFetchTab({
          hasMetadata: true,
          cachedKey: correlationCacheKey,
          targetKey,
          isLoading: isLoadingCorrelation,
          hasError: Boolean(correlationError),
        })
      ) {
        fetchCorrelation(appliedFilters, correlationMethod, correlationCategories);
      }
    } else if (activeTab === 'heatmap') {
      const targetKey = buildHeatmapFilterKey(appliedFilters);
      if (
        shouldAutoFetchTab({
          hasMetadata: true,
          cachedKey: heatmapCacheKey,
          targetKey,
          isLoading: isLoadingHeatmap,
          hasError: Boolean(heatmapError),
        })
      ) {
        fetchHeatmap(appliedFilters);
      }
    } else if (activeTab === 'evaluation') {
      if (!modelEvalData && !isLoadingModelEval && !modelEvalError) {
        fetchModelEvaluation();
      }
    }
  }, [
    activeTab,
    metadata,
    appliedFilters,
    distYear,
    distIncludeSummaries,
    anomalyDirection,
    correlationMethod,
    correlationCategories,
    trendsCacheKey,
    distCacheKey,
    anomaliesCacheKey,
    correlationCacheKey,
    heatmapCacheKey,
    modelEvalData,
    isLoadingTrends,
    isLoadingDist,
    isLoadingAnomalies,
    isLoadingCorrelation,
    isLoadingHeatmap,
    isLoadingModelEval,
    trendsError,
    distError,
    anomaliesError,
    correlationError,
    heatmapError,
    modelEvalError,
    fetchTrends,
    fetchCategoryDistribution,
    fetchAnomalies,
    fetchCorrelation,
    fetchHeatmap,
    fetchModelEvaluation,
  ]);

  // Filter change handlers
  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      ...(key === 'state' ? { district: '' } : {}),
    }));
  };

  const handleApplyFilters = async () => {
    setIsApplyingFilters(true);
    const nextFilters = { ...filters };
    setAppliedFilters(nextFilters);

    // Invalidate affected cached tab results & clear prior errors so inactive tabs
    // automatically refresh when visited, without fetching every tab simultaneously.
    const nextTrendsKey = buildTrendsFilterKey(nextFilters);
    if (trendsCacheKey !== nextTrendsKey) {
      setTrendsData(null);
      setTrendsCacheKey(null);
      setTrendsError(null);
    }

    const nextDistKey = buildDistributionFilterKey(distYear, nextFilters, distIncludeSummaries);
    if (distCacheKey !== nextDistKey) {
      setCategoryDistData(null);
      setDistCacheKey(null);
      setDistError(null);
    }

    const nextAnomKey = buildAnomaliesFilterKey(nextFilters, anomalyDirection);
    if (anomaliesCacheKey !== nextAnomKey) {
      setAnomaliesData(null);
      setAnomaliesCacheKey(null);
      setAnomaliesError(null);
    }

    const nextCorrKey = buildCorrelationFilterKey(nextFilters, correlationMethod, correlationCategories);
    if (correlationCacheKey !== nextCorrKey) {
      setCorrelationData(null);
      setCorrelationCacheKey(null);
      setCorrelationError(null);
    }

    const nextHeatmapKey = buildHeatmapFilterKey(nextFilters);
    if (heatmapCacheKey !== nextHeatmapKey) {
      setHeatmapData(null);
      setHeatmapCacheKey(null);
      setHeatmapError(null);
    }

    try {
      if (activeTab === 'trends') {
        await fetchTrends(nextFilters, { force: true });
      } else if (activeTab === 'distribution') {
        await fetchCategoryDistribution(distYear, nextFilters, distIncludeSummaries, { force: true });
      } else if (activeTab === 'anomalies') {
        await fetchAnomalies(nextFilters, anomalyDirection, { force: true });
      } else if (activeTab === 'correlation') {
        await fetchCorrelation(nextFilters, correlationMethod, correlationCategories, { force: true });
      } else if (activeTab === 'heatmap') {
        await fetchHeatmap(nextFilters, { force: true });
      }
    } finally {
      if (isMountedRef.current) {
        setIsApplyingFilters(false);
      }
    }
  };

  const handleResetFilters = () => {
    const minYear = metadata?.year_range?.min_year || 2001;
    const maxYear = metadata?.year_range?.max_year || 2012;

    const resetDefaults = {
      startYear: minYear,
      endYear: maxYear,
      state: '',
      district: '',
      category: 'TOTAL IPC CRIMES',
    };

    setFilters(resetDefaults);
    setAppliedFilters(resetDefaults);
    setDistYear(maxYear);

    // Invalidate both filter-dependent tab caches cleanly
    setTrendsData(null);
    setTrendsCacheKey(null);
    setTrendsError(null);
    setCategoryDistData(null);
    setDistCacheKey(null);
    setDistError(null);
    setAnomaliesData(null);
    setAnomaliesCacheKey(null);
    setAnomaliesError(null);
    setCorrelationData(null);
    setCorrelationCacheKey(null);
    setCorrelationError(null);
    setHeatmapData(null);
    setHeatmapCacheKey(null);
    setHeatmapError(null);

    if (activeTab === 'trends') {
      fetchTrends(resetDefaults, { force: true });
    } else if (activeTab === 'distribution') {
      fetchCategoryDistribution(maxYear, resetDefaults, distIncludeSummaries, { force: true });
    } else if (activeTab === 'anomalies') {
      fetchAnomalies(resetDefaults, anomalyDirection, { force: true });
    } else if (activeTab === 'correlation') {
      fetchCorrelation(resetDefaults, correlationMethod, correlationCategories, { force: true });
    } else if (activeTab === 'heatmap') {
      fetchHeatmap(resetDefaults, { force: true });
    }
  };

  // Synchronize clicking a state on the heatmap with the shared state filter without re-fetching all 35 states
  const handleHeatmapSelectState = (nextState) => {
    const normalized = nextState || '';
    setFilters((prev) => ({ ...prev, state: normalized, district: '' }));
    setAppliedFilters((prev) => ({ ...prev, state: normalized, district: '' }));
    setTrendsData(null);
    setTrendsCacheKey(null);
    setCategoryDistData(null);
    setDistCacheKey(null);
    setAnomaliesData(null);
    setAnomaliesCacheKey(null);
    setCorrelationData(null);
    setCorrelationCacheKey(null);
  };

  const handleAnomalyDirectionChange = (nextDirection) => {
    setAnomalyDirection(nextDirection);
    setAnomaliesError(null);
    fetchAnomalies(appliedFilters, nextDirection, { force: true });
  };

  const handleCorrelationMethodChange = (nextMethod) => {
    setCorrelationMethod(nextMethod);
    setCorrelationError(null);
    fetchCorrelation(appliedFilters, nextMethod, correlationCategories, { force: true });
  };

  const handleCorrelationCategoriesChange = (nextCategories) => {
    setCorrelationCategories(nextCategories);
    setCorrelationError(null);
    fetchCorrelation(appliedFilters, correlationMethod, nextCategories, { force: true });
  };

  const handleDistYearChange = (newYear) => {
    setDistYear(newYear);
    setDistError(null);
    fetchCategoryDistribution(newYear, appliedFilters, distIncludeSummaries, { force: true });
  };

  const handleToggleSummaries = (included) => {
    setDistIncludeSummaries(included);
    setDistError(null);
    fetchCategoryDistribution(distYear, appliedFilters, included, { force: true });
  };

  const datasetInfo = metadata?.dataset_info;
  const coverageYears =
    datasetInfo?.coverage_years ||
    `${metadata?.year_range?.min_year || 2001}–${metadata?.year_range?.max_year || 2012}`;

  // Determine whether the active tab has fresh, valid data matching current applied filters
  const getActiveTabExportContext = () => {
    if (activeTab === 'trends') {
      const fresh =
        Boolean(trendsData) &&
        trendsCacheKey === buildTrendsFilterKey(appliedFilters) &&
        !isLoadingTrends &&
        !trendsError;
      return { canExport: fresh, data: trendsData, extra: {} };
    }
    if (activeTab === 'distribution') {
      const fresh =
        Boolean(categoryDistData) &&
        distCacheKey === buildDistributionFilterKey(distYear, appliedFilters, distIncludeSummaries) &&
        !isLoadingDist &&
        !distError;
      return {
        canExport: fresh,
        data: categoryDistData,
        extra: { year: distYear, include_summaries: distIncludeSummaries },
      };
    }
    if (activeTab === 'comparison') {
      const fresh = Boolean(comparisonData) && !isLoadingComparison && !comparisonError;
      return { canExport: fresh, data: comparisonData, extra: {} };
    }
    if (activeTab === 'olap') {
      const fresh = Boolean(olapData) && !isLoadingOlap && !olapError;
      return { canExport: fresh, data: olapData, extra: {} };
    }
    if (activeTab === 'anomalies') {
      const fresh =
        Boolean(anomaliesData) &&
        anomaliesCacheKey === buildAnomaliesFilterKey(appliedFilters, anomalyDirection) &&
        !isLoadingAnomalies &&
        !anomaliesError;
      return { canExport: fresh, data: anomaliesData, extra: { direction_filter: anomalyDirection } };
    }
    if (activeTab === 'correlation') {
      const fresh =
        Boolean(correlationData) &&
        correlationCacheKey === buildCorrelationFilterKey(appliedFilters, correlationMethod, correlationCategories) &&
        !isLoadingCorrelation &&
        !correlationError;
      return {
        canExport: fresh,
        data: correlationData,
        extra: { method: correlationMethod },
      };
    }
    if (activeTab === 'evaluation') {
      const fresh = Boolean(modelEvalData) && !isLoadingModelEval && !modelEvalError;
      return { canExport: fresh, data: modelEvalData, extra: {} };
    }
    return { canExport: false, data: null, extra: {} };
  };

  const activeExportCtx = getActiveTabExportContext();

  const handleExportAnalyticsPdf = async () => {
    if (!activeExportCtx.canExport || !activeExportCtx.data) {
      throw new Error('Wait for the active analytics view to finish loading before exporting.');
    }
    const payload = buildAnalyticsReportPayload({
      tabId: activeTab,
      data: activeExportCtx.data,
      appliedFilters,
      extra: activeExportCtx.extra,
    });
    return downloadAnalyticsPdf(payload);
  };

  const handleExportAnalyticsExcel = async () => {
    if (!activeExportCtx.canExport || !activeExportCtx.data) {
      throw new Error('Wait for the active analytics view to finish loading before exporting.');
    }
    const payload = buildAnalyticsReportPayload({
      tabId: activeTab,
      data: activeExportCtx.data,
      appliedFilters,
      extra: activeExportCtx.extra,
    });
    return downloadAnalyticsExcel(payload);
  };

  if (isLoadingMetadata) {
    return (
      <div className="flex min-h-[500px] flex-col items-center justify-center p-8 text-center">
        <Loader2 className="h-10 w-10 animate-spin text-brand-600 mb-4" />
        <h2 className="text-lg font-bold text-slate-900">Loading CrimePulse Historical Analytics</h2>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">
          Connecting to Express API gateway and initializing historical dimensional metadata...
        </p>
      </div>
    );
  }

  if (metadataError) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 mb-4">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Historical Analytics Unavailable</h2>
        <p className="mt-1 text-sm text-slate-600 max-w-md">{metadataError}</p>
        <Button variant="primary" size="md" onClick={loadMetadata} className="mt-4">
          <RefreshCw className="h-4 w-4 mr-1.5" />
          Retry Connection
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Title & Context Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Historical Crime Analytics & Visualizations
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
              Exploratory historical crime trend analytics, multi-category distributions, cross-location comparisons, OLAP data cube operations, and machine learning classifier diagnostics.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-2 self-start md:self-auto">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
              <Database className="h-3.5 w-3.5 text-brand-600" />
              <span>{metadata?.total_records?.toLocaleString()} Records Archive ({coverageYears})</span>
            </span>
            <ReportExportControls
              onExportPdf={handleExportAnalyticsPdf}
              onExportExcel={handleExportAnalyticsExcel}
              disabled={!activeExportCtx.canExport}
              disabledReason="Load or execute results in the active tab before exporting."
            />
          </div>
        </div>

        {/* Concise Historical Dataset Notice */}
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-[11px] text-slate-600 leading-relaxed">
          <Info className="h-3.5 w-3.5 text-brand-600 shrink-0 mt-0.5" />
          <p>
            <strong className="text-slate-800">Historical Archive ({coverageYears}):</strong>{' '}
            {datasetInfo?.administrative_boundaries ||
              'Reflects historical 2001–2012 Indian state and district boundaries (pre-2014).'}
            {' '}
            {datasetInfo?.metric_type ||
              'Displays absolute reported IPC crime counts rather than population-adjusted crime rates.'}
            {' '}
            {datasetInfo?.temporal_disclaimer ||
              'Does not contain real-time data or represent present-day crime conditions.'}
          </p>
        </div>
      </div>

      {/* Shared Filter Bar (Available across views) */}
      <AnalyticsFilterBar
        metadata={metadata}
        filters={filters}
        districts={districts}
        isLoadingDistricts={isLoadingDistricts}
        onFilterChange={handleFilterChange}
        onApply={handleApplyFilters}
        onReset={handleResetFilters}
        isApplying={isApplyingFilters}
      />

      {/* Sub-Navigation Analytics Tabs */}
      <div className="border-b border-slate-200">
        <nav className="flex space-x-2 sm:space-x-4 overflow-x-auto pb-px" aria-label="Analytics Views">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 border-b-2 px-3 py-3 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-brand-600 text-brand-600'
                    : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? 'text-brand-600' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Tab Panels */}
      <div>
        {activeTab === 'trends' && (
          <TrendsSection
            trendsData={trendsData}
            isLoading={isLoadingTrends}
            error={trendsError}
            onRetry={() => fetchTrends(appliedFilters, { force: true })}
          />
        )}

        {activeTab === 'distribution' && (
          <CategoryDistributionSection
            distData={categoryDistData}
            isLoading={isLoadingDist}
            error={distError}
            onRetry={() => fetchCategoryDistribution(distYear, appliedFilters, distIncludeSummaries, { force: true })}
            availableYears={metadata?.year_range?.years || []}
            selectedYear={distYear}
            onYearChange={handleDistYearChange}
            includeSummaries={distIncludeSummaries}
            onToggleSummaries={handleToggleSummaries}
          />
        )}

        {activeTab === 'heatmap' && (
          <Suspense
            fallback={
              <div className="flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-brand-600 mb-3" />
                <p className="text-xs font-medium text-slate-600">Loading India geographical heatmap...</p>
              </div>
            }
          >
            <CrimeHeatmapSection
              heatmapData={heatmapData}
              isLoading={isLoadingHeatmap}
              error={heatmapError}
              onRetry={() => fetchHeatmap(appliedFilters, { force: true })}
              selectedState={appliedFilters.state}
              onSelectState={handleHeatmapSelectState}
              metric={heatmapMetric}
              onMetricChange={setHeatmapMetric}
              onResetFilters={handleResetFilters}
            />
          </Suspense>
        )}

        {activeTab === 'comparison' && (
          <ComparisonSection
            metadata={metadata}
            scopeState={appliedFilters.state}
            availableDistricts={districts}
            onExecuteComparison={handleExecuteComparison}
            comparisonData={comparisonData}
            isLoading={isLoadingComparison}
            error={comparisonError}
          />
        )}

        {activeTab === 'olap' && (
          <OlapSection
            metadata={metadata}
            onExecuteOlap={handleExecuteOlap}
            olapData={olapData}
            isLoading={isLoadingOlap}
            error={olapError}
          />
        )}

        {activeTab === 'anomalies' && (
          <AnomalyDetectionSection
            anomaliesData={anomaliesData}
            isLoading={isLoadingAnomalies}
            error={anomaliesError}
            onRetry={() => fetchAnomalies(appliedFilters, anomalyDirection, { force: true })}
            direction={anomalyDirection}
            onDirectionChange={handleAnomalyDirectionChange}
          />
        )}

        {activeTab === 'correlation' && (
          <CorrelationAnalysisSection
            correlationData={correlationData}
            isLoading={isLoadingCorrelation}
            error={correlationError}
            onRetry={() => fetchCorrelation(appliedFilters, correlationMethod, correlationCategories, { force: true })}
            availableCategories={metadata?.mutually_exclusive_categories || DEFAULT_CORRELATION_CATEGORIES}
            selectedCategories={correlationCategories}
            onCategoriesChange={handleCorrelationCategoriesChange}
            method={correlationMethod}
            onMethodChange={handleCorrelationMethodChange}
          />
        )}

        {activeTab === 'evaluation' && (
          <ModelEvaluationSection
            evalData={modelEvalData}
            isLoading={isLoadingModelEval}
            error={modelEvalError}
            onRetry={() => fetchModelEvaluation({ force: true })}
          />
        )}
      </div>
    </div>
  );
}

export default Analytics;
