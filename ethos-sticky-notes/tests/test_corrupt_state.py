#!/usr/bin/env python3
"""Regression tests for ethos-packages#217 — corrupt store quarantine.

Before #217 a damaged ``notes.json`` was silently dropped ("store unreadable,
starting empty") and the next ``_save`` overwrote it, losing every user note
with only a stderr line as evidence. The service now quarantines the damaged
file as ``notes.json.corrupt-<stamp>`` before starting fresh (pattern:
ethos-books ``_load`` / vmm ``store.read``), so the data stays recoverable.

Run from the repository root:

    python -m unittest discover -s ethos-sticky-notes/tests -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVICE = ROOT / "server" / "main.py"


def _load_service(data_dir: Path, core_dir: Path):
    """Import the service module against a throwaway data directory.

    ``push.py`` reads ``ETHOS_PACKAGE_DATA_DIR`` at import time and lands in
    ``sys.modules``; restore the pre-import state afterwards so other test
    modules get a fresh push bound to their own data dir (test isolation).
    """
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = str(data_dir)
    os.environ["ETHOS_CORE_DATA_DIR"] = str(core_dir)
    os.environ["ETHOS_PACKAGE_PORT"] = "0"
    had_push = "push" in sys.modules
    spec = importlib.util.spec_from_file_location("sticky_corrupt_test", SERVICE)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    if not had_push:
        sys.modules.pop("push", None)
    return mod


class CorruptStoreQuarantineTest(unittest.TestCase):
    def setUp(self) -> None:
        self.data = Path(tempfile.mkdtemp(prefix="sn-corrupt-data-"))
        self.core = Path(tempfile.mkdtemp(prefix="sn-corrupt-core-"))
        self.addCleanup(shutil.rmtree, self.data, ignore_errors=True)
        self.addCleanup(shutil.rmtree, self.core, ignore_errors=True)

    def _quarantined(self) -> list[str]:
        return sorted(p.name for p in self.data.iterdir() if ".corrupt-" in p.name)

    def test_unreadable_store_is_quarantined_not_overwritten(self) -> None:
        store = self.data / "notes.json"
        broken = "{not json at all"
        store.write_text(broken, encoding="utf-8")
        mod = _load_service(self.data, self.core)

        loaded = mod._load()
        self.assertEqual(loaded["version"], 2)
        self.assertEqual(loaded["users"], {})

        kept = self._quarantined()
        self.assertEqual(len(kept), 1, "corrupt store must be quarantined once")
        self.assertTrue(kept[0].startswith("notes.json.corrupt-"))
        self.assertEqual((self.data / kept[0]).read_text(encoding="utf-8"), broken)

        # A later save (first note added) must not touch the quarantined file.
        mod._save({"version": 2, "users": {"alice": []}})
        self.assertEqual((self.data / kept[0]).read_text(encoding="utf-8"), broken)
        self.assertTrue(store.exists(), "fresh store is written after quarantine")

    def test_wrong_shape_store_is_quarantined(self) -> None:
        store = self.data / "notes.json"
        store.write_text("[1, 2, 3]", encoding="utf-8")  # valid JSON, wrong shape
        mod = _load_service(self.data, self.core)

        loaded = mod._load()
        self.assertEqual(loaded["users"], {})
        kept = self._quarantined()
        self.assertEqual(len(kept), 1)
        self.assertEqual((self.data / kept[0]).read_text(encoding="utf-8"), "[1, 2, 3]")

    def test_intact_store_loads_unchanged(self) -> None:
        payload = {"version": 2, "users": {"alice": [{"text": "hi", "color": "blue"}]}}
        (self.data / "notes.json").write_text(json.dumps(payload), encoding="utf-8")
        mod = _load_service(self.data, self.core)

        loaded = mod._load()
        self.assertEqual(loaded["users"]["alice"][0]["text"], "hi")
        self.assertEqual(self._quarantined(), [], "intact store must not be quarantined")


if __name__ == "__main__":
    unittest.main()