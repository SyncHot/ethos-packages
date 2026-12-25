#!/usr/bin/env python3
"""Regression guard for ethos-packages#240 (snapshot schedule plans + toggle).

The audit premise behind #240 ("GFS retention is baked into the backup run,
there is no snapshot plan of its own") was stale: the core already ships
schedule entities with per-plan cron and keep_last/daily/weekly/monthly
retention (ethos-nas backend/services/backup_store.py + backup_scheduler.py +
backup_engine.select_generations), and this package's Schedules view exposes
them (New backup form → POST /api/backup/schedules, Run = snapshot now).

The one real gap this ticket closes is the enable/disable toggle from the
ticket scope: the core supports ``enabled`` on a schedule
(PUT /api/backup/schedules/<id> with {"enabled": bool}), but the package UI
had no toggle — and worse, readForm() hard-coded ``enabled: true``, so editing
a disabled plan silently re-enabled it.

Pins (static, matching the repo's package-guard pattern):
  • every schedule row carries a Disable/Enable button
    (data-action="toggle-schedule", testid bm-toggle-<id>);
  • a disabled plan renders a neutral "disabled" tag next to its name;
  • the click handler PUTs {"enabled": <next>} through the authenticated core
    proxy and re-renders — never deletes, never touches the plan fields;
  • readForm preserves the stored enabled state on edit (new plans start
    enabled) — the hard-coded ``enabled: true`` is gone;
  • README documents the toggle and the per-plan retention; manifest carries
    the version bump with the #240 changelog entry.

Run: python3 -m unittest discover -s backup-manager/tests -v
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"
README = ROOT / "README.md"
MANIFEST = ROOT / "manifest.json"


class BackupManagerScheduleToggleStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = APP_JS.read_text(encoding="utf-8")
        cls.readme = README.read_text(encoding="utf-8")
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    # ── row wiring ─────────────────────────────────────────────────────────
    def test_row_has_toggle_button(self):
        # Every schedule row offers Disable/Enable next to Run.
        self.assertIn('data-action="toggle-schedule"', self.app)
        self.assertIn('data-testid="bm-toggle-${esc(schedule.id)}"', self.app)
        self.assertIn("${schedule.enabled === false ? 'Enable' : 'Disable'}", self.app)

    def test_disabled_plan_renders_tag(self):
        # A disabled plan is visibly marked in the list (not only by the
        # button label), so the state survives a glance.
        self.assertIn('data-testid="bm-schedule-disabled"', self.app)
        self.assertIn("schedule.enabled === false", self.app)

    # ── handler ────────────────────────────────────────────────────────────
    def test_toggle_handler_puts_enabled(self):
        # The handler flips only the enabled flag through the core proxy —
        # the plan (path, cron, retention) is never rewritten or deleted.
        self.assertIn("if (action === 'toggle-schedule')", self.app)
        self.assertIn("const nextEnabled = schedule.enabled === false;", self.app)
        self.assertIn("body: JSON.stringify({ enabled: nextEnabled }),", self.app)
        # PUT (partial update), not DELETE and not a full-form save.
        handler = self.app.split("if (action === 'toggle-schedule')", 1)[1][:900]
        self.assertIn("method: 'PUT'", handler)
        self.assertNotIn("DELETE", handler)

    # ── edit must not re-enable ────────────────────────────────────────────
    def test_readform_preserves_enabled(self):
        # Editing a disabled plan keeps it disabled; new plans start enabled.
        self.assertIn(
            "enabled: existingSchedule ? existingSchedule.enabled !== false : true,",
            self.app,
        )
        self.assertIn("const existingSchedule = state.form?.schedule;", self.app)
        # The old hard-code is gone from the schedule payload.
        self.assertNotIn("cron, enabled: true,", self.app)

    # ── docs + release ritual ──────────────────────────────────────────────
    def test_readme_documents_toggle_and_retention(self):
        lowered = self.readme.lower()
        self.assertIn("disable", lowered)  # the toggle is documented
        self.assertIn("keep_daily", lowered.replace("keep-daily", "keep_daily"))

    def test_manifest_bumped_with_changelog(self):
        version = str(self.manifest.get("version") or "")
        self.assertRegex(version, r"^\d+\.\d+\.\d+$")
        # 1.2.0 was the snapshot-browser release; this ticket must bump it.
        self.assertNotEqual(version, "1.2.0", "manifest version not bumped for #240")
        changelog = str(self.manifest.get("changelog") or "")
        self.assertIn("#240", changelog)


class BackupManagerScheduleToggleSyntaxTests(unittest.TestCase):
    def test_app_js_parses(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not available — syntax check skipped")
        proc = subprocess.run(
            [node, "--check", str(APP_JS)],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)


if __name__ == "__main__":
    unittest.main()