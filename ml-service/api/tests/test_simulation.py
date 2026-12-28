import os
import sys
import unittest
from pathlib import Path

ML_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from fastapi.testclient import TestClient
from api.main import app
from api.services.crime_service import crime_service


class TestWhatIfSimulation(unittest.TestCase):
    """
    Focused regression tests for Phase 03.5 What-if Prediction Analysis.
    Loads the trained model once, never mutates the dataset or model, and never accesses MongoDB.
    """

    @classmethod
    def setUpClass(cls):
        cls._prev_env = os.environ.get("ENVIRONMENT")
        cls._prev_key = os.environ.get("ML_API_KEY")
        os.environ["ENVIRONMENT"] = "development"
        os.environ["ML_API_KEY"] = "phase03_5_sim_test_key"

        if not crime_service.is_loaded:
            crime_service.initialize()
        cls.client = TestClient(app)
        cls.headers = {"X-API-Key": "phase03_5_sim_test_key"}
        cls.base_payload = {
            "state": "ANDHRA PRADESH",
            "district": "ADILABAD",
            "year": 2011,
        }

    @classmethod
    def tearDownClass(cls):
        if cls._prev_env is None:
            os.environ.pop("ENVIRONMENT", None)
        else:
            os.environ["ENVIRONMENT"] = cls._prev_env
        if cls._prev_key is None:
            os.environ.pop("ML_API_KEY", None)
        else:
            os.environ["ML_API_KEY"] = cls._prev_key

    # 1. Unchanged scenario matches original prediction identically
    def test_01_unchanged_scenario_matches_original(self):
        r = self.client.post("/simulate-crime", json=self.base_payload, headers=self.headers)
        self.assertEqual(r.status_code, 200, r.text)
        d = r.json()
        self.assertEqual(d["target_year"], 2012)
        self.assertEqual(d["original_prediction"], "HURT/GREVIOUS HURT")
        self.assertEqual(d["original_confidence_percentage"], 98.37)
        self.assertEqual(d["simulated_prediction"], "HURT/GREVIOUS HURT")
        self.assertEqual(d["simulated_confidence_percentage"], 98.37)
        self.assertFalse(d["category_changed"])
        for row in d["probability_comparisons"]:
            self.assertEqual(row["delta_percentage_points"], 0.0)
        print(f"\n[UNCHANGED] time={d['computation_time_ms']}ms | orig_counts={d['original_counts']}")

    # 2. Single-feature modification & probability math/bounds
    def test_02_single_feature_modification_and_bounds(self):
        payload = {**self.base_payload, "scenario_counts": {"THEFT": 4000}}
        r = self.client.post("/simulate-crime", json=payload, headers=self.headers)
        self.assertEqual(r.status_code, 200, r.text)
        d = r.json()
        self.assertEqual(d["simulated_counts"]["THEFT"], 4000)
        self.assertEqual(d["original_counts"]["THEFT"], 346)
        self.assertFalse(d["all_zero_scenario"])
        self.assertGreaterEqual(len(d["historical_range_warnings"]), 1)
        self.assertEqual(d["historical_range_warnings"][0]["feature"], "THEFT")
        prob_sum = sum(p["probability_percentage"] for p in d["simulated_probabilities"])
        self.assertAlmostEqual(prob_sum, 100.0, delta=0.2)
        for row in d["probability_comparisons"]:
            self.assertGreaterEqual(row["simulated_probability_percentage"], 0.0)
            self.assertLessEqual(row["simulated_probability_percentage"], 100.0)
            self.assertAlmostEqual(
                row["delta_percentage_points"],
                row["simulated_probability_percentage"] - row["original_probability_percentage"],
                places=2,
            )
        print(
            f"\n[SINGLE THEFT=4000] sim_pred={d['simulated_prediction']} "
            f"({d['simulated_confidence_percentage']}%) | changed={d['category_changed']} | time={d['computation_time_ms']}ms"
        )

    # 3. Simultaneous multi-feature modification & determinism
    def test_03_multi_feature_modification_and_determinism(self):
        payload = {
            **self.base_payload,
            "scenario_counts": {
                "THEFT": 3500,
                "HURT/GREVIOUS HURT": 250,
                "BURGLARY": 800,
            },
        }
        r1 = self.client.post("/simulate-crime", json=payload, headers=self.headers)
        r2 = self.client.post("/simulate-crime", json=payload, headers=self.headers)
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        d1, d2 = r1.json(), r2.json()
        self.assertEqual(d1["simulated_prediction"], d2["simulated_prediction"])
        self.assertEqual(d1["probability_comparisons"], d2["probability_comparisons"])
        print(
            f"\n[MULTI] sim_pred={d1['simulated_prediction']} "
            f"({d1['simulated_confidence_percentage']}%) | changed={d1['category_changed']} | time={d1['computation_time_ms']}ms"
        )

    # 4. All-zero crime counts handled safely (no division error)
    def test_04_all_zero_counts_safe(self):
        zeros = {
            "THEFT": 0,
            "HURT/GREVIOUS HURT": 0,
            "CAUSING DEATH BY NEGLIGENCE": 0,
            "RIOTS": 0,
            "BURGLARY": 0,
            "MURDER": 0,
        }
        r = self.client.post("/simulate-crime", json={**self.base_payload, "scenario_counts": zeros}, headers=self.headers)
        self.assertEqual(r.status_code, 200, r.text)
        d = r.json()
        self.assertEqual(d["simulated_counts"], zeros)
        self.assertTrue(d["all_zero_scenario"])
        self.assertEqual(len(d["simulated_probabilities"]), 6)
        print(
            f"\n[ALL-ZERO] sim_pred={d['simulated_prediction']} "
            f"({d['simulated_confidence_percentage']}%) | changed={d['category_changed']}"
        )

    # 5. Validation & auth rejection + dataset/model non-mutation check
    def test_05_validation_auth_and_non_mutation(self):
        # Missing X-API-Key -> 401
        r_no_key = self.client.post("/simulate-crime", json=self.base_payload)
        self.assertEqual(r_no_key.status_code, 401)

        # Negative value -> 400
        r_neg = self.client.post(
            "/simulate-crime",
            json={**self.base_payload, "scenario_counts": {"THEFT": -10}},
            headers=self.headers,
        )
        self.assertEqual(r_neg.status_code, 400)
        self.assertEqual(r_neg.json()["detail"]["error"], "INVALID_SCENARIO_VALUE")

        # Unknown crime feature -> 400
        r_unk = self.client.post(
            "/simulate-crime",
            json={**self.base_payload, "scenario_counts": {"CYBER_FAKE": 100}},
            headers=self.headers,
        )
        self.assertEqual(r_unk.status_code, 400)
        self.assertEqual(r_unk.json()["detail"]["error"], "INVALID_SCENARIO_FEATURE")

        # Non-integer float -> 400
        r_flt = self.client.post(
            "/simulate-crime",
            json={**self.base_payload, "scenario_counts": {"THEFT": 12.5}},
            headers=self.headers,
        )
        self.assertEqual(r_flt.status_code, 400)

        # Verify original /predict-crime remains 100% unchanged
        r_orig = self.client.post("/predict-crime", json=self.base_payload, headers=self.headers)
        self.assertEqual(r_orig.status_code, 200)
        p = r_orig.json()
        self.assertEqual(p["predicted_crime"], "HURT/GREVIOUS HURT")
        self.assertEqual(p["confidence_percentage"], 98.37)


if __name__ == "__main__":
    unittest.main()
