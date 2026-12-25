#!/usr/bin/env python3
"""Regression guard for ethos-packages#275 — scan completion status must not
report a scan with errors as a plain success.

``runScan()`` used to build the ``role="status"`` headline from threats/clean/
skipped only, so a truncated or failing scan (e.g. clamd closing batch
connections) still read "finished: N clean file(s) checked" even when
``merged.errors`` was non-empty. The fix appends the error count to the status
line, switches it to warn styling, and raises a toast via ``ctx.notify``.

Static pins on ``frontend/app.js`` (the repo's package-guard pattern): the
completion-status template, the warn/error styling choice, the progress-panel
detail and the errors>0 toast branch. Since #281 ``runScan()`` polls a scan
job instead of merging sequential POST responses, so the pins read the job
result (``data``) — the #275 behaviour itself is unchanged.
"""
from __future__ import annotations

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class ScanStatusErrorsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_error_count_is_derived_from_scan_result(self):
        self.assertIn("const errorCount = (data.errors || []).length;",
                      self.source)

    def test_status_line_includes_error_count_when_errors_present(self):
        # The completion template must append ", N error(s)" driven by errorCount.
        self.assertRegex(
            self.source,
            r"errorCount \? `, \$\{errorCount\} error\$\{errorCount === 1 \? '' : 's'\}` : ''",
        )

    def test_status_styling_is_warn_for_errors_without_threats(self):
        # threats -> error; errors without threats -> warn; clean -> no class.
        self.assertRegex(
            self.source,
            r"threats \? 'error' : \(errorCount \? 'warn' : ''\)",
        )

    def test_plain_success_wording_still_requires_no_errors(self):
        # Regression pin: the clean/skipped wording itself is unchanged.
        self.assertRegex(
            self.source,
            r"\$\{label\} finished: \$\{data\.clean \|\| 0\} clean file",
        )

    def test_progress_detail_includes_error_count(self):
        self.assertRegex(
            self.source,
            r"clean, \$\{data\.skipped \|\| 0\} skipped\$\{errorCount \? `, \$\{errorCount\} error",
        )

    def test_toast_fires_for_scans_finished_with_errors(self):
        # Threats keep the 'error' toast; errors without threats get a 'warning'
        # toast through the existing ctx.notify path. A cancelled scan never
        # toasts as finished (#281).
        self.assertRegex(
            self.source,
            r"else if \(!wasCancelled && errorCount\) \{\s*"
            r"notify\(`AntiVirus: \$\{label\.toLowerCase\(\)\} finished with "
            r"\$\{errorCount\} error\$\{errorCount === 1 \? '' : 's'\}`, 'warning'\);",
        )

    def test_threat_toast_unchanged(self):
        self.assertRegex(
            self.source,
            r"notify\(`AntiVirus: \$\{threats\} threat\$\{threats === 1 \? '' : 's'\} found`, 'error'\);",
        )


if __name__ == "__main__":
    unittest.main()
