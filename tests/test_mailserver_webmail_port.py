#!/usr/bin/env python3
"""Regression test for ethos-packages#142.

`mail-server` published Roundcube on host port 8096 by default — that is
`ethos-music-engine`'s catalog port, so a fresh install with Music Engine
running failed with "failed to bind host port 0.0.0.0:8096/tcp: address
already in use". The default moved to 8110 (free in the EthOS port map).

This test locks the default in compose, the API fallback and the window
fallback together, and asserts it never collides with a known catalog port
again.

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
    8103,  # ethos-download-engine
    8104,  # ethos-photos-ml
    8105,  # ethos-vpn
    8108,  # ethos-media-enhance
    8384,  # ethos-sync
    9000, 9001, 9002,  # EthOS core
}


class MailServerWebmailPortTest(unittest.TestCase):
    def test_compose_default_is_8110(self) -> None:
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        defaults = re.findall(r"\$\{MAIL_WEBMAIL_PORT:-(\d+)\}", compose)
        self.assertTrue(defaults, "no MAIL_WEBMAIL_PORT default found in compose")
        for port in defaults:
            self.assertEqual(port, "8110", f"compose default drifted to {port}")

    def test_api_and_window_fallbacks_match_compose(self) -> None:
        api = (PKG / "server" / "api.py").read_text(encoding="utf-8")
        app_js = (PKG / "frontend" / "app.js").read_text(encoding="utf-8")
        self.assertIn('os.environ.get("MAIL_WEBMAIL_PORT", "8110")', api)
        self.assertIn("return 8110", api)
        self.assertIn("config.webmail_port ?? 8110", app_js)
        self.assertIn("? port : 8110;", app_js)

    def test_default_does_not_collide_with_catalog_ports(self) -> None:
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        defaults = {int(p) for p in re.findall(r"\$\{MAIL_WEBMAIL_PORT:-(\d+)\}", compose)}
        self.assertTrue(defaults)
        collision = defaults & CATALOG_PORTS
        self.assertFalse(collision, f"webmail default collides with catalog ports: {collision}")

    def test_env_example_documents_8110(self) -> None:
        example = (PKG / "files" / "config.env.example").read_text(encoding="utf-8")
        self.assertIn("MAIL_WEBMAIL_PORT=8110", example)


if __name__ == "__main__":
    unittest.main()
