#!/usr/bin/env python3
"""Regression guard for ethos-packages#280 (audit ethos-packages#11).

``ethos-antivirus/server/app.py`` hardcoded ``VERSION = "2.1.0"`` while the
manifest moved to 2.1.10+, so ``/api/info`` and ``/api/status`` reported a
version matching no shipped artifact, and the frontend fallback repeated the
stale literal.

The fix follows the ethos-vpn #100 pattern: ``docker-compose.yml`` injects
``AV_VERSION`` into the ui container (the manifest is not mounted there) and
``_resolve_version()`` prefers it, falling back to the repo manifest in dev and
to a literal only when neither is readable. This test locks all three sources —
compose env, app.py literal fallback and the resolved ``VERSION`` — to the
manifest version so a future bump cannot desync them again.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import sys
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-antivirus"


def _load_app():
    spec = importlib.util.spec_from_file_location(
        "ethos_antivirus_app", PKG / "server" / "app.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop(spec.name, None)
    return module


class AntivirusVersionSyncTest(unittest.TestCase):
    def test_compose_av_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")

        match = re.search(r"^\s*AV_VERSION:\s*(\S+)\s*$", compose, re.MULTILINE)
        if match is None:
            raise AssertionError(
                "ethos-antivirus/docker-compose.yml no longer sets AV_VERSION — "
                "update this test if the env var moved"
            )
        compose_version = match.group(1).strip("\"'")
        self.assertEqual(
            compose_version,
            manifest["version"],
            "AV_VERSION in docker-compose.yml must equal manifest version "
            "(/api/info and /api/status report it; see #280)",
        )

    def test_resolved_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        saved = os.environ.pop("AV_VERSION", None)
        try:
            app = _load_app()
        finally:
            if saved is not None:
                os.environ["AV_VERSION"] = saved
        self.assertEqual(app.VERSION, manifest["version"])
        self.assertEqual(
            app.Handler.server_version, f"EthOS-AntiVirus/{manifest['version']}"
        )

    def test_literal_fallback_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        source = (PKG / "server" / "app.py").read_text(encoding="utf-8")
        match = re.search(r'return version or "([^"]+)"', source)
        if match is None:
            raise AssertionError(
                "ethos-antivirus/server/app.py no longer has the last-resort "
                "version literal — update this test if _resolve_version changed"
            )
        self.assertEqual(
            match.group(1),
            manifest["version"],
            "The last-resort VERSION literal in app.py must equal the manifest "
            "version so a release cannot ship a stale fallback (see #280)",
        )


if __name__ == "__main__":
    unittest.main()
