#!/usr/bin/env python3
"""Offline tests for the #179 hybrid mail accounts (mail-server 1.2.0).

Covers the accounts/aliases/catch-all API (validation, docker-mailserver v17
persistence, password hygiene), the HTTP surface (admin gating) and the static
wiring the native window needs.

Run from the repo root:

    python3 -m unittest tests.test_mailserver_accounts -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import threading
import types
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "mail-server"
API_FILE = PKG / "server" / "api.py"

ADMIN_HEADERS = {"Content-Type": "application/json", "X-Ethos-Role": "admin"}


def _load_api(config_dir: Path, env: dict[str, str] | None = None) -> types.ModuleType:
    """Load server/api.py with deterministic environment variables."""
    values = {
        "MAIL_CONFIG_DIR": str(config_dir),
        "MAIL_HOSTNAME": "mail.example.com",
        "MAIL_DOMAIN": "example.com",
        "MAIL_PUBLIC_IP": "203.0.113.10",
        "MAIL_RELAY_PROVIDER": "selfhosted",
        "MAIL_RELAY_HOST": "",
        "MAIL_RELAY_PORT": "587",
        "MAIL_RELAY_USER": "",
        "MAIL_WEBMAIL_PORT": "8200",
    }
    if env:
        values.update(env)
    spec = importlib.util.spec_from_file_location("mail_server_accounts_api_test", API_FILE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(os.environ, values, clear=False):
        spec.loader.exec_module(module)
    return module


class MailServerAccountsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.config_dir = Path(self.tmp.name)
        self.api = _load_api(self.config_dir)

    # -- helpers ----------------------------------------------------------

    def _cf_path(self) -> Path:
        return self.config_dir / "postfix-accounts.cf"

    def _meta_path(self) -> Path:
        return self.config_dir / "ethos-mail-meta.json"

    def _meta(self) -> dict:
        return json.loads(self._meta_path().read_text(encoding="utf-8"))

    def _cf_lines(self) -> list[str]:
        if not self._cf_path().exists():
            return []
        return [line for line in self._cf_path().read_text(encoding="utf-8").splitlines() if line]

    # -- account creation ---------------------------------------------------

    def test_create_mail_only_account_writes_dms_v17_format(self) -> None:
        result = self.api.create_account(
            {"address": "Alice@Example.com", "password": "correct horse battery", "kind": "mail"}
        )
        self.assertTrue(result["ok"])
        self.assertEqual(result["address"], "alice@example.com")  # normalized
        self.assertTrue(result["restart_required"])
        lines = self._cf_lines()
        self.assertEqual(len(lines), 1)
        address, _, hashed = lines[0].partition("|")
        self.assertEqual(address, "alice@example.com")
        self.assertTrue(hashed.startswith("{SHA512-CRYPT}$6$"), hashed)
        # The plaintext password must never reach disk.
        self.assertNotIn("correct horse battery", self._cf_path().read_text(encoding="utf-8"))
        meta = self._meta()
        entry = meta["accounts"]["alice@example.com"]
        self.assertEqual(entry["kind"], "mail")
        self.assertTrue(entry["hash"].startswith("{SHA512-CRYPT}$6$"))
        # Hash material is not world-readable.
        self.assertEqual(oct(self._cf_path().stat().st_mode)[-3:], "600")
        self.assertEqual(oct(self._meta_path().stat().st_mode)[-3:], "600")

    def test_create_nas_account_with_password_projects_to_accounts_cf(self) -> None:
        result = self.api.create_account(
            {
                "address": "marcin@example.com",
                "kind": "nas",
                "nas_user": "marcin",
                "password": "longenoughpass1",
            }
        )
        self.assertTrue(result["ok"])
        self.assertEqual(result["kind"], "nas")
        entry = self._meta()["accounts"]["marcin@example.com"]
        self.assertEqual(entry["kind"], "nas")
        self.assertEqual(entry["nas_user"], "marcin")
        self.assertTrue(entry["hash"].startswith("{SHA512-CRYPT}$6$"))
        self.assertNotIn("longenoughpass1", self._meta_path().read_text(encoding="utf-8"))
        lines = self._cf_lines()
        self.assertEqual(len(lines), 1)
        self.assertTrue(lines[0].startswith("marcin@example.com|{SHA512-CRYPT}$6$"))
        self.assertNotIn("longenoughpass1", self._cf_path().read_text(encoding="utf-8"))
        self.assertIn("marcin@example.com", {m["address"] for m in self.api.scan_mailboxes()})
        account = next(
            item for item in self.api.list_accounts()["accounts"]
            if item["address"] == "marcin@example.com"
        )
        self.assertTrue(account["has_password"])

    def test_nas_account_requires_nas_user(self) -> None:
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.create_account(
                {"address": "x@example.com", "kind": "nas", "password": "longenoughpass1"}
            )
        self.assertEqual(caught.exception.status, 400)

    def test_nas_account_requires_mail_password(self) -> None:
        for password in ("", None, "short"):
            with self.subTest(password=password), self.assertRaises(self.api.MailApiError) as caught:
                self.api.create_account(
                    {"address": "x@example.com", "kind": "nas", "nas_user": "x", "password": password}
                )
            self.assertEqual(caught.exception.status, 400)

    def test_validation_rejects_bad_address_domain_and_password(self) -> None:
        bad_addresses = [
            {"address": "not-an-address", "password": "longenoughpass1"},
            {"address": "a@nodot", "password": "longenoughpass1"},
            {"address": "", "password": "longenoughpass1"},
        ]
        for payload in bad_addresses:
            with self.subTest(payload=payload), self.assertRaises(self.api.MailApiError) as caught:
                self.api.create_account(payload)
            self.assertEqual(caught.exception.status, 400)
        # Unknown domain (server only knows MAIL_DOMAIN=example.com).
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.create_account({"address": "x@unknown-domain.org", "password": "longenoughpass1"})
        self.assertEqual(caught.exception.status, 400)
        # Short / missing password for a mail-only account.
        for password in ("short", "", None):
            with self.subTest(password=password), self.assertRaises(self.api.MailApiError) as caught:
                self.api.create_account({"address": "ok@example.com", "password": password, "kind": "mail"})
            self.assertEqual(caught.exception.status, 400)
        # Unknown kind.
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.create_account({"address": "ok2@example.com", "kind": "admin"})
        self.assertEqual(caught.exception.status, 400)

    def test_duplicate_account_rejected(self) -> None:
        self.api.create_account({"address": "dup@example.com", "password": "longenoughpass1"})
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.create_account({"address": "dup@example.com", "password": "anotherlongpass1"})
        self.assertEqual(caught.exception.status, 409)

    def test_projection_preserves_external_accounts_and_migrates_legacy(self) -> None:
        external = "admin@example.com|{SHA512-CRYPT}$6$external$keep"
        self._cf_path().write_text(external + "\n", encoding="utf-8")
        legacy = self.config_dir / "ethos-accounts.cf"
        legacy.write_text("old@example.com|{SHA512-CRYPT}$6$old$keep\n", encoding="utf-8")
        self.api.create_account({"address": "new@example.com", "password": "longenoughpass1"})
        content = self._cf_path().read_text(encoding="utf-8")
        self.assertIn(external, content)
        self.assertIn("old@example.com|", content)
        self.assertIn("new@example.com|", content)
        self.assertFalse(legacy.exists())
        self.api.delete_account({"address": "new@example.com"})
        after = self._cf_path().read_text(encoding="utf-8")
        self.assertIn(external, after)
        self.assertNotIn("new@example.com", after)

    def test_scanner_sees_managed_accounts(self) -> None:
        self.api.create_account({"address": "seen@example.com", "password": "longenoughpass1"})
        addresses = {item["address"] for item in self.api.scan_mailboxes()}
        self.assertIn("seen@example.com", addresses)

    # -- password change / delete -------------------------------------------

    def test_change_password_rotates_hash(self) -> None:
        self.api.create_account({"address": "pw@example.com", "password": "longenoughpass1"})
        first = self._cf_lines()[0].partition("|")[2]
        result = self.api.change_password({"address": "pw@example.com", "password": "evenlongerpass2"})
        self.assertTrue(result["ok"])
        second = self._cf_lines()[0].partition("|")[2]
        self.assertNotEqual(first, second)  # fresh salt per hash
        content = self._cf_path().read_text(encoding="utf-8")
        self.assertNotIn("longenoughpass1", content)
        self.assertNotIn("evenlongerpass2", content)

    def test_change_password_works_for_nas_account_and_repairs_legacy_entry(self) -> None:
        self.api.create_account(
            {"address": "nas@example.com", "kind": "nas", "nas_user": "nas", "password": "longenoughpass1"}
        )
        first = self._cf_lines()[0].partition("|")[2]
        result = self.api.change_password({"address": "nas@example.com", "password": "evenlongerpass2"})
        self.assertTrue(result["ok"])
        self.assertNotEqual(first, self._cf_lines()[0].partition("|")[2])
        # Legacy 1.3.x NAS entry created without a hash: setting a password must
        # restore its postfix-accounts.cf line so it becomes a real mailbox.
        meta = self._meta()
        meta["accounts"]["legacy@example.com"] = {"kind": "nas", "nas_user": "legacy"}
        self._meta_path().write_text(json.dumps(meta, indent=2), encoding="utf-8")
        self.assertNotIn("legacy@example.com", "\n".join(self._cf_lines()))
        listing = self.api.list_accounts()
        legacy = next(item for item in listing["accounts"] if item["address"] == "legacy@example.com")
        self.assertFalse(legacy["has_password"])
        self.api.change_password({"address": "legacy@example.com", "password": "longenoughpass1"})
        self.assertIn("legacy@example.com|{SHA512-CRYPT}$6$", "\n".join(self._cf_lines()))
        self.assertIn("legacy@example.com", {m["address"] for m in self.api.scan_mailboxes()})
        repaired = next(
            item for item in self.api.list_accounts()["accounts"]
            if item["address"] == "legacy@example.com"
        )
        self.assertTrue(repaired["has_password"])

    def test_change_password_unknown_account_404(self) -> None:
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.change_password({"address": "ghost@example.com", "password": "longenoughpass1"})
        self.assertEqual(caught.exception.status, 404)

    def test_delete_managed_account_removes_line_and_metadata(self) -> None:
        self.api.create_account({"address": "gone@example.com", "password": "longenoughpass1"})
        self.api.upsert_alias({"source": "biuro@example.com", "destinations": "gone@example.com"})
        result = self.api.delete_account({"address": "gone@example.com"})
        self.assertTrue(result["ok"])
        self.assertNotIn("gone@example.com", "\n".join(self._cf_lines()))
        meta = self._meta()
        self.assertNotIn("gone@example.com", meta["accounts"])
        # Aliases pointing at the deleted account must not dangle.
        self.assertEqual(meta["aliases"], [])

    def test_delete_unmanaged_account_edits_source_cf(self) -> None:
        legacy = self.config_dir / "postfix-virtual.cf"
        legacy.write_text(
            "legacy@example.com:{PLAIN}old-secret\nkeep@example.com:{PLAIN}stay\n",
            encoding="utf-8",
        )
        result = self.api.delete_account({"address": "legacy@example.com"})
        self.assertTrue(result["ok"])
        content = legacy.read_text(encoding="utf-8")
        self.assertNotIn("legacy@example.com", content)
        self.assertIn("keep@example.com", content)

    def test_delete_unmanaged_account_writes_atomically(self) -> None:
        # ethos-packages#219: the non-managed .cf path must use tmp + os.replace
        # with mode 0600 like every other .cf write — no truncated file and no
        # leftover .tmp after a successful delete.
        external = self.config_dir / "setup-created.cf"
        external.write_text(
            "gone@example.com:{PLAIN}secret\na@example.com:{PLAIN}x\nb@example.com:{PLAIN}y\n",
            encoding="utf-8",
        )
        result = self.api.delete_account({"address": "gone@example.com"})
        self.assertTrue(result["ok"])
        lines = external.read_text(encoding="utf-8").splitlines()
        self.assertEqual(lines, ["a@example.com:{PLAIN}x", "b@example.com:{PLAIN}y"])
        self.assertFalse(external.with_suffix(external.suffix + ".tmp").exists())
        self.assertEqual(external.stat().st_mode & 0o777, 0o600)

    def test_delete_unknown_account_404(self) -> None:
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.delete_account({"address": "ghost@example.com"})
        self.assertEqual(caught.exception.status, 404)

    # -- aliases and catch-all ----------------------------------------------

    def test_alias_upsert_accepts_string_and_list(self) -> None:
        virtual = self.config_dir / "postfix-virtual.cf"
        virtual.write_text("external@example.com admin@example.com\n", encoding="utf-8")
        result = self.api.upsert_alias({"source": "biuro@example.com", "destinations": "ala@example.com, eve@example.com"})
        self.assertTrue(result["ok"])
        meta = self._meta()
        self.assertEqual(
            meta["aliases"],
            [{"source": "biuro@example.com", "destinations": ["ala@example.com", "eve@example.com"]}],
        )
        content = virtual.read_text(encoding="utf-8")
        self.assertIn("biuro@example.com ala@example.com,eve@example.com", content)
        self.assertIn("external@example.com admin@example.com", content)
        # Upsert replaces instead of duplicating.
        self.api.upsert_alias({"source": "biuro@example.com", "destinations": ["ala@example.com"]})
        self.assertEqual(len(self._meta()["aliases"]), 1)
        lines = [line for line in virtual.read_text(encoding="utf-8").splitlines() if line.startswith("biuro@")]
        self.assertEqual(lines, ["biuro@example.com ala@example.com"])
        self.api.set_catchall({"domain": "example.com", "destination": "admin@example.com"})
        self.assertIn("@example.com admin@example.com", virtual.read_text(encoding="utf-8"))
        self.api.delete_alias({"source": "biuro@example.com"})
        self.assertNotIn("biuro@example.com", virtual.read_text(encoding="utf-8"))
        self.api.set_catchall({"domain": "example.com", "destination": ""})
        remaining = virtual.read_text(encoding="utf-8").splitlines()
        self.assertFalse([line for line in remaining if line.startswith("@example.com ")])
        self.assertIn("external@example.com admin@example.com", remaining)

    def test_alias_validation(self) -> None:
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.upsert_alias({"source": "biuro@example.com", "destinations": []})
        self.assertEqual(caught.exception.status, 400)
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.upsert_alias({"source": "biuro@unknown.org", "destinations": ["ala@example.com"]})
        self.assertEqual(caught.exception.status, 400)
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.delete_alias({"source": "ghost@example.com"})
        self.assertEqual(caught.exception.status, 404)

    def test_catchall_set_and_remove(self) -> None:
        result = self.api.set_catchall({"domain": "example.com", "destination": "admin@example.com"})
        self.assertTrue(result["ok"])
        self.assertEqual(self._meta()["catchall"], {"example.com": "admin@example.com"})
        # Target must live in the same domain.
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.set_catchall({"domain": "example.com", "destination": "admin@other.org"})
        self.assertEqual(caught.exception.status, 400)
        # Unknown domain is rejected.
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.set_catchall({"domain": "unknown.org", "destination": "x@unknown.org"})
        self.assertEqual(caught.exception.status, 400)
        # Empty destination disables; disabling twice is a 404.
        self.api.set_catchall({"domain": "example.com", "destination": ""})
        self.assertEqual(self._meta()["catchall"], {})
        with self.assertRaises(self.api.MailApiError) as caught:
            self.api.set_catchall({"domain": "example.com", "destination": ""})
        self.assertEqual(caught.exception.status, 404)

    # -- password hygiene ----------------------------------------------------

    def test_list_accounts_never_contains_secrets(self) -> None:
        self.api.create_account({"address": "secret@example.com", "password": "longenoughpass1"})
        self.api.upsert_alias({"source": "biuro@example.com", "destinations": ["secret@example.com"]})
        self.api.set_catchall({"domain": "example.com", "destination": "secret@example.com"})
        payload = json.dumps(self.api.list_accounts())
        self.assertNotIn("longenoughpass1", payload)
        self.assertNotIn("{SHA512-CRYPT}", payload)
        self.assertNotIn("$6$", payload)
        listing = self.api.list_accounts()
        account = next(item for item in listing["accounts"] if item["address"] == "secret@example.com")
        self.assertEqual(account["kind"], "mail")
        self.assertTrue(account["managed"])
        self.assertTrue(account["has_password"])
        self.assertEqual(listing["catchall"], {"example.com": "secret@example.com"})
        self.assertEqual(len(listing["aliases"]), 1)

    def test_list_accounts_marks_external_accounts(self) -> None:
        (self.config_dir / "postfix-virtual.cf").write_text(
            "legacy@example.com:{PLAIN}old\n", encoding="utf-8"
        )
        listing = self.api.list_accounts()
        account = next(item for item in listing["accounts"] if item["address"] == "legacy@example.com")
        self.assertEqual(account["kind"], "external")
        self.assertFalse(account["managed"])


class MailServerAccountsHttpTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.config_dir = Path(self.tmp.name)
        self.api = _load_api(self.config_dir)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self.api.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"

    def _stop_server(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def _request(self, method: str, path: str, payload: dict | None = None,
                 headers: dict | None = None) -> tuple[int, dict]:
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        request = urllib.request.Request(self.base + path, data=data, method=method)
        for key, value in (headers or {}).items():
            request.add_header(key, value)
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            body = error.read().decode("utf-8")
            try:
                parsed = json.loads(body)
            except ValueError:
                parsed = {"error": body}
            return error.code, parsed

    def test_mutation_requires_admin_role(self) -> None:
        status, body = self._request(
            "POST", "/api/accounts",
            {"address": "x@example.com", "password": "longenoughpass1"},
            headers={"Content-Type": "application/json"},  # no X-Ethos-Role
        )
        self.assertEqual(status, 403)
        self.assertIn("administratora", body.get("error", ""))

    def test_http_roundtrip_create_list_change_delete(self) -> None:
        status, body = self._request(
            "POST", "/api/accounts",
            {"address": "http@example.com", "password": "longenoughpass1", "kind": "mail"},
            headers=ADMIN_HEADERS,
        )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])

        status, body = self._request("GET", "/api/accounts")
        self.assertEqual(status, 200)
        addresses = {item["address"] for item in body["accounts"]}
        self.assertIn("http@example.com", addresses)
        self.assertNotIn("longenoughpass1", json.dumps(body))

        status, body = self._request(
            "POST", "/api/accounts/password",
            {"address": "http@example.com", "password": "evenlongerpass2"},
            headers=ADMIN_HEADERS,
        )
        self.assertEqual(status, 200)

        status, body = self._request(
            "POST", "/api/accounts/delete",
            {"address": "http@example.com"},
            headers=ADMIN_HEADERS,
        )
        self.assertEqual(status, 200)
        status, body = self._request("GET", "/api/accounts")
        self.assertNotIn("http@example.com", {item["address"] for item in body["accounts"]})

    def test_http_alias_and_catchall_endpoints(self) -> None:
        status, body = self._request(
            "POST", "/api/aliases",
            {"source": "biuro@example.com", "destinations": ["ala@example.com"]},
            headers=ADMIN_HEADERS,
        )
        self.assertEqual(status, 200)
        status, body = self._request(
            "POST", "/api/catchall",
            {"domain": "example.com", "destination": "ala@example.com"},
            headers=ADMIN_HEADERS,
        )
        self.assertEqual(status, 200)
        status, body = self._request("GET", "/api/accounts")
        self.assertEqual(body["catchall"], {"example.com": "ala@example.com"})
        self.assertEqual(len(body["aliases"]), 1)

    def test_http_error_shapes(self) -> None:
        # Invalid JSON body.
        request = urllib.request.Request(
            self.base + "/api/accounts", data=b"{not json", method="POST",
            headers=ADMIN_HEADERS,
        )
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                self.fail(f"expected 400, got {response.status}")
        except urllib.error.HTTPError as error:
            self.assertEqual(error.code, 400)
        # Unknown route.
        status, body = self._request("POST", "/api/nope", {}, headers=ADMIN_HEADERS)
        self.assertEqual(status, 404)
        # Validation error surfaces the message for the window.
        status, body = self._request(
            "POST", "/api/accounts",
            {"address": "bad", "password": "longenoughpass1"},
            headers=ADMIN_HEADERS,
        )
        self.assertEqual(status, 400)
        self.assertTrue(body.get("error"))


class MailServerAccountsWiringTest(unittest.TestCase):
    def test_compose_mounts_mail_config_read_write_for_api(self) -> None:
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        api_section = compose.split("\n  api:\n", 1)[1]
        self.assertIn("mail-config:/mail-config", api_section)
        self.assertNotIn("mail-config:/mail-config:ro", api_section)

    def test_manifest_version_bumped_for_accounts_feature(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        self.assertGreaterEqual(tuple(int(x) for x in manifest["version"].split(".")), (1, 2, 0))

    def test_frontend_has_accounts_view_markers(self) -> None:
        app_js = (PKG / "frontend" / "app.js").read_text(encoding="utf-8")
        for needle in (
            'data-testid="ms-nav-accounts"',
            'data-testid="ms-accounts-table"',
            'data-testid="ms-account-add-form"',
            'data-testid="ms-new-kind"',
            'data-testid="ms-pw-new"',
            'data-testid="ms-alias-add-form"',
            'data-testid="ms-catchall-add-form"',
            'data-testid="ms-accounts-restart"',
            "api/accounts",
            "accounts/password",
            "mutateAccounts('aliases'",
            "mutateAccounts('catchall'",
            "ms-account-no-password",
            "Ustaw hasło",
            "item.has_password === false",
        ):
            self.assertIn(needle, app_js)
        self.assertNotIn("logują się hasłem konta EthOS", app_js)


if __name__ == "__main__":
    unittest.main()
