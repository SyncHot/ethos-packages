#!/usr/bin/env python3
"""Regression guard for ethos-packages#244 (pre-update restore points).

QTS-HBS-style "snapshot before upgrade": the core snapshots a package's
config/compose before every update (ethos-nas `package_preupdate` +
`package_installer.update` hook); this package's window lists those points and
rolls a package back to one. The UI wiring is pinned statically here — the
behavioural half (snapshot creation, 5-point cap, restore) lives in the core
guard `ethos-nas/tests/test_package_preupdate.py`.

Pins:
  • the Overview renders a *Pre-update points* panel with a per-row Rollback
    button carrying pkg/point/version data attributes and a testid;
  • the rollback flow goes through confirmDialog → POST …/rollback → job poll
    (waitForPackageJob) → reload, and reports via the shared notice() callout;
  • points are loaded from the core package API (`/api/packages/preupdate-points`)
    best-effort so older cores keep working;
  • README documents the feature and the manifest carries the 1.0.7 bump with
    a #244 changelog entry.

Run: python3 -m unittest discover -s backup-manager/tests -v
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"
README = ROOT / "README.md"
MANIFEST = ROOT / "manifest.json"


class BackupManagerPreupdateStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = APP_JS.read_text(encoding="utf-8")
        cls.readme = README.read_text(encoding="utf-8")
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    # ── panel + rollback button ────────────────────────────────────────────
    def test_overview_renders_preupdate_panel(self):
        self.assertIn("<h2>Pre-update points</h2>", self.app)
        self.assertIn("No pre-update points yet", self.app)

    def test_rollback_button_carries_point_identity(self):
        self.assertIn('data-action="rollback-point"', self.app)
        self.assertIn("data-pkg=", self.app)
        self.assertIn("data-point=", self.app)
        self.assertIn("data-version=", self.app)
        self.assertIn('data-testid="bm-rollback-', self.app)

    def test_rollback_button_values_are_escaped(self):
        # XSS rule (frontend-app skill): every interpolated point value goes
        # through esc() — pkg id, point name and version in the data attrs.
        self.assertIn('data-pkg="${esc(point.pkg_id)}"', self.app)
        self.assertIn('data-point="${esc(point.name)}"', self.app)
        self.assertIn('data-version="${esc(String(point.version ?? \'\'))}"', self.app)

    # ── flow wiring ────────────────────────────────────────────────────────
    def test_rollback_flow_uses_confirm_and_job_poll(self):
        self.assertIn("async function rollbackPoint(button)", self.app)
        self.assertIn("await confirmDialog(", self.app)
        self.assertIn("async function waitForPackageJob(jobId)", self.app)
        self.assertIn("/preupdate-points/${encodeURIComponent(point)}/rollback", self.app)
        # Job statuses come from the core package_jobs module.
        self.assertIn("['success', 'failed', 'cancelled'].includes(job.status)", self.app)

    def test_click_handler_routes_rollback_action(self):
        self.assertIn("if (action === 'rollback-point') { await rollbackPoint(button); return; }", self.app)

    def test_points_loaded_from_core_package_api_best_effort(self):
        self.assertIn("async function pkgApi(path, options = {})", self.app)
        self.assertIn("ctx.apiFetch(`/api/packages${path}`, options)", self.app)
        self.assertIn("async function loadPoints()", self.app)
        self.assertIn("await pkgApi('/preupdate-points')", self.app)
        # loadAll must stay usable on older cores without the endpoint.
        self.assertIn("await loadPoints();", self.app)

    def test_state_holds_points(self):
        self.assertIn("points: [],", self.app)

    # ── docs + release ritual ──────────────────────────────────────────────
    def test_readme_documents_preupdate_points(self):
        self.assertIn("**Pre-update points**", self.readme)
        self.assertIn("up to 5 per package", self.readme)

    def test_manifest_bumped_with_changelog(self):
        # The manifest carries at least the release that introduced this
        # feature; later tickets bump the version further (1.0.8 = #243, see
        # test_backup_manager_status.py) — compare numerically, not exactly.
        version = tuple(int(part) for part in self.manifest["version"].split("."))
        self.assertGreaterEqual(version, (1, 0, 7))
        self.assertIn("1.0.7: pre-update restore points (#244)", self.manifest["changelog"])


if __name__ == "__main__":
    unittest.main()
