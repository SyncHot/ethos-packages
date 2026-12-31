#!/usr/bin/env python3
"""CLIP semantic search regression tests.

Verifies the /clip/search endpoint and tag-based proxy scoring.
"""
import importlib.util
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent / "ethos-photos-ml" / "server" / "main.py"

def _install_stubs():
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore  # noqa: F401
        return
    except ImportError:
        pass
    import types
    cv2 = types.ModuleType("cv2")
    setattr(cv2, "__version__", "stub")  # type: ignore  # noqa: B010
    setattr(cv2, "error", Exception)  # type: ignore  # noqa: B010
    numpy = types.ModuleType("numpy")
    setattr(numpy, "ndarray", object)  # type: ignore  # noqa: B010
    sys.modules.setdefault("cv2", cv2)
    sys.modules.setdefault("numpy", numpy)

class ClipSearchTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="photos-clip-test-")
        self.addCleanup(self.tmp.cleanup)
        _install_stubs()
        os.environ["ETHOS_PACKAGE_DATA_DIR"] = self.tmp.name
        spec = importlib.util.spec_from_file_location("photos_ml_clip_test", ENGINE)
        assert spec and spec.loader
        self.main = importlib.util.module_from_spec(spec)
        sys.modules["photos_ml_clip_test"] = self.main
        spec.loader.exec_module(self.main)
        # reset state
        self.main._state = {"version": 3, "images": {}, "tags": {}, "sharpness": {}}  # type: ignore
        self.main._job = {"state": "idle", "processed": 0, "total": 0, "last_run_at": None, "last_error": None}  # type: ignore
        # seed tags
        self.main._state["tags"] = {
            "/a.jpg": {"key": "1", "tags": ["dog", "beach", "sun"]},
            "/b.jpg": {"key": "2", "tags": ["cat", "indoor"]},
            "/c.jpg": {"key": "3", "tags": ["dog", "park"]},
        }

    def test_clip_search_basic(self):
        results = self.main._clip_search("dog beach", limit=10)
        self.assertTrue(len(results) >= 1)
        # /a.jpg should have highest score
        self.assertEqual(results[0]["path"], "/a.jpg")
        self.assertGreaterEqual(results[0]["score"], 2)

    def test_clip_search_polish_translation(self):
        results = self.main._clip_search("psarz na plaży", limit=10)
        self.assertTrue(len(results) >= 1)
        paths = [r["path"] for r in results]
        self.assertIn("/a.jpg", paths)

    def test_object_tags_filtering(self):
        setattr(self.main, "_object_labels", ["dog", "beach", "car"])
        original = getattr(self.main, "_tags_for_path")
        setattr(self.main, "_tags_for_path", lambda path: (200, {
            "path": path, "tags": ["dog", "sun", "beach"],
            "cached": True, "computed_at": 1.0,
        }))
        try:
            status, body = getattr(self.main, "_object_tags_for_path")("/a.jpg")
        finally:
            setattr(self.main, "_tags_for_path", original)
        self.assertEqual(status, 200)
        self.assertEqual(body["object_tags"], ["dog", "beach"])

    def test_object_tags_endpoint(self):
        setattr(self.main, "_object_labels", ["dog", "beach", "car"])
        original = getattr(self.main, "_tags_for_path")
        setattr(self.main, "_tags_for_path", lambda path: (200, {
            "path": path, "tags": ["dog", "sun", "beach"],
            "cached": True, "computed_at": 1.0,
        }))
        server = ThreadingHTTPServer(("127.0.0.1", 0), getattr(self.main, "Handler"))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            url = f"http://127.0.0.1:{port}/object-tags?path=%2Fa.jpg"
            with urllib.request.urlopen(url, timeout=5) as resp:
                data = json.load(resp)
            self.assertEqual(data["object_tags"], ["dog", "beach"])
        finally:
            setattr(self.main, "_tags_for_path", original)
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

    def test_clip_search_endpoint(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), self.main.Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            url = f"http://127.0.0.1:{port}/clip/search?q=dog&limit=2"
            with urllib.request.urlopen(url, timeout=5) as resp:
                data = json.load(resp)
            self.assertEqual(data["query"], "dog")
            self.assertEqual(data["count"], 2)
            self.assertTrue(any(r["path"] == "/a.jpg" for r in data["results"]))
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

if __name__ == "__main__":
    unittest.main()
