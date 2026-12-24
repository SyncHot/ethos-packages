#!/usr/bin/env python3
"""Regression guard for ethos-packages#197 (table sorting standard, #193 F-3).

The Routes and Certificates tables had no user-facing sorting. The fix adds
sortable headers (``.dm-sort``, copied from the ethos-cleaner ``.dc-sort``
reference) with ``aria-sort`` on the ``<th>`` and a typed focus ring, plus
client-side comparators (``sortRoutes`` / ``sortCerts``) over the loaded rows
— same pattern as ethos-docker #199, ethos-shares #200, ethos-vpn #202. Both
tables are user-generated data, so neither is an escape hatch; Options and
Actions columns stay unsorted (no comparable value).

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS,
    toggle handler, sort state, comparator wiring);
  • behavioural checks that drive the real comparators through Node from a
    temp copy with an appended export hook (production source is not
    modified), then assert ascending/descending order and input immutability.

    python3 -m unittest discover -s domains/tests -v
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


class DomainsSortStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_sort_button_class_and_aria(self):
        # Both tables expose sortable headers with data-action/data-sort and
        # an initial aria-sort on the <th>.
        self.assertIn('data-action="table-sort"', self.source)
        self.assertEqual(self.source.count('class="dm-sort"'), 8)
        self.assertEqual(self.source.count('aria-sort="none"'), 8)

    def test_sort_testids_present(self):
        for testid in (
            "dm-routes-sort-domain", "dm-routes-sort-target",
            "dm-routes-sort-certificate", "dm-routes-sort-enabled",
            "dm-certs-sort-names", "dm-certs-sort-issuer",
            "dm-certs-sort-expires", "dm-certs-sort-status",
        ):
            with self.subTest(testid=testid):
                self.assertIn(f'data-testid="{testid}"', self.source)

    def test_unsorted_columns_have_no_sort_button(self):
        # Options and Actions carry no comparable value — plain <th>.
        self.assertIn("<th>Options</th>", self.source)
        self.assertIn('<th style="text-align:right;">Actions</th>', self.source)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # The .dc-sort reference CSS (ethos-cleaner) copied verbatim, with the
        # dm accent token for the typed focus ring.
        self.assertIn(
            ".dm-sort { border: 0; background: transparent; color: inherit; "
            "font: inherit; letter-spacing: inherit; text-transform: inherit; "
            "cursor: pointer; padding: 0; }",
            self.source,
        )
        self.assertIn(
            ".dm-sort:focus-visible { outline: 2px solid var(--dm-accent); "
            "outline-offset: 2px; }",
            self.source,
        )

    def test_sort_state_defaults(self):
        self.assertIn("routeSort: { key: '', dir: 1 },", self.source)
        self.assertIn("certSort: { key: '', dir: 1 },", self.source)

    def test_render_uses_comparators_over_loaded_rows(self):
        # Sorting is client-side over the cached payload — no API round-trip.
        self.assertIn("sortRoutes(routes(), state.routeSort", self.source)
        self.assertIn("sortCerts(certs(), state.certSort)", self.source)

    def test_toggle_handler_flips_direction_on_same_key(self):
        self.assertIn(
            "if (sortState.key === key) sortState.dir = sortState.dir === 1 ? -1 : 1;",
            self.source,
        )
        self.assertIn("else { sortState.key = key; sortState.dir = 1; }", self.source)

    def test_aria_sort_follows_state(self):
        self.assertIn("'ascending' : 'descending'", self.source)
        self.assertIn("th.setAttribute('aria-sort'", self.source)

    def test_manifest_bumped_with_changelog(self):
        manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
        self.assertNotEqual(manifest["version"], "1.2.4")
        self.assertIn("#197", str(manifest.get("changelog", "")))


@unittest.skipUnless(shutil.which("node"), "node not available")
class DomainsSortBehaviourTests(unittest.TestCase):
    """Drive the real comparators through a Node hook (temp copy + export)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        # Temp copy with an appended export hook — production source untouched.
        target = Path(cls.tmp.name) / "app.mjs"
        target.write_text(
            APP_JS.read_text(encoding="utf-8")
            + "\nexport const __testHooks = { sortRoutes, sortCerts };\n",
            encoding="utf-8",
        )
        script = Path(cls.tmp.name) / "drive.mjs"
        script.write_text(
            f"""
import {{ __testHooks }} from {json.dumps(str(target))};
const {{ sortRoutes, sortCerts }} = __testHooks;

const routes = [
    {{ id: 'a', domains: ['zeta.example.com'], upstream: 'zebra:8080', enabled: true }},
    {{ id: 'b', domains: ['alpha.example.com'], redirect_to: 'host.docker.internal:9000', enabled: false }},
    {{ id: 'c', domains: 'mid.example.com, alt.example.com', upstream: 'aaa:3000', enabled: true }},
];
const certDays = {{ 'alpha.example.com': 5, 'mid.example.com': 200 }};
const certDaysFor = (names) => names.map((n) => certDays[n]).find((v) => v !== undefined) ?? null;

const out = {{}};
out.routes_domain_asc = sortRoutes(routes, {{ key: 'domain', dir: 1 }}, certDaysFor).map((r) => r.id);
out.routes_domain_desc = sortRoutes(routes, {{ key: 'domain', dir: -1 }}, certDaysFor).map((r) => r.id);
out.routes_target_asc = sortRoutes(routes, {{ key: 'target', dir: 1 }}, certDaysFor).map((r) => r.id);
out.routes_cert_asc = sortRoutes(routes, {{ key: 'certificate', dir: 1 }}, certDaysFor).map((r) => r.id);
out.routes_enabled_asc = sortRoutes(routes, {{ key: 'enabled', dir: 1 }}, certDaysFor).map((r) => r.id);
out.routes_unsorted = sortRoutes(routes, {{ key: '', dir: 1 }}, certDaysFor).map((r) => r.id);
out.routes_input_untouched = routes.map((r) => r.id);

const certs = [
    {{ names: ['z.example.com'], issuer: "Let's Encrypt", not_after: '2026-03-01T00:00:00Z', days_left: 60 }},
    {{ names: ['a.example.com'], issuer: 'ZeroSSL', not_after: '2026-02-01T00:00:00Z', days_left: 30 }},
    {{ names: ['m.example.com'], issuer: "Let's Encrypt", days_left: null }},
];
out.certs_names_asc = sortCerts(certs, {{ key: 'names', dir: 1 }}).map((c) => c.names[0]);
out.certs_issuer_asc = sortCerts(certs, {{ key: 'issuer', dir: 1 }}).map((c) => c.names[0]);
out.certs_expires_asc = sortCerts(certs, {{ key: 'expires', dir: 1 }}).map((c) => c.names[0]);
out.certs_status_asc = sortCerts(certs, {{ key: 'status', dir: 1 }}).map((c) => c.names[0]);
out.certs_unsorted = sortCerts(certs, null).map((c) => c.names[0]);
out.certs_input_untouched = certs.map((c) => c.names[0]);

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

    def test_routes_domain_sort(self):
        self.assertEqual(self.out["routes_domain_asc"], ["b", "c", "a"])
        self.assertEqual(self.out["routes_domain_desc"], ["a", "c", "b"])

    def test_routes_target_sort(self):
        # redirect_to wins over upstream for the Target column.
        self.assertEqual(self.out["routes_target_asc"], ["c", "b", "a"])

    def test_routes_certificate_sort_pending_last(self):
        # alpha (5d) < mid (200d) < zeta (pending → Infinity).
        self.assertEqual(self.out["routes_cert_asc"], ["b", "c", "a"])

    def test_routes_enabled_sort_disabled_first(self):
        self.assertEqual(self.out["routes_enabled_asc"], ["b", "a", "c"])

    def test_routes_no_sort_key_keeps_order(self):
        self.assertEqual(self.out["routes_unsorted"], ["a", "b", "c"])

    def test_routes_input_not_mutated(self):
        self.assertEqual(self.out["routes_input_untouched"], ["a", "b", "c"])

    def test_certs_names_sort(self):
        self.assertEqual(self.out["certs_names_asc"], ["a.example.com", "m.example.com", "z.example.com"])

    def test_certs_issuer_sort(self):
        # "lets encrypt" < "zerossl" (case-insensitive); stable within ties.
        self.assertEqual(self.out["certs_issuer_asc"], ["z.example.com", "m.example.com", "a.example.com"])

    def test_certs_expires_sort_chronological(self):
        # Missing not_after sorts first ascending; then by ISO date.
        self.assertEqual(self.out["certs_expires_asc"], ["m.example.com", "a.example.com", "z.example.com"])

    def test_certs_status_sort_unknown_last(self):
        self.assertEqual(self.out["certs_status_asc"], ["a.example.com", "z.example.com", "m.example.com"])

    def test_certs_no_sort_keeps_order(self):
        self.assertEqual(self.out["certs_unsorted"], ["z.example.com", "a.example.com", "m.example.com"])

    def test_certs_input_not_mutated(self):
        self.assertEqual(
            self.out["certs_input_untouched"],
            ["z.example.com", "a.example.com", "m.example.com"],
        )


if __name__ == "__main__":
    unittest.main()
