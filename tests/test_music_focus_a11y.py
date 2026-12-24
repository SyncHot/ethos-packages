#!/usr/bin/env python3
"""Regression guard for ethos-packages#184 (keyboard-focus + labels a11y).

The audit (#165, epic #161) found that ``ethos-music/frontend/app.js`` set
``outline:none`` on the search field, dialog inputs, settings inputs and the
range slider without any ``:focus-visible`` replacement — keyboard focus was
invisible everywhere — and that several inputs were labelled only by their
placeholder (the global ``el()`` title→aria-label fallback covered BUTTON/A
only).

The fix:

  * an explicit ``:focus-visible`` ring (fixed brand green, works in both
    palettes) for ``.em-searchfield``, dialog/settings text inputs,
    ``input[type=range].em-range`` and a scoped catch-all inside ``.em-root``
    / ``.em-menu``;
  * explicit ``aria-label`` on every placeholder-only input;
  * the ``el()`` helper now falls back to ``title``/``placeholder`` for
    INPUT/SELECT/TEXTAREA without an ``aria-label``.

Static pins only — runs everywhere, no browser needed.

    .venv/bin/python tests/test_music_focus_a11y.py   # or unittest
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-music" / "frontend" / "app.js"


class TestMusicFocusVisiblePins(unittest.TestCase):
    """CSS: every outline:none input family has a :focus-visible replacement."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_focus_visible_rules_exist(self) -> None:
        # The ring rule for the pill search field, dialog and settings inputs.
        self.assertIn(
            ".em-searchfield:focus-visible,.em-dialog input[type=text]:focus-visible,"
            ".em-settings-inputrow input[type=text]:focus-visible{outline:2px solid",
            self.source,
            "search/dialog/settings inputs need a :focus-visible ring (#184)",
        )
        # The range slider (progress/volume) keeps its own offset rule.
        self.assertIn(
            "input[type=range].em-range:focus-visible{outline:2px solid",
            self.source,
            "range inputs need a :focus-visible ring (#184)",
        )
        # Scoped catch-all for any other input inside the package surfaces.
        self.assertIn(
            ".em-root input:focus-visible,.em-menu input:focus-visible{outline:2px solid",
            self.source,
            "scoped input focus fallback needed so the ring cannot leak to the host UI (#184)",
        )

    def test_ring_is_theme_independent(self) -> None:
        # The ring must use the fixed brand green (C.green = #1DB954), not a
        # palette variable that could vanish in one theme.
        self.assertIn("green: '#1DB954'", self.source)
        focus_rules = re.findall(r"[^\n]*:focus-visible\{[^}]*\}", self.source)
        self.assertTrue(focus_rules, "no :focus-visible rules found at all")
        for rule in focus_rules:
            self.assertIn("${C.green}", rule, f"focus ring must use C.green: {rule}")

    def test_no_unreplaced_outline_none(self) -> None:
        # Every base rule that kills the outline must be paired with a
        # :focus-visible replacement (the audit's core finding).
        pairs = [
            (".em-searchfield{", ".em-searchfield:focus-visible"),
            ("input[type=range].em-range{", "input[type=range].em-range:focus-visible"),
            (".em-dialog input[type=text]{", ".em-dialog input[type=text]:focus-visible"),
            (
                ".em-settings-inputrow input[type=text]{",
                ".em-settings-inputrow input[type=text]:focus-visible",
            ),
        ]
        for base, replacement in pairs:
            self.assertIn(base, self.source, f"base rule vanished: {base}")
            self.assertIn(
                replacement,
                self.source,
                f"{base} sets outline:none without a :focus-visible replacement (#184)",
            )


class TestMusicInputLabelsPins(unittest.TestCase):
    """Placeholder-only inputs carry an explicit aria-label."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_placeholder_inputs_have_aria_labels(self) -> None:
        # (testid or unique placeholder fragment, expected aria-label)
        expectations = [
            ("em-search", "'aria-label': 'Search music'"),
            ("New playlist…", "'aria-label': 'New playlist name'"),
            ("em-podcast-search", "'aria-label': 'Search podcasts'"),
            ("em-feed-input", "'aria-label': 'Podcast RSS feed URL'"),
            ("em-create-input", "'aria-label': 'Playlist name'"),
            ("em-rename-input", "'aria-label': 'Playlist name'"),
            ("em-sleep-tracks", "'aria-label': 'Number of tracks to play'"),
            ("em-radio-search", "'aria-label': 'Search radio stations'"),
            ("em-nas-search", "'aria-label': 'Search in downloads'"),
            ("em-download-dir", "'aria-label': 'Download directory'"),
        ]
        for anchor, label in expectations:
            self.assertIn(anchor, self.source, f"anchor missing from app.js: {anchor}")
            self.assertIn(label, self.source, f"missing {label} near {anchor} (#184)")

    def test_el_fallback_covers_form_fields(self) -> None:
        # The el() helper extends the accessible-name fallback beyond BUTTON/A.
        self.assertIn(
            "(n.tagName === 'INPUT' || n.tagName === 'SELECT' || n.tagName === 'TEXTAREA')"
            " && !n.getAttribute('aria-label')",
            self.source,
            "el() must fall back to title/placeholder for form fields (#184)",
        )
        self.assertIn(
            "const fallback = n.title || n.getAttribute('placeholder');",
            self.source,
            "el() form-field fallback must prefer title then placeholder (#184)",
        )


class TestMusicHoverRegressionPins(unittest.TestCase):
    """AC3: no visual regression on hover/active states."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_hover_rules_intact(self) -> None:
        for rule in (
            ".em-card:hover{background:",
            ".em-chip:hover{background:",
            ".em-btn:hover{background:",
            ".em-ctl:hover{color:",
            ".em-searchfield::placeholder{color:",
        ):
            self.assertIn(rule, self.source, f"hover/placeholder rule changed: {rule}")

    def test_focus_visible_does_not_touch_hover_selectors(self) -> None:
        # The new rules must not redefine :hover/:active behaviour.
        for line in self.source.splitlines():
            if ":focus-visible" in line and (":hover" in line or ":active" in line):
                self.fail(f":focus-visible rule must not touch hover/active: {line}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
