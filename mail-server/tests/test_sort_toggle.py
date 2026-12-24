#!/usr/bin/env python3
"""Regression guard for ethos-packages#203 (table sorting standard, #193 F-3).

The mailboxes/accounts/aliases/catch-all tables had no user-facing sorting.
The fix adds sortable headers (``.ms-sort``, copied from the ethos-cleaner
``.dc-sort`` reference) with ``aria-sort`` on the ``<th>`` and client-side
comparators over the loaded rows — same pattern as task-scheduler #204 and
ethos-velvet #205. The Ports table (fixed 5-row ``PORTS`` constant) and the
wizard DNS checklist (system-generated template) are documented escape hatches.

Two layers, matching the repo's package-guard pattern:

  • static pins on ``frontend/app.js`` (headers, testids, aria-sort, CSS,
    escape-hatch comments);
  • a behavioural unit check of the comparators: the module is imported in
    Node from a temp copy with an appended export hook (production source is
    not modified), then ``sortMailboxes`` / ``sortAccounts`` / ``sortAliases``
    / ``sortCatchallRows`` are driven through the sort-state objects exactly
    like the ``table-sort`` click handler mutates them.

    python3 -m unittest mail-server.tests.test_sort_toggle -v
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

# The click handler's toggle contract (wireTableSort in app.js).
TOGGLE_SNIPPET = "if (sortState.key === key) sortState.dir *= -1;"


class TestMailServerSortStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_mailboxes_table_has_sortable_headers(self):
        self.assertIn('data-testid="ms-mailboxes-table"', self.source)
        # Keys are passed to sortTh() as literals: sortTh('<table>', '<key>', …).
        for key in ("address", "domain"):
            self.assertIn(f"sortTh('mailboxes', '{key}',", self.source, key)

    def test_accounts_table_has_sortable_headers(self):
        self.assertIn('data-testid="ms-accounts-table"', self.source)
        for key in ("address", "kind", "nas_user"):
            self.assertIn(f"sortTh('accounts', '{key}',", self.source, key)

    def test_aliases_and_catchall_tables_have_sortable_headers(self):
        self.assertIn('data-testid="ms-aliases-table"', self.source)
        for key in ("source", "destinations"):
            self.assertIn(f"sortTh('aliases', '{key}',", self.source, key)
        self.assertIn('data-testid="ms-catchall-table"', self.source)
        for key in ("domain", "destination"):
            self.assertIn(f"sortTh('catchall', '{key}',", self.source, key)

    def test_sort_testids_are_interpolated(self):
        # Every sort control gets a data-testid (package-ui standard):
        # ms-<table>-sort-<key>, built by sortTh().
        self.assertIn('data-testid="ms-${table}-sort-${key}"', self.source)

    def test_headers_carry_aria_sort(self):
        self.assertIn('aria-sort="${aria}"', self.source)
        self.assertIn("'ascending'", self.source)
        self.assertIn("'descending'", self.source)

    def test_toggle_handler_wired(self):
        self.assertIn("function wireTableSort()", self.source)
        self.assertIn(TOGGLE_SNIPPET, self.source)
        # Both table-bearing views re-wire after every render.
        self.assertGreaterEqual(self.source.count("wireTableSort();"), 2)

    def test_sort_button_style_copies_dc_sort_reference(self):
        # package-ui standard: copy the ethos-cleaner .dc-sort CSS, do not
        # invent a second style — border:0, font/letter-spacing inherit and a
        # typed :focus-visible ring on the package accent token.
        self.assertIn(".ms-table th .ms-sort {", self.source)
        self.assertRegex(
            self.source,
            r"\.ms-table th \.ms-sort:focus-visible \{[^}]*outline:\s*2px solid var\(--ms-accent\)",
        )

    def test_default_sort_states(self):
        # Every data table opens sorted by its first column ascending.
        self.assertIn("mailboxesSort: { key: 'address', dir: 1 }", self.source)
        self.assertIn("accountsSort: { key: 'address', dir: 1 }", self.source)
        self.assertIn("aliasesSort: { key: 'source', dir: 1 }", self.source)
        self.assertIn("catchallSort: { key: 'domain', dir: 1 }", self.source)

    def test_escape_hatches_documented(self):
        # Fixed small system lists stay unsorted per the SKILL escape hatch —
        # the reason must be documented in the package (AC #1 of #203).
        self.assertIn("sorting escape hatch (#203)", self.source)
        self.assertGreaterEqual(self.source.count("sorting escape hatch (#203)"), 2)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class TestMailServerSortBehaviour(unittest.TestCase):
    """Drive the real comparators through the sort state via a Node hook."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = source + "\nexport const __testHooks = { sortMailboxes, sortAccounts, sortAliases, sortCatchallRows };\n"
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortMailboxes, sortAccounts, sortAliases, sortCatchallRows }} =
    (await import({json.dumps(str(path))})).__testHooks;
const mailboxes = [
    {{ address: 'zebra@domena.pl', domain: 'domena.pl' }},
    {{ address: 'ala@innadomena.pl', domain: 'innadomena.pl' }},
    {{ address: 'marcin@domena.pl', domain: 'domena.pl' }},
];
const accounts = [
    {{ address: 'zebra@domena.pl', kind: 'mail', nas_user: '' }},
    {{ address: 'ala@domena.pl', kind: 'nas', nas_user: 'ala' }},
    {{ address: 'eve@domena.pl', kind: 'external', nas_user: '' }},
];
const aliases = [
    {{ source: 'biuro@domena.pl', destinations: ['eve@domena.pl'] }},
    {{ source: 'ala@domena.pl', destinations: ['ala@innadomena.pl', 'ala@domena.pl'] }},
    {{ source: 'info@domena.pl', destinations: [] }},
];
const domains = ['b.pl', 'a.pl', 'c.pl'];
const catchall = {{ 'a.pl': 'zz@a.pl', 'b.pl': '', 'c.pl': 'aa@c.pl' }};
const out = {{}};
out.mailboxes_address_asc = sortMailboxes(mailboxes, {{ key: 'address', dir: 1 }}).map((m) => m.address);
out.mailboxes_address_desc = sortMailboxes(mailboxes, {{ key: 'address', dir: -1 }}).map((m) => m.address);
out.mailboxes_domain_asc = sortMailboxes(mailboxes, {{ key: 'domain', dir: 1 }}).map((m) => m.domain);
out.accounts_kind_asc = sortAccounts(accounts, {{ key: 'kind', dir: 1 }}).map((a) => a.kind);
out.accounts_nas_user_desc = sortAccounts(accounts, {{ key: 'nas_user', dir: -1 }}).map((a) => a.nas_user || '(none)');
out.aliases_source_asc = sortAliases(aliases, {{ key: 'source', dir: 1 }}).map((a) => a.source);
out.aliases_destinations_desc = sortAliases(aliases, {{ key: 'destinations', dir: -1 }}).map((a) => (a.destinations || []).join(', ') || '(none)');
out.catchall_domain_asc = sortCatchallRows(domains, catchall, {{ key: 'domain', dir: 1 }});
out.catchall_destination_asc = sortCatchallRows(domains, catchall, {{ key: 'destination', dir: 1 }}).map((d) => catchall[d] || '(none)');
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

    def test_mailboxes_sort_and_toggle(self):
        self.assertEqual(
            self.out["mailboxes_address_asc"],
            ["ala@innadomena.pl", "marcin@domena.pl", "zebra@domena.pl"],
        )
        self.assertEqual(
            self.out["mailboxes_address_desc"],
            ["zebra@domena.pl", "marcin@domena.pl", "ala@innadomena.pl"],
        )

    def test_mailboxes_domain_comparator(self):
        # Domain key actually switches the order (two domena.pl, one innadomena.pl).
        self.assertEqual(self.out["mailboxes_domain_asc"], ["domena.pl", "domena.pl", "innadomena.pl"])

    def test_accounts_comparators(self):
        # external < mail < nas with dir=1; the only nas_user sorts last desc.
        self.assertEqual(self.out["accounts_kind_asc"], ["external", "mail", "nas"])
        self.assertEqual(self.out["accounts_nas_user_desc"][0], "ala")

    def test_aliases_sort_toggles_direction(self):
        self.assertEqual(
            self.out["aliases_source_asc"],
            ["ala@domena.pl", "biuro@domena.pl", "info@domena.pl"],
        )
        # Joined destinations compare as strings; '(none)' (empty) sorts last desc.
        self.assertEqual(self.out["aliases_destinations_desc"][-1], "(none)")

    def test_catchall_comparators(self):
        self.assertEqual(self.out["catchall_domain_asc"], ["a.pl", "b.pl", "c.pl"])
        # Empty catch-all target ('' → '(none)') sorts first ascending.
        self.assertEqual(self.out["catchall_destination_asc"][0], "(none)")


if __name__ == "__main__":
    unittest.main(verbosity=2)
