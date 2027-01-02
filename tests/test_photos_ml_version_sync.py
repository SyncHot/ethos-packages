#!/usr/bin/env python3
"""Regression guard for ethos-packages#658 (ethos-photos-ml version sync)."""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "ethos-photos-ml"


def _load_main():
    # Mock cv2 and numpy to avoid missing packages in test env
    import sys
    if "cv2" not in sys.modules:
        class DummyCv2:
            pass
        sys.modules["cv2"] = DummyCv2()  # type: ignore[assignment]
    if "numpy" not in sys.modules:
        class DummyNumpy:
            ndarray = object
        sys.modules["numpy"] = DummyNumpy()  # type: ignore[assignment]
    spec = importlib.util.spec_from_file_location(
        "photos_ml_main", PKG / "server" / "main.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PhotosMLVersionSyncTest(unittest.TestCase):
    def test_tool_version_matches_manifest(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        main = _load_main()
        self.assertEqual(
            main.TOOL_VERSION,
            manifest["version"],
            "TOOL_VERSION must equal manifest version — /health and Server header report it",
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
            self.assertEqual(
                main._resolve_version(),
                json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))["version"],
            )


if __name__ == "__main__":
    unittest.main()
