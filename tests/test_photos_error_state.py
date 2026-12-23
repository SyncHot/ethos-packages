#!/usr/bin/env python3
"""Regression guard for ethos-packages#121 (audit #23 F-01).

When the initial ``GET /api/gallery/items`` failed (core down, 5xx, network
blip), ``_reloadView()`` painted the ``.ps-loading`` spinner and the catch in
``_doFetchPage()`` only logged + toasted — nothing replaced the loading div,
so the grid was left with a stuck "Loading photos…" spinner and no retry
affordance (or, once the empty-state path ran, the misleading "No photos in
this folder"). ethos-shares fixed exactly this pattern in 1.3.2 (#114).

The fix tracks the last failed fetch (``_lastLoadError``, cleared on any
success) and, when the reset fetch in ``_reloadView()`` failed, renders an
error card (``.ps-error`` with ``role="alert"``, escaped message, Retry
button wired via ``addEventListener`` — CSP-safe, no inline handlers) that
re-runs ``_reloadView()``.

Static pins on the source — the same layer as the other package guards.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DATA_JS = REPO / "ethos-photos" / "frontend" / "data.js"
STYLES = REPO / "ethos-photos" / "frontend" / "styles.css"
MANIFEST = REPO / "ethos-photos" / "manifest.json"


class TestPhotosErrorState(unittest.TestCase):
    """Static pins: error tracking, error card with Retry, CSP-safe wiring."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = DATA_JS.read_text(encoding="utf-8")
        cls.css = STYLES.read_text(encoding="utf-8")

    def test_last_error_tracked_and_cleared(self) -> None:
        self.assertIn("let _lastLoadError = null;", self.source)
        # Any successful fetch for the current generation clears the error…
        self.assertIn("_lastLoadError = null;", self.source)
        # …and a failed one records it (same-generation guard keeps stale
        # results from clobbering a newer view's state).
        self.assertIn(
            "if (gen === H._gen) {\n            _lastLoadError = e;",
            self.source,
            "_doFetchPage() must record the failure for the current generation (#121)",
        )

    def test_reload_view_renders_error_card_not_spinner_or_empty(self) -> None:
        # The error branch runs right after the reset fetch, before the
        # timeline meta load and the empty-state rendering.
        self.assertIn(
            "if (_lastLoadError) {",
            self.source,
            "_reloadView() must branch on the failed fetch (#121)",
        )
        self.assertIn('data-testid="ps-error" role="alert"', self.source)
        # The card replaces the grid content (no stuck spinner left behind).
        self.assertRegex(
            self.source,
            r'if \(_lastLoadError\) \{[\s\S]*?grid\.innerHTML = `<div class="ps-error"',
        )

    def test_retry_button_is_csp_safe_and_reloads(self) -> None:
        # CSP: no inline on* handlers — the listener is attached programmatically.
        self.assertIn(
            "retry.addEventListener('click', () => { _reloadView(); });",
            self.source,
        )
        self.assertNotIn("onclick=", self.source.split("if (_lastLoadError)")[1].split("}")[0])

    def test_error_message_is_escaped(self) -> None:
        # The fetch error message is interpolated — it must be HTML-escaped.
        self.assertIn(
            "_escHtml(_lastLoadError.message || 'Unknown error')",
            self.source,
        )

    def test_error_styles_use_ps_tokens(self) -> None:
        self.assertIn(".ps-error{", self.css)
        self.assertIn(".ps-retry{", self.css)
        # Theme vocabulary: no hard-coded surface/text colours outside tokens.
        rule = self.css.split(".ps-retry{", 1)[1].split("}", 1)[0]
        self.assertIn("var(--ps-accent)", rule)


class TestPhotosVersionBump(unittest.TestCase):
    """Package convention: users can receive the fix only after a version bump."""

    def test_version_bumped_and_changelog_prepended(self) -> None:
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        self.assertNotEqual(manifest["version"], "1.4.10", "version must be bumped (#121)")
        changelog = manifest.get("changelog", "")
        self.assertTrue(
            changelog.startswith(f"{manifest['version']}:"),
            "changelog must be prepended for the new version (#121)",
        )


if __name__ == "__main__":
    unittest.main()
