from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any

class PredictionRequest(BaseModel):
    state: str = Field(..., min_length=1, description="State or Union Territory name", example="ANDHRA PRADESH")
    district: str = Field(..., min_length=1, description="District name", example="ADILABAD")
    year: int = Field(..., description="Historical observation year present in dataset", example=2011)

class ProbabilityItem(BaseModel):
    crime_category: str = Field(..., description="Crime category name")
    probability_percentage: float = Field(..., description="Model confidence/probability percentage")

class PredictionResponse(BaseModel):
    status: str = Field(..., example="success")
    state: str = Field(..., example="ANDHRA PRADESH")
    district: str = Field(..., example="ADILABAD")
    input_year: int = Field(..., example=2011)
    target_year: int = Field(..., example=2012)
    predicted_crime: str = Field(..., example="HURT/GREVIOUS HURT")
    confidence_percentage: float = Field(..., example=98.37)
    probabilities: List[ProbabilityItem]

class SensitivityFeatureItem(BaseModel):
    feature: str
    label: str
    baseline_count: int
    decreased_count: float
    increased_count: float
    decrease_label: str
    increase_label: str
    baseline_probability_percentage: float
    decreased_probability_percentage: float
    increased_probability_percentage: float
    delta_on_decrease: float
    delta_on_increase: float
    max_abs_delta: float
    flips_prediction: bool
    flipped_to_category: Optional[str] = None
    summary: str

class PredictionExplanationResponse(BaseModel):
    status: str
    method: str
    method_label: str
    state: str
    district: str
    input_year: int
    target_year: int
    predicted_crime: str
    baseline_confidence_percentage: float
    inference_calls: int
    perturbed_samples_evaluated: int
    computation_time_ms: float
    sensitivities: List[SensitivityFeatureItem]
    methodology_note: str

class SimulationRequest(BaseModel):
    state: str = Field(..., min_length=1, description="State or Union Territory name")
    district: str = Field(..., min_length=1, description="District name")
    year: int = Field(..., description="Historical observation year present in dataset")
    scenario_counts: Optional[Dict[str, Any]] = Field(
        default=None,
        description="Optional map of the 6 crime categories to hypothetical non-negative integer counts",
    )

class ProbabilityComparisonItem(BaseModel):
    crime_category: str
    original_probability_percentage: float
    simulated_probability_percentage: float
    delta_percentage_points: float

class HistoricalRangeWarning(BaseModel):
    feature: str
    label: str
    simulated_count: int
    historical_min: int
    historical_max: int
    observed_years: int
    message: str

class SimulationResponse(BaseModel):
    status: str
    method: str
    state: str
    district: str
    input_year: int
    target_year: int
    original_counts: Dict[str, int]
    simulated_counts: Dict[str, int]
    original_prediction: str
    original_confidence_percentage: float
    original_probabilities: List[ProbabilityItem]
    simulated_prediction: str
    simulated_confidence_percentage: float
    simulated_probabilities: List[ProbabilityItem]
    probability_comparisons: List[ProbabilityComparisonItem]
    category_changed: bool
    all_zero_scenario: Optional[bool] = False
    historical_range_warnings: Optional[List[HistoricalRangeWarning]] = None
    computation_time_ms: float
    methodology_note: str
    disclaimer: str

class HealthResponse(BaseModel):
    status: str = Field(..., example="ok")
    service: str = Field(..., example="crimepulse-ml")
    model_loaded: bool = Field(..., example=True)

class ModelInfoResponse(BaseModel):
    model_type: str = Field(..., example="PureRandomForestClassifier")
    n_estimators: int = Field(..., example=300)
    max_depth: int = Field(..., example=15)
    feature_count: int = Field(..., example=15)
    class_count: int = Field(..., example=6)
    classes: List[str]

class ErrorResponse(BaseModel):
    error: str = Field(..., example="UNSEEN_STATE")
    message: str = Field(..., example="The provided state is not available in the model data.")

# =============================================================================
# Historical Analytics Schemas (Phase 8)
# =============================================================================

class YearRangeInfo(BaseModel):
    min_year: int
    max_year: int
    years: List[int]

class MetadataResponse(BaseModel):
    year_range: YearRangeInfo
    states: List[str]
    districts: Optional[List[str]] = None
    available_years: Optional[List[int]] = None
    crime_categories: List[str]
    summary_categories: List[str]
    total_records: int
    mutually_exclusive_categories: Optional[List[str]] = None
    category_hierarchy: Optional[Dict[str, List[str]]] = None
    excluded_aggregate_districts: Optional[List[str]] = None
    dataset_info: Optional[Dict[str, Any]] = None

class TrendPoint(BaseModel):
    year: int
    count: int

class TrendSummary(BaseModel):
    total_count: int
    min_count: int
    max_count: int
    avg_count: float

class TrendsResponse(BaseModel):
    location_type: str
    state: Optional[str] = None
    district: Optional[str] = None
    category: str
    start_year: int
    end_year: int
    data: List[TrendPoint]
    summary: TrendSummary

class CategoryDistributionItem(BaseModel):
    category: str
    count: int
    percentage: float

class CategoryDistributionResponse(BaseModel):
    year: int
    location_type: str
    state: Optional[str] = None
    district: Optional[str] = None
    include_summaries: bool
    total_recorded_crimes: int
    calculated_category_total: Optional[int] = None
    reported_total_ipc_crimes: Optional[int] = None
    excluded_subcategories: Optional[List[str]] = None
    categories: List[CategoryDistributionItem]

class ComparisonLocationSeries(BaseModel):
    location: str
    data: List[TrendPoint]
    total: int

class ComparisonResponse(BaseModel):
    comparison_type: str
    state_scope: Optional[str] = None
    category: str
    start_year: int
    end_year: int
    locations: List[str]
    series: List[ComparisonLocationSeries]
    yearly_comparison: List[Dict[str, Any]]

class OlapResponse(BaseModel):
    operation: str
    description: str
    dimensions_applied: Dict[str, Any]
    pivot_columns: Optional[List[str]] = None
    row_count: int
    data: List[Dict[str, Any]]

class AnomalySeriesPoint(BaseModel):
    year: int
    count: int
    previous_year: Optional[int] = None
    previous_count: Optional[int] = None
    is_consecutive: bool
    absolute_change: Optional[int] = None
    percentage_change: Optional[float] = None
    is_anomaly: bool
    direction: Optional[str] = None
    reason: Optional[str] = None

class AnomalyThresholds(BaseModel):
    method: str
    iqr_multiplier: float
    min_yoy_observations: int
    observed_yoy_pairs: int
    min_absolute_change_floor: int
    min_percentage_change_floor: float
    q1: Optional[float] = None
    median: Optional[float] = None
    q3: Optional[float] = None
    iqr: Optional[float] = None
    lower_fence: Optional[float] = None
    upper_fence: Optional[float] = None
    zero_iqr_handled: bool
    iqr_zero_fallback_used: bool

class AnomalySummary(BaseModel):
    total_anomalies: int
    increase_count: int
    decrease_count: int
    observed_years_count: int
    consecutive_yoy_pairs: int
    missing_years: List[int]

class AnomaliesResponse(BaseModel):
    status: str
    insufficient_data: bool
    insufficient_data_reason: Optional[str] = None
    location_type: str
    state: Optional[str] = None
    district: Optional[str] = None
    category: str
    start_year: int
    end_year: int
    direction_filter: str
    computation_time_ms: float
    thresholds: AnomalyThresholds
    summary: AnomalySummary
    series: List[AnomalySeriesPoint]
    anomalies: List[AnomalySeriesPoint]
    methodology_note: str
    disclaimer: str

class CorrelationPairSummary(BaseModel):
    category_a: str
    category_b: str
    coefficient: float
    paired_observations: int

class CorrelationResponse(BaseModel):
    status: str
    insufficient_data: bool
    insufficient_data_reason: Optional[str] = None
    method: str
    location_type: str
    state: Optional[str] = None
    district: Optional[str] = None
    start_year: int
    end_year: int
    min_paired_observations: int
    observed_years_count: int
    computation_time_ms: float
    categories: List[str]
    matrix: List[List[Optional[float]]]
    observation_counts: List[List[int]]
    undefined_pair_count: int
    strongest_positive: Optional[CorrelationPairSummary] = None
    strongest_negative: Optional[CorrelationPairSummary] = None
    methodology_note: str
    disclaimer: str

class HeatmapPeakYear(BaseModel):
    year: int
    count: int

class HeatmapStateItem(BaseModel):
    state: str
    total_count: int
    observed_years: int
    average_annual_count: float
    highest_year: Optional[HeatmapPeakYear] = None
    series: List[TrendPoint]

class HeatmapNationalSummary(BaseModel):
    total_count: int
    observed_years: int
    average_annual_count: float
    highest_year: Optional[HeatmapPeakYear] = None
    series: List[TrendPoint]

class HeatmapResponse(BaseModel):
    status: str
    category: str
    start_year: int
    end_year: int
    states_with_data: int
    computation_time_ms: float
    national_summary: HeatmapNationalSummary
    states: List[HeatmapStateItem]
    disclaimer: str

class ModelEvaluationResponse(BaseModel):
    model_type: str
    n_estimators: int
    test_accuracy: float
    train_years: List[int]
    test_years: List[int]
    train_samples: int
    test_samples: int
    classes: List[str]
    feature_names: List[str]
    confusion_matrix: List[List[int]]
    class_report: Dict[str, Any]
    feature_importances: Optional[Any] = None
    feature_importances_note: str
    disclaimer: str

