#!/usr/bin/env python3
"""Regression guard for ethos-packages#205 (table sorting standard, #193 F-3).

The duplicates and tags tables had no user-facing sorting. The fix adds
sortable headers (``.vl-sort``, copied from the ethos-cleaner ``.dc-sort``
reference) with ``aria-sort`` on the ``<th>`` and client-side comparators
over the loaded rows; the library grid keeps its server-side ``velvet-sort``
control because it is paginated. The folders table stays unsorted on purpose
(escape hatch: fixed small list — documented in ``settingsHtml``).

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS);
  • a behavioural unit check of the toggle: the module is imported in Node
    from a temp copy with an appended export hook (production source is not
    modified), then ``sortDupItems`` / ``sortTagRows`` are driven through
    ``state.dupsSort`` / ``state.tagsSort`` exactly like the ``table-sort``
    click handler mutates them.

    python3 -m unittest ethos-velvet.tests.test_sort_toggle -v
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


class TestVelvetSortStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_duplicate_table_has_sortable_headers(self):
        self.assertIn('data-testid="velvet-dup-table"', self.source)
        # Keys are passed to sortTh() as literals: sortTh('dup', '<key>', …).
        for key in ("name", "res_label", "duration", "size", "mtime"):
            self.assertIn(f"sortTh('dup', '{key}',", self.source, key)
        # testids are interpolated by sortTh(): velvet-<table>-sort-<key>
        self.assertIn('data-testid="velvet-${table}-sort-${key}"', self.source)

    def test_tags_table_has_sortable_headers(self):
        self.assertIn('data-testid="velvet-tags-table"', self.source)
        self.assertIn("sortTh('tag', 'tag',", self.source)
        self.assertIn("sortTh('tag', 'count',", self.source)

    def test_headers_carry_aria_sort(self):
        self.assertIn('aria-sort="${aria}"', self.source)
        self.assertIn("'ascending'", self.source)
        self.assertIn("'descending'", self.source)

    def test_toggle_handler_wired(self):
        self.assertIn("case 'table-sort':", self.source)
        self.assertIn(TOGGLE_SNIPPET, self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # package-ui standard: copy the ethos-cleaner .dc-sort CSS, do not
        # invent a second style — border:0, font/letter-spacing inherit and a
        # typed :focus-visible ring on the package accent token.
        self.assertIn(".vl-sort {", self.source)
        self.assertRegex(
            self.source,
            r"\.vl-sort:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--pkg-accent\)",
        )

    def test_folders_table_documents_escape_hatch(self):
        # The settings folders list is a fixed small list — the standard's
        # documented escape hatch; the reason must stay in the source.
        self.assertIn("escape hatch", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class TestVelvetSortBehaviour(unittest.TestCase):
    """Drive the real comparators through the sort state via a Node hook."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = source + (
            "\nexport const __testHooks = { state, sortDupItems, sortTagRows };\n"
        )
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ state, sortDupItems, sortTagRows }} = (await import({json.dumps(str(path))})).__testHooks;
const items = [
    {{ name: 'beta.mkv', size: 100, duration: 50, mtime: 3, res_label: '720p' }},
    {{ name: 'alpha.mkv', size: 300, duration: 90, mtime: 1, res_label: '1080p' }},
    {{ name: 'gamma.mkv', size: 200, duration: 10, mtime: 2, res_label: '480p' }},
];
const out = {{}};
state.dupsSort = {{ key: 'size', dir: -1 }};
out.size_desc = sortDupItems(items).map((i) => i.name);
state.dupsSort = {{ key: 'size', dir: 1 }};          // toggle: same key flips dir
out.size_asc = sortDupItems(items).map((i) => i.name);
state.dupsSort = {{ key: 'name', dir: 1 }};
out.name_asc = sortDupItems(items).map((i) => i.name);
state.dupsSort = {{ key: 'mtime', dir: -1 }};
out.mtime_desc = sortDupItems(items).map((i) => i.name);
state.tags = [{{ tag: 'scene', count: 9 }}, {{ tag: 'actor', count: 2 }}];
state.tagsSort = {{ key: 'tag', dir: 1 }};
out.tag_asc = sortTagRows().map((t) => t.tag);
state.tagsSort = {{ key: 'count', dir: -1 }};        // toggle to another key
out.count_desc = sortTagRows().map((t) => t.tag);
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

    def test_size_sorts_desc_then_toggles_asc(self):
        self.assertEqual(self.out["size_desc"], ["alpha.mkv", "gamma.mkv", "beta.mkv"])
        self.assertEqual(self.out["size_asc"], ["beta.mkv", "gamma.mkv", "alpha.mkv"])

    def test_name_and_mtime_comparators(self):
        self.assertEqual(self.out["name_asc"], ["alpha.mkv", "beta.mkv", "gamma.mkv"])
        self.assertEqual(self.out["mtime_desc"], ["beta.mkv", "gamma.mkv", "alpha.mkv"])

    def test_tags_sort_toggles_between_columns(self):
        # Distinct orders prove the column key actually switches:
        # alphabetical asc vs. count desc must not coincide.
        self.assertEqual(self.out["tag_asc"], ["actor", "scene"])
        self.assertEqual(self.out["count_desc"], ["scene", "actor"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
