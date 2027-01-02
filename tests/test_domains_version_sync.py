#!/usr/bin/env python3
"""Regression guard for ethos-packages#658 (domains version sync).

``ethos-packages/domains/server/app.py`` hardcoded ``VERSION = "1.2.0"`` while the
manifest moved to 1.2.9 — so ``GET /health`` and the ``Server`` header reported a
version matching no shipped artifact.

The fix mirrors ethos-books #273: ``_resolve_version()`` reads the version at
startup from the installed manifest copy (``ETHOS_PACKAGE_DIR/ethos-package.json``,
then ``manifest.json``), falling back to the repo manifest in dev and to a
literal only when neither is readable.
"""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "domains"


def _load_app():
    spec = importlib.util.spec_from_file_location(
        "domains_app", PKG / "server" / "app.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class DomainsVersionSyncTest(unittest.TestCase):
    def test_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        app = _load_app()
        self.assertEqual(
            app.VERSION,
            manifest["version"],
            "VERSION must equal the manifest version — /health reports it (see #658)",
        )

    def test_resolve_version_prefers_installed_copy(self) -> None:
        app = _load_app()
        with tempfile.TemporaryDirectory() as tmp:
            pkg_dir = Path(tmp) / "installed"
            pkg_dir.mkdir()
            (pkg_dir / "ethos-package.json").write_text(
                json.dumps({"version": "9.9.9"}), encoding="utf-8"
            )
            os.environ["ETHOS_PACKAGE_DIR"] = str(pkg_dir)
            try:
                self.assertEqual(app._resolve_version(), "9.9.9")
            finally:
                os.environ.pop("ETHOS_PACKAGE_DIR", None)
            # Without installed copy repo manifest wins in dev.
            self.assertEqual(
                app._resolve_version(),
                json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))["version"],
            )


if __name__ == "__main__":
    unittest.main()
