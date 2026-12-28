import os
import sys
import unittest
from pathlib import Path

ML_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from fastapi.testclient import TestClient
from api.main import app
from api.services.analytics_service import (
    analytics_service,
    detect_anomalies_in_series,
)


class TestHistoricalCrimeAnomalyDetection(unittest.TestCase):
    """
    Focused regression tests for Phase 03.3 Historical Crime Anomaly Detection.
    Does not modify the original NCRB dataset and does not load rf_model.joblib.
    """

    @classmethod
    def setUpClass(cls):
        cls._prev_env = os.environ.get("ENVIRONMENT")
        cls._prev_key = os.environ.get("ML_API_KEY")
        os.environ["ENVIRONMENT"] = "development"
        os.environ["ML_API_KEY"] = "phase03_3_anomaly_test_key"

        analytics_service.initialize()
        cls.client = TestClient(app)
        cls.headers = {"X-API-Key": "phase03_3_anomaly_test_key"}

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

    # 1. Normal steady trend without anomalies
    def test_01_normal_trend_no_anomalies(self):
        pts = [(2001, 100), (2002, 108), (2003, 115), (2004, 121), (2005, 130), (2006, 137), (2007, 145)]
        res = detect_anomalies_in_series(pts)
        self.assertEqual(res["status"], "ok")
        self.assertFalse(res["insufficient_data"])
        self.assertEqual(res["summary"]["total_anomalies"], 0)

    # 2. Synthetic spike and drop + direction filtering
    def test_02_synthetic_spike_and_drop_and_direction_filter(self):
        pts = [
            (2001, 100), (2002, 105), (2003, 102), (2004, 108),
            (2005, 260),  # +152 spike
            (2006, 265), (2007, 262),
            (2008, 120),  # -142 drop
            (2009, 124),
        ]
        res_both = detect_anomalies_in_series(pts, direction="both")
        years_dirs = [(a["year"], a["direction"]) for a in res_both["anomalies"]]
        self.assertIn((2005, "increase"), years_dirs)
        self.assertIn((2008, "decrease"), years_dirs)

        res_inc = detect_anomalies_in_series(pts, direction="increase")
        self.assertTrue(all(a["direction"] == "increase" for a in res_inc["anomalies"]))
        self.assertEqual([a["year"] for a in res_inc["anomalies"]], [2005])

        res_dec = detect_anomalies_in_series(pts, direction="decrease")
        self.assertTrue(all(a["direction"] == "decrease" for a in res_dec["anomalies"]))
        self.assertEqual([a["year"] for a in res_dec["anomalies"]], [2008])

    # 3. Zero previous-year count (no division error or inf)
    def test_03_zero_previous_year_handled_safely(self):
        pts = [(2001, 0), (2002, 0), (2003, 0), (2004, 0), (2005, 0), (2006, 45), (2007, 45)]
        res = detect_anomalies_in_series(pts)
        pt_2006 = next(p for p in res["series"] if p["year"] == 2006)
        self.assertEqual(pt_2006["previous_count"], 0)
        self.assertEqual(pt_2006["absolute_change"], 45)
        self.assertIsNone(pt_2006["percentage_change"])
        self.assertTrue(pt_2006["is_anomaly"])
        self.assertEqual(pt_2006["direction"], "increase")

    # 4. Missing / non-consecutive years never imputed as zero
    def test_04_missing_and_non_consecutive_years(self):
        pts = [(2001, 100), (2002, 110), (2003, 120), (2005, 500), (2006, 510), (2007, 520), (2008, 530)]
        res = detect_anomalies_in_series(pts, start_year=2001, end_year=2008)
        self.assertEqual(res["summary"]["missing_years"], [2004])
        pt_2005 = next(p for p in res["series"] if p["year"] == 2005)
        self.assertFalse(pt_2005["is_consecutive"])
        self.assertIsNone(pt_2005["absolute_change"])
        self.assertFalse(pt_2005["is_anomaly"])

    # 5. Insufficient observations (<4 consecutive YoY pairs)
    def test_05_insufficient_observations(self):
        pts = [(2001, 100), (2002, 120), (2003, 500), (2004, 510)]  # only 3 YoY pairs
        res = detect_anomalies_in_series(pts)
        self.assertEqual(res["status"], "insufficient_data")
        self.assertTrue(res["insufficient_data"])
        self.assertEqual(res["anomalies"], [])

    # 6. Constant historical values -> zero IQR, zero anomalies
    def test_06_constant_values_zero_iqr(self):
        pts = [(y, 50) for y in range(2001, 2009)]
        res = detect_anomalies_in_series(pts)
        self.assertEqual(res["status"], "ok")
        self.assertTrue(res["thresholds"]["zero_iqr_handled"])
        self.assertEqual(res["summary"]["total_anomalies"], 0)

    # 7. Small-baseline percentage jumps (<10 absolute floor) not flagged
    def test_07_small_baseline_not_flagged(self):
        pts = [(2001, 1), (2002, 1), (2003, 1), (2004, 1), (2005, 5), (2006, 1), (2007, 1)]
        res = detect_anomalies_in_series(pts)
        self.assertEqual(res["summary"]["total_anomalies"], 0)

    # 8. Real NCRB API checks: national, state, district, category, auth, validation
    def test_08_real_ncrb_api_endpoints_and_security(self):
        # Missing API key -> 401
        r_unauth = self.client.get("/analytics/anomalies")
        self.assertEqual(r_unauth.status_code, 401)

        # Invalid direction -> 400
        r_bad_dir = self.client.get("/analytics/anomalies?direction=sideways", headers=self.headers)
        self.assertEqual(r_bad_dir.status_code, 400)
        self.assertEqual(r_bad_dir.json()["detail"]["error"], "INVALID_DIRECTION")

        # National, State, District queries
        r_nat = self.client.get("/analytics/anomalies?category=TOTAL%20IPC%20CRIMES", headers=self.headers)
        self.assertEqual(r_nat.status_code, 200)
        d_nat = r_nat.json()
        self.assertEqual(d_nat["location_type"], "national")
        self.assertEqual(len(d_nat["series"]), 12)

        r_st = self.client.get(
            "/analytics/anomalies?state=MAHARASHTRA&category=THEFT", headers=self.headers
        )
        self.assertEqual(r_st.status_code, 200)
        d_st = r_st.json()
        self.assertEqual(d_st["location_type"], "state")

        r_dist = self.client.get(
            "/analytics/anomalies?state=ANDHRA%20PRADESH&district=ADILABAD&category=THEFT",
            headers=self.headers,
        )
        self.assertEqual(r_dist.status_code, 200)
        d_dist = r_dist.json()
        self.assertEqual(d_dist["location_type"], "district")

        print(
            f"\n[PERF] National={d_nat['computation_time_ms']}ms | "
            f"State={d_st['computation_time_ms']}ms | District={d_dist['computation_time_ms']}ms"
        )
        print(
            f"[REAL EXAMPLES] National TOTAL IPC anomalies={len(d_nat['anomalies'])}, "
            f"Maharashtra THEFT anomalies={len(d_st['anomalies'])}, "
            f"Adilabad THEFT anomalies={len(d_dist['anomalies'])}"
        )
        for label, payload in [("National TOTAL IPC", d_nat), ("Maharashtra THEFT", d_st), ("Adilabad THEFT", d_dist)]:
            for a in payload["anomalies"][:2]:
                print(
                    f"  -> {label} | {a['year']} ({a['direction']}): "
                    f"{a['previous_count']} -> {a['count']} ({a['absolute_change']:+d}, {a['percentage_change']}%)"
                )


if __name__ == "__main__":
    unittest.main()
