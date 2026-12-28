import os
import sys
import unittest
from pathlib import Path

ML_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from fastapi.testclient import TestClient
from api.main import app
from api.services.analytics_service import analytics_service


class TestCrimeHeatmap(unittest.TestCase):
    """
    Focused regression tests for Phase 03.7 State-Level Geographical Crime Heatmap.
    Uses only the in-memory NCRB analytics dataset (never loads the RF model or accesses MongoDB).
    """

    @classmethod
    def setUpClass(cls):
        cls._prev_env = os.environ.get("ENVIRONMENT")
        cls._prev_key = os.environ.get("ML_API_KEY")
        os.environ["ENVIRONMENT"] = "development"
        os.environ["ML_API_KEY"] = "phase03_7_heatmap_test_key"

        analytics_service.initialize()
        cls.client = TestClient(app)
        cls.headers = {"X-API-Key": "phase03_7_heatmap_test_key"}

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

    def test_01_national_all_35_states_and_trends_consistency(self):
        r = self.client.get(
            "/analytics/heatmap",
            params={"start_year": 2001, "end_year": 2012, "category": "TOTAL IPC CRIMES"},
            headers=self.headers,
        )
        self.assertEqual(r.status_code, 200, r.text)
        d = r.json()
        self.assertEqual(d["states_with_data"], 35)
        self.assertEqual(d["national_summary"]["observed_years"], 12)

        by_state = {s["state"]: s for s in d["states"]}
        # Cross-verify selected states directly against verified get_trends()
        for st in ["ANDHRA PRADESH", "MAHARASHTRA", "UTTAR PRADESH", "DELHI UT", "JAMMU & KASHMIR"]:
            self.assertIn(st, by_state)
            trend = analytics_service.get_trends(
                start_year=2001, end_year=2012, state=st, category="TOTAL IPC CRIMES"
            )
            self.assertEqual(by_state[st]["total_count"], trend["summary"]["total_count"])
            self.assertEqual(
                by_state[st]["average_annual_count"],
                round(by_state[st]["total_count"] / by_state[st]["observed_years"], 2),
            )
            self.assertEqual(len(by_state[st]["series"]), by_state[st]["observed_years"])

        # Verify national summary matches national get_trends()
        nat_trend = analytics_service.get_trends(
            start_year=2001, end_year=2012, category="TOTAL IPC CRIMES"
        )
        self.assertEqual(d["national_summary"]["total_count"], nat_trend["summary"]["total_count"])

        top3 = sorted(d["states"], key=lambda x: x["total_count"], reverse=True)[:3]
        print(
            f"\n[HEATMAP 2001-2012 TOTAL IPC] states={d['states_with_data']} "
            f"| national_total={d['national_summary']['total_count']:,} "
            f"| time={d['computation_time_ms']}ms"
        )
        for item in top3:
            print(
                f"  - {item['state']}: total={item['total_count']:,}, "
                f"avg={item['average_annual_count']:,.2f}/yr, "
                f"obs_yrs={item['observed_years']}, peak={item['highest_year']}"
            )

    def test_02_year_range_and_category_filtering(self):
        r = self.client.get(
            "/analytics/heatmap",
            params={"start_year": 2008, "end_year": 2012, "category": "THEFT"},
            headers=self.headers,
        )
        self.assertEqual(r.status_code, 200, r.text)
        d = r.json()
        self.assertEqual(d["start_year"], 2008)
        self.assertEqual(d["end_year"], 2012)
        self.assertEqual(d["category"], "THEFT")
        by_state = {s["state"]: s for s in d["states"]}
        ap = by_state["ANDHRA PRADESH"]
        self.assertEqual(ap["observed_years"], 5)
        ap_trend = analytics_service.get_trends(
            start_year=2008, end_year=2012, state="ANDHRA PRADESH", category="THEFT"
        )
        self.assertEqual(ap["total_count"], ap_trend["summary"]["total_count"])
        print(
            f"\n[HEATMAP 2008-2012 THEFT] AP total={ap['total_count']:,}, "
            f"avg={ap['average_annual_count']:,.2f}/yr, time={d['computation_time_ms']}ms"
        )

    def test_03_auth_and_validation(self):
        # Missing API key -> 401
        r_unauth = self.client.get("/analytics/heatmap")
        self.assertEqual(r_unauth.status_code, 401)

        # Invalid year range (start > end) -> 400
        r_bad_yrs = self.client.get(
            "/analytics/heatmap",
            params={"start_year": 2012, "end_year": 2005},
            headers=self.headers,
        )
        self.assertEqual(r_bad_yrs.status_code, 400)

        # Invalid category -> 400
        r_bad_cat = self.client.get(
            "/analytics/heatmap",
            params={"category": "NON_EXISTENT_CRIME"},
            headers=self.headers,
        )
        self.assertEqual(r_bad_cat.status_code, 400)


if __name__ == "__main__":
    unittest.main()
