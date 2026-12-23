#!/usr/bin/env python3
"""Regression test for ethos-packages#126 (audit #19 F-01).

`ethos-media-enhance/server/main.py` hardcodes `TOOL_VERSION`, which feeds the
HTTP `Server: EthosMediaEnhance/<ver>` header. The 1.0.4 release bumped the
manifest but not the constant, so diagnostics reading the header reported a
version that matched no shipped artifact. The installed package ships only the
manifest `files[]` (no manifest.json), so the constant cannot read the manifest
at runtime — this test locks the two values together instead, mirroring
`test_vpn_version_sync.py` (#100).

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-media-enhance"


class MediaEnhanceVersionSyncTest(unittest.TestCase):
    def test_tool_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        source = (PKG / "server" / "main.py").read_text(encoding="utf-8")

        match = re.search(r'^TOOL_VERSION\s*=\s*"([^"]+)"', source, re.MULTILINE)
        if match is None:
            raise AssertionError(
                "ethos-media-enhance/server/main.py no longer defines TOOL_VERSION — "
                "update this test if the constant moved"
            )
        tool_version = match.group(1)
        self.assertEqual(
            tool_version,
            manifest["version"],
            "TOOL_VERSION in server/main.py must equal the manifest version — the "
            "Server header reports it and diagnostics read it (see #126)",
        )


if __name__ == "__main__":
    unittest.main()
