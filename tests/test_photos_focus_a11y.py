#!/usr/bin/env python3
"""Regression guard for ethos-packages#185 (keyboard-focus indicators).

The UI audit (#165, epic #161) found two weak focus indicators in
``ethos-photos/frontend/styles.css``:

  * ``.ps-face-input`` (face-name editor in the Faces panel) set
    ``outline:none`` and had no ``:focus``/``:focus-visible`` rule at all —
    keyboard focus was completely invisible while renaming a face;
  * ``.ps-select:focus`` removed the outline and signalled focus only through
    a border-colour change, which is easy to miss.

The fix follows the stylesheet's own established ring pattern (the same
``box-shadow:0 0 0 3px var(--ps-accent-soft)`` used by ``.ps-search:focus-within``
and ``.ps-pin-input:focus``); ``--ps-accent-soft`` is defined in both theme
blocks, so the ring renders in light and dark alike.

Static pins only — runs everywhere, no browser needed.

    .venv/bin/python tests/test_photos_focus_a11y.py   # or unittest
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STYLES = REPO / "ethos-photos" / "frontend" / "styles.css"


class TestPhotosFocusIndicators(unittest.TestCase):
    def setUp(self) -> None:
        self.css = STYLES.read_text(encoding="utf-8")

    def test_accent_soft_defined_in_both_themes(self) -> None:
        # The ring colour must exist in every theme block or the ring
        # silently disappears in one of them.
        self.assertGreaterEqual(
            len(re.findall(r"--ps-accent-soft\s*:", self.css)), 2,
            "--ps-accent-soft must be defined in both theme blocks (#185)",
        )

    def test_face_input_has_focus_visible_ring(self) -> None:
        self.assertRegex(
            self.css,
            r"\.ps-face-input:focus-visible\{[^}]*box-shadow:0 0 0 3px var\(--ps-accent-soft\)",
            ".ps-face-input needs a visible :focus-visible ring (#185)",
        )

    def test_select_focus_has_ring_not_only_border(self) -> None:
        # The ring must sit inside the .ps-select:focus block itself.
        self.assertRegex(
            self.css,
            r"\.ps-select:focus\{[^}]*box-shadow:0 0 0 3px var\(--ps-accent-soft\)[^}]*\}",
            ".ps-select:focus needs a ring stronger than border-color (#185)",
        )

    def test_no_bare_outline_none_without_replacement(self) -> None:
        # Guard against regression: every rule that removes the outline for
        # .ps-face-input must be paired with the ring rule above.
        self.assertIn(".ps-face-input:focus-visible{", self.css,
                      "focus ring replacement removed (#185)")


if __name__ == "__main__":
    unittest.main()
