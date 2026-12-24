#!/usr/bin/env python3
"""Regression test for ethos-packages#142 and #177.

`mail-server` published Roundcube on host port 8096 by default — that is
`ethos-music-engine`'s catalog port, so a fresh install with Music Engine
running failed with "failed to bind host port 0.0.0.0:8096/tcp: address
already in use". It moved to 8110, but the core since #375 dynamically remaps
busy venv package ports; on the reference NAS `ethos-photos-ml` was remapped
8104 -> 8110, so mail-server install failed with "Port 8110 is already used".
The default is now 8200 — above the package remap window.

This test locks the default in compose, the API fallback and the window
fallback together, and asserts it never collides with a known catalog port or
the dynamic remap window again.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "mail-server"

# Ports owned by EthOS core packages (docs/app-store.md + ethos-packages
# AGENTS.md "Known in-use ports"). The webmail default must never land here.
CATALOG_PORTS = {
    8085,  # ethos-rss (remapped)
    8086,  # influxdb
    8089,  # ethos-books
    8090,  # ethos-welcome
    8091,  # webbrowser
    8092,  # ethos-antivirus
    8093,  # domains
    8095,  # ethos-vmm
    8096,  # ethos-music-engine  <- the #142 collision
    8097,  # mail-server package API/window (its own)
    8098,  # ethos-kanban
    8099,  # ethos-sticky-notes
    8100,  # ethos-velvet
    8101,  # ethos-sticky-notes remap
    8102,  # ethos-torrent-engine
    8103,  # ethos-download-engine
    8104,  # ethos-photos-ml
    8105,  # ethos-download-engine remap / ethos-vpn
    8106,  # ethos-vpn remap
    8107,  # ethos-editor
    8108,  # ethos-media-enhance
    8109,  # ethos-media-enhance remap
    8110,  # ethos-photos-ml remap (the #177 collision)
    8123,  # homeassistant
    8124,  # homeassistant remap
    8384,  # ethos-sync
    9000, 9001, 9002,  # EthOS core
}


class MailServerWebmailPortTest(unittest.TestCase):
    def test_compose_default_is_8200(self) -> None:
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        defaults = re.findall(r"\$\{MAIL_WEBMAIL_PORT:-(\d+)\}", compose)
        self.assertTrue(defaults, "no MAIL_WEBMAIL_PORT default found in compose")
        for port in defaults:
            self.assertEqual(port, "8200", f"compose default drifted to {port}")

    def test_api_and_window_fallbacks_match_compose(self) -> None:
        api = (PKG / "server" / "api.py").read_text(encoding="utf-8")
        app_js = (PKG / "frontend" / "app.js").read_text(encoding="utf-8")
        self.assertIn('os.environ.get("MAIL_WEBMAIL_PORT", "8200")', api)
        self.assertIn("return 8200", api)
        self.assertIn("config.webmail_port ?? 8200", app_js)
        self.assertIn("? port : 8200;", app_js)

    def test_default_does_not_collide_with_catalog_ports_or_remap_window(self) -> None:
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        defaults = {int(p) for p in re.findall(r"\$\{MAIL_WEBMAIL_PORT:-(\d+)\}", compose)}
        self.assertTrue(defaults)
        collision = defaults & CATALOG_PORTS
        self.assertFalse(collision, f"webmail default collides with catalog ports: {collision}")
        # Core package_ports.SCAN_LIMIT is 60 above each declared port (max 8124
        # today, so dynamic remaps reach at most 8184). Stay clear of that window.
        self.assertTrue(all(port > 8184 for port in defaults),
                        f"webmail default sits inside the dynamic remap window: {defaults}")

    def test_env_example_documents_8200(self) -> None:
        example = (PKG / "files" / "config.env.example").read_text(encoding="utf-8")
        self.assertIn("MAIL_WEBMAIL_PORT=8200", example)


if __name__ == "__main__":
    unittest.main()
