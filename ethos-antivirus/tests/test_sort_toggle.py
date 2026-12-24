"""Regression guard for ethos-packages#196 (table sorting standard, #193 F-3).

Two layers, matching the repo's package-guard pattern:
  • static pins on ``frontend/app.js`` (sortable headers, testids, aria-sort
    wiring, CSS, toggle handler, default sort states), and
  • behavioural checks that drive the real comparators (``sortThreats``,
    ``sortQuarantine``, ``sortLogs``, ``sortSchedules``) through Node from a
    temp copy with an appended export hook (production source is not modified),
    then assert ascending/descending order and that inputs are not mutated.
"""
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class StaticSortPins(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_sort_button_class_and_indicators(self):
        self.assertIn('class="av-sort"', self.source)
        # Both directions render their indicator via CSS attribute selectors.
        self.assertIn('.av-table th[aria-sort="ascending"] .av-sort::after', self.source)
        self.assertIn('.av-table th[aria-sort="descending"] .av-sort::after', self.source)

    def test_focus_ring_uses_package_accent(self):
        # typed :focus-visible ring on the package accent token.
        self.assertRegex(
            self.source,
            r"\.av-table th \.av-sort:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--av-accent\)",
        )

    def test_sort_buttons_carry_tables_keys_and_testids(self):
        expected = [
            ("threats", "file"), ("threats", "signature"),
            ("quarantine", "file"), ("quarantine", "signature"),
            ("quarantine", "detected"), ("quarantine", "size"),
            ("logs", "started"), ("logs", "trigger"), ("logs", "target"),
            ("logs", "clean"), ("logs", "threats"), ("logs", "errors"),
            ("logs", "duration"),
            ("schedules", "target"), ("schedules", "schedule"),
            ("schedules", "next"), ("schedules", "last"), ("schedules", "status"),
        ]
        for table, key in expected:
            with self.subTest(table=table, key=key):
                self.assertIn(f'data-table="{table}" data-sort="{key}"', self.source)
                self.assertIn(f'data-testid="av-{table}-sort-{key}"', self.source)

    def test_rows_render_through_comparators(self):
        self.assertIn("sortThreats(infected, state.threatsSort)", self.source)
        self.assertIn("sortQuarantine(all, state.quarantineSort)", self.source)
        self.assertIn("sortLogs(all, state.logsSort)", self.source)
        self.assertIn("sortSchedules(all, state.schedulesSort)", self.source)

    def test_toggle_handler_wired(self):
        # Delegated click handler: same key toggles direction, new key ascends.
        self.assertIn('data-action="table-sort"', self.source)
        self.assertIn("sortState.dir *= -1", self.source)
        self.assertIn("sortState.key = key; sortState.dir = 1;", self.source)

    def test_aria_sort_updated_on_toggle(self):
        # updateSortHeaders() keeps aria-sort in sync with the sort state.
        self.assertIn("function updateSortHeaders()", self.source)
        self.assertIn("'ascending' : 'descending'", self.source)
        self.assertIn("th.setAttribute('aria-sort'", self.source)

    def test_default_sort_states(self):
        self.assertIn("threatsSort: { key: 'file', dir: 1 }", self.source)
        self.assertIn("quarantineSort: { key: 'file', dir: 1 }", self.source)
        # Logs keep the server's "newest first" order by default.
        self.assertIn("logsSort: { key: 'started', dir: -1 }", self.source)
        self.assertIn("schedulesSort: { key: 'target', dir: 1 }", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class ComparatorBehavior(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = (
            source
            + "\nexport const __testHooks = { sortThreats, sortQuarantine, sortLogs, sortSchedules };\n"
        )
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortThreats, sortQuarantine, sortLogs, sortSchedules }} = (await import({json.dumps(str(path))})).__testHooks;
const threats = [
    {{ file: '/home/zebra.txt', signature: 'Trojan.Z' }},
    {{ file: '/home/alpha.txt', signature: 'Virus.A' }},
];
const quarantine = [
    {{ id: 'q1', file: '/home/zebra.bin', signature: 'S.z', detected_at: '2026-12-02T10:00:00Z', size: 300, stored: true }},
    {{ id: 'q2', file: '/home/alpha.bin', signature: 'S.a', detected_at: '2026-12-03T10:00:00Z', size: 100, stored: true }},
    {{ id: 'q3', file: '/home/mid.bin', signature: 'S.m', detected_at: '2026-12-01T10:00:00Z', size: 200, stored: false }},
];
const logs = [
    {{ started_at: '2026-12-03T08:00:00Z', trigger: 'manual', paths: ['/home'], clean: 5, threats: 0, errors: 0, duration_s: 12 }},
    {{ started_at: '2026-12-01T08:00:00Z', trigger: 'schedule', paths: ['/mnt/data'], clean: 2, threats: 3, errors: 1, duration_s: 90 }},
];
const schedules = [
    {{ id: 's1', path: '/home/zed', frequency: 'daily', time: '03:00', enabled: true, next_run: '2026-12-25T03:00:00Z', last_run: '2026-12-24T03:00:00Z' }},
    {{ id: 's2', path: '/mnt/ana', frequency: 'weekly', weekday: 2, time: '04:00', enabled: false, next_run: null, last_run: '2026-12-20T04:00:00Z' }},
];
const out = {{}};
out.threats_file_asc = sortThreats(threats, {{ key: 'file', dir: 1 }}).map((r) => r.file);
out.threats_file_desc = sortThreats(threats, {{ key: 'file', dir: -1 }}).map((r) => r.file);
out.threats_signature_asc = sortThreats(threats, {{ key: 'signature', dir: 1 }}).map((r) => r.signature);
out.quarantine_file_asc = sortQuarantine(quarantine, {{ key: 'file', dir: 1 }}).map((r) => r.id);
out.quarantine_detected_asc = sortQuarantine(quarantine, {{ key: 'detected', dir: 1 }}).map((r) => r.id);
out.quarantine_size_desc = sortQuarantine(quarantine, {{ key: 'size', dir: -1 }}).map((r) => r.id);
out.logs_started_asc = sortLogs(logs, {{ key: 'started', dir: 1 }}).map((r) => r.trigger);
out.logs_started_desc = sortLogs(logs, {{ key: 'started', dir: -1 }}).map((r) => r.trigger);
out.logs_threats_desc = sortLogs(logs, {{ key: 'threats', dir: -1 }}).map((r) => r.threats);
out.logs_duration_asc = sortLogs(logs, {{ key: 'duration', dir: 1 }}).map((r) => r.duration_s);
out.schedules_target_asc = sortSchedules(schedules, {{ key: 'target', dir: 1 }}).map((r) => r.id);
out.schedules_status_asc = sortSchedules(schedules, {{ key: 'status', dir: 1 }}).map((r) => r.id);
out.schedules_next_asc = sortSchedules(schedules, {{ key: 'next', dir: 1 }}).map((r) => r.id);
out.input_untouched = quarantine.map((r) => r.id).join(',');
console.log(JSON.stringify(out));
"""
        result = subprocess.run(
            [node, "--input-type=module", "-e", script],
            capture_output=True, text=True, timeout=60,
        )
        cls.tmpdir.cleanup()
        if result.returncode != 0:
            raise AssertionError(f"node hook failed: {result.stderr}")
        cls.out = json.loads(result.stdout.strip().splitlines()[-1])

    def test_threats_comparators(self):
        self.assertEqual(self.out["threats_file_asc"], ["/home/alpha.txt", "/home/zebra.txt"])
        self.assertEqual(self.out["threats_file_desc"], ["/home/zebra.txt", "/home/alpha.txt"])
        # 'Trojan.Z' < 'Virus.A' alphabetically ascending.
        self.assertEqual(self.out["threats_signature_asc"], ["Trojan.Z", "Virus.A"])

    def test_quarantine_comparators(self):
        self.assertEqual(self.out["quarantine_file_asc"], ["q2", "q3", "q1"])
        # Detected ascending: Dec 1 (q3), Dec 2 (q1), Dec 3 (q2).
        self.assertEqual(self.out["quarantine_detected_asc"], ["q3", "q1", "q2"])
        # Size descending: 300 (q1), 200 (q3), 100 (q2).
        self.assertEqual(self.out["quarantine_size_desc"], ["q1", "q3", "q2"])

    def test_logs_comparators(self):
        # Started ascending: Dec 1 (schedule) first; descending keeps newest first.
        self.assertEqual(self.out["logs_started_asc"], ["schedule", "manual"])
        self.assertEqual(self.out["logs_started_desc"], ["manual", "schedule"])
        self.assertEqual(self.out["logs_threats_desc"], [3, 0])
        self.assertEqual(self.out["logs_duration_asc"], [12, 90])

    def test_schedules_comparators(self):
        # '/home/zed' < '/mnt/ana' alphabetically ascending.
        self.assertEqual(self.out["schedules_target_asc"], ["s1", "s2"])
        # Enabled schedules sort first ascending.
        self.assertEqual(self.out["schedules_status_asc"], ["s1", "s2"])
        # Disabled schedule (no next run) sorts last ascending.
        self.assertEqual(self.out["schedules_next_asc"], ["s1", "s2"])

    def test_comparators_do_not_mutate_input(self):
        self.assertEqual(self.out["input_untouched"], "q1,q2,q3")


if __name__ == "__main__":
    unittest.main()