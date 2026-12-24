#!/usr/bin/env python3
"""Regression guard for ethos-packages#195 (table sorting standard, #193 F-3).

The Destinations, Schedules, Generations and Run-history tables had no
user-facing sorting. The fix adds sortable headers (``.bm-sort``, copied from
the ethos-cleaner ``.dc-sort`` reference) with ``aria-sort`` on the ``<th>``
and a typed focus ring, plus client-side comparators (``sortTargets`` /
``sortSchedules`` / ``sortGenerations`` / ``sortHistory``) over the loaded
rows — same pattern as domains #197, ethos-antivirus #196, ethos-docker #199.
All four tables are user-generated data, so none is an escape hatch; Actions
and Details columns stay unsorted (no comparable value). The compact Overview
"Recent activity" preview (backend-capped at 5 rows) and the Settings remotes
list (fixed small system list from ``rclone config``) stay unsorted by design.

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS,
    toggle handler, sort state, comparator wiring);
  • behavioural checks that drive the real comparators through Node from a
    temp copy with an appended export hook (production source is not
    modified), then assert ascending/descending order and input immutability.

    python3 -m unittest discover -s backup-manager/tests -v
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class BackupManagerSortStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_sort_button_class_and_aria(self):
        # All four data tables expose sortable headers with
        # data-action/data-sort and an initial aria-sort on the <th>.
        self.assertIn('data-action="table-sort"', self.source)
        self.assertEqual(self.source.count('class="bm-sort"'), 1)  # sortTh template
        self.assertIn('aria-sort="${aria}"', self.source)

    def test_sort_testids_present(self):
        # data-testid is built by the sortTh helper: bm-<table>-sort-<key>.
        self.assertIn('data-testid="bm-${table}-sort-${key}"', self.source)
        for table in ("targets", "schedules", "generations", "history"):
            with self.subTest(table=table):
                self.assertIn(f"sortTh('{table}'", self.source)

    def test_unsorted_columns_have_no_sort_button(self):
        # Actions and Details carry no comparable value — plain <th>.
        self.assertIn("<th>Details</th>", self.source)
        # The compact Overview preview stays unsorted (escape hatch).
        self.assertIn("<th>Result</th><th>Backup</th><th>Finished</th><th>Duration / size</th>", self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # The .dc-sort reference CSS (ethos-cleaner) copied verbatim, with the
        # bm accent token for the typed focus ring.
        self.assertIn(
            ".bm-sort { border: 0; background: transparent; color: inherit; "
            "font: inherit; letter-spacing: inherit; text-transform: inherit; "
            "cursor: pointer; padding: 0; }",
            self.source,
        )
        self.assertIn(
            ".bm-sort:focus-visible { outline: 2px solid var(--bm-accent); "
            "outline-offset: 2px; }",
            self.source,
        )

    def test_sort_state_defaults(self):
        self.assertIn("targetSort: { key: '', dir: 1 },", self.source)
        self.assertIn("scheduleSort: { key: '', dir: 1 },", self.source)
        self.assertIn("generationSort: { key: '', dir: 1 },", self.source)
        self.assertIn("historySort: { key: '', dir: 1 },", self.source)

    def test_render_uses_comparators_over_loaded_rows(self):
        # Sorting is client-side over the cached payload — no API round-trip.
        self.assertIn("sortTargets(state.overview?.targets || [], state.targetSort)", self.source)
        self.assertIn("sortSchedules(state.schedules, state.scheduleSort)", self.source)
        self.assertIn("sortGenerations(state.generations || [], state.generationSort)", self.source)
        self.assertIn("sortHistory(items, state.historySort)", self.source)

    def test_toggle_handler_flips_direction_on_same_key(self):
        self.assertIn(
            "if (sortState.key === key) sortState.dir = sortState.dir === 1 ? -1 : 1;",
            self.source,
        )
        self.assertIn("else { sortState.key = key; sortState.dir = 1; }", self.source)

    def test_aria_sort_follows_state(self):
        self.assertIn("'ascending' : 'descending'", self.source)
        self.assertIn("const active = sortState.key === key;", self.source)

    def test_manifest_bumped_with_changelog(self):
        manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
        self.assertNotEqual(manifest["version"], "1.0.5")
        self.assertIn("#195", str(manifest.get("changelog", "")))


@unittest.skipUnless(shutil.which("node"), "node not available")
class BackupManagerSortBehaviourTests(unittest.TestCase):
    """Drive the real comparators through a Node hook (temp copy + export)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        # Temp copy with an appended export hook — production source untouched.
        target = Path(cls.tmp.name) / "app.mjs"
        target.write_text(
            APP_JS.read_text(encoding="utf-8")
            + "\nexport const __testHooks = { sortTargets, sortSchedules, sortGenerations, sortHistory };\n",
            encoding="utf-8",
        )
        script = Path(cls.tmp.name) / "drive.mjs"
        script.write_text(
            f"""
import {{ __testHooks }} from {json.dumps(str(target))};
const {{ sortTargets, sortSchedules, sortGenerations, sortHistory }} = __testHooks;

const out = {{}};

const targets = [
    {{ path: '/mnt/zeta', backup_bytes: 500, free_bytes: 100, online: true, schedules: ['Zed'] }},
    {{ path: '/mnt/alpha', backup_bytes: 900, free_bytes: 900, online: false, schedules: ['Al', 'Be'] }},
    {{ path: '/mnt/mid', backup_bytes: 100, free_bytes: 500, online: true, schedules: [] }},
];
out.targets_destination_asc = sortTargets(targets, {{ key: 'destination', dir: 1 }}).map((t) => t.path);
out.targets_destination_desc = sortTargets(targets, {{ key: 'destination', dir: -1 }}).map((t) => t.path);
out.targets_protected_asc = sortTargets(targets, {{ key: 'protected', dir: 1 }}).map((t) => t.backup_bytes);
out.targets_free_desc = sortTargets(targets, {{ key: 'free', dir: -1 }}).map((t) => t.free_bytes);
out.targets_status_asc = sortTargets(targets, {{ key: 'status', dir: 1 }}).map((t) => (t.online ? 1 : 0));
out.targets_backups_asc = sortTargets(targets, {{ key: 'backups', dir: 1 }}).map((t) => t.schedules.join(','));
out.targets_unsorted = sortTargets(targets, {{ key: '', dir: 1 }}).map((t) => t.path);
out.targets_input_untouched = targets.map((t) => t.path);

const schedules = [
    {{ name: 'Zeta', source: '/z', destination: '/dz', cron: '0 3 * * *', last_run_at: '2026-02-01T00:00:00Z' }},
    {{ name: 'alpha', source: '/a', destination: '/da', cron: '0 2 * * *' }},
    {{ name: 'Mid', source: '/m', destination: '/dm', cron: '@hourly', last_run_at: '2026-01-01T00:00:00Z' }},
];
out.schedules_name_asc = sortSchedules(schedules, {{ key: 'name', dir: 1 }}).map((s) => s.name);
out.schedules_path_asc = sortSchedules(schedules, {{ key: 'path', dir: 1 }}).map((s) => s.source);
out.schedules_schedule_asc = sortSchedules(schedules, {{ key: 'schedule', dir: 1 }}).map((s) => s.cron);
out.schedules_last_asc = sortSchedules(schedules, {{ key: 'last', dir: 1 }}).map((s) => s.last_run_at || 'never');
out.schedules_unsorted = sortSchedules(schedules, null).map((s) => s.name);
out.schedules_input_untouched = schedules.map((s) => s.name);

const generations = [
    {{ generation: 'g3', created_at: '2026-03-01T00:00:00Z', status: 'complete', size_bytes: 300, verified: {{ status: 'ok' }} }},
    {{ generation: 'g1', created_at: '2026-01-01T00:00:00Z', status: 'failed', size_bytes: null }},
    {{ generation: 'g2', status: 'complete', size_bytes: 100, verified: {{ status: 'warn' }} }},
];
out.generations_created_asc = sortGenerations(generations, {{ key: 'created', dir: 1 }}).map((g) => g.generation);
out.generations_status_asc = sortGenerations(generations, {{ key: 'status', dir: 1 }}).map((g) => g.status);
out.generations_size_asc = sortGenerations(generations, {{ key: 'size', dir: 1 }}).map((g) => (g.size_bytes == null ? 'null' : g.size_bytes));
out.generations_verified_asc = sortGenerations(generations, {{ key: 'verified', dir: 1 }}).map((g) => (g.verified && g.verified.status) || 'none');
out.generations_unsorted = sortGenerations(generations, {{ key: '', dir: 1 }}).map((g) => g.generation);
out.generations_input_untouched = generations.map((g) => g.generation);

const history = [
    {{ status: 'success', schedule_name: 'Zed', finished_at: '2026-03-01T00:00:00Z', duration_seconds: 30 }},
    {{ status: 'failed', schedule_id: 'alpha-id', finished_at: '2026-01-01T00:00:00Z' }},
    {{ status: 'skipped', schedule_name: 'Mid', finished_at: '2026-02-01T00:00:00Z', duration_seconds: 5 }},
];
out.history_result_asc = sortHistory(history, {{ key: 'result', dir: 1 }}).map((h) => h.status);
out.history_backup_asc = sortHistory(history, {{ key: 'backup', dir: 1 }}).map((h) => (h.schedule_name || h.schedule_id));
out.history_finished_asc = sortHistory(history, {{ key: 'finished', dir: 1 }}).map((h) => h.finished_at);
out.history_duration_asc = sortHistory(history, {{ key: 'duration', dir: 1 }}).map((h) => (h.duration_seconds == null ? 'null' : h.duration_seconds));
out.history_unsorted = sortHistory(history, null).map((h) => h.status);
out.history_input_untouched = history.map((h) => h.status);

console.log(JSON.stringify(out));
""",
            encoding="utf-8",
        )
        proc = subprocess.run(
            ["node", str(script)], capture_output=True, text=True, timeout=30,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"node driver failed:\n{proc.stderr}")
        cls.out = json.loads(proc.stdout.strip().splitlines()[-1])

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def test_targets_destination_sort(self):
        self.assertEqual(self.out["targets_destination_asc"], ["/mnt/alpha", "/mnt/mid", "/mnt/zeta"])
        self.assertEqual(self.out["targets_destination_desc"], ["/mnt/zeta", "/mnt/mid", "/mnt/alpha"])

    def test_targets_numeric_sort(self):
        self.assertEqual(self.out["targets_protected_asc"], [100, 500, 900])
        self.assertEqual(self.out["targets_free_desc"], [900, 500, 100])

    def test_targets_status_and_backups_sort(self):
        # offline (0) first ascending; empty schedule list sorts first.
        self.assertEqual(self.out["targets_status_asc"], [0, 1, 1])
        self.assertEqual(self.out["targets_backups_asc"], ["", "Al,Be", "Zed"])

    def test_targets_no_sort_key_keeps_order(self):
        self.assertEqual(self.out["targets_unsorted"], ["/mnt/zeta", "/mnt/alpha", "/mnt/mid"])

    def test_targets_input_not_mutated(self):
        self.assertEqual(self.out["targets_input_untouched"], ["/mnt/zeta", "/mnt/alpha", "/mnt/mid"])

    def test_schedules_name_sort_case_insensitive(self):
        self.assertEqual(self.out["schedules_name_asc"], ["alpha", "Mid", "Zeta"])

    def test_schedules_path_and_cron_sort(self):
        self.assertEqual(self.out["schedules_path_asc"], ["/a", "/m", "/z"])
        # '@hourly' sorts after the numeric crons: '0'=0x30 < '@'=0x40.
        self.assertEqual(self.out["schedules_schedule_asc"], ["0 2 * * *", "0 3 * * *", "@hourly"])

    def test_schedules_last_run_never_first_ascending(self):
        self.assertEqual(
            self.out["schedules_last_asc"],
            ["never", "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"],
        )

    def test_schedules_no_sort_keeps_order(self):
        self.assertEqual(self.out["schedules_unsorted"], ["Zeta", "alpha", "Mid"])

    def test_schedules_input_not_mutated(self):
        self.assertEqual(self.out["schedules_input_untouched"], ["Zeta", "alpha", "Mid"])

    def test_generations_created_sort_chronological(self):
        # g1 (Jan) < g3 (Mar); g2 has no created_at → falls back to the
        # generation id ('g2'), and '2' (0x32) < 'g' (0x67) puts it last.
        self.assertEqual(self.out["generations_created_asc"], ["g1", "g3", "g2"])

    def test_generations_status_sort(self):
        self.assertEqual(self.out["generations_status_asc"], ["complete", "complete", "failed"])

    def test_generations_size_unindexed_last(self):
        self.assertEqual(self.out["generations_size_asc"], [100, 300, "null"])

    def test_generations_verified_missing_first(self):
        self.assertEqual(self.out["generations_verified_asc"], ["none", "ok", "warn"])

    def test_generations_no_sort_keeps_order(self):
        self.assertEqual(self.out["generations_unsorted"], ["g3", "g1", "g2"])

    def test_generations_input_not_mutated(self):
        self.assertEqual(self.out["generations_input_untouched"], ["g3", "g1", "g2"])

    def test_history_result_sort(self):
        self.assertEqual(self.out["history_result_asc"], ["failed", "skipped", "success"])

    def test_history_backup_sort_falls_back_to_id(self):
        # 'alpha-id' (id fallback) < 'Mid' < 'Zed' case-insensitively.
        self.assertEqual(self.out["history_backup_asc"], ["alpha-id", "Mid", "Zed"])


    def test_history_finished_sort_chronological(self):
        self.assertEqual(
            self.out["history_finished_asc"],
            ["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z", "2026-03-01T00:00:00Z"],
        )

    def test_history_duration_missing_last(self):
        self.assertEqual(self.out["history_duration_asc"], [5, 30, "null"])

    def test_history_no_sort_keeps_order(self):
        self.assertEqual(self.out["history_unsorted"], ["success", "failed", "skipped"])

    def test_history_input_not_mutated(self):
        self.assertEqual(self.out["history_input_untouched"], ["success", "failed", "skipped"])


if __name__ == "__main__":
    unittest.main()