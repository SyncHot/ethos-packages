#!/usr/bin/env python3
"""Regression guard for ethos-packages#199 (table sorting standard, #193 F-3).

The Containers / Stopped projects / Images / Volumes tables had no
user-facing sorting. The fix adds sortable headers (``.dk-sort``, copied from
the ethos-cleaner ``.dc-sort`` reference) with ``aria-sort`` on the ``<th>``
and client-side comparators over the cached tab payload — same pattern as
ethos-shares #200, ethos-vpn #202, mail-server #203 and task-scheduler #204.
All four tables are user-generated data, so none is an escape hatch; the
Ports and Actions columns stay unsorted (no comparable value). The containers
table keeps its System/user sections and compose grouping — sorting orders
the rows inside each group; group order stays alphabetical by project name.

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS,
    toggle handler, default sort states, cache-based re-render);
  • behavioural checks that drive the real comparators (``sortContainers``,
    ``sortStoppedProjects``, ``sortImages``, ``sortVolumes``) through Node
    from a temp copy with an appended export hook (production source is not
    modified), then assert ascending/descending order, status ranks and
    same-key direction toggling.

    python3 -m unittest discover -s ethos-docker/tests -v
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
TOGGLE_SNIPPET = "if (st.key === sortKey) st.dir *= -1;"


class TestDockerSortStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_sort_button_class_and_aria(self):
        self.assertIn('class="dk-sort"', self.source)
        self.assertIn('aria-sort="${aria}"', self.source)
        # Both directions render their indicator via CSS attribute selectors.
        self.assertIn('.dk-table th[aria-sort="ascending"] .dk-sort::after', self.source)
        self.assertIn('.dk-table th[aria-sort="descending"] .dk-sort::after', self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # package-ui standard: copy the ethos-cleaner .dc-sort CSS, do not
        # invent a second style — border:0, font/letter-spacing inherit and a
        # typed :focus-visible ring on the package accent token.
        self.assertIn(".dk-table th .dk-sort {", self.source)
        self.assertRegex(
            self.source,
            r"\.dk-table th \.dk-sort:focus-visible \{[^}]*outline:\s*2px solid var\(--dk-accent\)",
        )

    def test_sort_testids_are_interpolated(self):
        self.assertIn('data-testid="dk-${table}-sort-${key}"', self.source)

    def test_containers_table_has_sortable_headers(self):
        for key in ("status", "name", "image"):
            self.assertIn(f"_dkSortTh('containers', '{key}',", self.source, key)

    def test_stopped_table_has_sortable_headers(self):
        for key in ("name", "location"):
            self.assertIn(f"_dkSortTh('stopped', '{key}',", self.source, key)

    def test_images_table_has_sortable_headers(self):
        for key in ("repository", "size", "created", "status"):
            self.assertIn(f"_dkSortTh('images', '{key}',", self.source, key)

    def test_volumes_table_has_sortable_headers(self):
        for key in ("name", "size", "status"):
            self.assertIn(f"_dkSortTh('volumes', '{key}',", self.source, key)

    def test_rows_render_through_comparators(self):
        self.assertIn("sortContainers(members, _sortState.containers)", self.source)
        self.assertIn("sortContainers(standalone, _sortState.containers)", self.source)
        self.assertIn("sortStoppedProjects(stoppedSystem, _sortState.stopped)", self.source)
        self.assertIn("sortStoppedProjects(stoppedUser, _sortState.stopped)", self.source)
        self.assertIn("sortImages(imgs, _sortState.images)", self.source)
        self.assertIn("sortVolumes(vols, _sortState.volumes)", self.source)

    def test_toggle_handler_wired(self):
        # Delegated click handler: same key toggles direction, new key ascends.
        self.assertIn("case 'table-sort':", self.source)
        self.assertIn(TOGGLE_SNIPPET, self.source)
        self.assertIn("st.key = sortKey; st.dir = 1;", self.source)

    def test_sort_renders_from_cache_without_refetch(self):
        # The standard forbids a server round-trip for sorting: the loaders
        # cache their payload and the handler re-renders from it.
        self.assertIn("_containersCache = {", self.source)
        self.assertIn("_imagesCache = { imgs, totalSize: d.total_size_bytes };", self.source)
        self.assertIn("_volumesCache = { vols, orphanedCount: d.orphaned_count };", self.source)
        self.assertIn("_rerenderSortedTable(actionElement.dataset.table);", self.source)

    def test_default_sort_states(self):
        self.assertIn("containers: { key: 'name', dir: 1 }", self.source)
        self.assertIn("stopped: { key: 'name', dir: 1 }", self.source)
        self.assertIn("images: { key: 'repository', dir: 1 }", self.source)
        self.assertIn("volumes: { key: 'name', dir: 1 }", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class TestDockerSortBehaviour(unittest.TestCase):
    """Drive the real comparators through a Node hook (temp copy + export)."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = (
            source
            + "\nexport const __testHooks = "
            "{ sortContainers, sortStoppedProjects, sortImages, sortVolumes };\n"
        )
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortContainers, sortStoppedProjects, sortImages, sortVolumes }} =
    (await import({json.dumps(str(path))})).__testHooks;
const containers = [
    {{ name: 'zebra', image: 'z:1', status: 'running' }},
    {{ name: 'ala', image: 'a:1', status: 'exited', restart_policy: 'no' }},
    {{ name: 'mid', image: 'm:1', status: 'paused' }},
];
const stopped = [
    {{ name: 'zeta', working_dir: '/mnt/z', managed: false }},
    {{ name: 'alpha', working_dir: '/mnt/a', managed: true }},
];
const images = [
    {{ id: 'z', repository: 'zebra', size: {{ raw: 300 }}, created_at: '2026-01-03T00:00:00Z', in_use: false, is_dangling: false }},
    {{ id: 'a', repository: 'ala', size: {{ raw: 100 }}, created_at: '2026-01-01T00:00:00Z', in_use: true, is_dangling: false }},
    {{ id: 'd', repository: '', size: {{ raw: 200 }}, created_at: '2026-01-02T00:00:00Z', in_use: false, is_dangling: true }},
];
const volumes = [
    {{ name: 'zeta', size: 30, is_orphaned: false, held_by_exited: [] }},
    {{ name: 'alpha', size: 10, is_orphaned: true, held_by_exited: [] }},
    {{ name: 'mid', size: 20, is_orphaned: false, held_by_exited: ['x'] }},
];
const out = {{}};
out.containers_name_asc = sortContainers(containers, {{ key: 'name', dir: 1 }}).map((c) => c.name);
out.containers_name_desc = sortContainers(containers, {{ key: 'name', dir: -1 }}).map((c) => c.name);
out.containers_image_asc = sortContainers(containers, {{ key: 'image', dir: 1 }}).map((c) => c.image);
// status rank: running (0) < paused/restarting/created (1) < exited/unknown (2).
out.containers_status_asc = sortContainers(containers, {{ key: 'status', dir: 1 }}).map((c) => c.name);
// Toggle contract: second click on the same key flips direction.
const st = {{ key: 'name', dir: 1 }};
if (st.key === 'name') st.dir *= -1; else {{ st.key = 'name'; st.dir = 1; }}
out.containers_name_toggled = sortContainers(containers, st).map((c) => c.name);
// Stopped projects: managed 'alpha' renders as 'ethos-alpha' via _projectLabel.
out.stopped_name_asc = sortStoppedProjects(stopped, {{ key: 'name', dir: 1 }}).map((p) => p.name);
out.stopped_location_desc = sortStoppedProjects(stopped, {{ key: 'location', dir: -1 }}).map((p) => p.working_dir);
out.images_repository_asc = sortImages(images, {{ key: 'repository', dir: 1 }}).map((i) => i.id);
out.images_size_asc = sortImages(images, {{ key: 'size', dir: 1 }}).map((i) => i.id);
out.images_created_asc = sortImages(images, {{ key: 'created', dir: 1 }}).map((i) => i.id);
// status rank: in use (0) < unused (1) < dangling (2).
out.images_status_asc = sortImages(images, {{ key: 'status', dir: 1 }}).map((i) => i.id);
out.volumes_name_asc = sortVolumes(volumes, {{ key: 'name', dir: 1 }}).map((v) => v.name);
out.volumes_size_asc = sortVolumes(volumes, {{ key: 'size', dir: 1 }}).map((v) => v.name);
// status rank: in use (0) < held-by-exited (1) < orphaned (2).
out.volumes_status_asc = sortVolumes(volumes, {{ key: 'status', dir: 1 }}).map((v) => v.name);
// Input lists must not be mutated.
out.input_untouched = containers.map((c) => c.name).join(',');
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

    @classmethod
    def tearDownClass(cls) -> None:
        pass

    def test_containers_name_sorts_and_toggles(self):
        self.assertEqual(self.out["containers_name_asc"], ["ala", "mid", "zebra"])
        self.assertEqual(self.out["containers_name_desc"], ["zebra", "mid", "ala"])
        # Same-key second click flips to descending.
        self.assertEqual(self.out["containers_name_toggled"], ["zebra", "mid", "ala"])

    def test_containers_image_and_status(self):
        self.assertEqual(self.out["containers_image_asc"], ["a:1", "m:1", "z:1"])
        # running → paused/exited with restart_policy no (needs attention) → exited.
        self.assertEqual(self.out["containers_status_asc"], ["zebra", "ala", "mid"])

    def test_stopped_comparators(self):
        # 'ethos-alpha' (managed label) sorts before 'zeta'.
        self.assertEqual(self.out["stopped_name_asc"], ["alpha", "zeta"])
        self.assertEqual(
            self.out["stopped_location_desc"], ["/mnt/z", "/mnt/a"]
        )

    def test_images_comparators(self):
        # Dangling image has an empty repository and sorts first ascending.
        self.assertEqual(self.out["images_repository_asc"], ["d", "a", "z"])
        self.assertEqual(self.out["images_size_asc"], ["a", "d", "z"])
        self.assertEqual(self.out["images_created_asc"], ["a", "d", "z"])
        # in use → unused → dangling.
        self.assertEqual(self.out["images_status_asc"], ["a", "z", "d"])

    def test_volumes_comparators(self):
        self.assertEqual(self.out["volumes_name_asc"], ["alpha", "mid", "zeta"])
        self.assertEqual(self.out["volumes_size_asc"], ["alpha", "mid", "zeta"])
        # in use → held (exited) → orphaned.
        self.assertEqual(self.out["volumes_status_asc"], ["zeta", "mid", "alpha"])

    def test_comparators_do_not_mutate_input(self):
        self.assertEqual(self.out["input_untouched"], "zebra,ala,mid")


if __name__ == "__main__":
    unittest.main(verbosity=2)