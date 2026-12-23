#!/usr/bin/env python3
"""Regression guard for ethos-packages#133 (audit #17 F-04).

Loading a repository had no occupation state: Load/Refresh stayed active during
the async ``_loadRepo()`` (double-click started two parallel loads,
last-write-wins) and a failure rendered as bare text in the sidebar with no
retry action.

The fix adds:
  • ``state.loading`` + a guard at the top of ``_loadRepo`` — a second click
    while a load is in flight returns immediately (no parallel loads);
  • ``_setLoading(on)`` — disables Load/Refresh and shows "Loading…" /
    "Loading repository…" while the request runs;
  • an error card with a Retry button (``data-testid="gd-retry"``) in
    ``_renderFilesError`` that re-runs ``_loadRepo(state.repo)`` — the same
    path the user last entered.

Static pins on the source — the same layer as the other package guards
(pattern: ``test_git_diff_reopen.py``, ``test_photos_error_state.py``).
"""

from __future__ import annotations

import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-git-diff" / "frontend" / "app.js"


class TestGitDiffLoadStates(unittest.TestCase):
    """Static pins: loading guard, disabled toolbar, error card with Retry."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_load_repo_has_parallel_load_guard(self) -> None:
        # The guard must be the first statement of _loadRepo — before any
        # state mutation or fetch — so a double click cannot start two loads.
        self.assertIn("loading: false,", self.source, "state.loading flag missing (#133)")
        self.assertRegex(
            self.source,
            r"async function _loadRepo\(repo\) \{[\s\S]{0,400}?if \(state\.loading\) return;",
            "_loadRepo() must bail out while a load is in flight (#133)",
        )

    def test_set_loading_disables_toolbar_buttons(self) -> None:
        self.assertIn("function _setLoading(on)", self.source)
        self.assertRegex(
            self.source,
            r"function _setLoading\(on\) \{[\s\S]*?els\.loadBtn\.disabled = on;[\s\S]*?"
            r"els\.refreshBtn\.disabled = on;",
            "_setLoading() must disable Load and Refresh (#133)",
        )
        # The loading state must be visible, not only implied by disabled buttons.
        self.assertIn("Loading…", self.source)
        self.assertIn("Loading repository…", self.source)

    def test_error_card_has_retry_button(self) -> None:
        # _renderFilesError must build a card with an actionable Retry button
        # that repeats the last path — not a bare text node.
        self.assertRegex(
            self.source,
            r"function _renderFilesError\(msg\) \{[\s\S]*?gd-error-card[\s\S]*?"
            r"dataset\.testid = 'gd-retry'[\s\S]*?_loadRepo\(state\.repo\)",
            "_renderFilesError() must render an error card with Retry (#133)",
        )
        self.assertNotIn(
            "els.files.replaceChildren(_el('div', 'gd-empty', msg));",
            self.source,
            "bare-text load error must be replaced by the error card (#133)",
        )

    def test_error_card_styles_exist(self) -> None:
        # The card needs real styling (bordered surface), not just class names.
        self.assertIn(".gd-error-card {", self.source)
        self.assertIn(".gd-error-msg {", self.source)


if __name__ == "__main__":
    unittest.main()
