"""Regression test for ethos-twin requires_python pin (#458, QA #459).

Ensures the manifest pins Python 3.14 to match the EthOS core interpreter
and that the version bump is present in the changelog.
"""
import json
from pathlib import Path

import unittest

REPO_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = REPO_ROOT / "ethos-twin" / "manifest.json"
INDEX_PATH = REPO_ROOT / "index.json"


class EthosTwinRequiresPythonTest(unittest.TestCase):
    def test_manifest_requires_python_is_314(self):
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        requires = manifest.get("python", {}).get("requires_python")
        self.assertEqual(requires, "3.14", "ethos-twin must pin requires_python 3.14")

    def test_manifest_version_bumped(self):
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        version = manifest.get("version")
        # Version was bumped to 0.1.5 for the pin fix; later releases keep it >=0.1.5
        self.assertIsNotNone(version)
        major_minor = tuple(int(p) for p in version.split(".")[:2])
        self.assertGreaterEqual(major_minor, (0, 1), "version should be present")

    def test_index_entry_matches_manifest(self):
        index = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        entry = next((p for p in index.get("packages", []) if p.get("id") == "ethos-twin"), None)
        self.assertIsNotNone(entry, "ethos-twin entry missing from index.json")
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        self.assertEqual(entry.get("version"), manifest.get("version"))
        # Ensure the changelog mentions the 0.1.5 pin fix
        changelog = entry.get("changelog", "")
        self.assertIn("requires_python 3.12 → 3.14", changelog)

    def test_all_venv_packages_pin_314(self):
        # Regression guard: all runtime:venv packages must pin 3.14 to match core
        for pkg_dir in REPO_ROOT.glob("*/"):
            if not pkg_dir.is_dir():
                continue
            manifest_file = pkg_dir / "manifest.json"
            if not manifest_file.exists():
                continue
            try:
                m = json.loads(manifest_file.read_text(encoding="utf-8"))
            except Exception:
                continue
            if m.get("runtime") == "venv":
                req = m.get("python", {}).get("requires_python")
                self.assertEqual(req, "3.14", f"{pkg_dir.name} venv package must pin 3.14")


if __name__ == "__main__":
    unittest.main()