#!/usr/bin/env python3
"""Regression guard for ethos-packages#297 (typed focus-ring catch-all).

The Domains module shipped per-element ``:focus-visible`` rules but no scoped
catch-all, so the route Enabled checkbox, form checkboxes and ``<summary>
Advanced`` showed no focus ring in either theme. The fix adds one rule to the
STYLE block:

    .dm-root :focus-visible { outline: 2px solid var(--dm-accent); outline-offset: 2px; }

``--dm-accent`` exists in both palettes (light + dark), so the ring is typed
per theme. Per-element rules may stay (harmless, more specific).

Static pins on ``frontend/app.js``, matching the repo's package-guard pattern:

    python3 -m unittest discover -s domains/tests -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class DomainsFocusRingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_scoped_catch_all_focus_ring_present(self) -> None:
        # AC1: every interactive element (incl. checkboxes and <summary>) gets
        # the accent ring via the scoped catch-all inside .dm-root.
        self.assertRegex(
            self.source,
            r"\.dm-root\s+:focus-visible\s*\{\s*outline:\s*2px solid var\(--dm-accent\);\s*"
            r"outline-offset:\s*2px;\s*\}",
        )

    def test_accent_token_defined_in_both_palettes(self) -> None:
        # The ring is typed per theme: --dm-accent must exist in :root and the
        # dark palette block.
        self.assertGreaterEqual(len(re.findall(r"--dm-accent:", self.source)), 2)

    def test_no_bare_outline_none(self) -> None:
        # AC2: no outline:none anywhere in the module without a replacement —
        # the catch-all guarantees a replacement for every focusable element.
        self.assertIsNone(
            re.search(r"outline:\s*none", self.source),
            "outline:none found in domains/frontend/app.js without replacement (#297)",
        )


if __name__ == "__main__":
    unittest.main()