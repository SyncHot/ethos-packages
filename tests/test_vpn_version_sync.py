#!/usr/bin/env python3
"""Regression test for ethos-packages#100 (audit #31 F2).

`ethos-vpn/docker-compose.yml` injects `VPN_VERSION` into the control-plane
container; `server/app.py` reports it through `/api/state`, `/health` and the
window sidebar. The 1.0.1 release bumped the manifest but not the compose env,
so installed packages reported a stale version. This test locks the two values
together so a future bump cannot desync them again.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-vpn"


class VpnVersionSyncTest(unittest.TestCase):
    def test_compose_vpn_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")

        match = re.search(r"^\s*VPN_VERSION:\s*(\S+)\s*$", compose, re.MULTILINE)
        if match is None:
            raise AssertionError(
                "ethos-vpn/docker-compose.yml no longer sets VPN_VERSION — "
                "update this test if the env var moved"
            )
        compose_version = match.group(1).strip("\"'")
        self.assertEqual(
            compose_version,
            manifest["version"],
            "VPN_VERSION in docker-compose.yml must equal manifest version "
            "(the window sidebar and /api/state report it; see #100)",
        )


if __name__ == "__main__":
    unittest.main()
