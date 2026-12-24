#!/usr/bin/env python3
"""Regression guard for ethos-packages#204 (table sorting standard, #193 F-3).

The jobs and runs tables had no user-facing sorting. The fix adds sortable
headers (``.ts-sort``, copied from the ethos-cleaner ``.dc-sort`` reference)
with ``aria-sort`` on the ``<th>`` and client-side comparators over the
loaded rows — same pattern as ethos-velvet #205.

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS);
  • a behavioural unit check of the comparators: the module is imported in
    Node from a temp copy with an appended export hook (production source is
    not modified), then ``sortJobs`` / ``sortRuns`` are driven through the
    sort-state objects exactly like the ``table-sort`` click handler mutates
    them.

    python3 -m unittest task-scheduler.tests.test_sort_toggle -v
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

# The click handler's toggle contract (case 'table-sort' in app.js).
TOGGLE_SNIPPET = "if (sortState.key === key) sortState.dir *= -1;"


class TestTaskSchedulerSortStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_jobs_table_has_sortable_headers(self):
        self.assertIn('data-testid="scheduler-job-table"', self.source)
        # Keys are passed to sortTh() as literals: sortTh('jobs', '<key>', …).
        for key in ("name", "schedule", "next_run", "state"):
            self.assertIn(f"sortTh('jobs', '{key}',", self.source, key)
        # testids are interpolated by sortTh(): scheduler-<table>-sort-<key>
        self.assertIn('data-testid="scheduler-${table}-sort-${key}"', self.source)

    def test_runs_table_has_sortable_headers(self):
        self.assertIn('data-testid="scheduler-runs-table"', self.source)
        for key in ("time", "trigger", "status", "exit", "duration"):
            self.assertIn(f"sortTh('runs', '{key}',", self.source, key)

    def test_headers_carry_aria_sort(self):
        self.assertIn('aria-sort="${aria}"', self.source)
        self.assertIn("'ascending'", self.source)
        self.assertIn("'descending'", self.source)

    def test_toggle_handler_wired(self):
        self.assertIn("if (action === 'table-sort')", self.source)
        self.assertIn(TOGGLE_SNIPPET, self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # package-ui standard: copy the ethos-cleaner .dc-sort CSS, do not
        # invent a second style — border:0, font/letter-spacing inherit and a
        # typed :focus-visible ring on the package accent token.
        self.assertIn(".ts-sort{", self.source)
        self.assertRegex(
            self.source,
            r"\.ts-sort:focus-visible\{[^}]*outline:\s*2px solid var\(--ts-accent\)",
        )

    def test_default_sort_states(self):
        # Jobs open sorted by name ascending; runs by time descending
        # (newest first, matching the runs view copy).
        self.assertIn("jobsSort: { key: 'name', dir: 1 }", self.source)
        self.assertIn("runsSort: { key: 'time', dir: -1 }", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class TestTaskSchedulerSortBehaviour(unittest.TestCase):
    """Drive the real comparators through the sort state via a Node hook."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = source + "\nexport const __testHooks = { sortJobs, sortRuns };\n"
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortJobs, sortRuns }} = (await import({json.dumps(str(path))})).__testHooks;
const jobs = [
    {{ id: '1', comment: 'zebra backup', command: '/bin/z.sh', schedule: '0 3 * * *', next_run: '2026-12-25T03:00:00Z', enabled: true }},
    {{ id: '2', comment: 'alpha sync', command: '/bin/a.sh', schedule: '*/15 * * * *', next_run: '', enabled: false }},
    {{ id: '3', comment: '', command: 'gamma-report.sh --now', schedule: '0 0 * * 0', next_run: '2026-12-24T00:00:00Z', enabled: true }},
];
const runs = [
    {{ timestamp: '2026-12-24T03:00:00Z', trigger: 'cron', status: 'success', exit_code: 0, duration_s: 12 }},
    {{ timestamp: '2026-12-24T02:00:00Z', trigger: 'manual', status: 'failed', exit_code: 3, duration_s: 90 }},
    {{ timestamp: '2026-12-24T01:00:00Z', trigger: 'cron', status: 'success', exit_code: 0, duration_s: 5 }},
];
const out = {{}};
out.jobs_name_asc = sortJobs(jobs, {{ key: 'name', dir: 1 }}).map((j) => j.id);
out.jobs_name_desc = sortJobs(jobs, {{ key: 'name', dir: -1 }}).map((j) => j.id);
out.jobs_state_asc = sortJobs(jobs, {{ key: 'state', dir: 1 }}).map((j) => j.enabled);
out.jobs_next_run_asc = sortJobs(jobs, {{ key: 'next_run', dir: 1 }}).map((j) => j.next_run);
out.runs_time_desc = sortRuns(runs, {{ key: 'time', dir: -1 }}).map((r) => r.timestamp);
out.runs_time_asc = sortRuns(runs, {{ key: 'time', dir: 1 }}).map((r) => r.timestamp);
out.runs_duration_desc = sortRuns(runs, {{ key: 'duration', dir: -1 }}).map((r) => r.duration_s);
out.runs_exit_asc = sortRuns(runs, {{ key: 'exit', dir: 1 }}).map((r) => r.exit_code);
console.log(JSON.stringify(out));
"""
        result = subprocess.run(
            [node, "--input-type=module", "-e", script],
            capture_output=True, text=True, timeout=60,
        )
        if result.returncode != 0:
            raise AssertionError(f"node hook failed: {result.stderr}")
        cls.out = json.loads(result.stdout.strip().splitlines()[-1])

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmpdir.cleanup()

    def test_jobs_name_sort_and_toggle(self):
        # 'alpha sync' < 'gamma-report.sh …' (comment-less job falls back to
        # the command) < 'zebra backup'.
        self.assertEqual(self.out["jobs_name_asc"], ["2", "3", "1"])
        self.assertEqual(self.out["jobs_name_desc"], ["1", "3", "2"])

    def test_jobs_state_and_next_run_comparators(self):
        # Disabled (false→0) sorts before enabled with dir=1; the job with an
        # empty next_run sorts first ascending.
        self.assertEqual(self.out["jobs_state_asc"], [False, True, True])
        self.assertEqual(self.out["jobs_next_run_asc"][0], "")

    def test_runs_time_sort_toggles_direction(self):
        self.assertEqual(
            self.out["runs_time_desc"],
            ["2026-12-24T03:00:00Z", "2026-12-24T02:00:00Z", "2026-12-24T01:00:00Z"],
        )
        self.assertEqual(
            self.out["runs_time_asc"],
            ["2026-12-24T01:00:00Z", "2026-12-24T02:00:00Z", "2026-12-24T03:00:00Z"],
        )

    def test_runs_numeric_comparators(self):
        # Distinct orders prove the column key actually switches.
        self.assertEqual(self.out["runs_duration_desc"], [90, 12, 5])
        self.assertEqual(self.out["runs_exit_asc"], [0, 0, 3])


if __name__ == "__main__":
    unittest.main(verbosity=2)
