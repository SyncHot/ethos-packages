#!/usr/bin/env python3
"""Regression guard for ethos-packages#658 (ethos-music-engine version sync)."""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-music-engine"


def _load_engine():
    # Mock yt_dlp to avoid missing package in test env
    import sys
    if "yt_dlp" not in sys.modules:
        class DummyVersion:
            __version__ = "0.0.0"
        class DummyYtDlp:
            version = DummyVersion
        sys.modules["yt_dlp"] = DummyYtDlp()  # type: ignore[assignment]
        sys.modules["yt_dlp.version"] = DummyVersion()  # type: ignore[assignment]
    spec = importlib.util.spec_from_file_location(
        "music_engine", PKG / "server" / "engine.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class MusicEngineVersionSyncTest(unittest.TestCase):
    def test_tool_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        engine = _load_engine()
        self.assertEqual(
            engine.TOOL_VERSION,
            manifest["version"],
            "TOOL_VERSION must equal manifest version — /health and Server header report it",
        )

    def test_resolve_version_prefers_installed_copy(self) -> None:
        engine = _load_engine()
        with tempfile.TemporaryDirectory() as tmp:
            pkg_dir = Path(tmp) / "installed"
            pkg_dir.mkdir()
            (pkg_dir / "ethos-package.json").write_text(
                json.dumps({"version": "9.9.9"}), encoding="utf-8"
            )
            os.environ["ETHOS_PACKAGE_DIR"] = str(pkg_dir)
            try:
                self.assertEqual(engine._resolve_version(), "9.9.9")
            finally:
                os.environ.pop("ETHOS_PACKAGE_DIR", None)
            self.assertEqual(
                engine._resolve_version(),
                json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))["version"],
            )


if __name__ == "__main__":
    unittest.main()
