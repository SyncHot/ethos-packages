#!/usr/bin/env python3
"""Regression test for ethos-packages#118.

The VMM container crashed in a restart loop with

    File "/app/engine.py", line 21, in <module>
        import netops
    ModuleNotFoundError: No module named 'netops'

because `vmm/manifest.json` 1.2.9 listed `server/engine.py` in files[] but
omitted `server/netops.py`. The installer only downloads files[] entries, so
the module never reached the NAS. This test keeps every Python module under
`vmm/server/` listed in the manifest.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG = REPO / "vmm"


class VmmManifestFilesTest(unittest.TestCase):
    def test_all_server_modules_are_shipped(self) -> None:
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        shipped = {
            item["path"] if isinstance(item, dict) else item
            for item in manifest.get("files") or []
        }
        want = {
            path.relative_to(PKG).as_posix()
            for path in (PKG / "server").glob("*.py")
        }
        missing = sorted(want - shipped)
        self.assertFalse(
            missing,
            "vmm/manifest.json files[] omits server modules "
            f"{missing} — every file needed at runtime must be listed so the "
            "installer ships it (#118)",
        )


if __name__ == "__main__":
    unittest.main()
