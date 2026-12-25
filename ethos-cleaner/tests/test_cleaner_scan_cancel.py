#!/usr/bin/env python3
"""Static guard for ethos-packages#246 (scan cancel + per-mode result cache).

Audit F-02 (docs/audits/ethos-cleaner-2026-12-25.md): switching Folders↔Biggest
files always started a fresh server-side scan and discarded the poll timer
without cancelling the running job, orphaning it until it finished naturally.
Since #246 ``startScan()`` cancels the previous job through the cooperative
``POST /scans/{id}/cancel`` before starting a replacement; scan starts are
serialized behind a generation counter so a fast double-toggle cannot orphan
the job whose POST /scans has not returned its job_id yet; and completed
results are cached per (path, mode, depth) — toggling back restores instantly
instead of rescanning. Same static-assertion layer as
``tests/test_cleaner_overview_retry.py`` (#245).
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class CleanerScanCancelTests(unittest.TestCase):
    def test_start_scan_cancels_previous_job_before_replacement(self):
        idx = APP_JS.index("async function startScan(")
        body = APP_JS[idx:idx + 1400]
        # The cancel must happen before the new POST /scans is issued.
        self.assertIn("await cancelRunningScan();", body)
        self.assertLess(body.index("await cancelRunningScan();"),
                        body.index("'/api/disk-clean/scans'"))

    def test_cancel_helper_targets_the_cancel_endpoint(self):
        idx = APP_JS.index("async function cancelRunningScan(")
        body = APP_JS[idx:idx + 500]
        self.assertIn("/cancel", body)
        self.assertIn("state.scan.jobId", body)
        # Best effort — a failed cancel must not block the replacement scan.
        self.assertIn("catch (error)", body)

    def test_scan_starts_are_serialized_by_generation(self):
        # A fast double-toggle must not orphan the job whose POST /scans has
        # not returned its job_id yet: only the newest generation may start.
        self.assertIn("let scanGeneration = 0;", APP_JS)
        idx = APP_JS.index("function runScan(path, opts = {})")
        body = APP_JS[idx:idx + 500]
        self.assertIn("++scanGeneration", body)
        self.assertIn("generation !== scanGeneration", body)

    def test_completed_results_are_cached_per_path_mode(self):
        idx = APP_JS.index("function cacheScanResult()")
        body = APP_JS[idx:idx + 900]
        self.assertIn("scan.cache[key]", body)
        # The scan completion path must store the snapshot.
        poll_idx = APP_JS.index("async function pollScan()")
        self.assertIn("cacheScanResult();", APP_JS[poll_idx:poll_idx + 3200])

    def test_mode_toggle_restores_cache_instead_of_rescanning(self):
        idx = APP_JS.index("} else if (action === 'analyze-mode') {")
        body = APP_JS[idx:idx + 1000]
        self.assertIn("scanCacheKey(state.scan.path, mode)", body)
        self.assertIn("applyCachedScan(cached);", body)
        # A cache hit must also drop a running/queued scan (#246 AC1).
        self.assertIn("await cancelRunningScan();", body)
        self.assertIn("scanGeneration += 1;", body)

    def test_cache_is_bounded(self):
        self.assertIn("SCAN_CACHE_LIMIT", APP_JS)
        idx = APP_JS.index("function cacheScanResult()")
        self.assertIn("SCAN_CACHE_LIMIT", APP_JS[idx:idx + 900])


if __name__ == "__main__":
    unittest.main()
