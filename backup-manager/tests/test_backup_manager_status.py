#!/usr/bin/env python3
"""Regression guard for ethos-packages#243 (replication status & alerts).

DSM Snapshot Replication / QTS HBS style health view: the Replication panel
answers "is the backup current and does the target still have space?" — age of
the last generation, verify result, offsite replication result and target free
space per schedule, alert thresholds (max age / min free) with a deduplicated
alert history, and a status-JSON export for monitors.

The package is UI-only: every field is derived from the existing core endpoints
GET /api/backup/overview, /schedules and /history (no core changes), so the
wiring is pinned statically here. The behavioural half (verify runs, rclone
replication, free-space probes) lives in the core engine services
(ethos-nas backend/services/backup_*.py).

Pins:
  • a *Replication* view exists in VIEWS and renderView dispatches to it;
  • computeReplicationStatus derives age/verify/replication/free-space from
    history + schedules + overview targets, with the three alert types
    (stale / failed / space) against the thresholds;
  • breaches are recorded once per day per type+schedule (dedupe key) into a
    localStorage-backed alert history AND pushed to the global Notification
    Center via ctx.notifications.emit — never a package-local channel;
  • thresholds are clamped and persisted (save-alert-thresholds);
  • Copy status JSON exports the computed object (clipboard + fallback);
  • README documents the feature and maps panel fields to the monitor
    endpoints; manifest carries the version bump with the #243 changelog entry.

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


class BackupManagerReplicationStatusStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = APP_JS.read_text(encoding="utf-8")
        cls.readme = README.read_text(encoding="utf-8")
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    # ── view wiring ────────────────────────────────────────────────────────
    def test_replication_view_registered(self):
        self.assertIn("replication: ['Replication'", self.app)
        self.assertIn("else if (state.view === 'replication') renderReplication();", self.app)
        self.assertIn("function renderReplication()", self.app)

    def test_status_table_renders_per_schedule(self):
        self.assertIn("<h2>Replication status</h2>", self.app)
        # Columns pinned: generation, age, verify, replication, target free.
        self.assertIn("<th>Last generation</th><th>Age</th><th>Verify</th><th>Replication</th><th>Target free</th>", self.app)
        self.assertIn('data-testid="bm-rep-row-', self.app)
        self.assertIn("No schedules yet", self.app)

    # ── derivation from the existing core data ─────────────────────────────
    def test_status_computed_from_core_endpoints(self):
        self.assertIn("function computeReplicationStatus(schedules, history, overview, thresholds)", self.app)
        # History is newest-first; the latest backup entry drives the row.
        self.assertIn("entry.kind === 'backup'", self.app)
        # Verify + replication results come from the history entry fields…
        self.assertIn("latest?.verify?.status || 'never'", self.app)
        self.assertIn("latest?.remote_status", self.app)
        # …and free space/online from the overview targets matched by path.
        self.assertIn("targets.find((item) => item.path === schedule.destination)", self.app)

    def test_three_alert_types_against_thresholds(self):
        self.assertIn("type: 'stale'", self.app)
        self.assertIn("type: 'failed'", self.app)
        self.assertIn("type: 'space'", self.app)
        # Stale: never run (while enabled) or older than max_age_days.
        self.assertIn("row.age_days === null || row.age_days > thresholds.max_age_days", self.app)
        # Space: online target below min_free_gb.
        self.assertIn("row.target_free_bytes < thresholds.min_free_gb * 1024 ** 3", self.app)

    # ── alert history + Notification Center (no second channel) ────────────
    def test_alert_history_deduped_per_day(self):
        self.assertIn("const ALERT_STORE_KEY = 'backup-manager.alerts.v1';", self.app)
        self.assertIn("function loadAlertStore()", self.app)
        self.assertIn("const key = `${alert.type}:${alert.ref}:${today}`;", self.app)
        self.assertIn("const ALERT_EVENT_CAP = 100;", self.app)

    def test_new_breach_emits_to_notification_center(self):
        # The one allowed notification surface — persisted global history.
        self.assertIn("ctx.notifications?.emit?.({ kind: 'warning'", self.app)
        # …and recorded on every data load, not only when the view is open.
        self.assertIn(
            "recordNewAlerts(computeReplicationStatus(state.schedules, state.history, state.overview, state.alertStore.thresholds));",
            self.app,
        )

    def test_thresholds_clamped_and_persisted(self):
        self.assertIn("function clampThreshold(value, lo, hi, fallback)", self.app)
        self.assertIn("const ALERT_DEFAULTS = { max_age_days: 7, min_free_gb: 5 };", self.app)
        self.assertIn("function saveAlertStore(store)", self.app)
        self.assertIn('id="bm-alert-age"', self.app)
        self.assertIn('id="bm-alert-free"', self.app)
        self.assertIn("if (action === 'save-alert-thresholds') { saveAlertThresholds(); return; }", self.app)

    # ── status JSON export for monitors ────────────────────────────────────
    def test_copy_status_json_export(self):
        self.assertIn('data-action="copy-status-json"', self.app)
        self.assertIn("async function copyStatusJson()", self.app)
        self.assertIn("navigator.clipboard.writeText(text)", self.app)
        # Insecure-context fallback keeps the export usable.
        self.assertIn("document.execCommand('copy')", self.app)

    # ── docs + release ritual ──────────────────────────────────────────────
    def test_readme_documents_feature_and_monitor_mapping(self):
        self.assertIn("**Replication status & alerts**", self.readme)
        self.assertIn("### Status JSON for monitors", self.readme)
        # The monitor-facing endpoints the panel is built from.
        self.assertIn("GET /api/backup/overview", self.readme)
        self.assertIn("remote_status", self.readme)
        self.assertIn("verify.status", self.readme)

    def test_manifest_bumped_with_changelog(self):
        self.assertEqual(self.manifest["version"], "1.2.6")
        # the #446 changelog entry leads; older entries stay in the history
        self.assertIn('1.2.6: declare openssh-client in system_requires',
                      self.manifest["changelog"])
        self.assertIn('1.2.5: SSH keys stored under the package data dir',
                      self.manifest["changelog"])
        self.assertIn('1.2.4: SSH keys isolated outside backup scope with migration to /var/lib/ethos/backup-manager/ssh-keys',
                      self.manifest["changelog"])

    def test_openssh_client_declared(self):
        # #446 — SSH snapshot replication invokes ssh; the id must be declared
        # so EthOS installs it with the package (closed registry in the core).
        self.assertIn("openssh-client", self.manifest["system_requires"])
        self.assertIn("rclone", self.manifest["system_requires"])

    def test_missing_binary_names_the_tool(self):
        # #446 — a run that cannot start names the missing tool instead of a
        # raw FileNotFoundError.
        source = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
        self.assertIn("_have_binary(tool)", source)
        self.assertIn("not found on PATH", source)
        # the #299 changelog entry follows
        self.assertIn('1.2.3: the Overview "How it works" panel no longer offers a '
                      '"Create your first backup" CTA',
                      self.manifest["changelog"])
        self.assertIn("1.2.2: rclone is declared as an optional system_requires dependency",
                      self.manifest["changelog"])
        # the #240 / #243 changelog entries stay in the history
        self.assertIn("1.2.1: snapshot plan enable/disable toggle (#240)", self.manifest["changelog"])
        self.assertIn("1.0.8: replication status & alerts (#243)", self.manifest["changelog"])


if __name__ == "__main__":
    unittest.main()
