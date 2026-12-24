#!/usr/bin/env python3
"""Regression guard for ethos-packages#202 (table sorting standard, #193 F-3).

The peers table had no user-facing sorting. The fix adds sortable headers
(``.vp-sort``, copied from the ethos-cleaner ``.dc-sort`` reference) with
``aria-sort`` on the ``<th>`` and a client-side comparator over the loaded
rows — same pattern as mail-server #203, task-scheduler #204 and
ethos-velvet #205. The peers table is user-generated data, so it is never an
escape hatch; the Actions column stays unsorted (no comparable value).

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS,
    toggle handler, default sort state);
  • a behavioural unit check of the comparator: the module is imported in
    Node from a temp copy with an appended export hook (production source is
    not modified), then ``sortPeers`` is driven through the sort-state object
    exactly like the ``table-sort`` click handler mutates it.

    python3 -m unittest discover -s ethos-vpn/tests -v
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
TOGGLE_SNIPPET = "if (state.peersSort.key === key) state.peersSort.dir *= -1;"


class TestVpnSortStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_peers_table_has_sortable_headers(self):
        self.assertIn('data-testid="vp-peers-table"', self.source)
        for key in ("name", "address", "mode", "state", "transfer"):
            self.assertIn(f'data-sort="{key}"', self.source, key)
            self.assertIn(f'data-testid="vp-peers-sort-{key}"', self.source, key)

    def test_headers_carry_aria_sort(self):
        self.assertIn('aria-sort="ascending"', self.source)
        self.assertIn("'ascending'", self.source)
        self.assertIn("'descending'", self.source)
        # renderPeers() keeps aria-sort in sync with the sort state.
        self.assertIn("th.setAttribute('aria-sort',", self.source)

    def test_toggle_handler_wired(self):
        self.assertIn("case 'table-sort':", self.source)
        self.assertIn(TOGGLE_SNIPPET, self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # package-ui standard: copy the ethos-cleaner .dc-sort CSS, do not
        # invent a second style — border:0, font/letter-spacing inherit and a
        # typed :focus-visible ring on the package accent token.
        self.assertIn(".vp-table th .vp-sort {", self.source)
        self.assertRegex(
            self.source,
            r"\.vp-table th \.vp-sort:focus-visible \{[^}]*outline:\s*2px solid var\(--pkg-accent\)",
        )

    def test_default_sort_state(self):
        # The peers table opens sorted by name ascending.
        self.assertIn("peersSort: { key: 'name', dir: 1 }", self.source)

    def test_render_uses_comparator(self):
        self.assertIn("sortPeers(peers(), state.peersSort)", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class TestVpnSortBehaviour(unittest.TestCase):
    """Drive the real comparator through the sort state via a Node hook."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = source + "\nexport const __testHooks = { sortPeers, peerStateRank, peerTransferBytes };\n"
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortPeers }} = (await import({json.dumps(str(path))})).__testHooks;
const peers = [
    {{ id: 'z', name: 'zebra', address: '10.13.13.3', mode: 'full', live: {{ online: true, rx: 2048, tx: 1024 }} }},
    {{ id: 'a', name: 'ala', address: '10.13.13.2', mode: 'split', live: {{ last_handshake: 100 }} }},
    {{ id: 'e', name: 'eve', address: '10.13.13.1', mode: 'full', live: {{}} }},
];
const out = {{}};
out.name_asc = sortPeers(peers, {{ key: 'name', dir: 1 }}).map((p) => p.name);
out.name_desc = sortPeers(peers, {{ key: 'name', dir: -1 }}).map((p) => p.name);
out.address_asc = sortPeers(peers, {{ key: 'address', dir: 1 }}).map((p) => p.address);
out.mode_asc = sortPeers(peers, {{ key: 'mode', dir: 1 }}).map((p) => p.mode);
// state rank: online (0) < recent handshake (1) < never (2).
out.state_asc = sortPeers(peers, {{ key: 'state', dir: 1 }}).map((p) => p.id);
out.transfer_desc = sortPeers(peers, {{ key: 'transfer', dir: -1 }}).map((p) => p.id);
// Input list must not be mutated.
out.input_untouched = peers.map((p) => p.id).join('');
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

    def test_address_comparator(self):
        self.assertEqual(
            self.out["address_asc"], ["10.13.13.1", "10.13.13.2", "10.13.13.3"]
        )

    def test_mode_comparator(self):
        # full < split ascending; the two 'full' peers keep stable relative order.
        self.assertEqual(self.out["mode_asc"], ["full", "full", "split"])

    def test_state_rank_orders_online_first(self):
        # z (online) → a (recent handshake) → e (never).
        self.assertEqual(self.out["state_asc"], ["z", "a", "e"])

    def test_transfer_comparator(self):
        # Only z has traffic (3072 B total); it sorts first descending.
        self.assertEqual(self.out["transfer_desc"][0], "z")

    def test_sort_does_not_mutate_input(self):
        self.assertEqual(self.out["input_untouched"], "zae")


if __name__ == "__main__":
    unittest.main(verbosity=2)
