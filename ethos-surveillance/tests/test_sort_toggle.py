#!/usr/bin/env python3
"""Regression guard for ethos-packages#201 (table sorting standard, #193 F-3).

The cameras and per-camera storage tables had no user-facing sorting. The fix
adds sortable headers (``.sv-sort``, copied from the ethos-cleaner ``.dc-sort``
reference) with ``aria-sort`` on the ``<th>`` and client-side comparators over
the loaded rows — same pattern as ethos-vpn #202, mail-server #203 and
task-scheduler #204. Both tables are user-generated data, so they never take
the escape hatch; the discovery results table is transient scan output replaced
on every run and stays unsorted (documented escape hatch in app.js). The
Actions column stays unsorted (no comparable value).

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS,
    toggle handler, default sort state, discovery escape-hatch comment);
  • a behavioural unit check of the comparators: the module is imported in
    Node from a temp copy with an appended export hook (production source is
    not modified), then ``sortCameras`` / ``sortStorageRows`` are driven
    through the sort-state objects exactly like the click handler mutates them.

    python3 -m unittest discover -s ethos-surveillance/tests -v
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

# The click handler's toggle contract (wireSortButtons in app.js).
TOGGLE_SNIPPET = "if (sortState.key === key) sortState.dir *= -1;"


class TestSurveillanceSortStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_camera_table_has_sortable_headers(self):
        self.assertIn('data-testid="sv-camera-table"', self.source)
        # Header cells are emitted through the shared sortHeaderHtml helper
        # (template data-sort), with one call per camera column.
        self.assertIn('data-sort="${key}"', self.source)
        for key in ("name", "stream", "record", "motion", "status"):
            self.assertRegex(self.source, rf"sortHeaderHtml\('[^']+', '{key}', _cameraSort, 'sv-camera-'\)", key)

    def test_storage_table_has_sortable_headers(self):
        self.assertIn('data-testid="sv-storage-table"', self.source)
        self.assertIn("sortHeaderHtml('Camera', 'camera', _storageSort, 'sv-storage-')", self.source)
        self.assertIn("sortHeaderHtml('Recorded', 'recorded', _storageSort, 'sv-storage-')", self.source)

    def test_headers_carry_aria_sort(self):
        # sortHeaderHtml mirrors the live sort state into aria-sort so a full
        # re-render keeps the ↑/↓ marker and screen-reader semantics in sync.
        self.assertIn('aria-sort="${aria}"', self.source)
        self.assertIn("'ascending'", self.source)
        self.assertIn("'descending'", self.source)

    def test_toggle_handler_wired(self):
        self.assertIn(TOGGLE_SNIPPET, self.source)
        # Both tables wire the handler and re-render the section.
        self.assertIn("wireSortButtons(view, _cameraSort, renderSection);", self.source)
        self.assertIn("wireSortButtons(view, _storageSort, renderSection);", self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # package-ui standard: copy the ethos-cleaner .dc-sort CSS, do not
        # invent a second style — border:0, font/letter-spacing inherit and a
        # typed :focus-visible ring on the package accent token.
        self.assertIn(".sv-table th .sv-sort {", self.source)
        self.assertRegex(
            self.source,
            r"\.sv-table th \.sv-sort:focus-visible \{[^}]*outline:\s*2px solid var\(--sv-accent\)",
        )

    def test_default_sort_state(self):
        # Cameras open sorted by name ascending; storage by camera name.
        self.assertIn("let _cameraSort = { key: 'name', dir: 1 };", self.source)
        self.assertIn("let _storageSort = { key: 'camera', dir: 1 };", self.source)

    def test_render_uses_comparators(self):
        self.assertIn("sortCameras(_cameras, _cameraSort)", self.source)
        self.assertIn("sortStorageRows(_storage.cameras, _storageSort)", self.source)

    def test_discovery_table_documents_escape_hatch(self):
        # Transient scan output stays unsorted, with the reason documented.
        self.assertIn("Escape hatch (package-ui sorting standard, #193/#201)", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class TestSurveillanceSortBehaviour(unittest.TestCase):
    """Drive the real comparators through the sort state via a Node hook."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = (
            source
            + "\nexport const __testHooks = { sortCameras, sortStorageRows, cameraStatusRank, setCameras: (rows) => { _cameras = rows; } };\n"
        )
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortCameras, sortStorageRows, cameraStatusRank, setCameras }} = (await import({json.dumps(str(path))})).__testHooks;
const cameras = [
    {{ id: 'z', name: 'zebra', streams: {{ main: 'rtsp://z' }}, record: {{ mode: 'continuous' }}, motion: {{ enabled: true }}, status: {{ online: true }} }},
    {{ id: 'a', name: 'ala', streams: {{ main: 'rtsp://a' }}, record: {{ mode: 'off' }}, motion: {{ enabled: false }}, status: {{ online: false, last_error: 'timeout' }} }},
    {{ id: 'e', name: 'eve', streams: {{ main: 'rtsp://e' }}, record: {{}}, motion: {{ enabled: true }}, status: {{}} }},
];
setCameras(cameras);
const out = {{}};
out.name_asc = sortCameras(cameras, {{ key: 'name', dir: 1 }}).map((c) => c.name);
out.name_desc = sortCameras(cameras, {{ key: 'name', dir: -1 }}).map((c) => c.name);
out.stream_asc = sortCameras(cameras, {{ key: 'stream', dir: 1 }}).map((c) => c.id);
out.record_asc = sortCameras(cameras, {{ key: 'record', dir: 1 }}).map((c) => c.id);
// motion: off (0) before on (1) ascending.
out.motion_asc = sortCameras(cameras, {{ key: 'motion', dir: 1 }}).map((c) => c.id);
// status rank: online (0) < offline-no-error warn (1) < offline-with-error bad (2).
out.status_asc = sortCameras(cameras, {{ key: 'status', dir: 1 }}).map((c) => c.id);
out.status_rank_zebra = cameraStatusRank(cameras[0]);
out.status_rank_ala = cameraStatusRank(cameras[1]);
out.status_rank_eve = cameraStatusRank(cameras[2]);
// Storage rows: camera name resolves through camName() (fed by setCameras).
const storage = [
    {{ camera_id: 'z', size_bytes: 2048 }},
    {{ camera_id: 'a', size_bytes: 1048576 }},
    {{ camera_id: 'e', size_bytes: 0 }},
];
out.storage_camera_asc = sortStorageRows(storage, {{ key: 'camera', dir: 1 }}).map((r) => r.camera_id);
out.storage_recorded_desc = sortStorageRows(storage, {{ key: 'recorded', dir: -1 }}).map((r) => r.camera_id);
// Input lists must not be mutated.
out.cameras_untouched = cameras.map((c) => c.id).join('');
out.storage_untouched = storage.map((r) => r.camera_id).join('');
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

    def test_name_sort_and_toggle(self):
        self.assertEqual(self.out["name_asc"], ["ala", "eve", "zebra"])
        self.assertEqual(self.out["name_desc"], ["zebra", "eve", "ala"])

    def test_stream_comparator(self):
        self.assertEqual(self.out["stream_asc"], ["a", "e", "z"])

    def test_record_comparator(self):
        # Alphabetical: continuous < off ascending; the two 'off' rows ('ala'
        # explicit, 'eve' missing mode) keep stable relative order.
        self.assertEqual(self.out["record_asc"], ["z", "a", "e"])

    def test_motion_comparator(self):
        # off (0) before on (1) ascending: ala first, then z/eve stable.
        self.assertEqual(self.out["motion_asc"], ["a", "z", "e"])

    def test_status_rank_orders_online_first(self):
        # z (online) → e (offline, no error) → a (offline with error).
        self.assertEqual(self.out["status_asc"], ["z", "e", "a"])
        self.assertEqual(self.out["status_rank_zebra"], 0)
        self.assertEqual(self.out["status_rank_eve"], 1)
        self.assertEqual(self.out["status_rank_ala"], 2)

    def test_storage_camera_comparator(self):
        # camName() resolves ids through the module's _cameras: ala < eve < zebra.
        self.assertEqual(self.out["storage_camera_asc"], ["a", "e", "z"])

    def test_storage_recorded_comparator(self):
        # a (1 MiB) first descending; e (0 B) last.
        self.assertEqual(self.out["storage_recorded_desc"], ["a", "z", "e"])

    def test_sort_does_not_mutate_input(self):
        self.assertEqual(self.out["cameras_untouched"], "zae")
        self.assertEqual(self.out["storage_untouched"], "zae")


if __name__ == "__main__":
    unittest.main(verbosity=2)