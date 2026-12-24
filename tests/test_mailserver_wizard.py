#!/usr/bin/env python3
"""Offline tests for the #180 mail-server setup wizard.

Covers the read-only wizard API (providers, DNS checklist, DKIM detection,
no-secret relay metadata), admin settings/compose wiring and the static UI
markers the native window needs.

Run from the repo root:

    python3 -m unittest tests.test_mailserver_wizard -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import threading
import types
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "mail-server"
API_FILE = PKG / "server" / "api.py"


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
    spec = importlib.util.spec_from_file_location("mail_server_wizard_api_test", API_FILE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(os.environ, values, clear=False):
        spec.loader.exec_module(module)
    return module


class MailServerWizardApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.config_dir = Path(self.tmp.name)
        self.api = _load_api(self.config_dir)

    def test_provider_presets_cover_known_and_custom(self) -> None:
        ids = {item["id"] for item in self.api.PROVIDERS}
        self.assertTrue({"selfhosted", "ovh", "gmail", "microsoft365", "homepl", "nazwapl", "custom"} <= ids)
        ovh = self.api.PROVIDER_BY_ID["ovh"]
        self.assertEqual(ovh["host"], "ssl0.ovh.net")
        self.assertEqual(ovh["port"], 587)
        self.assertIn("mx.ovh.com", ovh["spf_include"])

    def test_dns_checklist_selfhosted_and_ovh(self) -> None:
        direct = self.api.dns_records("example.com", "mail.example.com", "selfhosted", "203.0.113.10", [])
        records = {(row["type"], row["name"]): row for row in direct}
        self.assertEqual(records[("A", "mail.example.com")]["value"], "203.0.113.10")
        self.assertEqual(records[("MX", "example.com")]["value"], "mail.example.com")
        spf = records[("TXT", "example.com")]["value"]
        self.assertIn("v=spf1 mx", spf)
        self.assertNotIn("include:", spf)
        self.assertIn(("TXT", "mail._domainkey.example.com"), records)
        self.assertEqual(records[("PTR", "203.0.113.10")]["value"], "mail.example.com")
        self.assertIn("v=DMARC1", records[("TXT", "_dmarc.example.com")]["value"])

        relay = self.api.dns_records("example.com", "mail.example.com", "ovh", "203.0.113.10", [])
        spf = next(row["value"] for row in relay if row["type"] == "TXT" and row["name"] == "example.com")
        self.assertIn("include:mx.ovh.com", spf)

    def test_scan_dkim_and_dns_uses_detected_key(self) -> None:
        key_dir = self.config_dir / "opendkim" / "keys" / "example.com"
        key_dir.mkdir(parents=True)
        (key_dir / "mail.txt").write_text(
            'mail._domainkey IN TXT ( "v=DKIM1; k=rsa; p=ABCDEF123456" )\n',
            encoding="utf-8",
        )
        detected = self.api.scan_dkim("example.com")
        self.assertEqual(len(detected), 1)
        self.assertEqual(detected[0]["selector"], "mail")
        self.assertIn("v=DKIM1", detected[0]["value"])
        self.assertIn("p=ABCDEF123456", detected[0]["value"])
        records = self.api.dns_records("example.com", "mail.example.com", "selfhosted", "", detected)
        dkim = next(row for row in records if row["name"] == "mail._domainkey.example.com")
        self.assertIn("p=ABCDEF123456", dkim["value"])

    def test_config_and_wizard_never_expose_relay_password(self) -> None:
        secret = "relay-secret-value-123"
        api = _load_api(
            self.config_dir,
            {
                "MAIL_RELAY_PROVIDER": "ovh",
                "MAIL_RELAY_HOST": "ssl0.ovh.net",
                "MAIL_RELAY_PORT": "587",
                "MAIL_RELAY_USER": "user@example.com",
                "MAIL_RELAY_PASSWORD": secret,
            },
        )
        payload = api.config_payload()
        self.assertTrue(payload["relay"]["configured"])
        self.assertEqual(payload["relay"]["provider"], "ovh")
        self.assertNotIn("password", payload["relay"])
        self.assertNotIn(secret, json.dumps(payload))
        wizard = api.wizard_payload()
        self.assertNotIn(secret, json.dumps(wizard))

    def test_wizard_http_endpoints(self) -> None:
        server = ThreadingHTTPServer(("127.0.0.1", 0), self.api.Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_address[1]}"
        try:
            def get(path: str) -> dict:
                with urllib.request.urlopen(base + path, timeout=5) as response:
                    return json.loads(response.read().decode("utf-8"))

            self.assertEqual(get("/api/health")["status"], "ok")
            config = get("/api/config")
            self.assertEqual(config["domain"], "example.com")
            self.assertEqual(config["relay"]["port"], 587)
            providers = get("/api/providers")
            self.assertTrue(any(item["id"] == "ovh" for item in providers["providers"]))
            dns = get(
                "/api/dns?domain=example.com&hostname=mail.example.com"
                "&provider=gmail&public_ip=203.0.113.10"
            )
            self.assertEqual(dns["provider"], "gmail")
            self.assertTrue(any("include:_spf.google.com" in row["value"] for row in dns["records"]))
            self.assertIn("without_proxy", dns["reverse_proxy"])
            wizard = get("/api/wizard")
            self.assertIn("reverse_proxy", wizard)
            self.assertIn("providers", wizard)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

    def test_reverse_proxy_without_guide_mentions_direct_ports(self) -> None:
        guide = self.api.reverse_proxy_guide("203.0.113.10", "mail.example.com")
        without = guide["without_proxy"]
        text = " ".join(without["steps"]).lower()
        self.assertIn(":8200", text)
        self.assertIn("25", text)
        self.assertIn("465", text)
        self.assertIn("587", text)
        self.assertIn("993", text)
        self.assertIn("certyfikat", text)


class MailServerWizardWiringTest(unittest.TestCase):
    def test_manifest_declares_settings_and_bump(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        self.assertGreaterEqual(tuple(int(x) for x in manifest["version"].split(".")), (1, 2, 0))
        settings = manifest.get("settings") or []
        self.assertLessEqual(len(settings), 16)
        by_key = {item["key"]: item for item in settings}
        expected_envs = {
            "MAIL_DOMAIN": "mail_domain",
            "MAIL_HOSTNAME": "mail_hostname",
            "MAIL_RELAY_PROVIDER": "mail_relay_provider",
            "MAIL_RELAY_HOST": "mail_relay_host",
            "MAIL_RELAY_PORT": "mail_relay_port",
            "MAIL_RELAY_USER": "mail_relay_user",
            "MAIL_RELAY_PASSWORD": "mail_relay_password",
            "MAIL_PUBLIC_IP": "mail_public_ip",
        }
        for env_name, key in expected_envs.items():
            self.assertIn(key, by_key)
            self.assertEqual(by_key[key]["env"], env_name)
        self.assertEqual(by_key["mail_relay_password"]["type"], "password")
        self.assertEqual(by_key["mail_relay_password"]["default"], "")

    def test_compose_interpolates_settings_and_keeps_password_out_of_api(self) -> None:
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        for needle in (
            '${MAIL_DOMAIN:-ethos.lan}',
            '${MAIL_HOSTNAME:-mail.ethos.lan}',
            'RELAY_HOST: "${MAIL_RELAY_HOST:-}"',
            'RELAY_PORT: "${MAIL_RELAY_PORT:-587}"',
            'RELAY_USER: "${MAIL_RELAY_USER:-}"',
            'RELAY_PASSWORD: "${MAIL_RELAY_PASSWORD:-}"',
            'MAIL_RELAY_PROVIDER: ${MAIL_RELAY_PROVIDER:-selfhosted}',
            'MAIL_PUBLIC_IP: ${MAIL_PUBLIC_IP:-}',
        ):
            self.assertIn(needle, compose)
        self.assertIn("MAIL_RELAY_PASSWORD", compose)
        api_section = compose.split("\n  api:\n", 1)[1]
        self.assertNotIn("MAIL_RELAY_PASSWORD", api_section)
        self.assertNotIn("RELAY_PASSWORD", api_section)

    def test_env_example_documents_wizard_variables(self) -> None:
        example = (PKG / "files" / "config.env.example").read_text(encoding="utf-8")
        for name in (
            "MAIL_DOMAIN=",
            "MAIL_HOSTNAME=",
            "MAIL_PUBLIC_IP=",
            "MAIL_RELAY_PROVIDER=",
            "MAIL_RELAY_HOST=",
            "MAIL_RELAY_PORT=587",
            "MAIL_RELAY_USER=",
            "MAIL_RELAY_PASSWORD=",
        ):
            self.assertIn(name, example)

    def test_frontend_has_wizard_steps_presets_and_no_proxy_guidance(self) -> None:
        app_js = (PKG / "frontend" / "app.js").read_text(encoding="utf-8")
        for needle in (
            'data-testid="ms-nav-wizard"',
            'data-testid="ms-wizard-steps"',
            'data-testid="ms-w-domain"',
            'data-testid="ms-w-provider"',
            'data-testid="ms-w-dns-table"',
            'data-testid="ms-w-proxy"',
            'data-testid="ms-w-proxy-guide"',
            'data-testid="ms-w-save"',
            "api/dns?",
            "/settings",
            "Nie mam reverse proxy",
        ):
            self.assertIn(needle, app_js)
        api_py = (PKG / "server" / "api.py").read_text(encoding="utf-8")
        self.assertIn("certyfikat jest self-signed", api_py)


if __name__ == "__main__":
    unittest.main()
