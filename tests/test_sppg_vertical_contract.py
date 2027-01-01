"""Pure build-boundary guard: public browser context must match the canonical fixture bytes."""
import unittest
from pathlib import Path

class PublicFixtureMirrorTests(unittest.TestCase):
    def test_browser_mirror_matches_authoritative_fixture_exactly(self):
        root = Path(__file__).resolve().parents[1]
        self.assertEqual(
            (root / "tests/fixtures/sppg_gunung_kelua_2026-12-03.public.json").read_bytes(),
            (root / "frontend/src/data/sppg_gunung_kelua_2026-12-03.public.json").read_bytes(),
        )
