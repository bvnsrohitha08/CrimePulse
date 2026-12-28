import time
from typing import Any, Dict, List
import numpy as np
import pandas as pd

from src.config import FEATURE_NAMES, PREDICTION_CATEGORIES

HUMAN_READABLE_FEATURE_LABELS: Dict[str, str] = {
    "YEAR": "Historical Observation Year",
    "THEFT": "Theft Cases (Count)",
    "HURT/GREVIOUS HURT": "Hurt / Grievous Hurt Cases (Count)",
    "CAUSING DEATH BY NEGLIGENCE": "Negligent Death Cases (Count)",
    "RIOTS": "Riots Cases (Count)",
    "BURGLARY": "Burglary Cases (Count)",
    "MURDER": "Murder Cases (Count)",
    "THEFT_RATIO": "Theft Share (Ratio)",
    "HURT/GREVIOUS HURT_RATIO": "Hurt / Grievous Hurt Share (Ratio)",
    "CAUSING DEATH BY NEGLIGENCE_RATIO": "Negligent Death Share (Ratio)",
    "RIOTS_RATIO": "Riots Share (Ratio)",
    "BURGLARY_RATIO": "Burglary Share (Ratio)",
    "MURDER_RATIO": "Murder Share (Ratio)",
    "STATE_ENCODED": "State / UT Identifier",
    "DISTRICT_ENCODED": "District Identifier",
}

FEATURE_GROUPS: Dict[str, str] = {
    "YEAR": "Temporal",
    "STATE_ENCODED": "Geographic",
    "DISTRICT_ENCODED": "Geographic",
    "THEFT": "Crime Count",
    "HURT/GREVIOUS HURT": "Crime Count",
    "CAUSING DEATH BY NEGLIGENCE": "Crime Count",
    "RIOTS": "Crime Count",
    "BURGLARY": "Crime Count",
    "MURDER": "Crime Count",
    "THEFT_RATIO": "Crime Ratio",
    "HURT/GREVIOUS HURT_RATIO": "Crime Ratio",
    "CAUSING DEATH BY NEGLIGENCE_RATIO": "Crime Ratio",
    "RIOTS_RATIO": "Crime Ratio",
    "BURGLARY_RATIO": "Crime Ratio",
    "MURDER_RATIO": "Crime Ratio",
}


def compute_global_split_importance(rf_model) -> Dict[str, Any]:
    """
    Computes deterministic global split-frequency feature importance directly from
    the existing trained PureRandomForestClassifier trees without retraining.

    Because PureDecisionTree Node objects store split feature indices and thresholds
    (but not node sample counts or Gini impurity decreases), genuine impurity-based
    (MDI) importance is unavailable; this metric is explicitly labeled as
    Tree Split-Frequency Importance.
    """
    t0 = time.perf_counter()
    num_features = len(FEATURE_NAMES)
    split_counts = np.zeros(num_features, dtype=int)

    def _walk(node) -> None:
        if node is None or node.is_leaf:
            return
        feat_idx = node.feature
        if feat_idx is not None and 0 <= feat_idx < num_features:
            split_counts[feat_idx] += 1
        _walk(node.left)
        _walk(node.right)

    trees = getattr(rf_model, "trees", []) or []
    for tree in trees:
        _walk(getattr(tree, "root", None))

    total_splits = int(split_counts.sum())
    items: List[Dict[str, Any]] = []
    for idx, feat_name in enumerate(FEATURE_NAMES):
        cnt = int(split_counts[idx])
        pct = round((cnt / total_splits) * 100.0, 2) if total_splits > 0 else 0.0
        items.append({
            "feature": feat_name,
            "label": HUMAN_READABLE_FEATURE_LABELS.get(feat_name, feat_name),
            "feature_group": FEATURE_GROUPS.get(feat_name, "Other"),
            "split_count": cnt,
            "importance_percentage": pct,
        })

    items.sort(key=lambda x: (x["split_count"], x["feature"]), reverse=True)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "method": "split_frequency",
        "method_label": "Tree Split-Frequency Importance",
        "total_trees": len(trees),
        "total_internal_splits": total_splits,
        "computation_time_ms": elapsed_ms,
        "features": items,
        "methodology_note": (
            "Measures how frequently each of the 15 model features is used as a decision split "
            f"across all {len(trees)} trained Random Forest trees ({total_splits:,} internal splits). "
            "Explicitly reported as split-frequency importance rather than impurity-based (MDI) "
            "importance or SHAP values, because the serialized pure-Python tree nodes do not retain "
            "per-node impurity or sample-count statistics."
        ),
    }


def _build_feature_row(
    counts_map: Dict[str, float],
    year: int,
    state_encoded: int,
    district_encoded: int,
) -> Dict[str, Any]:
    """Constructs the exact 15-feature dict matching CrimePredictor's feature engineering."""
    row: Dict[str, Any] = {crime: float(counts_map[crime]) for crime in PREDICTION_CATEGORIES}
    total_crimes = sum(row.values())
    denominator = total_crimes if total_crimes > 0 else 1.0
    for crime in PREDICTION_CATEGORIES:
        row[f"{crime}_RATIO"] = row[crime] / denominator
    row["STATE_ENCODED"] = int(state_encoded)
    row["DISTRICT_ENCODED"] = int(district_encoded)
    row["YEAR"] = int(year)
    return row


def explain_prediction_sensitivity(
    predictor,
    state: str,
    district: str,
    year: int,
) -> Dict[str, Any]:
    """
    Performs lightweight, deterministic local input sensitivity analysis for a single
    historical prediction using the existing trained PureRandomForestClassifier.

    Perturbs each of the 6 historical crime-count inputs individually (-50% and +50%,
    or +10 when baseline count is 0), recalculates all 6 dependent crime ratios
    consistently, and executes ONE batched predict_proba call (at most 12 rows).

    Does not mutate the dataset or model, and is explicitly labeled as input sensitivity
    (not SHAP values and not causal explanations).
    """
    t0 = time.perf_counter()

    # 1. Obtain exact baseline prediction via the unmodified CrimePredictor
    baseline = predictor.predict_next_year_crime(state, district, year)
    if baseline.get("status") != "success":
        return baseline

    state_norm = baseline["state"]
    district_norm = baseline["district"]
    input_year = int(baseline["input_year"])
    target_year = int(baseline["target_year"])
    predicted_crime = baseline["predicted_crime"]
    baseline_conf = float(baseline["confidence_percentage"])

    state_encoder = predictor.encoders["state_encoder"]
    district_encoder = predictor.encoders["district_encoder"]
    target_encoder = predictor.encoders["target_encoder"]

    target_classes = list(target_encoder.classes_)
    pred_class_idx = target_classes.index(predicted_crime)

    # Read historical baseline row without mutating predictor.dataset
    record = predictor.dataset[
        (predictor.dataset["STATE/UT"] == state_norm)
        & (predictor.dataset["DISTRICT"] == district_norm)
        & (predictor.dataset["YEAR"] == input_year)
    ]
    if record.empty:
        return {
            "status": "error",
            "error_type": "RECORD_NOT_FOUND",
            "message": f"No historical record found for State '{state_norm}', District '{district_norm}', Year {input_year}.",
        }

    row_series = record.iloc[0]
    base_counts = {crime: float(row_series[crime]) for crime in PREDICTION_CATEGORIES}
    state_enc = int(state_encoder.transform([state_norm])[0])
    district_enc = int(district_encoder.transform([district_norm])[0])

    # 2. Build bounded perturbations (max 12 rows: 6 features x decrease/increase)
    perturbed_rows: List[Dict[str, Any]] = []
    meta_specs: List[Dict[str, Any]] = []

    for crime in PREDICTION_CATEGORIES:
        base_val = base_counts[crime]
        dec_val = round(base_val * 0.5, 2) if base_val > 0 else 0.0
        inc_val = round(base_val * 1.5, 2) if base_val > 0 else 10.0

        dec_counts = dict(base_counts)
        dec_counts[crime] = dec_val
        dec_idx = len(perturbed_rows)
        perturbed_rows.append(_build_feature_row(dec_counts, input_year, state_enc, district_enc))

        inc_counts = dict(base_counts)
        inc_counts[crime] = inc_val
        inc_idx = len(perturbed_rows)
        perturbed_rows.append(_build_feature_row(inc_counts, input_year, state_enc, district_enc))

        meta_specs.append({
            "feature": crime,
            "label": HUMAN_READABLE_FEATURE_LABELS.get(crime, crime),
            "baseline_count": int(round(base_val)),
            "decreased_count": round(dec_val, 2),
            "increased_count": round(inc_val, 2),
            "decrease_label": "-50%" if base_val > 0 else "0 (already 0)",
            "increase_label": "+50%" if base_val > 0 else "+10 cases",
            "dec_idx": dec_idx,
            "inc_idx": inc_idx,
        })

    # 3. Single batched inference call (12 rows)
    perturbed_df = pd.DataFrame(perturbed_rows)[FEATURE_NAMES]
    probas_batch = predictor.rf_model.predict_proba(perturbed_df)

    # 4. Compare perturbed probabilities of the original predicted class against baseline
    sensitivities: List[Dict[str, Any]] = []
    for spec in meta_specs:
        dec_probs = probas_batch[spec["dec_idx"]]
        inc_probs = probas_batch[spec["inc_idx"]]

        dec_prob_pct = round(float(dec_probs[pred_class_idx] * 100.0), 2)
        inc_prob_pct = round(float(inc_probs[pred_class_idx] * 100.0), 2)

        delta_dec = round(dec_prob_pct - baseline_conf, 2)
        delta_inc = round(inc_prob_pct - baseline_conf, 2)
        max_abs_delta = round(max(abs(delta_dec), abs(delta_inc)), 2)

        dec_top = target_classes[int(np.argmax(dec_probs))]
        inc_top = target_classes[int(np.argmax(inc_probs))]
        flipped_to = None
        if dec_top != predicted_crime:
            flipped_to = dec_top
        elif inc_top != predicted_crime:
            flipped_to = inc_top

        # Plain-English explanation
        if max_abs_delta < 0.25:
            summary = (
                f"Adjusting {spec['label']} (baseline: {spec['baseline_count']:,}) had minimal effect "
                f"on confidence for {predicted_crime} ({baseline_conf:.2f}%)."
            )
        else:
            if abs(delta_dec) >= abs(delta_inc):
                direction_text = f"Reducing {spec['label']} ({spec['decrease_label']}) shifted confidence from {baseline_conf:.2f}% to {dec_prob_pct:.2f}% ({delta_dec:+.2f} pp)"
            else:
                direction_text = f"Increasing {spec['label']} ({spec['increase_label']}) shifted confidence from {baseline_conf:.2f}% to {inc_prob_pct:.2f}% ({delta_inc:+.2f} pp)"
            if flipped_to:
                summary = f"{direction_text}, changing the top predicted class to {flipped_to}."
            else:
                summary = f"{direction_text}, keeping {predicted_crime} as the top class."

        sensitivities.append({
            "feature": spec["feature"],
            "label": spec["label"],
            "baseline_count": spec["baseline_count"],
            "decreased_count": spec["decreased_count"],
            "increased_count": spec["increased_count"],
            "decrease_label": spec["decrease_label"],
            "increase_label": spec["increase_label"],
            "baseline_probability_percentage": baseline_conf,
            "decreased_probability_percentage": dec_prob_pct,
            "increased_probability_percentage": inc_prob_pct,
            "delta_on_decrease": delta_dec,
            "delta_on_increase": delta_inc,
            "max_abs_delta": max_abs_delta,
            "flips_prediction": flipped_to is not None,
            "flipped_to_category": flipped_to,
            "summary": summary,
        })

    sensitivities.sort(key=lambda x: (x["max_abs_delta"], x["baseline_count"]), reverse=True)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "status": "success",
        "method": "input_sensitivity",
        "method_label": "Local Input Sensitivity Analysis",
        "state": state_norm,
        "district": district_norm,
        "input_year": input_year,
        "target_year": target_year,
        "predicted_crime": predicted_crime,
        "baseline_confidence_percentage": baseline_conf,
        "inference_calls": 1,
        "perturbed_samples_evaluated": len(perturbed_rows),
        "computation_time_ms": elapsed_ms,
        "sensitivities": sensitivities,
        "methodology_note": (
            "Measures how the trained Random Forest model's confidence for the original predicted "
            "class responds when each historical crime count is individually decreased (-50%) or "
            "increased (+50%, or +10 when zero) with all dependent crime ratios recalculated. "
            "These results represent local input sensitivity—not SHAP values, not causal relationships, "
            "and not real-world crime probabilities."
        ),
    }


MAX_SIMULATION_CRIME_COUNT = 1_000_000


def simulate_what_if_scenario(
    predictor,
    state: str,
    district: str,
    year: int,
    scenario_counts: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """
    Executes a read-only What-if scenario simulation using the existing trained
    PureRandomForestClassifier without mutating the dataset or model.

    - Retrieves the exact baseline historical record for (state, district, year).
    - Validates optional overrides for the 6 crime-count features (non-negative integers <= 1,000,000).
    - Recalculates all 6 dependent crime ratios using _build_feature_row() (exact original formula).
    - Handles all-zero crime counts safely (denominator = 1.0).
    - Compares original vs. simulated dominant class and all 6 class probabilities.
    """
    t0 = time.perf_counter()

    # 1. Exact baseline prediction via unmodified CrimePredictor
    baseline = predictor.predict_next_year_crime(state, district, year)
    if baseline.get("status") != "success":
        return baseline

    state_norm = baseline["state"]
    district_norm = baseline["district"]
    input_year = int(baseline["input_year"])
    target_year = int(baseline["target_year"])

    state_encoder = predictor.encoders["state_encoder"]
    district_encoder = predictor.encoders["district_encoder"]
    target_encoder = predictor.encoders["target_encoder"]
    target_classes = list(target_encoder.classes_)

    record = predictor.dataset[
        (predictor.dataset["STATE/UT"] == state_norm)
        & (predictor.dataset["DISTRICT"] == district_norm)
        & (predictor.dataset["YEAR"] == input_year)
    ]
    if record.empty:
        return {
            "status": "error",
            "error_type": "RECORD_NOT_FOUND",
            "message": f"No historical record found for State '{state_norm}', District '{district_norm}', Year {input_year}.",
        }

    row_series = record.iloc[0]
    original_counts: Dict[str, int] = {
        crime: int(round(float(row_series[crime]))) for crime in PREDICTION_CATEGORIES
    }
    simulated_counts: Dict[str, int] = dict(original_counts)

    # 2. Validate scenario_counts overrides strictly
    if scenario_counts is not None:
        if not isinstance(scenario_counts, dict):
            return {
                "status": "error",
                "error_type": "INVALID_INPUT",
                "message": "scenario_counts must be a JSON object mapping crime categories to non-negative integers.",
            }

        allowed_set = set(PREDICTION_CATEGORIES)
        for raw_key, raw_val in scenario_counts.items():
            key_norm = str(raw_key).strip().upper()
            if key_norm not in allowed_set:
                return {
                    "status": "error",
                    "error_type": "INVALID_SCENARIO_FEATURE",
                    "message": f"Unknown crime feature '{raw_key}'. Allowed features: {PREDICTION_CATEGORIES}",
                }
            if isinstance(raw_val, bool) or raw_val is None:
                return {
                    "status": "error",
                    "error_type": "INVALID_SCENARIO_VALUE",
                    "message": f"Count for '{key_norm}' must be a non-negative integer.",
                }
            if isinstance(raw_val, float):
                if not np.isfinite(raw_val) or not raw_val.is_integer():
                    return {
                        "status": "error",
                        "error_type": "INVALID_SCENARIO_VALUE",
                        "message": f"Count for '{key_norm}' must be a finite integer.",
                    }
                int_val = int(raw_val)
            elif isinstance(raw_val, int):
                int_val = raw_val
            else:
                return {
                    "status": "error",
                    "error_type": "INVALID_SCENARIO_VALUE",
                    "message": f"Count for '{key_norm}' must be a non-negative integer.",
                }

            if int_val < 0 or int_val > MAX_SIMULATION_CRIME_COUNT:
                return {
                    "status": "error",
                    "error_type": "INVALID_SCENARIO_VALUE",
                    "message": f"Count for '{key_norm}' must be between 0 and {MAX_SIMULATION_CRIME_COUNT:,}.",
                }
            simulated_counts[key_norm] = int_val

    # 3. Build exact 15-feature simulated vector & execute 1 single RF inference
    state_enc = int(state_encoder.transform([state_norm])[0])
    district_enc = int(district_encoder.transform([district_norm])[0])
    sim_row = _build_feature_row(simulated_counts, input_year, state_enc, district_enc)
    sim_df = pd.DataFrame([sim_row])[FEATURE_NAMES]

    sim_probas = predictor.rf_model.predict_proba(sim_df)[0]
    sim_pred_idx = int(np.argmax(sim_probas))
    sim_predicted_crime = str(target_encoder.inverse_transform([sim_pred_idx])[0])
    sim_confidence = round(float(sim_probas[sim_pred_idx] * 100.0), 2)

    orig_prob_map: Dict[str, float] = {
        item["crime_category"]: float(item["probability_percentage"])
        for item in baseline["probabilities"]
    }

    sim_probabilities: List[Dict[str, Any]] = []
    comparisons: List[Dict[str, Any]] = []
    for idx, cls_name in enumerate(target_classes):
        sim_pct = round(float(sim_probas[idx] * 100.0), 2)
        orig_pct = round(float(orig_prob_map.get(cls_name, 0.0)), 2)
        sim_probabilities.append({
            "crime_category": cls_name,
            "probability_percentage": sim_pct,
        })
        comparisons.append({
            "crime_category": cls_name,
            "original_probability_percentage": orig_pct,
            "simulated_probability_percentage": sim_pct,
            "delta_percentage_points": round(sim_pct - orig_pct, 2),
        })

    sim_probabilities.sort(key=lambda x: x["probability_percentage"], reverse=True)
    comparisons.sort(
        key=lambda x: max(x["original_probability_percentage"], x["simulated_probability_percentage"]),
        reverse=True,
    )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    # 4. Historical-range & all-zero interpretability warnings (informational only; never alters predictions)
    all_zero_scenario = sum(simulated_counts.values()) == 0
    historical_range_warnings: List[Dict[str, Any]] = []
    district_history = predictor.dataset[
        (predictor.dataset["STATE/UT"] == state_norm)
        & (predictor.dataset["DISTRICT"] == district_norm)
    ]
    observed_years_count = int(district_history["YEAR"].nunique()) if not district_history.empty else 0
    if observed_years_count >= 2:
        for crime in PREDICTION_CATEGORIES:
            hist_series = district_history[crime].dropna()
            if len(hist_series) < 2:
                continue
            hist_min = int(round(float(hist_series.min())))
            hist_max = int(round(float(hist_series.max())))
            sim_val = simulated_counts[crime]
            if sim_val > hist_max:
                label = HUMAN_READABLE_FEATURE_LABELS.get(crime, crime)
                historical_range_warnings.append({
                    "feature": crime,
                    "label": label,
                    "simulated_count": sim_val,
                    "historical_min": hist_min,
                    "historical_max": hist_max,
                    "observed_years": observed_years_count,
                    "message": (
                        f"Historical-range warning: {label} ({sim_val:,}) exceeds the observed "
                        f"2001–2012 historical range for {district_norm} ({hist_min:,}–{hist_max:,} "
                        f"across {observed_years_count} years). Model outputs outside observed ranges "
                        f"should be interpreted cautiously."
                    ),
                })

    return {
        "status": "success",
        "method": "what_if_simulation",
        "state": state_norm,
        "district": district_norm,
        "input_year": input_year,
        "target_year": target_year,
        "original_counts": original_counts,
        "simulated_counts": simulated_counts,
        "original_prediction": baseline["predicted_crime"],
        "original_confidence_percentage": baseline["confidence_percentage"],
        "original_probabilities": baseline["probabilities"],
        "simulated_prediction": sim_predicted_crime,
        "simulated_confidence_percentage": sim_confidence,
        "simulated_probabilities": sim_probabilities,
        "probability_comparisons": comparisons,
        "category_changed": sim_predicted_crime != baseline["predicted_crime"],
        "all_zero_scenario": all_zero_scenario,
        "historical_range_warnings": historical_range_warnings,
        "computation_time_ms": elapsed_ms,
        "methodology_note": (
            "Evaluates the unmodified 300-tree PureRandomForestClassifier on user-specified "
            "hypothetical crime counts while preserving state, district, and input year, and "
            "recalculating all six crime ratios using the exact original feature-engineering formula. "
            "Simulations are read-only and are never persisted to prediction history. "
            "Any historical-range warnings compare inputs against observed district min/max counts "
            "and are not a statistically validated out-of-distribution detector."
        ),
        "disclaimer": (
            "What-if simulation results reflect hypothetical model responses under historical "
            "NCRB (2001–2012) feature distributions. Output probabilities are Random Forest leaf "
            "proportions and are not necessarily calibrated real-world probabilities. They do not "
            "represent causal relationships, policy impact guarantees, or real-world future crime forecasts."
        ),
    }
