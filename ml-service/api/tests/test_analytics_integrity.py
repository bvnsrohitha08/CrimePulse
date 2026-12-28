import os
import sys
import unittest
from pathlib import Path
import pandas as pd

# Add ml-service root to sys.path
ML_SERVICE_DIR = Path(__file__).resolve().parent.parent.parent
if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from fastapi.testclient import TestClient
from api.main import app
from api.services.analytics_service import (
    analytics_service,
    CATEGORY_HIERARCHY,
    CHILD_SUBCATEGORIES,
    AGGREGATE_DISTRICT_LABELS,
)

RAW_CSV_PATH = ML_SERVICE_DIR / "crime-prediction" / "data" / "crime_dataset_india.csv"


def load_independent_csv() -> pd.DataFrame:
    """Independently loads and cleans the original NCRB CSV for ground-truth assertions."""
    df = pd.read_csv(RAW_CSV_PATH)
    df.columns = df.columns.str.strip().str.upper()
    df["STATE/UT"] = df["STATE/UT"].astype(str).str.strip().str.upper()
    df["DISTRICT"] = df["DISTRICT"].astype(str).str.strip().str.upper()
    df = df.drop_duplicates()
    df = df[df["DISTRICT"] != "TOTAL"].copy()
    for col in df.columns:
        if col not in {"STATE/UT", "DISTRICT", "YEAR"}:
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)
    return df


class TestAnalyticsDatasetIntegrity(unittest.TestCase):
    """
    Focused regression test suite verifying mathematical accuracy and dataset integrity
    against independently computed values from crime_dataset_india.csv.
    Intentionally avoids loading the 35 MB Random Forest model.
    """

    @classmethod
    def setUpClass(cls):
        cls._prev_env = os.environ.get("ENVIRONMENT")
        cls._prev_key = os.environ.get("ML_API_KEY")
        os.environ["ENVIRONMENT"] = "development"
        os.environ["ML_API_KEY"] = "regression-test-key"

        analytics_service.initialize()
        cls.raw_df = load_independent_csv()
        cls.agg_df = cls.raw_df[cls.raw_df["DISTRICT"] != "DELHI UT TOTAL"].copy()
        # TestClient without entering lifespan avoids loading rf_model.joblib
        cls.client = TestClient(app)
        cls.headers = {"X-API-Key": "regression-test-key"}

        id_cols = {"STATE/UT", "DISTRICT", "YEAR"}
        child_set = set(CHILD_SUBCATEGORIES)
        cls.excl_22 = [
            c for c in cls.raw_df.columns
            if c not in id_cols and c not in child_set and c not in {"OTHER IPC CRIMES", "TOTAL IPC CRIMES"}
        ]
        cls.excl_23 = cls.excl_22 + ["OTHER IPC CRIMES"]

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

    # 1. Parent-child double-counting prevention
    def test_01_category_distribution_prevents_double_counting(self):
        resp = self.client.get("/analytics/category-distribution?year=2012", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        cat_names = [c["category"] for c in data["categories"]]
        self.assertEqual(len(cat_names), 22)
        for child in CHILD_SUBCATEGORIES:
            self.assertNotIn(child, cat_names)
        for parent in CATEGORY_HIERARCHY.keys():
            self.assertIn(parent, cat_names)

        expected_total = int(self.agg_df[self.agg_df["YEAR"] == 2012][self.excl_22].sum().sum())
        self.assertEqual(data["total_recorded_crimes"], expected_total)
        self.assertEqual(data["calculated_category_total"], expected_total)
        self.assertEqual(sum(c["count"] for c in data["categories"]), expected_total)

    # 2. include_summaries=true includes OTHER IPC CRIMES without double-counting
    def test_02_category_distribution_include_summaries_no_double_counting(self):
        resp = self.client.get(
            "/analytics/category-distribution?year=2012&include_summaries=true",
            headers=self.headers,
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        cat_names = [c["category"] for c in data["categories"]]
        self.assertEqual(len(cat_names), 23)
        self.assertIn("OTHER IPC CRIMES", cat_names)
        self.assertNotIn("TOTAL IPC CRIMES", cat_names)
        for child in CHILD_SUBCATEGORIES:
            self.assertNotIn(child, cat_names)

        sub = self.agg_df[self.agg_df["YEAR"] == 2012]
        expected_calc = int(sub[self.excl_23].sum().sum())
        expected_reported = int(sub["TOTAL IPC CRIMES"].sum())
        self.assertEqual(data["total_recorded_crimes"], expected_calc)
        self.assertEqual(data["reported_total_ipc_crimes"], expected_reported)
        self.assertEqual(expected_calc, expected_reported)

    # 3. Percentage accuracy and sum ~ 100%
    def test_03_percentage_calculations_match_independent_csv(self):
        resp = self.client.get(
            "/analytics/category-distribution?year=2012&state=MAHARASHTRA",
            headers=self.headers,
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        sub = self.agg_df[(self.agg_df["YEAR"] == 2012) & (self.agg_df["STATE/UT"] == "MAHARASHTRA")]
        expected_total = int(sub[self.excl_22].sum().sum())
        expected_theft = int(sub["THEFT"].sum())
        expected_theft_pct = round((expected_theft / expected_total) * 100.0, 2)

        theft_item = next(c for c in data["categories"] if c["category"] == "THEFT")
        self.assertEqual(theft_item["count"], expected_theft)
        self.assertEqual(theft_item["percentage"], expected_theft_pct)

        pct_sum = sum(c["percentage"] for c in data["categories"])
        self.assertAlmostEqual(pct_sum, 100.0, delta=0.2)

    # 4. Zero-count categories & safe zero-total handling
    def test_04_zero_count_and_zero_total_handling(self):
        # Lakshadweep 2001 has many zero-count categories
        resp = self.client.get(
            "/analytics/category-distribution?year=2001&state=LAKSHADWEEP",
            headers=self.headers,
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        zero_items = [c for c in data["categories"] if c["count"] == 0]
        self.assertGreater(len(zero_items), 0)
        for item in zero_items:
            self.assertEqual(item["percentage"], 0.0)

        # Find a district/year with zero across all 22 categories if present
        sub_zero = self.agg_df[self.agg_df[self.excl_22].sum(axis=1) == 0]
        if not sub_zero.empty:
            row = sub_zero.iloc[0]
            resp_z = self.client.get(
                "/analytics/category-distribution",
                params={"year": int(row["YEAR"]), "state": row["STATE/UT"], "district": row["DISTRICT"]},
                headers=self.headers,
            )
            self.assertEqual(resp_z.status_code, 200)
            dz = resp_z.json()
            self.assertEqual(dz["total_recorded_crimes"], 0)
            self.assertTrue(all(c["percentage"] == 0.0 for c in dz["categories"]))

    # 5. National, State, and District aggregation accuracy
    def test_05_national_state_district_aggregation_matches_csv(self):
        # National 2011 TOTAL IPC CRIMES
        r_nat = self.client.get("/analytics/trends?start_year=2011&end_year=2011", headers=self.headers)
        self.assertEqual(r_nat.status_code, 200)
        exp_nat = int(self.agg_df[self.agg_df["YEAR"] == 2011]["TOTAL IPC CRIMES"].sum())
        self.assertEqual(r_nat.json()["data"][0]["count"], exp_nat)

        # State (DELHI UT 2012) must NOT double-count DELHI UT TOTAL
        r_st = self.client.get(
            "/analytics/trends?state=DELHI UT&start_year=2012&end_year=2012",
            headers=self.headers,
        )
        self.assertEqual(r_st.status_code, 200)
        exp_delhi = int(
            self.agg_df[(self.agg_df["STATE/UT"] == "DELHI UT") & (self.agg_df["YEAR"] == 2012)][
                "TOTAL IPC CRIMES"
            ].sum()
        )
        self.assertEqual(r_st.json()["data"][0]["count"], exp_delhi)

        # District (ADILABAD 2011)
        r_dist = self.client.get(
            "/analytics/trends?state=ANDHRA PRADESH&district=ADILABAD&start_year=2011&end_year=2011",
            headers=self.headers,
        )
        self.assertEqual(r_dist.status_code, 200)
        exp_adi = int(
            self.raw_df[
                (self.raw_df["STATE/UT"] == "ANDHRA PRADESH")
                & (self.raw_df["DISTRICT"] == "ADILABAD")
                & (self.raw_df["YEAR"] == 2011)
            ]["TOTAL IPC CRIMES"].sum()
        )
        self.assertEqual(r_dist.json()["data"][0]["count"], exp_adi)

    # 6. Year filtering & bounds
    def test_06_year_filtering_and_bounds(self):
        r_ok = self.client.get("/analytics/trends?start_year=2005&end_year=2008", headers=self.headers)
        self.assertEqual(r_ok.status_code, 200)
        years = [p["year"] for p in r_ok.json()["data"]]
        self.assertEqual(years, [2005, 2006, 2007, 2008])

        r_oob = self.client.get("/analytics/trends?start_year=2013&end_year=2015", headers=self.headers)
        self.assertEqual(r_oob.status_code, 400)

    # 7. Aggregate geographic rows excluded from metadata ordinary districts
    def test_07_aggregate_geographic_rows_excluded_from_metadata_districts(self):
        r_meta = self.client.get("/analytics/metadata?state=DELHI UT", headers=self.headers)
        self.assertEqual(r_meta.status_code, 200)
        data = r_meta.json()
        for agg_label in AGGREGATE_DISTRICT_LABELS:
            self.assertNotIn(agg_label, data["districts"])
        self.assertIn("NEW DELHI", data["districts"])
        self.assertEqual(data["excluded_aggregate_districts"], sorted(AGGREGATE_DISTRICT_LABELS))

    # 8. OLAP operations accuracy against independent CSV
    def test_08_olap_operations_match_independent_csv(self):
        # Roll-up national 2012
        r_roll = self.client.get("/analytics/olap?operation=rollup&level=national&year=2012", headers=self.headers)
        self.assertEqual(r_roll.status_code, 200)
        exp_2012 = int(self.agg_df[self.agg_df["YEAR"] == 2012]["TOTAL IPC CRIMES"].sum())
        self.assertEqual(r_roll.json()["data"][0]["count"], exp_2012)

        # Drill-down DELHI UT 2012 excludes DELHI UT TOTAL
        r_drill = self.client.get("/analytics/olap?operation=drilldown&state=DELHI UT&year=2012", headers=self.headers)
        self.assertEqual(r_drill.status_code, 200)
        drill_rows = r_drill.json()["data"]
        self.assertNotIn("DELHI UT TOTAL", [r["district"] for r in drill_rows])
        exp_delhi = int(
            self.agg_df[(self.agg_df["STATE/UT"] == "DELHI UT") & (self.agg_df["YEAR"] == 2012)][
                "TOTAL IPC CRIMES"
            ].sum()
        )
        self.assertEqual(sum(r["count"] for r in drill_rows), exp_delhi)

        # Slice, Dice, Pivot
        r_slice = self.client.get("/analytics/olap?operation=slice&dimension=year&value=2012", headers=self.headers)
        self.assertEqual(r_slice.status_code, 200)
        self.assertEqual(sum(r["count"] for r in r_slice.json()["data"]), exp_2012)

        r_dice = self.client.get(
            "/analytics/olap?operation=dice&years=2012&states=KERALA&categories=THEFT,AUTO THEFT",
            headers=self.headers,
        )
        self.assertEqual(r_dice.status_code, 200)
        dice_row = r_dice.json()["data"][0]
        kerala_2012 = self.agg_df[(self.agg_df["STATE/UT"] == "KERALA") & (self.agg_df["YEAR"] == 2012)]
        self.assertEqual(dice_row["THEFT"], int(kerala_2012["THEFT"].sum()))
        self.assertEqual(dice_row["AUTO THEFT"], int(kerala_2012["AUTO THEFT"].sum()))

        r_pivot = self.client.get(
            "/analytics/olap?operation=pivot&index=state&columns=year&values=THEFT",
            headers=self.headers,
        )
        self.assertEqual(r_pivot.status_code, 200)
        self.assertEqual(len(r_pivot.json()["pivot_columns"]), 12)

    # 9. Individual subcategory queryability preserved
    def test_09_individual_subcategories_remain_queryable(self):
        for subcat in CHILD_SUBCATEGORIES:
            r = self.client.get(
                "/analytics/trends",
                params={"category": subcat, "start_year": 2012, "end_year": 2012},
                headers=self.headers,
            )
            self.assertEqual(r.status_code, 200, f"Subcategory {subcat} should remain queryable")
            exp = int(self.agg_df[self.agg_df["YEAR"] == 2012][subcat].sum())
            self.assertEqual(r.json()["data"][0]["count"], exp)

    # 10. Metadata response contract & historical dataset limitations
    def test_10_metadata_contract_and_limitations_info(self):
        resp = self.client.get("/analytics/metadata", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        # Backward-compatible core fields
        self.assertEqual(data["year_range"]["min_year"], 2001)
        self.assertEqual(data["year_range"]["max_year"], 2012)
        self.assertEqual(len(data["states"]), 35)
        self.assertEqual(len(data["crime_categories"]), 28)
        self.assertEqual(len(data["mutually_exclusive_categories"]), 22)
        self.assertEqual(data["summary_categories"], ["OTHER IPC CRIMES", "TOTAL IPC CRIMES"])
        self.assertEqual(data["total_records"], 8609)

        # Historical limitations metadata
        info = data["dataset_info"]
        self.assertEqual(info["coverage_years"], "2001-2012")
        self.assertFalse(info["realtime_data"])
        self.assertIn("counts", info["metric_type"].lower())
        self.assertIn("2001-2012", info["temporal_disclaimer"])

    # 11. Documented Tamil Nadu 2001 source-dataset discrepancy rows preserved unaltered
    def test_11_source_dataset_discrepancy_rows_reported_accurately(self):
        # Perambalur 2001: mutually exclusive sum (1091) vs NCRB reported TOTAL IPC CRIMES (1100)
        r_per = self.client.get(
            "/analytics/category-distribution?year=2001&state=TAMIL NADU&district=PERAMBALUR&include_summaries=true",
            headers=self.headers,
        )
        self.assertEqual(r_per.status_code, 200)
        d_per = r_per.json()
        self.assertEqual(d_per["calculated_category_total"], 1091)
        self.assertEqual(d_per["reported_total_ipc_crimes"], 1100)

        # Virudhunagar 2001: mutually exclusive sum (4512) vs NCRB reported TOTAL IPC CRIMES (4503)
        r_vir = self.client.get(
            "/analytics/category-distribution?year=2001&state=TAMIL NADU&district=VIRUDHUNAGAR&include_summaries=true",
            headers=self.headers,
        )
        self.assertEqual(r_vir.status_code, 200)
        d_vir = r_vir.json()
        self.assertEqual(d_vir["calculated_category_total"], 4512)
        self.assertEqual(d_vir["reported_total_ipc_crimes"], 4503)


if __name__ == "__main__":
    unittest.main()
