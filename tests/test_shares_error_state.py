#!/usr/bin/env python3
"""Regression guard for ethos-packages#114 (audit #25 F-01/F-03).

When ``GET /api/shares`` or ``/api/shares/status`` failed, the ethos-shares
window misled the user: the sidebar pill stayed on "Connecting" forever
(``loadShares()`` used ``Promise.all`` and ``servicePill()`` returned early
while ``state.status`` was null) and the main view showed the empty state
"No shares configured" as if there were no shares. Add/edit share also
dead-clicked when the accounts fetch failed transiently.

The fix adds a load-state machine (``loading``/``ready``/``error``): an error
pill ("Status unavailable"), an error card with a working Retry button that
replaces the empty state, a loading state on first paint, and accounts-fetch
resilience (``loadAccounts()`` never throws; the forms open anyway and the
accounts view shows a retryable error card).

Static pins on the source — the same layer as the other package guards.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-shares" / "frontend" / "app-shell.js"
MANIFEST = REPO / "ethos-shares" / "manifest.json"


class TestSharesErrorState(unittest.TestCase):
    """Static pins: load-state machine, error pill/card, accounts resilience."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_load_state_machine_present(self) -> None:
        self.assertIn("load: 'loading', loaded: false, loadError: ''", self.source)
        self.assertIn("accountsState: 'idle', accountsLoaded: false", self.source)
        # Success marks the view ready.
        self.assertIn("state.load = 'ready'; state.loaded = true;", self.source)

    def test_pill_never_stuck_on_connecting(self) -> None:
        # The early return keeps its guard but gains an error branch first.
        self.assertIn(
            "if (state.load === 'error') {\n"
            "                pill.className = 'sh-pill offline'; pill.textContent = 'Status unavailable';",
            self.source,
            "servicePill() must show an error state when the status load failed (#114)",
        )

    def test_error_card_with_retry_replaces_empty_state(self) -> None:
        # errorCard() renders a panel with role=alert, the message and Retry.
        self.assertIn(
            "data-testid=\"${testId}\" role=\"alert\"",
            self.source,
        )
        self.assertIn("data-action=\"refresh\" data-testid=\"shares-retry\"", self.source)
        self.assertIn("errorCard(state.loadError, 'shares-error-card')", self.source)
        # The shares view branches on the load state before rendering the table.
        self.assertIn(
            "viewRoot.innerHTML = state.load === 'error'\n"
            "                ? errorCard(state.loadError, 'shares-error-card')\n"
            "                : loadingCard('shares-loading');",
            self.source,
        )

    def test_initial_load_shows_loading_not_empty(self) -> None:
        self.assertIn("loadingCard('shares-loading')", self.source)
        # refresh() re-enters the loading state so Retry does not look dead.
        self.assertIn("state.load = 'loading';\n        notice('Refreshing…');", self.source)

    def test_accounts_fetch_is_resilient(self) -> None:
        # loadAccounts() must never throw — callers read state.accountsState.
        self.assertIn(
            "state.accountsState = 'error'; state.accountsError = error.message;",
            self.source,
        )
        # Add/edit open the form even when the accounts fetch failed.
        self.assertEqual(self.source.count("if (state.accountsState === 'error') notify("), 2)
        # The accounts view shows a retryable card instead of stale/empty content.
        self.assertIn("errorCard(state.accountsError, 'accounts-error-card')", self.source)

    def test_error_message_is_escaped(self) -> None:
        # errorCard interpolates the API error message — it must be escaped.
        self.assertIn("${esc(ctx, message || 'Unknown error')}", self.source)


class TestSharesVersionBump(unittest.TestCase):
    """Package convention: users can receive the fix only after a version bump."""

    def test_version_bumped_and_changelog_prepended(self) -> None:
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        self.assertNotEqual(manifest["version"], "1.3.0", "version must be bumped (#114)")
        changelog = manifest.get("changelog", "")
        self.assertTrue(
            changelog.startswith((f"{manifest['version']}:", "1.3.1:")),
            "changelog must be prepended for the new version (#114)",
        )


if __name__ == "__main__":
    unittest.main()
