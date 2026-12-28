import os
import sys
import unittest
from pathlib import Path
import numpy as np
import pandas as pd

ML_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from fastapi.testclient import TestClient
from api.main import app
from api.services.analytics_service import (
    analytics_service,
    compute_correlation_matrix,
)


class TestHistoricalCrimeCorrelation(unittest.TestCase):
    """
    Focused regression tests for Phase 03.4 Crime Correlation Analysis.
    Does not modify the original NCRB dataset and does not load rf_model.joblib.
    """

    @classmethod
    def setUpClass(cls):
        cls._prev_env = os.environ.get("ENVIRONMENT")
        cls._prev_key = os.environ.get("ML_API_KEY")
        os.environ["ENVIRONMENT"] = "development"
        os.environ["ML_API_KEY"] = "phase03_4_corr_test_key"

        analytics_service.initialize()
        cls.client = TestClient(app)
        cls.headers = {"X-API-Key": "phase03_4_corr_test_key"}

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

    # 1. Perfect positive (+1.0) and perfect negative (-1.0) synthetic fixtures
    def test_01_perfect_positive_and_negative_correlation(self):
        df = pd.DataFrame({
            "A": [10, 20, 30, 40, 50, 60],
            "B": [20, 40, 60, 80, 100, 120],
            "C": [120, 100, 80, 60, 40, 20],
        })
        res = compute_correlation_matrix(df, ["A", "B", "C"], method="pearson")
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["matrix"][0][1], 1.0)
        self.assertEqual(res["matrix"][1][0], 1.0)
        self.assertEqual(res["matrix"][0][2], -1.0)
        self.assertEqual(res["matrix"][2][0], -1.0)
        self.assertEqual(res["observation_counts"][0][1], 6)
        self.assertEqual(res["strongest_positive"]["coefficient"], 1.0)
        self.assertEqual(res["strongest_negative"]["coefficient"], -1.0)

    # 2. Pearson vs Spearman reference values on non-linear monotonic data
    def test_02_pearson_vs_spearman_nonlinear_monotonic(self):
        # Monotonic exponential curve: Spearman = 1.0, Pearson < 1.0
        df = pd.DataFrame({
            "X": [1, 2, 3, 4, 5, 6],
            "Y": [1, 2, 4, 16, 64, 512],
        })
        res_s = compute_correlation_matrix(df, ["X", "Y"], method="spearman")
        res_p = compute_correlation_matrix(df, ["X", "Y"], method="pearson")
        self.assertEqual(res_s["matrix"][0][1], 1.0)
        self.assertLess(res_p["matrix"][0][1], 0.85)
        self.assertGreater(res_p["matrix"][0][1], 0.65)

    # 3. Constant series returns None (never NaN or 0)
    def test_03_constant_series_returns_null(self):
        df = pd.DataFrame({
            "A": [10, 20, 30, 40, 50, 60],
            "CONST": [5, 5, 5, 5, 5, 5],
        })
        res = compute_correlation_matrix(df, ["A", "CONST"], method="pearson")
        self.assertIsNone(res["matrix"][0][1])
        self.assertIsNone(res["matrix"][1][0])
        self.assertIsNone(res["matrix"][1][1])
        self.assertEqual(res["undefined_pair_count"], 1)

    # 4. Missing observations reduce paired count without imputing 0
    def test_04_missing_observations_not_imputed_as_zero(self):
        df = pd.DataFrame({
            "A": [10, 20, np.nan, 40, 50, 60, 70],
            "B": [10, 20, 999, 40, 50, 60, 70],
        })
        res = compute_correlation_matrix(df, ["A", "B"], method="pearson")
        self.assertEqual(res["observation_counts"][0][1], 6)
        self.assertEqual(res["matrix"][0][1], 1.0)

    # 5. Insufficient observations (<5) returns insufficient_data & None
    def test_05_insufficient_observations(self):
        df = pd.DataFrame({
            "A": [10, 20, 30, 40],
            "B": [15, 25, 35, 45],
        })
        res = compute_correlation_matrix(df, ["A", "B"], method="pearson")
        self.assertTrue(res["insufficient_data"])
        self.assertEqual(res["status"], "insufficient_data")
        self.assertIsNone(res["matrix"][0][1])
        self.assertEqual(res["observation_counts"][0][1], 4)

    # 6. Overlapping child subcategories & TOTAL IPC CRIMES rejected by API
    def test_06_overlapping_and_total_categories_rejected(self):
        r_tot = self.client.get(
            "/analytics/correlation?categories=THEFT,TOTAL%20IPC%20CRIMES",
            headers=self.headers,
        )
        self.assertEqual(r_tot.status_code, 400)
        self.assertEqual(r_tot.json()["detail"]["error"], "INVALID_CORRELATION_CATEGORY")

        r_child = self.client.get(
            "/analytics/correlation?categories=THEFT,AUTO%20THEFT",
            headers=self.headers,
        )
        self.assertEqual(r_child.status_code, 400)
        self.assertEqual(r_child.json()["detail"]["error"], "INVALID_CORRELATION_CATEGORY")

    # 7. Real NCRB API endpoints (national, state, district), symmetry, bounds, auth, validation
    def test_07_real_ncrb_api_symmetry_bounds_and_security(self):
        # Missing API key -> 401
        r_unauth = self.client.get("/analytics/correlation")
        self.assertEqual(r_unauth.status_code, 401)

        # Invalid method -> 400
        r_bad_method = self.client.get("/analytics/correlation?method=kendall", headers=self.headers)
        self.assertEqual(r_bad_method.status_code, 400)
        self.assertEqual(r_bad_method.json()["detail"]["error"], "INVALID_METHOD")

        # National Pearson & Spearman
        r_nat_p = self.client.get("/analytics/correlation?method=pearson", headers=self.headers)
        self.assertEqual(r_nat_p.status_code, 200)
        d_nat_p = r_nat_p.json()
        self.assertEqual(d_nat_p["location_type"], "national")
        self.assertEqual(d_nat_p["observed_years_count"], 12)
        m = d_nat_p["matrix"]
        n = len(d_nat_p["categories"])
        for i in range(n):
            for j in range(n):
                self.assertEqual(m[i][j], m[j][i], "Matrix must be symmetric")
                if m[i][j] is not None:
                    self.assertGreaterEqual(m[i][j], -1.0)
                    self.assertLessEqual(m[i][j], 1.0)

        r_nat_s = self.client.get("/analytics/correlation?method=spearman", headers=self.headers)
        self.assertEqual(r_nat_s.status_code, 200)
        d_nat_s = r_nat_s.json()

        r_st = self.client.get("/analytics/correlation?state=MAHARASHTRA&method=pearson", headers=self.headers)
        self.assertEqual(r_st.status_code, 200)
        d_st = r_st.json()

        r_dist = self.client.get(
            "/analytics/correlation?state=ANDHRA%20PRADESH&district=ADILABAD&method=pearson",
            headers=self.headers,
        )
        self.assertEqual(r_dist.status_code, 200)
        d_dist = r_dist.json()

        print(
            f"\n[PERF] National(P)={d_nat_p['computation_time_ms']}ms | National(S)={d_nat_s['computation_time_ms']}ms | "
            f"State={d_st['computation_time_ms']}ms | District={d_dist['computation_time_ms']}ms"
        )
        print(f"[REAL NAT PEARSON] strongest_pos={d_nat_p['strongest_positive']} | strongest_neg={d_nat_p['strongest_negative']}")
        print(f"[REAL NAT SPEARMAN] strongest_pos={d_nat_s['strongest_positive']} | strongest_neg={d_nat_s['strongest_negative']}")
        print(f"[REAL MAH PEARSON] strongest_pos={d_st['strongest_positive']} | strongest_neg={d_st['strongest_negative']}")


if __name__ == "__main__":
    unittest.main()
