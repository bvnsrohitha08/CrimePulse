import joblib
import sys
import threading
import time
from pathlib import Path
from typing import Dict, List, Optional, Any, Tuple
import numpy as np
import pandas as pd

# Ensure ml-service/crime-prediction is in Python path
PREDICTION_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent / "crime-prediction"
if str(PREDICTION_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(PREDICTION_SERVICE_DIR))

from src.config import DATA_PATH, ENCODERS_FILE, METADATA_FILE, MODEL_FILE
from src.preprocessing import load_and_clean_dataset

# Explicit NCRB parent -> child subcategory hierarchy (verified exact sums across dataset)
CATEGORY_HIERARCHY: Dict[str, List[str]] = {
    "RAPE": ["CUSTODIAL RAPE", "OTHER RAPE"],
    "THEFT": ["AUTO THEFT", "OTHER THEFT"],
    "KIDNAPPING & ABDUCTION": [
        "KIDNAPPING AND ABDUCTION OF WOMEN AND GIRLS",
        "KIDNAPPING AND ABDUCTION OF OTHERS",
    ],
}

CHILD_SUBCATEGORIES: List[str] = [
    child for children in CATEGORY_HIERARCHY.values() for child in children
]
CHILD_SUBCATEGORIES_SET = set(CHILD_SUBCATEGORIES)

# Aggregate district-column labels that must not be double-counted or listed as ordinary districts
AGGREGATE_DISTRICT_LABELS = {"DELHI UT TOTAL"}

DATASET_LIMITATIONS_INFO: Dict[str, Any] = {
    "coverage_years": "2001-2012",
    "source": "NCRB District-wise IPC Crimes (Historical Archive)",
    "administrative_boundaries": (
        "Reflects historical 2001-2012 Indian state and district boundaries (pre-2014; "
        "includes historical policing units such as Railways, CID, and Commissionerates)."
    ),
    "metric_type": "Absolute reported IPC crime counts (not population-adjusted crime rates).",
    "realtime_data": False,
    "temporal_disclaimer": (
        "Historical archive covering 2001-2012 only. Does not contain real-time crime data "
        "and does not represent present-day crime conditions."
    ),
}

# Anomaly Detection Statistical Constants (IQR on Consecutive YoY Changes)
ANOMALY_MIN_YOY_OBSERVATIONS = 4
ANOMALY_IQR_MULTIPLIER = 1.5
ANOMALY_MIN_ABS_CHANGE_FLOOR = 10
ANOMALY_MIN_PCT_CHANGE_FLOOR = 10.0

# Correlation Analysis Statistical Constants (Phase 03.4)
CORRELATION_MIN_PAIRED_OBSERVATIONS = 5
CORRELATION_MIN_CATEGORIES = 2
CORRELATION_MAX_CATEGORIES = 15
DEFAULT_CORRELATION_CATEGORIES: List[str] = [
    "THEFT",
    "HURT/GREVIOUS HURT",
    "BURGLARY",
    "RIOTS",
    "CAUSING DEATH BY NEGLIGENCE",
    "MURDER",
    "ROBBERY",
    "CHEATING",
]


def compute_correlation_matrix(
    annual_df: pd.DataFrame,
    categories: List[str],
    method: str = "pearson",
) -> Dict[str, Any]:
    """
    Computes a symmetric Pearson or Spearman correlation matrix over annual aggregated
    crime counts using Pandas/NumPy.

    - Requires at least CORRELATION_MIN_PAIRED_OBSERVATIONS (5) valid paired annual observations.
    - Never imputes missing observations as zero.
    - Handles constant series (zero variance) and insufficient observations explicitly
      by returning None rather than NaN, Infinity, or fabricated 0.
    - Clamps valid coefficients to [-1.0, 1.0] and guarantees matrix symmetry.
    """
    n_cats = len(categories)
    matrix: List[List[Optional[float]]] = [[None for _ in range(n_cats)] for _ in range(n_cats)]
    obs_counts: List[List[int]] = [[0 for _ in range(n_cats)] for _ in range(n_cats)]

    observed_years_count = int(len(annual_df)) if annual_df is not None else 0
    undefined_pair_count = 0
    best_pos: Optional[Dict[str, Any]] = None
    best_neg: Optional[Dict[str, Any]] = None

    for i in range(n_cats):
        cat_i = categories[i]
        s_i = annual_df[cat_i] if (annual_df is not None and cat_i in annual_df.columns) else pd.Series(dtype=float)

        for j in range(i, n_cats):
            cat_j = categories[j]
            s_j = annual_df[cat_j] if (annual_df is not None and cat_j in annual_df.columns) else pd.Series(dtype=float)

            if i == j:
                valid = s_i.dropna()
                n_obs = int(len(valid))
                obs_counts[i][i] = n_obs
                if n_obs >= CORRELATION_MIN_PAIRED_OBSERVATIONS and float(valid.std(ddof=1)) > 0.0:
                    matrix[i][i] = 1.0
                else:
                    matrix[i][i] = None
                continue

            paired = pd.concat([s_i, s_j], axis=1).dropna()
            n_paired = int(len(paired))
            obs_counts[i][j] = n_paired
            obs_counts[j][i] = n_paired

            if n_paired < CORRELATION_MIN_PAIRED_OBSERVATIONS:
                matrix[i][j] = None
                matrix[j][i] = None
                undefined_pair_count += 1
                continue

            col_a = paired.iloc[:, 0].astype(float)
            col_b = paired.iloc[:, 1].astype(float)

            # Constant series check -> undefined correlation (None, not NaN or 0)
            if float(col_a.std(ddof=1)) == 0.0 or float(col_b.std(ddof=1)) == 0.0:
                matrix[i][j] = None
                matrix[j][i] = None
                undefined_pair_count += 1
                continue

            val = col_a.corr(col_b, method=method)
            if val is None or not np.isfinite(val):
                matrix[i][j] = None
                matrix[j][i] = None
                undefined_pair_count += 1
                continue

            clamped = round(float(max(-1.0, min(1.0, val))), 4)
            matrix[i][j] = clamped
            matrix[j][i] = clamped

            if clamped > 0 and (best_pos is None or clamped > best_pos["coefficient"]):
                best_pos = {
                    "category_a": cat_i,
                    "category_b": cat_j,
                    "coefficient": clamped,
                    "paired_observations": n_paired,
                }
            if clamped < 0 and (best_neg is None or clamped < best_neg["coefficient"]):
                best_neg = {
                    "category_a": cat_i,
                    "category_b": cat_j,
                    "coefficient": clamped,
                    "paired_observations": n_paired,
                }

    insufficient_data = observed_years_count < CORRELATION_MIN_PAIRED_OBSERVATIONS
    insufficient_reason = (
        f"At least {CORRELATION_MIN_PAIRED_OBSERVATIONS} annual observations are required "
        f"to compute valid correlations; only {observed_years_count} observed year(s) exist "
        f"for the selected scope and year window."
        if insufficient_data
        else None
    )

    return {
        "status": "insufficient_data" if insufficient_data else "ok",
        "insufficient_data": insufficient_data,
        "insufficient_data_reason": insufficient_reason,
        "observed_years_count": observed_years_count,
        "matrix": matrix,
        "observation_counts": obs_counts,
        "undefined_pair_count": undefined_pair_count,
        "strongest_positive": best_pos,
        "strongest_negative": best_neg,
    }


def detect_anomalies_in_series(
    observed_points: List[Tuple[int, int]],
    direction: str = "both",
    start_year: Optional[int] = None,
    end_year: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Pure, deterministic IQR-based historical crime anomaly detector operating on
    actually observed (year, count) pairs.

    - Computes year-over-year changes STRICTLY between consecutive observed years
      (year_curr == year_prev + 1); never treats missing years as zero.
    - Handles zero previous-year counts safely (percentage_change = None, no inf/NaN).
    - Requires at least ANOMALY_MIN_YOY_OBSERVATIONS (4) consecutive YoY pairs.
    - Handles zero IQR explicitly (constant series -> 0 anomalies; flat baseline with
      a genuine spike -> robust magnitude fallback).
    - Applies small-baseline guards (|delta| >= 10 cases and |pct| >= 10% when defined)
      so trivial changes on tiny counts are not flagged.
    """
    sorted_pts = sorted([(int(y), int(c)) for y, c in observed_points], key=lambda x: x[0])
    observed_years = [y for y, _ in sorted_pts]
    if start_year is not None and end_year is not None:
        observed_set = set(observed_years)
        missing_years = [y for y in range(int(start_year), int(end_year) + 1) if y not in observed_set]
    else:
        missing_years = []

    series: List[Dict[str, Any]] = []
    yoy_deltas: List[int] = []
    yoy_indices: List[int] = []

    for idx, (yr, cnt) in enumerate(sorted_pts):
        if idx == 0:
            series.append({
                "year": yr,
                "count": cnt,
                "previous_year": None,
                "previous_count": None,
                "is_consecutive": False,
                "absolute_change": None,
                "percentage_change": None,
                "is_anomaly": False,
                "direction": None,
                "reason": None,
            })
            continue

        prev_yr, prev_cnt = sorted_pts[idx - 1]
        if yr == prev_yr + 1:
            delta = cnt - prev_cnt
            pct = round((delta / prev_cnt) * 100.0, 2) if prev_cnt > 0 else None
            yoy_deltas.append(delta)
            yoy_indices.append(idx)
            series.append({
                "year": yr,
                "count": cnt,
                "previous_year": prev_yr,
                "previous_count": prev_cnt,
                "is_consecutive": True,
                "absolute_change": int(delta),
                "percentage_change": pct,
                "is_anomaly": False,
                "direction": None,
                "reason": None,
            })
        else:
            # Non-consecutive gap: do NOT fabricate zero for missing years
            series.append({
                "year": yr,
                "count": cnt,
                "previous_year": prev_yr,
                "previous_count": None,
                "is_consecutive": False,
                "absolute_change": None,
                "percentage_change": None,
                "is_anomaly": False,
                "direction": None,
                "reason": None,
            })

    n_yoy = len(yoy_deltas)
    if n_yoy < ANOMALY_MIN_YOY_OBSERVATIONS:
        return {
            "status": "insufficient_data",
            "insufficient_data": True,
            "insufficient_data_reason": (
                f"At least {ANOMALY_MIN_YOY_OBSERVATIONS} consecutive year-over-year observations "
                f"(5 consecutive years) are required for robust IQR anomaly detection; "
                f"only {n_yoy} consecutive transition(s) were available in the selected window."
            ),
            "thresholds": {
                "method": "IQR_YOY_ABSOLUTE_CHANGE",
                "iqr_multiplier": ANOMALY_IQR_MULTIPLIER,
                "min_yoy_observations": ANOMALY_MIN_YOY_OBSERVATIONS,
                "observed_yoy_pairs": n_yoy,
                "min_absolute_change_floor": ANOMALY_MIN_ABS_CHANGE_FLOOR,
                "min_percentage_change_floor": ANOMALY_MIN_PCT_CHANGE_FLOOR,
                "q1": None,
                "median": None,
                "q3": None,
                "iqr": None,
                "lower_fence": None,
                "upper_fence": None,
                "zero_iqr_handled": False,
                "iqr_zero_fallback_used": False,
            },
            "summary": {
                "total_anomalies": 0,
                "increase_count": 0,
                "decrease_count": 0,
                "observed_years_count": len(sorted_pts),
                "consecutive_yoy_pairs": n_yoy,
                "missing_years": missing_years,
            },
            "series": series,
            "anomalies": [],
        }

    arr = np.array(yoy_deltas, dtype=float)
    q1 = float(np.percentile(arr, 25))
    median = float(np.percentile(arr, 50))
    q3 = float(np.percentile(arr, 75))
    iqr = float(q3 - q1)

    zero_iqr = bool(np.isclose(iqr, 0.0))
    all_constant = bool(np.isclose(float(arr.min()), float(arr.max())))
    iqr_zero_fallback_used = False

    if zero_iqr and all_constant:
        lower_fence = q1
        upper_fence = q3
    elif zero_iqr:
        # Flat baseline with genuine isolated deviation(s): use robust magnitude fence
        iqr_zero_fallback_used = True
        median_level = float(np.median([c for _, c in sorted_pts]))
        fallback_band = max(float(ANOMALY_MIN_ABS_CHANGE_FLOOR), round(0.25 * median_level, 2))
        lower_fence = median - fallback_band
        upper_fence = median + fallback_band
    else:
        lower_fence = q1 - ANOMALY_IQR_MULTIPLIER * iqr
        upper_fence = q3 + ANOMALY_IQR_MULTIPLIER * iqr

    anomalies: List[Dict[str, Any]] = []
    inc_count = 0
    dec_count = 0

    if not (zero_iqr and all_constant):
        for s_idx in yoy_indices:
            pt = series[s_idx]
            delta = pt["absolute_change"]
            pct = pt["percentage_change"]
            abs_delta = abs(delta)

            # Small-baseline / trivial-noise guards
            if abs_delta < ANOMALY_MIN_ABS_CHANGE_FLOOR:
                continue
            if pct is not None and abs(pct) < ANOMALY_MIN_PCT_CHANGE_FLOOR:
                continue

            flagged_dir = None
            if delta > upper_fence and delta > 0:
                flagged_dir = "increase"
            elif delta < lower_fence and delta < 0:
                flagged_dir = "decrease"

            if not flagged_dir:
                continue
            if direction != "both" and flagged_dir != direction:
                continue

            pt["is_anomaly"] = True
            pt["direction"] = flagged_dir
            pct_text = f"{pct:+.2f}%" if pct is not None else "N/A (previous year was 0)"
            fence_val = upper_fence if flagged_dir == "increase" else lower_fence
            fence_label = "upper" if flagged_dir == "increase" else "lower"
            method_tag = "zero-IQR magnitude fence" if iqr_zero_fallback_used else "Tukey 1.5×IQR fence"
            pt["reason"] = (
                f"Year-over-year change of {delta:+,} cases ({pct_text}) from {pt['previous_year']} "
                f"({pt['previous_count']:,}) to {pt['year']} ({pt['count']:,}) exceeded the "
                f"{fence_label} {method_tag} ({fence_val:+,.2f}) and met minimum change floors "
                f"(≥{ANOMALY_MIN_ABS_CHANGE_FLOOR} cases, ≥{ANOMALY_MIN_PCT_CHANGE_FLOOR:.0f}%)."
            )
            anomalies.append(pt)
            if flagged_dir == "increase":
                inc_count += 1
            else:
                dec_count += 1

    return {
        "status": "ok",
        "insufficient_data": False,
        "insufficient_data_reason": None,
        "thresholds": {
            "method": "IQR_YOY_ABSOLUTE_CHANGE",
            "iqr_multiplier": ANOMALY_IQR_MULTIPLIER,
            "min_yoy_observations": ANOMALY_MIN_YOY_OBSERVATIONS,
            "observed_yoy_pairs": n_yoy,
            "min_absolute_change_floor": ANOMALY_MIN_ABS_CHANGE_FLOOR,
            "min_percentage_change_floor": ANOMALY_MIN_PCT_CHANGE_FLOOR,
            "q1": round(q1, 2),
            "median": round(median, 2),
            "q3": round(q3, 2),
            "iqr": round(iqr, 2),
            "lower_fence": round(lower_fence, 2),
            "upper_fence": round(upper_fence, 2),
            "zero_iqr_handled": zero_iqr,
            "iqr_zero_fallback_used": iqr_zero_fallback_used,
        },
        "summary": {
            "total_anomalies": len(anomalies),
            "increase_count": inc_count,
            "decrease_count": dec_count,
            "observed_years_count": len(sorted_pts),
            "consecutive_yoy_pairs": n_yoy,
            "missing_years": missing_years,
        },
        "series": series,
        "anomalies": anomalies,
    }


class AnalyticsError(Exception):
    """Custom domain exception for analytics validation and query errors."""
    def __init__(self, message: str, status_code: int = 400, error_code: str = "BAD_REQUEST"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code

class AnalyticsService:
    """
    Read-only singleton analytical engine operating directly on the in-memory cleaned
    historical district-wise crime dataset (2001-2012).
    """

    def __init__(self):
        self.df: Optional[pd.DataFrame] = None
        self.metadata: Dict[str, Any] = {}
        self.available_years: List[int] = []
        self.available_states: List[str] = []
        self.state_districts: Dict[str, List[str]] = {}
        self.state_all_districts: Dict[str, List[str]] = {}
        self.prediction_states: List[str] = []
        self.prediction_state_districts: Dict[str, List[str]] = {}
        self.state_district_years: Dict[tuple[str, str], List[int]] = {}
        self.crime_columns: List[str] = []
        self.individual_categories: List[str] = []
        self.mutually_exclusive_categories: List[str] = []
        self.summary_categories: List[str] = ["OTHER IPC CRIMES", "TOTAL IPC CRIMES"]
        self.is_loaded: bool = False
        self._init_lock = threading.Lock()
        self.init_count: int = 0

    def initialize(self):
        """
        Thread-safe, idempotent loading of the cleaned dataset and evaluation metadata.
        Loads once per process/serverless instance and reuses across warm requests.
        """
        if self.is_loaded and self.df is not None:
            return
        with self._init_lock:
            if self.is_loaded and self.df is not None:
                return
            self._initialize_locked()

    def _initialize_locked(self):
        """Internal loader called under self._init_lock."""
        try:
            print(f"Initializing AnalyticsService: loading dataset from {DATA_PATH}...")
            if not DATA_PATH.exists():
                raise FileNotFoundError(f"Historical crime dataset not found at {DATA_PATH}")

            # Load and clean dataset matching notebook Cells 2 & 3
            # (standardizes uppercase names, drops duplicates, removes DISTRICT == 'TOTAL', fills nulls with 0)
            df = load_and_clean_dataset(DATA_PATH)
            self.df = df.copy()

            # Cache dimensional metadata
            self.available_years = sorted([int(y) for y in self.df["YEAR"].unique()])
            self.available_states = sorted([str(s) for s in self.df["STATE/UT"].unique()])

            self.state_districts = {}
            self.state_all_districts = {}
            self.state_district_years = {}
            for state in self.available_states:
                state_subset = self.df[self.df["STATE/UT"] == state]
                all_dists = sorted([str(d) for d in state_subset["DISTRICT"].unique()])
                self.state_all_districts[state] = all_dists
                self.state_districts[state] = [
                    d for d in all_dists if d not in AGGREGATE_DISTRICT_LABELS
                ]
                for dist, dist_df in state_subset.groupby("DISTRICT"):
                    self.state_district_years[(state, str(dist))] = sorted(
                        [int(y) for y in dist_df["YEAR"].unique()]
                    )

            # Derive prediction-eligible states/districts from serialized encoders (without loading rf_model)
            encoder_states = set(self.available_states)
            encoder_districts = None
            if ENCODERS_FILE.exists():
                try:
                    encoders = joblib.load(ENCODERS_FILE)
                    if "state_encoder" in encoders and getattr(encoders["state_encoder"], "classes_", None) is not None:
                        encoder_states = {str(s) for s in encoders["state_encoder"].classes_}
                    if "district_encoder" in encoders and getattr(encoders["district_encoder"], "classes_", None) is not None:
                        encoder_districts = {str(d) for d in encoders["district_encoder"].classes_}
                except Exception as enc_err:
                    print(f"⚠️ Could not load encoders for prediction metadata filtering: {enc_err}")

            self.prediction_states = [s for s in self.available_states if s in encoder_states]
            self.prediction_state_districts = {}
            for state in self.prediction_states:
                eligible_dists = [
                    d for d in self.state_districts.get(state, [])
                    if (encoder_districts is None or d in encoder_districts)
                    and len(self.state_district_years.get((state, d), [])) > 0
                ]
                self.prediction_state_districts[state] = eligible_dists

            # Extract crime columns
            id_cols = {"STATE/UT", "DISTRICT", "YEAR"}
            self.crime_columns = [col for col in self.df.columns if col not in id_cols]
            self.individual_categories = [
                col for col in self.crime_columns if col not in self.summary_categories
            ]
            # Mutually exclusive crime categories (excludes parent-overlap child subcategories)
            self.mutually_exclusive_categories = [
                col for col in self.individual_categories if col not in CHILD_SUBCATEGORIES_SET
            ]

            # Load model evaluation metadata
            if METADATA_FILE.exists():
                self.metadata = joblib.load(METADATA_FILE)
            else:
                self.metadata = {}

            self.is_loaded = True
            self.init_count += 1
            print(f"AnalyticsService loaded successfully ({len(self.df)} clean records, "
                  f"{len(self.available_states)} states, {len(self.available_years)} years).")
        except Exception as e:
            print(f"Error initializing AnalyticsService: {e}")
            self.is_loaded = False
            raise e

    def _ensure_initialized(self):
        if not self.is_loaded or self.df is None:
            try:
                self.initialize()
            except Exception as e:
                raise AnalyticsError(
                    f"Analytics service is not initialized or dataset is unavailable: {e}",
                    status_code=503,
                    error_code="SERVICE_UNAVAILABLE",
                )
        if not self.is_loaded or self.df is None:
            raise AnalyticsError("Analytics service is not initialized or dataset is unavailable.", status_code=503, error_code="SERVICE_UNAVAILABLE")

    def _normalize_category(self, category: Optional[str]) -> str:
        """Validates and normalizes crime category name. Defaults to 'TOTAL IPC CRIMES'."""
        if not category or not str(category).strip():
            return "TOTAL IPC CRIMES"
        norm = str(category).strip().upper()
        if norm not in self.crime_columns:
            raise AnalyticsError(
                f"Crime category '{category}' is invalid. Supported categories: {self.crime_columns}",
                status_code=400,
                error_code="INVALID_CATEGORY"
            )
        return norm

    def _normalize_state(self, state: Optional[str]) -> Optional[str]:
        """Normalizes and validates state name if provided."""
        if state is None or not str(state).strip():
            return None
        norm = str(state).strip().upper()
        if norm not in self.available_states:
            raise AnalyticsError(
                f"State '{state}' was not found in dataset. Available states: {self.available_states}",
                status_code=400,
                error_code="INVALID_STATE"
            )
        return norm

    def _normalize_district(self, district: Optional[str], state_norm: Optional[str]) -> Optional[str]:
        """Normalizes and validates district within state."""
        if district is None or not str(district).strip():
            return None
        if not state_norm:
            raise AnalyticsError(
                "When specifying a district filter, the state must also be specified.",
                status_code=400,
                error_code="MISSING_STATE"
            )
        norm = str(district).strip().upper()
        allowed = self.state_all_districts.get(state_norm, [])
        if norm not in allowed:
            raise AnalyticsError(
                f"District '{district}' was not found in state '{state_norm}'. Available districts in this state: {self.state_districts.get(state_norm, [])}",
                status_code=400,
                error_code="INVALID_DISTRICT"
            )
        return norm

    def _validate_year_range(self, start_year: Optional[int], end_year: Optional[int]) -> tuple[int, int]:
        """Validates and defaults temporal window within 2001-2012."""
        min_avail = self.available_years[0]
        max_avail = self.available_years[-1]
        s_year = min_avail if start_year is None else int(start_year)
        e_year = max_avail if end_year is None else int(end_year)

        if s_year > e_year:
            raise AnalyticsError(
                f"start_year ({s_year}) cannot be greater than end_year ({e_year}).",
                status_code=400,
                error_code="INVALID_YEAR_RANGE"
            )
        if s_year < min_avail or e_year > max_avail:
            raise AnalyticsError(
                f"Year range {s_year}-{e_year} is out of dataset bounds ({min_avail}-{max_avail}).",
                status_code=400,
                error_code="YEAR_OUT_OF_BOUNDS"
            )
        return s_year, e_year

    # -------------------------------------------------------------------------
    # A. Metadata Endpoint
    # -------------------------------------------------------------------------
    def get_metadata(
        self,
        state: Optional[str] = None,
        district: Optional[str] = None,
        prediction_only: bool = False
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        state_norm = self._normalize_state(state) if state else None
        district_norm = self._normalize_district(district, state_norm) if district else None

        states_list = self.prediction_states if prediction_only else self.available_states
        districts = None
        if state_norm:
            districts = (
                self.prediction_state_districts.get(state_norm, [])
                if prediction_only
                else self.state_districts.get(state_norm, [])
            )

        available_years = None
        if state_norm and district_norm:
            if prediction_only and district_norm not in self.prediction_state_districts.get(state_norm, []):
                raise AnalyticsError(
                    f"District '{district}' in state '{state_norm}' is not eligible for model prediction.",
                    status_code=400,
                    error_code="INVALID_DISTRICT"
                )
            available_years = self.state_district_years.get((state_norm, district_norm), [])

        return {
            "year_range": {
                "min_year": self.available_years[0],
                "max_year": self.available_years[-1],
                "years": self.available_years
            },
            "states": states_list,
            "districts": districts,
            "available_years": available_years,
            "crime_categories": self.individual_categories,
            "summary_categories": self.summary_categories,
            "total_records": len(self.df),
            "mutually_exclusive_categories": self.mutually_exclusive_categories,
            "category_hierarchy": CATEGORY_HIERARCHY,
            "excluded_aggregate_districts": sorted(AGGREGATE_DISTRICT_LABELS),
            "dataset_info": DATASET_LIMITATIONS_INFO
        }

    def _get_aggregate_source(self, district: Optional[str] = None) -> pd.DataFrame:
        """
        Returns the data source for aggregations.
        When aggregating across districts (at state or national level), 'DELHI UT TOTAL'
        is excluded to prevent double-counting Delhi's figures against its constituent districts.
        """
        if not district and self.df is not None:
            return self.df[self.df["DISTRICT"] != "DELHI UT TOTAL"]
        return self.df

    # -------------------------------------------------------------------------
    # B. Historical Trends Endpoint
    # -------------------------------------------------------------------------
    def get_trends(
        self,
        start_year: Optional[int] = None,
        end_year: Optional[int] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        category: Optional[str] = None
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        s_year, e_year = self._validate_year_range(start_year, end_year)
        cat_norm = self._normalize_category(category)
        state_norm = self._normalize_state(state)
        district_norm = self._normalize_district(district, state_norm)

        df_source = self._get_aggregate_source(district_norm)
        mask = (df_source["YEAR"] >= s_year) & (df_source["YEAR"] <= e_year)

        if district_norm and state_norm:
            loc_type = "district"
            mask &= (df_source["STATE/UT"] == state_norm) & (df_source["DISTRICT"] == district_norm)
            filtered = df_source.loc[mask]
            # Group by year in case of multiple observations, then sort
            grouped = filtered.groupby("YEAR")[cat_norm].sum().reset_index()
        elif state_norm:
            loc_type = "state"
            mask &= (df_source["STATE/UT"] == state_norm)
            filtered = df_source.loc[mask]
            # Sum all constituent district rows for this state without aggregate double-counting
            grouped = filtered.groupby("YEAR")[cat_norm].sum().reset_index()
        else:
            loc_type = "national"
            filtered = df_source.loc[mask]
            # National sum across all district observations without aggregate double-counting
            grouped = filtered.groupby("YEAR")[cat_norm].sum().reset_index()

        # Build complete chronological series for the requested range
        yearly_map = dict(zip(grouped["YEAR"], grouped[cat_norm]))
        data = []
        counts = []
        for y in range(s_year, e_year + 1):
            c = int(yearly_map.get(y, 0))
            data.append({"year": y, "count": c})
            counts.append(c)

        summary = {
            "total_count": int(sum(counts)),
            "min_count": int(min(counts)) if counts else 0,
            "max_count": int(max(counts)) if counts else 0,
            "avg_count": round(float(np.mean(counts)), 2) if counts else 0.0
        }

        return {
            "location_type": loc_type,
            "state": state_norm,
            "district": district_norm,
            "category": cat_norm,
            "start_year": s_year,
            "end_year": e_year,
            "data": data,
            "summary": summary
        }

    # -------------------------------------------------------------------------
    # C. Category Distribution Endpoint
    # -------------------------------------------------------------------------
    def get_category_distribution(
        self,
        year: int,
        state: Optional[str] = None,
        district: Optional[str] = None,
        include_summaries: bool = False
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        if year not in self.available_years:
            raise AnalyticsError(
                f"Year {year} is not in available years ({self.available_years[0]}-{self.available_years[-1]}).",
                status_code=400,
                error_code="INVALID_YEAR"
            )

        state_norm = self._normalize_state(state)
        district_norm = self._normalize_district(district, state_norm)

        df_source = self._get_aggregate_source(district_norm)
        mask = df_source["YEAR"] == int(year)
        if district_norm and state_norm:
            loc_type = "district"
            mask &= (df_source["STATE/UT"] == state_norm) & (df_source["DISTRICT"] == district_norm)
        elif state_norm:
            loc_type = "state"
            mask &= (df_source["STATE/UT"] == state_norm)
        else:
            loc_type = "national"

        filtered = df_source.loc[mask]
        # Always use mutually exclusive categories to prevent parent/child double-counting
        # (RAPE = CUSTODIAL + OTHER; THEFT = AUTO + OTHER; KIDNAPPING = WOMEN/GIRLS + OTHERS).
        # When include_summaries=True, include OTHER IPC CRIMES as a mutually exclusive bucket
        # without adding TOTAL IPC CRIMES as a bar (which would double-count all constituent crimes).
        if include_summaries and "OTHER IPC CRIMES" in self.crime_columns:
            target_categories = self.mutually_exclusive_categories + ["OTHER IPC CRIMES"]
        else:
            target_categories = list(self.mutually_exclusive_categories)

        categories_data = []
        total_recorded = 0
        reported_total_ipc = 0
        if not filtered.empty:
            cat_sums = filtered[target_categories].sum()
            total_recorded = int(cat_sums.sum())
            reported_total_ipc = (
                int(filtered["TOTAL IPC CRIMES"].sum())
                if "TOTAL IPC CRIMES" in filtered.columns
                else total_recorded
            )
            denom = total_recorded if total_recorded > 0 else 1

            for cat in target_categories:
                cnt = int(cat_sums[cat])
                pct = round(float((cnt / denom) * 100.0), 2) if total_recorded > 0 else 0.0
                categories_data.append({
                    "category": cat,
                    "count": cnt,
                    "percentage": pct
                })

            # Sort descending by recorded count
            categories_data.sort(key=lambda x: x["count"], reverse=True)

        return {
            "year": int(year),
            "location_type": loc_type,
            "state": state_norm,
            "district": district_norm,
            "include_summaries": include_summaries,
            "total_recorded_crimes": total_recorded,
            "calculated_category_total": total_recorded,
            "reported_total_ipc_crimes": reported_total_ipc,
            "excluded_subcategories": list(CHILD_SUBCATEGORIES),
            "categories": categories_data
        }

    # -------------------------------------------------------------------------
    # D. Multi-Location Comparison Endpoint
    # -------------------------------------------------------------------------
    def get_comparison(
        self,
        comparison_type: str,
        locations: List[str],
        state: Optional[str] = None,
        start_year: Optional[int] = None,
        end_year: Optional[int] = None,
        category: Optional[str] = None
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        c_type = str(comparison_type).strip().lower()
        if c_type not in ["state", "district"]:
            raise AnalyticsError(
                "comparison_type must be either 'state' or 'district'.",
                status_code=400,
                error_code="INVALID_COMPARISON_TYPE"
            )

        if not locations or not isinstance(locations, list):
            raise AnalyticsError("locations parameter must be a non-empty list of location names.", status_code=400, error_code="INVALID_LOCATIONS")

        # Impose reasonable limits (1 to 10 locations)
        cleaned_locations = [str(loc).strip().upper() for loc in locations if str(loc).strip()]
        if not cleaned_locations:
            raise AnalyticsError("At least one location must be provided.", status_code=400, error_code="EMPTY_LOCATIONS")
        if len(cleaned_locations) > 10:
            raise AnalyticsError("A maximum of 10 locations can be compared per request.", status_code=400, error_code="LOCATION_LIMIT_EXCEEDED")

        s_year, e_year = self._validate_year_range(start_year, end_year)
        cat_norm = self._normalize_category(category)

        state_norm = self._normalize_state(state)
        if c_type == "district" and not state_norm:
            raise AnalyticsError("state parameter is required when comparing districts.", status_code=400, error_code="MISSING_STATE")

        # Validate each location exists
        if c_type == "state":
            for loc in cleaned_locations:
                if loc not in self.available_states:
                    raise AnalyticsError(f"State '{loc}' was not found in dataset.", status_code=400, error_code="INVALID_LOCATION")
        else:
            allowed_districts = self.state_districts.get(state_norm, [])
            for loc in cleaned_locations:
                if loc not in allowed_districts:
                    raise AnalyticsError(f"District '{loc}' was not found in state '{state_norm}'.", status_code=400, error_code="INVALID_LOCATION")

        # Generate series per location
        series_list = []
        year_counts_map = {y: {} for y in range(s_year, e_year + 1)}

        for loc in cleaned_locations:
            if c_type == "state":
                df_source = self._get_aggregate_source(district=None)
                mask = (df_source["YEAR"] >= s_year) & (df_source["YEAR"] <= e_year) & (df_source["STATE/UT"] == loc)
            else:
                df_source = self._get_aggregate_source(district=loc)
                mask = (df_source["YEAR"] >= s_year) & (df_source["YEAR"] <= e_year) & (df_source["STATE/UT"] == state_norm) & (df_source["DISTRICT"] == loc)

            sub_df = df_source.loc[mask]
            grouped = sub_df.groupby("YEAR")[cat_norm].sum().to_dict()

            loc_points = []
            loc_total = 0
            for y in range(s_year, e_year + 1):
                val = int(grouped.get(y, 0))
                loc_points.append({"year": y, "count": val})
                year_counts_map[y][loc] = val
                loc_total += val

            series_list.append({
                "location": loc,
                "data": loc_points,
                "total": loc_total
            })

        yearly_comparison = [
            {"year": y, "counts": year_counts_map[y]} for y in range(s_year, e_year + 1)
        ]

        return {
            "comparison_type": c_type,
            "state_scope": state_norm if c_type == "district" else None,
            "category": cat_norm,
            "start_year": s_year,
            "end_year": e_year,
            "locations": cleaned_locations,
            "series": series_list,
            "yearly_comparison": yearly_comparison
        }

    # -------------------------------------------------------------------------
    # E. OLAP Operations Endpoint
    # -------------------------------------------------------------------------
    def get_olap(
        self,
        operation: str,
        level: Optional[str] = "state",
        state: Optional[str] = None,
        year: Optional[int] = None,
        category: Optional[str] = None,
        dimension: Optional[str] = None,
        value: Optional[str] = None,
        years: Optional[List[int]] = None,
        states: Optional[List[str]] = None,
        categories: Optional[List[str]] = None,
        index: Optional[str] = "state",
        columns: Optional[str] = "year",
        values: Optional[str] = "TOTAL IPC CRIMES"
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        op = str(operation).strip().lower()

        if op == "rollup":
            lvl = str(level or "state").strip().lower()
            cat = self._normalize_category(category)
            filtered = self._get_aggregate_source(district=None).copy()
            if year is not None:
                if year not in self.available_years:
                    raise AnalyticsError(f"Year {year} is not in available years.", status_code=400, error_code="INVALID_YEAR")
                filtered = filtered[filtered["YEAR"] == int(year)]

            if lvl == "state":
                res = filtered.groupby("STATE/UT")[cat].sum().sort_values(ascending=False).reset_index()
                data = [{"state": row["STATE/UT"], "count": int(row[cat])} for _, row in res.iterrows()]
                desc = f"Roll-up from district observations to state level for '{cat}'"
            elif lvl == "national":
                total = int(filtered[cat].sum())
                data = [{"scope": "All India", "count": total}]
                desc = f"Roll-up from district observations to national aggregate for '{cat}'"
            else:
                raise AnalyticsError("Rollup level must be either 'state' or 'national'.", status_code=400, error_code="INVALID_LEVEL")

            return {
                "operation": "rollup",
                "description": desc,
                "dimensions_applied": {"level": lvl, "year": year, "category": cat},
                "row_count": len(data),
                "data": data
            }

        elif op == "drilldown":
            state_norm = self._normalize_state(state)
            if not state_norm:
                raise AnalyticsError("state parameter is required for drilldown operation.", status_code=400, error_code="MISSING_STATE")
            cat = self._normalize_category(category)
            agg_source = self._get_aggregate_source(district=None)
            filtered = agg_source[agg_source["STATE/UT"] == state_norm]
            if year is not None:
                if year not in self.available_years:
                    raise AnalyticsError(f"Year {year} is not in available years.", status_code=400, error_code="INVALID_YEAR")
                filtered = filtered[filtered["YEAR"] == int(year)]

            res = filtered.groupby("DISTRICT")[cat].sum().sort_values(ascending=False).reset_index()
            data = [{"district": row["DISTRICT"], "count": int(row[cat])} for _, row in res.iterrows()]

            return {
                "operation": "drilldown",
                "description": f"Drill-down from state '{state_norm}' into district-level totals for '{cat}'",
                "dimensions_applied": {"state": state_norm, "year": year, "category": cat},
                "row_count": len(data),
                "data": data
            }

        elif op == "slice":
            dim = str(dimension or "").strip().lower()
            if not dim or not value:
                raise AnalyticsError("Both 'dimension' and 'value' parameters are required for slice.", status_code=400, error_code="MISSING_SLICE_PARAM")
            cat = self._normalize_category(category)
            agg_source = self._get_aggregate_source(district=None)

            if dim == "year":
                try:
                    y_val = int(value)
                except ValueError:
                    raise AnalyticsError("Slice value for dimension 'year' must be an integer.", status_code=400, error_code="INVALID_SLICE_VALUE")
                if y_val not in self.available_years:
                    raise AnalyticsError(f"Year {y_val} is out of dataset bounds.", status_code=400, error_code="INVALID_YEAR")
                filtered = agg_source[agg_source["YEAR"] == y_val]
                res = filtered.groupby("STATE/UT")[cat].sum().reset_index()
                data = [{"state": row["STATE/UT"], "count": int(row[cat])} for _, row in res.iterrows()]
                desc = f"Slice along dimension 'year' = {y_val} for '{cat}'"

            elif dim == "state":
                state_val = self._normalize_state(value)
                filtered = agg_source[agg_source["STATE/UT"] == state_val]
                res = filtered.groupby("YEAR")[cat].sum().reset_index()
                data = [{"year": int(row["YEAR"]), "count": int(row[cat])} for _, row in res.iterrows()]
                desc = f"Slice along dimension 'state' = '{state_val}' for '{cat}'"

            else:
                raise AnalyticsError("Slice dimension must be either 'year' or 'state'.", status_code=400, error_code="INVALID_DIMENSION")

            return {
                "operation": "slice",
                "description": desc,
                "dimensions_applied": {"dimension": dim, "value": value, "category": cat},
                "row_count": len(data),
                "data": data
            }

        elif op == "dice":
            # Multi-dimensional subcube
            dice_years = [int(y) for y in (years or self.available_years)]
            for y in dice_years:
                if y not in self.available_years:
                    raise AnalyticsError(f"Year {y} is invalid in dice filter.", status_code=400, error_code="INVALID_YEAR")

            dice_states = [str(s).strip().upper() for s in (states or self.available_states)]
            for s in dice_states:
                if s not in self.available_states:
                    raise AnalyticsError(f"State '{s}' is invalid in dice filter.", status_code=400, error_code="INVALID_STATE")

            dice_cats = [self._normalize_category(c) for c in (categories or ["TOTAL IPC CRIMES"])]

            agg_source = self._get_aggregate_source(district=None)
            mask = (agg_source["YEAR"].isin(dice_years)) & (agg_source["STATE/UT"].isin(dice_states))
            filtered = agg_source.loc[mask]

            grouped = filtered.groupby(["STATE/UT", "YEAR"])[dice_cats].sum().reset_index()
            data = []
            for _, row in grouped.iterrows():
                entry = {
                    "state": row["STATE/UT"],
                    "year": int(row["YEAR"])
                }
                for c in dice_cats:
                    entry[c] = int(row[c])
                data.append(entry)

            return {
                "operation": "dice",
                "description": "Dice along selected years, states, and crime categories",
                "dimensions_applied": {
                    "years": dice_years,
                    "states": dice_states,
                    "categories": dice_cats
                },
                "row_count": len(data),
                "data": data
            }

        elif op == "pivot":
            idx = str(index or "state").strip().lower()
            col = str(columns or "year").strip().lower()
            val = self._normalize_category(values or "TOTAL IPC CRIMES")

            col_map = {"state": "STATE/UT", "year": "YEAR", "district": "DISTRICT"}
            if idx not in col_map or col not in col_map:
                raise AnalyticsError("Pivot index and columns must be one of: 'state', 'year', 'district'.", status_code=400, error_code="INVALID_PIVOT_AXIS")
            if idx == col:
                raise AnalyticsError("Pivot index and columns cannot be the same dimension.", status_code=400, error_code="SAME_PIVOT_AXES")

            state_scope = None
            if idx == "district" or col == "district":
                if not state:
                    raise AnalyticsError("state parameter is required when pivoting on 'district'.", status_code=400, error_code="MISSING_STATE")
                state_scope = self._normalize_state(state)
                # When pivoting on district within a state, exclude aggregate rows like DELHI UT TOTAL
                df_pivot_source = self.df[(self.df["STATE/UT"] == state_scope) & (self.df["DISTRICT"] != "DELHI UT TOTAL")]
            else:
                df_pivot_source = self._get_aggregate_source(district=None)

            pivot_df = pd.pivot_table(
                df_pivot_source,
                values=val,
                index=col_map[idx],
                columns=col_map[col],
                aggfunc="sum",
                fill_value=0
            )

            # Structure pivot data into serializable format
            # Row-oriented table format with row_key and column values
            rows = []
            pivot_columns = [str(c) for c in pivot_df.columns]
            for row_key, row_series in pivot_df.iterrows():
                row_dict = {"row_key": str(row_key)}
                for col_name in pivot_columns:
                    # original column lookup
                    c_key = int(col_name) if col == "year" else col_name
                    row_dict[col_name] = int(row_series[c_key])
                rows.append(row_dict)

            return {
                "operation": "pivot",
                "description": f"Cross-tabulation of '{idx}' (rows) by '{col}' (columns) for values '{val}'",
                "dimensions_applied": {
                    "index": idx,
                    "columns": col,
                    "values": val,
                    "state_scope": state_scope
                },
                "pivot_columns": pivot_columns,
                "row_count": len(rows),
                "data": rows
            }

        else:
            raise AnalyticsError(
                f"Unsupported OLAP operation '{operation}'. Supported operations: ['rollup', 'drilldown', 'slice', 'dice', 'pivot']",
                status_code=400,
                error_code="UNSUPPORTED_OPERATION"
            )

    # -------------------------------------------------------------------------
    # F. Historical Crime Anomaly Detection Endpoint (Phase 03.3)
    # -------------------------------------------------------------------------
    def get_anomalies(
        self,
        start_year: Optional[int] = None,
        end_year: Optional[int] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        category: Optional[str] = None,
        direction: Optional[str] = "both",
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        t0 = time.perf_counter()

        s_year, e_year = self._validate_year_range(start_year, end_year)
        cat_norm = self._normalize_category(category)
        state_norm = self._normalize_state(state)
        district_norm = self._normalize_district(district, state_norm)

        dir_norm = str(direction or "both").strip().lower()
        if dir_norm not in ("both", "increase", "decrease"):
            raise AnalyticsError(
                "direction parameter must be one of: 'both', 'increase', 'decrease'.",
                status_code=400,
                error_code="INVALID_DIRECTION",
            )

        df_source = self._get_aggregate_source(district_norm)
        mask = (df_source["YEAR"] >= s_year) & (df_source["YEAR"] <= e_year)

        if district_norm and state_norm:
            loc_type = "district"
            mask &= (df_source["STATE/UT"] == state_norm) & (df_source["DISTRICT"] == district_norm)
        elif state_norm:
            loc_type = "state"
            mask &= (df_source["STATE/UT"] == state_norm)
        else:
            loc_type = "national"

        filtered = df_source.loc[mask]
        grouped = filtered.groupby("YEAR")[cat_norm].sum().sort_index()
        observed_points = [(int(yr), int(cnt)) for yr, cnt in grouped.items()]

        detection = detect_anomalies_in_series(
            observed_points=observed_points,
            direction=dir_norm,
            start_year=s_year,
            end_year=e_year,
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return {
            "status": detection["status"],
            "insufficient_data": detection["insufficient_data"],
            "insufficient_data_reason": detection["insufficient_data_reason"],
            "location_type": loc_type,
            "state": state_norm,
            "district": district_norm,
            "category": cat_norm,
            "start_year": s_year,
            "end_year": e_year,
            "direction_filter": dir_norm,
            "computation_time_ms": elapsed_ms,
            "thresholds": detection["thresholds"],
            "summary": detection["summary"],
            "series": detection["series"],
            "anomalies": detection["anomalies"],
            "methodology_note": (
                "Applies robust Tukey Interquartile Range (1.5×IQR) fencing to consecutive "
                "year-over-year absolute crime count changes (minimum 4 consecutive transitions), "
                "combined with minimum change floors (≥10 cases and ≥10% change when previous "
                "year > 0) to prevent small-baseline false positives. Missing years are never "
                "imputed as zero."
            ),
            "disclaimer": (
                "Detected anomalies indicate statistically unusual year-over-year shifts in "
                "historical NCRB reported crime counts (2001–2012). They may reflect reporting, "
                "administrative, or boundary changes and do not represent confirmed causes, "
                "present-day crime risks, or future incident forecasts."
            ),
        }

    # -------------------------------------------------------------------------
    # G. Crime Correlation Analysis Endpoint (Phase 03.4)
    # -------------------------------------------------------------------------
    def get_correlation(
        self,
        start_year: Optional[int] = None,
        end_year: Optional[int] = None,
        state: Optional[str] = None,
        district: Optional[str] = None,
        method: Optional[str] = "pearson",
        categories: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        self._ensure_initialized()
        t0 = time.perf_counter()

        s_year, e_year = self._validate_year_range(start_year, end_year)
        state_norm = self._normalize_state(state)
        district_norm = self._normalize_district(district, state_norm)

        method_norm = str(method or "pearson").strip().lower()
        if method_norm not in ("pearson", "spearman"):
            raise AnalyticsError(
                "method parameter must be either 'pearson' or 'spearman'.",
                status_code=400,
                error_code="INVALID_METHOD",
            )

        allowed_excl = set(self.mutually_exclusive_categories)
        if not categories:
            selected_cats = [c for c in DEFAULT_CORRELATION_CATEGORIES if c in allowed_excl]
        else:
            seen = set()
            selected_cats = []
            for raw_cat in categories:
                norm_cat = str(raw_cat).strip().upper()
                if not norm_cat:
                    continue
                if norm_cat not in allowed_excl:
                    raise AnalyticsError(
                        f"Category '{raw_cat}' is not eligible for correlation analysis. "
                        f"TOTAL IPC CRIMES, OTHER IPC CRIMES, and overlapping parent-child subcategories are excluded; "
                        f"choose from mutually exclusive categories.",
                        status_code=400,
                        error_code="INVALID_CORRELATION_CATEGORY",
                    )
                if norm_cat not in seen:
                    seen.add(norm_cat)
                    selected_cats.append(norm_cat)

        if len(selected_cats) < CORRELATION_MIN_CATEGORIES:
            raise AnalyticsError(
                f"At least {CORRELATION_MIN_CATEGORIES} distinct mutually exclusive crime categories are required.",
                status_code=400,
                error_code="INSUFFICIENT_CATEGORIES",
            )
        if len(selected_cats) > CORRELATION_MAX_CATEGORIES:
            raise AnalyticsError(
                f"At most {CORRELATION_MAX_CATEGORIES} crime categories may be correlated per request.",
                status_code=400,
                error_code="CATEGORY_LIMIT_EXCEEDED",
            )

        df_source = self._get_aggregate_source(district_norm)
        mask = (df_source["YEAR"] >= s_year) & (df_source["YEAR"] <= e_year)
        if district_norm and state_norm:
            loc_type = "district"
            mask &= (df_source["STATE/UT"] == state_norm) & (df_source["DISTRICT"] == district_norm)
        elif state_norm:
            loc_type = "state"
            mask &= (df_source["STATE/UT"] == state_norm)
        else:
            loc_type = "national"

        filtered = df_source.loc[mask]
        annual_df = filtered.groupby("YEAR")[selected_cats].sum().sort_index()

        result = compute_correlation_matrix(annual_df, selected_cats, method=method_norm)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        method_desc = (
            "Pearson product-moment correlation (linear association)"
            if method_norm == "pearson"
            else "Spearman rank correlation (monotonic association)"
        )

        return {
            "status": result["status"],
            "insufficient_data": result["insufficient_data"],
            "insufficient_data_reason": result["insufficient_data_reason"],
            "method": method_norm,
            "location_type": loc_type,
            "state": state_norm,
            "district": district_norm,
            "start_year": s_year,
            "end_year": e_year,
            "min_paired_observations": CORRELATION_MIN_PAIRED_OBSERVATIONS,
            "observed_years_count": result["observed_years_count"],
            "computation_time_ms": elapsed_ms,
            "categories": selected_cats,
            "matrix": result["matrix"],
            "observation_counts": result["observation_counts"],
            "undefined_pair_count": result["undefined_pair_count"],
            "strongest_positive": result["strongest_positive"],
            "strongest_negative": result["strongest_negative"],
            "methodology_note": (
                f"Computed using {method_desc} across annual aggregated NCRB crime counts "
                f"for mutually exclusive crime categories (minimum {CORRELATION_MIN_PAIRED_OBSERVATIONS} "
                "paired annual observations). Overlapping child subcategories and TOTAL IPC CRIMES "
                "are excluded, missing years are never imputed as zero, and constant or insufficient "
                "pairs are reported as null (N/A)."
            ),
            "disclaimer": (
                "Correlation does not imply causation. Strong statistical associations between "
                "historical NCRB (2001–2012) crime categories often reflect shared temporal trends, "
                "population growth, urbanization, or reporting reforms rather than one crime causing another."
            ),
        }

    # -------------------------------------------------------------------------
    # G2. State-Level Geographical Crime Heatmap (Phase 03.7)
    # -------------------------------------------------------------------------
    def get_state_heatmap(
        self,
        start_year: Optional[int] = None,
        end_year: Optional[int] = None,
        category: Optional[str] = "TOTAL IPC CRIMES",
    ) -> Dict[str, Any]:
        """
        Aggregates historical recorded crime counts across all States/UTs for a
        selected year range and crime category in one read-only pass.

        - Reuses self._get_aggregate_source(None) so aggregate district rows
          ('TOTAL', 'DELHI UT TOTAL') are excluded and never double-counted.
        - Calculates annual averages strictly using actual observed years
          (never imputing missing years as zero).
        - Includes per-state and national annual series so clicking a state
          does not require additional per-state API calls.
        """
        self._ensure_initialized()
        t0 = time.perf_counter()

        s_year, e_year = self._validate_year_range(start_year, end_year)
        cat_norm = self._normalize_category(category)

        df_source = self._get_aggregate_source(None)
        filtered = df_source[(df_source["YEAR"] >= s_year) & (df_source["YEAR"] <= e_year)]

        # Aggregate per (STATE/UT, YEAR)
        state_year_df = (
            filtered.groupby(["STATE/UT", "YEAR"], as_index=False)[cat_norm]
            .sum()
            .sort_values(["STATE/UT", "YEAR"])
        )

        states_payload: List[Dict[str, Any]] = []
        for state_name, grp in state_year_df.groupby("STATE/UT", sort=True):
            series = [
                {"year": int(row["YEAR"]), "count": int(round(float(row[cat_norm])))}
                for _, row in grp.iterrows()
            ]
            obs_years = len(series)
            if obs_years == 0:
                continue
            total_count = sum(pt["count"] for pt in series)
            avg_annual = round(total_count / obs_years, 2)
            peak = max(series, key=lambda pt: (pt["count"], pt["year"]))
            states_payload.append({
                "state": str(state_name),
                "total_count": int(total_count),
                "observed_years": int(obs_years),
                "average_annual_count": float(avg_annual),
                "highest_year": {"year": int(peak["year"]), "count": int(peak["count"])},
                "series": series,
            })

        # National summary across all observed states/years in range
        nat_year_df = (
            filtered.groupby("YEAR", as_index=False)[cat_norm]
            .sum()
            .sort_values("YEAR")
        )
        nat_series = [
            {"year": int(row["YEAR"]), "count": int(round(float(row[cat_norm])))}
            for _, row in nat_year_df.iterrows()
        ]
        nat_obs_years = len(nat_series)
        nat_total = sum(pt["count"] for pt in nat_series)
        nat_avg = round(nat_total / nat_obs_years, 2) if nat_obs_years > 0 else 0.0
        nat_peak = max(nat_series, key=lambda pt: (pt["count"], pt["year"])) if nat_series else None

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return {
            "status": "success",
            "category": cat_norm,
            "start_year": s_year,
            "end_year": e_year,
            "states_with_data": len(states_payload),
            "computation_time_ms": elapsed_ms,
            "national_summary": {
                "total_count": int(nat_total),
                "observed_years": int(nat_obs_years),
                "average_annual_count": float(nat_avg),
                "highest_year": (
                    {"year": int(nat_peak["year"]), "count": int(nat_peak["count"])}
                    if nat_peak
                    else None
                ),
                "series": nat_series,
            },
            "states": states_payload,
            "disclaimer": (
                "This map visualizes historical recorded crime counts from NCRB data (2001–2012). "
                "It does not represent current crime conditions, population-adjusted crime rates "
                "or regional safety rankings."
            ),
        }

    # -------------------------------------------------------------------------
    # H. Model Evaluation Information Endpoint
    # -------------------------------------------------------------------------
    def get_model_evaluation(self) -> Dict[str, Any]:
        self._ensure_initialized()
        if not self.metadata:
            raise AnalyticsError("Model evaluation metadata is not available.", status_code=404, error_code="METADATA_UNAVAILABLE")

        # Reuse cached global split-frequency importance from CrimeService (zero extra model copies)
        feature_importances = None
        feature_importances_note = (
            "Feature importances were computed in the exploratory research notebook phase and are "
            "not serialized in the pure-Python Random Forest model artifact."
        )
        try:
            from api.services.crime_service import crime_service
            cached_importance = crime_service.get_global_importance()
            if cached_importance:
                feature_importances = cached_importance
                feature_importances_note = cached_importance.get(
                    "methodology_note", feature_importances_note
                )
        except Exception:
            pass

        return {
            "model_type": "PureRandomForestClassifier",
            "n_estimators": self.metadata.get("n_estimators", 300),
            "test_accuracy": self.metadata.get("test_accuracy", 0.0),
            "train_years": self.metadata.get("train_years", [2001, 2008]),
            "test_years": self.metadata.get("test_years", [2009, 2011]),
            "train_samples": self.metadata.get("train_samples", 0),
            "test_samples": self.metadata.get("test_samples", 0),
            "classes": self.metadata.get("classes", []),
            "feature_names": self.metadata.get("feature_names", []),
            "confusion_matrix": self.metadata.get("confusion_matrix", []),
            "class_report": self.metadata.get("class_report", {}),
            "feature_importances": feature_importances,
            "feature_importances_note": feature_importances_note,
            "disclaimer": (
                "Model evaluation reflects empirical classification performance on historical held-out test data (2009–2011) "
                "and does not represent the real-world probability that a crime will occur."
            )
        }

# Global singleton instance
analytics_service = AnalyticsService()
