#!/usr/bin/env python3
"""Regression tests for ethos-packages#217 — kanban corrupt store quarantine.

Before #217 a damaged ``boards.json`` was silently dropped ("store unreadable,
reseeding") and the reseed save overwrote it, losing every board with only a
stderr line as evidence. The service now quarantines the damaged file as
``boards.json.corrupt-<stamp>`` before reseeding (pattern: ethos-books
``_load`` / vmm ``store.read``), so the data stays recoverable.

ethos-kanban has no package-local tests directory, so this guard lives in the
repo-root suite next to the other kanban guards.

Run from the repo root:

    python3 -m unittest tests.test_kanban_corrupt_state -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SERVICE = REPO / "ethos-kanban" / "server" / "main.py"


def _load_service(data_dir: Path, core_dir: Path):
    """Import the kanban service module against a throwaway data directory."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = str(data_dir)
    os.environ["ETHOS_CORE_DATA_DIR"] = str(core_dir)
    spec = importlib.util.spec_from_file_location("kanban_corrupt_test", SERVICE)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class KanbanCorruptStoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self.data = Path(tempfile.mkdtemp(prefix="kb-corrupt-data-"))
        self.core = Path(tempfile.mkdtemp(prefix="kb-corrupt-core-"))
        self.addCleanup(shutil.rmtree, self.data, ignore_errors=True)
        self.addCleanup(shutil.rmtree, self.core, ignore_errors=True)

    def _quarantined(self) -> list[str]:
        return sorted(p.name for p in self.data.iterdir() if ".corrupt-" in p.name)

    def test_unreadable_store_is_quarantined_not_overwritten(self) -> None:
        store = self.data / "boards.json"
        broken = "{not json at all"
        store.write_text(broken, encoding="utf-8")
        mod = _load_service(self.data, self.core)

        loaded = mod._load()
        self.assertIsInstance(loaded.get("boards"), list)
        self.assertTrue(loaded["boards"], "reseed provides the tour board")

        kept = self._quarantined()
        self.assertEqual(len(kept), 1, "corrupt store must be quarantined once")
        self.assertTrue(kept[0].startswith("boards.json.corrupt-"))
        self.assertEqual((self.data / kept[0]).read_text(encoding="utf-8"), broken)

        # A later save (board edit) must not touch the quarantined file.
        mod._save({"version": 1, "boards": []})
        self.assertEqual((self.data / kept[0]).read_text(encoding="utf-8"), broken)
        self.assertTrue(store.exists(), "fresh store is written after quarantine")

    def test_wrong_shape_store_is_quarantined(self) -> None:
        store = self.data / "boards.json"
        store.write_text(json.dumps({"version": 1}), encoding="utf-8")  # no boards list
        mod = _load_service(self.data, self.core)

        loaded = mod._load()
        self.assertIsInstance(loaded.get("boards"), list)
        kept = self._quarantined()
        self.assertEqual(len(kept), 1)
        self.assertEqual((self.data / kept[0]).read_text(encoding="utf-8"),
                         '{"version": 1}')

    def test_intact_store_loads_unchanged(self) -> None:
        payload = {"version": 1, "boards": [
            {"id": "board_x", "name": "Mine", "columns": [{"id": "c1", "title": "Do"}]},
        ]}
        (self.data / "boards.json").write_text(json.dumps(payload), encoding="utf-8")
        mod = _load_service(self.data, self.core)

        loaded = mod._load()
        self.assertEqual([b["id"] for b in loaded["boards"]], ["board_x"])
        self.assertEqual(loaded["boards"][0]["columns"][0]["title"], "Do")
        self.assertEqual(self._quarantined(), [], "intact store must not be quarantined")


if __name__ == "__main__":
    unittest.main()