"""Pure public-reference fixture checks; never import a DB seed or application API."""
import json
import unittest
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from fwi.domain.references import HELD_KPI_CODES

FIXTURE = Path(__file__).parent / "fixtures/sppg_gunung_kelua_2026-12-03.public.json"

class PublicSppgDatasetTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(FIXTURE.read_text(encoding="utf-8"))
        cls.facts = {f["id"]: f for f in cls.data["facts"]}

    def test_one_target_day_only(self):
        self.assertEqual(date.fromisoformat(self.data["requested_operation_date"]), date(2026, 12, 3))
        self.assertEqual({f["provenance"]["date"] for f in self.data["facts"] if f["scope"] == "gunung_kelua_day"}, {"2026-12-03"})

    def test_not_an_operational_or_synthetic_seed(self):
        self.assertTrue(self.data["reference_only"])
        self.assertFalse(self.data["database_import_allowed"])
        self.assertFalse(self.data["operational_records_created"])
        self.assertIsNone(self.data["missing"]["waste_events"])
        self.assertIsNone(self.data["missing"]["measurements"])

    def test_provenance_every_fact(self):
        ids = [f["id"] for f in self.data["facts"]]
        self.assertEqual(len(ids), len(set(ids)))
        for f in self.data["facts"]:
            p = f["provenance"]
            self.assertTrue(f["unit"])
            self.assertIn(p["source_id"], self.data["sources"])
            self.assertIn(p["status"], {"TERUJI", "DIKLAIM", "ASUMSI"})
            self.assertTrue(p["url"].startswith(("https://", "http://repo.poltekkestasikmalaya.ac.id/")))
            self.assertTrue(p["location"])
            self.assertIn("date", p)
            self.assertIn("denominator", f)

    def test_menu_variants_are_separate_without_invented_split(self):
        regular = [f["value"] for f in self.data["facts"] if f["field"].startswith("menu.regular.")]
        balita = [f["value"] for f in self.data["facts"] if f["field"].startswith("menu.balita.")]
        self.assertEqual(regular, ["nasi putih", "tahu goreng", "capcay", "telur woku daun kemangi", "melon"])
        self.assertEqual(balita, ["nasi tim wortel+daun kelor", "wortel rebus", "sop tahu", "telur rebus bumbu kecap", "melon"])
        self.assertIsNone(self.data["missing"]["regular_menu_portions"])
        self.assertIsNone(self.data["missing"]["balita_menu_portions"])

    def test_portion_total_is_claim_not_fabricated_reconciliation(self):
        f = self.facts["GK_PORTIONS"]
        self.assertEqual((f["value"], f["unit"], f["provenance"]["status"]), (1321, "porsi", "DIKLAIM"))
        self.assertIsNone(self.data["portion_reconciliation"]["allocated_sum"])
        self.assertIsNone(self.data["portion_reconciliation"]["difference"])

    def test_schedules_keep_wita_and_single_day(self):
        expected = [("GK_PRODUCTION_END", "08:00"), ("GK_DISTRIBUTION", "08:30"), ("GK_CONSUMPTION_LIMIT", "12:00")]
        times = []
        for name, value in expected:
            f = self.facts[name]
            self.assertEqual(f["value"], {"local_time": value, "utc_offset": "+08:00", "timezone_label": "WITA"})
            times.append(datetime.fromisoformat(f["provenance"]["date"] + "T" + value + f["value"]["utc_offset"]))
        self.assertEqual([t.date().isoformat() for t in times], ["2026-12-03"] * 3)
        self.assertEqual([t.utcoffset() for t in times], [timedelta(hours=8)] * 3)
        self.assertEqual(times[1] - times[0], timedelta(minutes=30))
        self.assertEqual(times[2] - times[1], timedelta(hours=3, minutes=30))

    def test_external_scopes_not_joined_into_gunung_kelua(self):
        self.assertEqual(self.facts["SP_RECIPIENTS"]["unit"], "penerima")
        self.assertIsNone(self.facts["SP_RECIPIENTS"]["provenance"]["date"])
        for f in self.data["facts"]:
            if f["scope"].startswith("external_"):
                self.assertNotEqual(f["provenance"]["location"], self.data["site_label"])
                self.assertIsNone(f["provenance"]["date"])
        self.assertIsNone(self.data["missing"]["waste_mass_kg"])

    def test_kolaka_arithmetic_and_explicit_denominator(self):
        total = Decimal(self.facts["K_TOTAL"]["value"])
        self.assertEqual(Decimal(self.facts["K_PREP"]["value"]) + Decimal(self.facts["K_RETURNS"]["value"]), total)
        days = Decimal(self.facts["K_DAYS"]["value"])
        self.assertEqual(days, 53)
        c = self.data["calculations"]["external_kolaka_only"]
        self.assertEqual(Decimal(c["total_mean_kg_per_operational_day"]), (total / days).quantize(Decimal(".000001"), rounding=ROUND_HALF_UP))
        self.assertTrue(c["arithmetic_only_not_FWI_reportable_mass"])
        self.assertEqual(self.facts["K_VEG_PERCENT"]["denominator"]["fact_id"], "K_TOTAL")
        pct = (Decimal(self.facts["K_VEG_MASS"]["value"]) / total * 100).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
        self.assertEqual(pct, Decimal(self.facts["K_VEG_PERCENT"]["value"]))

    def test_no_kg_inferred_from_tasikmalaya_percentages(self):
        for id, value in [("T_PLANT", "74.29"), ("T_VEG", "71.00"), ("T_STAPLE", "48.37")]:
            f = self.facts[id]
            self.assertEqual((f["value"], f["unit"]), (value, "percent"))
            self.assertIsNone(f["denominator"]["value"])
            self.assertNotIn("derived_mass_kg", f)

    def test_missing_stays_null_and_kpis_held(self):
        self.assertTrue(all(v is None for v in self.data["missing"].values()))
        self.assertEqual(set(self.data["held_kpis"]), set(HELD_KPI_CODES))
        for v in self.data["held_kpis"].values():
            self.assertEqual(v, {"status": "HELD", "value": None})

    def test_evidence_limits_are_explicit(self):
        self.assertEqual(self.facts["GK_DATE"]["provenance"]["status"], "TERUJI")
        self.assertEqual(self.facts["GK_LOCATION"]["provenance"]["status"], "DIKLAIM")
        self.assertTrue(all(f["provenance"]["status"] == "DIKLAIM" for f in self.data["facts"] if f["field"].startswith("menu.")))
        self.assertEqual(self.data["sources"]["kolaka"]["publication_year"], "2027")
        self.assertIn("not established", self.data["sources"]["kolaka"]["date_warning"])
