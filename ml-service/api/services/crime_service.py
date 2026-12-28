import joblib
import sys
import threading
from pathlib import Path

# Add ml-service/crime-prediction to Python path
PREDICTION_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent / "crime-prediction"
if str(PREDICTION_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(PREDICTION_SERVICE_DIR))

from src.predictor import CrimePredictor
from src.config import METADATA_FILE, MODEL_FILE, ENCODERS_FILE
from src.explainer import (
    compute_global_split_importance,
    explain_prediction_sensitivity,
    simulate_what_if_scenario,
)

class CrimeService:
    """
    Singleton service layer wrapping the CrimePredictor and managing model lifecycle.
    Loads model artifacts ONCE upon application startup.
    """
    def __init__(self):
        self.predictor = None
        self.metadata = None
        self.global_importance = None
        self.is_loaded = False
        self._init_lock = threading.Lock()
        self.init_count = 0

    def initialize(self):
        """
        Thread-safe, idempotent initialization of model artifacts and metadata.
        Loads model ONCE per process/serverless instance and reuses across warm requests.
        """
        if self.is_loaded and self.predictor is not None:
            return
        with self._init_lock:
            if self.is_loaded and self.predictor is not None:
                return
            try:
                print(f"Loading ML model artifacts from {MODEL_FILE}...")
                self.predictor = CrimePredictor(
                    model_file=MODEL_FILE,
                    encoders_file=ENCODERS_FILE
                )
                if METADATA_FILE.exists():
                    self.metadata = joblib.load(METADATA_FILE)
                else:
                    self.metadata = {}

                # Precompute and cache global split-frequency importance once per instance
                self.global_importance = compute_global_split_importance(self.predictor.rf_model)

                self.is_loaded = True
                self.init_count += 1
                print(
                    f"ML Model successfully loaded into memory "
                    f"(global split importance cached in {self.global_importance['computation_time_ms']}ms)."
                )
            except Exception as e:
                print(f"Error loading ML model artifacts: {e}")
                self.is_loaded = False
                raise e

    def ensure_initialized(self):
        """Ensures model is initialized once per serverless instance before handling requests."""
        if not self.is_loaded or self.predictor is None:
            self.initialize()

    def get_health(self) -> dict:
        """Returns application health and model load state."""
        if not self.is_loaded:
            try:
                self.ensure_initialized()
            except Exception:
                pass
        return {
            "status": "ok" if self.is_loaded else "unhealthy",
            "service": "crimepulse-ml",
            "model_loaded": self.is_loaded
        }

    def get_model_info(self) -> dict:
        """Returns model metadata and parameters."""
        self.ensure_initialized()
        if not self.is_loaded or self.predictor is None:
            raise RuntimeError("Model service is not initialized.")
            
        classes = list(self.predictor.encoders["target_encoder"].classes_)
        n_estimators = self.metadata.get("n_estimators", 300)
        
        return {
            "model_type": "PureRandomForestClassifier",
            "n_estimators": n_estimators,
            "max_depth": 15,
            "feature_count": 15,
            "class_count": len(classes),
            "classes": classes
        }

    def get_global_importance(self) -> dict | None:
        """Returns cached global split-frequency feature importance."""
        self.ensure_initialized()
        return self.global_importance

    def predict(self, state: str, district: str, year: int) -> dict:
        """Delegates prediction request to CrimePredictor."""
        self.ensure_initialized()
        if not self.is_loaded or self.predictor is None:
            raise RuntimeError("Model service is not initialized.")
            
        return self.predictor.predict_next_year_crime(state, district, year)

    def explain_prediction(self, state: str, district: str, year: int) -> dict:
        """Runs read-only local input sensitivity analysis using the single loaded CrimePredictor."""
        self.ensure_initialized()
        if not self.is_loaded or self.predictor is None:
            raise RuntimeError("Model service is not initialized.")

        return explain_prediction_sensitivity(self.predictor, state, district, year)

    def simulate_scenario(
        self,
        state: str,
        district: str,
        year: int,
        scenario_counts: dict | None = None,
    ) -> dict:
        """Runs read-only What-if scenario simulation using the single loaded CrimePredictor."""
        self.ensure_initialized()
        if not self.is_loaded or self.predictor is None:
            raise RuntimeError("Model service is not initialized.")

        return simulate_what_if_scenario(self.predictor, state, district, year, scenario_counts)

# Shared singleton instance
crime_service = CrimeService()
