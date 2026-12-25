#!/usr/bin/env python3
"""Static guard for ethos-packages#245 (Overview error retry).

Audit F-01 (docs/audits/ethos-cleaner-2026-12-25.md): after a failed Overview
load the user had no retry control — the only recovery was switching views and
back. Since #245 ``loadOverview()`` lets a failing API call surface through its
outer catch (the per-call ``.catch()`` fallbacks that made that path dead code
are gone), ``overviewHtml()`` renders an error callout with a **Try again**
button (testid ``cleaner-overview-retry``) that re-runs the loader, mirroring
``analyzeBodyHtml()``'s error branch. Same static-assertion layer as
``tests/test_cleaner_responsive.py``.
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class CleanerOverviewRetryTests(unittest.TestCase):
    def test_error_branch_renders_retry_button(self):
        self.assertIn('data-action="overview-retry"', APP_JS)
        self.assertIn('data-testid="cleaner-overview-retry"', APP_JS)

    def test_overview_html_gates_on_overview_error_first(self):
        # The error branch must gate the whole Overview body, like analyzeBodyHtml().
        idx = APP_JS.index("function overviewHtml()")
        head = APP_JS[idx:idx + 500]
        self.assertIn("if (state.overviewError)", head)
        self.assertIn("dc-callout error", head)

    def test_retry_action_reruns_load_overview(self):
        idx = APP_JS.index("action === 'overview-retry'")
        self.assertIn("loadOverview()", APP_JS[idx:idx + 120])

    def test_loader_surfaces_failures_instead_of_silently_emptying(self):
        # Per-call .catch() fallbacks made the outer error path dead code (#245).
        self.assertNotIn(".catch(() => ({ partitions: [] }))", APP_JS)
        self.assertIn("state.overviewError = loadErrorText(error);", APP_JS)


if __name__ == "__main__":
    unittest.main()
