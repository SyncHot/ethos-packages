"""Regression guard for ethos-packages#200 (table sorting standard, #193 F-3).

Two layers, matching the repo's package-guard pattern:
  • static pins on ``frontend/app-shell.js`` (headers, testids, aria-sort, CSS,
    toggle wiring, default sort states), and
  • behavioural checks that drive the real comparators (``sortShares``,
    ``sortUsers``, ``sortExports``) through Node from a temp copy with an
    appended export hook (production source is not modified), then assert
    ascending/descending order and same-key direction toggling.
"""
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app-shell.js"


class StaticSortPins(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_sort_button_class_and_aria(self):
        self.assertIn('class="sh-sort"', self.source)
        self.assertIn('aria-sort="${aria}"', self.source)
        # Both directions render their indicator via CSS attribute selectors.
        self.assertIn('.sh-table th[aria-sort="ascending"] .sh-sort::after', self.source)
        self.assertIn('.sh-table th[aria-sort="descending"] .sh-sort::after', self.source)

    def test_focus_ring_uses_package_accent(self):
        # typed :focus-visible ring on the package accent token.
        self.assertRegex(
            self.source,
            r"\.sh-table th \.sh-sort:focus-visible\{[^}]*outline:\s*2px solid var\(--sh-accent\)",
        )

    def test_sort_testids_are_interpolated(self):
        self.assertIn('data-testid="sh-${table}-sort-${key}"', self.source)

    def test_shares_table_has_sortable_headers(self):
        # Keys are passed to sortTh() as literals: sortTh('<table>', '<key>', …).
        for key in ("name", "path", "access", "rules"):
            self.assertIn(f"sortTh('shares', '{key}',", self.source, key)

    def test_accounts_table_has_sortable_headers(self):
        for key in ("username", "samba"):
            self.assertIn(f"sortTh('accounts', '{key}',", self.source, key)

    def test_nfs_table_has_sortable_headers(self):
        for key in ("path", "clients", "status"):
            self.assertIn(f"sortTh('nfs', '{key}',", self.source, key)

    def test_rows_render_through_comparators(self):
        self.assertIn("sortShares(state.shares, state.sharesSort)", self.source)
        self.assertIn("sortUsers(users, state.accountsSort)", self.source)
        self.assertIn("sortExports(exports, state.nfsSort)", self.source)

    def test_toggle_handler_wired(self):
        # Delegated click handler: same key toggles direction, new key ascends.
        self.assertIn("action === 'table-sort'", self.source)
        self.assertIn("sortState.dir *= -1", self.source)
        self.assertIn("sortState.key = key; sortState.dir = 1;", self.source)

    def test_default_sort_states(self):
        self.assertIn("sharesSort: { key: 'name', dir: 1 }", self.source)
        self.assertIn("accountsSort: { key: 'username', dir: 1 }", self.source)
        self.assertIn("nfsSort: { key: 'path', dir: 1 }", self.source)


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class ComparatorBehavior(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        source = APP_JS.read_text(encoding="utf-8")
        # Temp copy with an appended export hook — production source untouched.
        hooked = (
            source
            + "\nexport const __testHooks = { sortShares, sortUsers, sortExports, shareMode, shareRules };\n"
        )
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ sortShares, sortUsers, sortExports }} = (await import({json.dumps(str(path))})).__testHooks;
const shares = [
    {{ name: 'zebra', path: '/mnt/z', read_only: false, guest_ok: false }},
    {{ name: 'alpha', path: '/mnt/a', read_only: true, guest_ok: false }},
    {{ name: 'mid', path: '/mnt/m', read_only: false, guest_ok: true, valid_users: 'bob' }},
];
const users = [
    {{ username: 'zed', samba_enabled: false }},
    {{ username: 'ana', samba_enabled: true }},
    {{ username: 'bo', samba_enabled: true }},
];
const exports = [
    {{ id: 'e1', path: '/mnt/z', clients: ['10.0.0.5'], enabled: false }},
    {{ id: 'e2', path: '/mnt/a', clients: ['192.168.1.0/24'], enabled: true }},
];
const out = {{}};
out.shares_name_asc = sortShares(shares, {{ key: 'name', dir: 1 }}).map((r) => r.name);
out.shares_name_desc = sortShares(shares, {{ key: 'name', dir: -1 }}).map((r) => r.name);
out.shares_path_asc = sortShares(shares, {{ key: 'path', dir: 1 }}).map((r) => r.path);
out.shares_access_asc = sortShares(shares, {{ key: 'access', dir: 1 }}).map((r) => r.name);
out.shares_rules_default_last = sortShares(shares, {{ key: 'rules', dir: -1 }}).map((r) => r.name);
out.users_username_asc = sortUsers(users, {{ key: 'username', dir: 1 }}).map((r) => r.username);
out.users_samba_asc = sortUsers(users, {{ key: 'samba', dir: 1 }}).map((r) => r.username);
out.exports_path_asc = sortExports(exports, {{ key: 'path', dir: 1 }}).map((r) => r.id);
out.exports_clients_asc = sortExports(exports, {{ key: 'clients', dir: 1 }}).map((r) => r.id);
out.exports_status_asc = sortExports(exports, {{ key: 'status', dir: 1 }}).map((r) => r.id);
out.input_untouched = shares.map((r) => r.name).join(',');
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

    def test_shares_name_sorts_and_toggles(self):
        self.assertEqual(self.out["shares_name_asc"], ["alpha", "mid", "zebra"])
        self.assertEqual(self.out["shares_name_desc"], ["zebra", "mid", "alpha"])

    def test_shares_path_and_access_and_rules(self):
        self.assertEqual(self.out["shares_path_asc"], ["/mnt/a", "/mnt/m", "/mnt/z"])
        # 'User access' < 'Read-only' < 'Guest' alphabetically ascending.
        self.assertEqual(self.out["shares_access_asc"], ["mid", "alpha", "zebra"])
        # Descending rules: 'Default' entries first (stable input order), then 'bob'.
        self.assertEqual(self.out["shares_rules_default_last"], ["zebra", "alpha", "mid"])

    def test_users_comparators(self):
        self.assertEqual(self.out["users_username_asc"], ["ana", "bo", "zed"])
        # Enabled users first ascending, then alphabetical within the group.
        self.assertEqual(self.out["users_samba_asc"], ["ana", "bo", "zed"])

    def test_exports_comparators(self):
        self.assertEqual(self.out["exports_path_asc"], ["e2", "e1"])
        # '10.0.0.5' < '192.168.1.0/24' as joined strings.
        self.assertEqual(self.out["exports_clients_asc"], ["e1", "e2"])
        # Enabled (True) sorts before disabled ascending.
        self.assertEqual(self.out["exports_status_asc"], ["e2", "e1"])

    def test_comparators_do_not_mutate_input(self):
        self.assertEqual(self.out["input_untouched"], "zebra,alpha,mid")


if __name__ == "__main__":
    unittest.main()
