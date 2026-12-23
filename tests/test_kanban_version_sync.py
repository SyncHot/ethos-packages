#!/usr/bin/env python3
"""Regression guard for ethos-packages#127 (audit #18 F-01).

``ethos-kanban/server/main.py`` hardcoded ``TOOL_VERSION = "1.0.0"`` while the
manifest moved to 1.0.4+ — so ``GET /health`` and the ``Server:
EthosKanban/<ver>`` header reported a version matching no shipped artifact.

The fix mirrors ethos-velvet #102: ``_resolve_version()`` reads the version at
startup from the installed manifest copy (``ETHOS_PACKAGE_DIR/ethos-package.json``,
then ``manifest.json``), falling back to the repo manifest in dev and to a
literal only when neither is readable. This test locks ``TOOL_VERSION`` to the
manifest version and covers the installed-copy precedence.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-kanban"


def _load_main():
    spec = importlib.util.spec_from_file_location(
        "ethos_kanban_main", PKG / "server" / "main.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class KanbanVersionSyncTest(unittest.TestCase):
    def test_tool_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        main = _load_main()
        self.assertEqual(
            main.TOOL_VERSION,
            manifest["version"],
            "TOOL_VERSION must equal the manifest version — /health and the "
            "Server header report it (see #127)",
        )

    def test_resolve_version_prefers_installed_copy(self) -> None:
        main = _load_main()
        with tempfile.TemporaryDirectory() as tmp:
            pkg_dir = Path(tmp) / "installed"
            pkg_dir.mkdir()
            (pkg_dir / "ethos-package.json").write_text(
                json.dumps({"version": "9.9.9"}), encoding="utf-8"
            )
            os.environ["ETHOS_PACKAGE_DIR"] = str(pkg_dir)
            try:
                self.assertEqual(main._resolve_version(), "9.9.9")
            finally:
                os.environ.pop("ETHOS_PACKAGE_DIR", None)
            # Without the installed copy the repo manifest wins in dev.
            self.assertEqual(
                main._resolve_version(),
                json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))["version"],
            )


if __name__ == "__main__":
    unittest.main()
