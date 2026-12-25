#!/usr/bin/env python3
"""Photos ML engine state-batching regression tests (#147).

The engine caches face embeddings, tags and sharpness in state.json. Before
#147 every sharpness cache miss rewrote the whole JSON file, so scoring a
library with N photos did O(N²) serialisation. These tests pin:

* batched saves — every ~25 entries or ~2 s (not one write per photo);
* forced flush at the end of a scan / tag-scan / shutdown;
* ``GET /status`` exposing sharpness_cached, last_sharpness_at and loaded-model
  flags while keeping the existing scan job fields intact.

Runs with stdlib only: when cv2/numpy are not installed on the host, tiny
stub modules are injected before the engine import (the exercise below never
touches real image decoding).
"""

from __future__ import annotations

import importlib
import importlib.util
import json
import os
import sys
import tempfile
import threading
import types
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any
from unittest import mock

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent / "ethos-photos-ml" / "server" / "main.py"


def _install_import_stubs() -> None:
    try:
        importlib.import_module("cv2")
        importlib.import_module("numpy")
        return
    except ImportError:
        pass

    class _CvError(Exception):
        pass

    cv2 = types.ModuleType("cv2")
    setattr(cv2, "__version__", "stub")
    setattr(cv2, "error", _CvError)
    numpy = types.ModuleType("numpy")
    setattr(numpy, "ndarray", object)
    setattr(numpy, "float32", float)
    setattr(numpy, "float64", float)
    setattr(numpy, "uint8", int)
    setattr(numpy, "stack", lambda values: list(values))
    sys.modules.setdefault("cv2", cv2)
    sys.modules.setdefault("numpy", numpy)


class PhotosMlStateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="photos-ml-test-")
        self.addCleanup(self.tmp.cleanup)
        _install_import_stubs()
        os.environ["ETHOS_PACKAGE_DATA_DIR"] = self.tmp.name
        spec = importlib.util.spec_from_file_location("photos_ml_main_test", ENGINE)
        assert spec and spec.loader
        self.main: Any = importlib.util.module_from_spec(spec)
        sys.modules["photos_ml_main_test"] = self.main
        spec.loader.exec_module(self.main)
        setattr(self.main, "DATA_DIR", self.tmp.name)
        setattr(self.main, "STATE_PATH", os.path.join(self.tmp.name, "state.json"))
        setattr(self.main, "_state", {"version": 3, "images": {}, "tags": {}, "sharpness": {}})
        setattr(self.main, "_state_dirty", 0)
        setattr(self.main, "_last_state_save", self.main.time.monotonic())
        self.main._job.update({"state": "idle", "processed": 0, "total": 0,
                               "last_run_at": None, "last_error": None})
        self.main._tag_job.update({"state": "idle", "processed": 0, "total": 0,
                                   "last_run_at": None, "last_error": None})

    def _saved_state(self) -> dict:
        with open(self.main.STATE_PATH, encoding="utf-8") as handle:
            return json.load(handle)

    def test_batch_threshold_and_force_flush(self) -> None:
        calls = []
        orig = self.main._save_state

        def spy() -> bool:
            calls.append(1)
            return orig()

        with mock.patch.object(self.main, "_save_state", side_effect=spy):
            self.main.STATE_SAVE_EVERY = 5
            self.main.STATE_SAVE_INTERVAL = 1000.0
            for _ in range(4):
                self.main._mark_state_dirty()
                self.assertFalse(self.main._maybe_save_state())
            self.assertEqual(calls, [], "below threshold and interval must not write")
            self.main._mark_state_dirty()
            self.assertTrue(self.main._maybe_save_state())
            self.assertEqual(len(calls), 1, "5 dirty entries trigger one batched save")
            self.assertTrue(self.main._maybe_save_state(force=True), "force always flushes")
            self.assertEqual(len(calls), 2)
            self.assertTrue(os.path.isfile(self.main.STATE_PATH))

    def test_sharpness_batch_not_per_photo(self) -> None:
        calls = []
        orig = self.main._save_state

        def spy() -> bool:
            calls.append(1)
            return orig()

        paths = []
        for i in range(30):
            path = os.path.join(self.tmp.name, f"img-{i}.jpg")
            Path(path).write_bytes(b"x")
            paths.append(path)

        with mock.patch.object(self.main, "_save_state", side_effect=spy), \
                mock.patch.object(self.main, "_sharpness_image", return_value=42.0):
            self.main.STATE_SAVE_EVERY = 25
            self.main.STATE_SAVE_INTERVAL = 1000.0
            for path in paths[:5]:
                status, payload = self.main._sharpness_for_path(path)
                self.assertEqual(status, 200)
                self.assertFalse(payload["cached"])
            self.assertEqual(calls, [], "no state.json write per photo")
            for path in paths[5:25]:
                self.main._sharpness_for_path(path)
            self.assertEqual(len(calls), 1, "25th new entry triggers one batch save")
            for path in paths[25:]:
                self.main._sharpness_for_path(path)
            self.assertEqual(len(calls), 1, "next 5 entries stay batched")
            self.assertEqual(len(self._saved_state()["sharpness"]), 25)
            self.main._maybe_save_state(force=True)
            self.assertEqual(len(calls), 2, "force flush persists the remainder")
            self.assertEqual(len(self._saved_state()["sharpness"]), 30)

    def test_run_scan_saves_periodically_and_flushes(self) -> None:
        paths = []
        for i in range(27):
            path = os.path.join(self.tmp.name, f"scan-{i}.jpg")
            Path(path).write_bytes(b"x")
            paths.append(path)
        calls = []
        orig = self.main._save_state

        def spy() -> bool:
            calls.append(1)
            return orig()

        with mock.patch.object(self.main, "_ensure_models", lambda: None), \
                mock.patch.object(self.main, "_embed_image", lambda path: []), \
                mock.patch.object(self.main, "_build_clusters", lambda images: ([], 0)), \
                mock.patch.object(self.main, "_save_state", side_effect=spy):
            self.main.STATE_SAVE_EVERY = 5
            self.main.STATE_SAVE_INTERVAL = 1000.0
            self.main._run_scan(paths)
        self.assertGreaterEqual(len(calls), 2, "periodic saves + final flush")
        self.assertLess(len(calls), len(paths), "must not save once per photo")
        saved = self._saved_state()
        self.assertEqual(len(saved["images"]), 27)
        self.assertEqual(self.main._job["state"], "idle")

    def test_status_exposes_sharpness_and_models(self) -> None:
        self.main._state["images"] = {"a": {}, "b": {}}
        self.main._state["sharpness"] = {
            "a": {"key": "1", "sharpness": 10.0, "blurry": True, "computed_at": 100.0},
            "b": {"key": "2", "sharpness": 90.0, "blurry": False, "computed_at": 200.0},
        }
        self.main._job.update({"state": "scanning", "processed": 1, "total": 2})
        server = ThreadingHTTPServer(("127.0.0.1", 0), self.main.Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/status", timeout=5) as resp:
                data = json.load(resp)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
        self.assertEqual(data["state"], "scanning")
        self.assertEqual(data["processed"], 1)
        self.assertEqual(data["total"], 2)
        self.assertEqual(data["images"], 2)
        self.assertEqual(data["sharpness_cached"], 2)
        self.assertEqual(data["last_sharpness_at"], 200.0)
        self.assertIn("models_loaded", data)
        self.assertIn("tagger_loaded", data)
        self.assertIn("tags", data)
        self.assertIn("tagged_images", data)

    def test_new_scan_clears_last_error(self) -> None:
        self.main._job["last_error"] = "boom"
        status, _body = self.main._start_scan([])
        self.assertEqual(status, 202)
        self.assertIsNone(self.main._job["last_error"])
        # Drain the worker thread if it is still running.
        for _ in range(50):
            if self.main._job["state"] == "idle":
                break
            self.main.time.sleep(0.01)


class PhotosMlCorruptStateTests(unittest.TestCase):
    """#217 — a corrupt state.json is quarantined before the fresh start.

    The ML cache is rebuildable, but a full rescan + re-embedding is costly, so
    a damaged file is kept as ``state.json.corrupt-<stamp>`` (pattern:
    ethos-books ``_load`` / vmm ``store.read``) instead of being overwritten.
    """

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="photos-ml-corrupt-")
        self.addCleanup(self.tmp.cleanup)
        _install_import_stubs()
        os.environ["ETHOS_PACKAGE_DATA_DIR"] = self.tmp.name
        spec = importlib.util.spec_from_file_location("photos_ml_corrupt_test", ENGINE)
        assert spec and spec.loader
        self.main: Any = importlib.util.module_from_spec(spec)
        sys.modules["photos_ml_corrupt_test"] = self.main
        spec.loader.exec_module(self.main)
        setattr(self.main, "DATA_DIR", self.tmp.name)
        setattr(self.main, "STATE_PATH", os.path.join(self.tmp.name, "state.json"))
        setattr(self.main, "_state", {"version": 3, "images": {}, "tags": {}, "sharpness": {}})

    def _quarantined(self) -> list[str]:
        return sorted(name for name in os.listdir(self.tmp.name) if ".corrupt-" in name)

    def test_unreadable_state_is_quarantined_not_overwritten(self) -> None:
        path = self.main.STATE_PATH
        broken = "{not json at all"
        Path(path).write_text(broken, encoding="utf-8")

        self.main._load_state()

        kept = self._quarantined()
        self.assertEqual(len(kept), 1, "corrupt state must be quarantined once")
        self.assertTrue(kept[0].startswith("state.json.corrupt-"))
        self.assertEqual(Path(os.path.join(self.tmp.name, kept[0])).read_text(encoding="utf-8"), broken)
        self.assertEqual(self.main._state,
                         {"version": 3, "images": {}, "tags": {}, "sharpness": {}})

        # A later save writes a fresh state.json and leaves the quarantine alone.
        self.assertTrue(self.main._save_state())
        with open(path, encoding="utf-8") as handle:
            self.assertEqual(json.load(handle), self.main._state)
        self.assertEqual(Path(os.path.join(self.tmp.name, kept[0])).read_text(encoding="utf-8"), broken)

    def test_wrong_shape_state_is_quarantined(self) -> None:
        payload = json.dumps({"version": 3, "images": "nope"})
        Path(self.main.STATE_PATH).write_text(payload, encoding="utf-8")

        self.main._load_state()

        kept = self._quarantined()
        self.assertEqual(len(kept), 1)
        self.assertEqual(Path(os.path.join(self.tmp.name, kept[0])).read_text(encoding="utf-8"), payload)
        self.assertEqual(self.main._state["images"], {})

    def test_intact_state_loads_unchanged(self) -> None:
        payload = {"version": 3, "images": {"a.jpg": {"faces": []}},
                   "tags": {"a.jpg": ["cat"]}, "sharpness": {}}
        Path(self.main.STATE_PATH).write_text(json.dumps(payload), encoding="utf-8")

        self.main._load_state()

        self.assertEqual(sorted(self.main._state["images"]), ["a.jpg"])
        self.assertEqual(self.main._state["tags"], {"a.jpg": ["cat"]})
        self.assertEqual(self._quarantined(), [], "intact state must not be quarantined")


if __name__ == "__main__":
    unittest.main()
