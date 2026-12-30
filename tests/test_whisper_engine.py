#!/usr/bin/env python3
"""Regression test for ethos-subtitle-engine version sync."""

from __future__ import annotations
import json, re, unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-subtitle-engine"

class SubtitleEngineVersionSyncTest(unittest.TestCase):
    def test_tool_version_matches_manifest(self):
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        source = (PKG / "server" / "main.py").read_text(encoding="utf-8")
        match = re.search(r'^TOOL_VERSION\s*=\s*"([^"]+)"', source, re.MULTILINE)
        self.assertIsNotNone(match, "TOOL_VERSION not found")
        tool_version = match.group(1)
        self.assertEqual(tool_version, manifest["version"])

if __name__ == "__main__":
    unittest.main()