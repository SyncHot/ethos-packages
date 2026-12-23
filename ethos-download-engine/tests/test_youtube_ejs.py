"""Regression tests for ethos-download-engine YouTube extraction options (#139).

Both /resolve and /download must enable EJS (Node runtime + yt-dlp-ejs) and
use the `web_music` -> `web_embedded` player clients; otherwise YouTube
answers LOGIN_REQUIRED ("Sign in to confirm you're not a bot").
"""
from __future__ import annotations

import os
import sys
import tempfile
import threading
import types
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE_DIR = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PACKAGE_DIR, "server"))

try:
    import yt_dlp as _real_yt_dlp  # noqa: F401
except ImportError:
    _fake = types.ModuleType("yt_dlp")
    _ver = types.ModuleType("yt_dlp.version")
    _ver.__version__ = "test"
    _fake.version = _ver
    _fake.YoutubeDL = object  # type: ignore[attr-defined]
    sys.modules["yt_dlp"] = _fake
    sys.modules["yt_dlp.version"] = _ver

import engine  # noqa: E402


class FakeYDL:
    last_opts: dict = {}
    output_path: str = ""

    def __init__(self, opts):
        type(self).last_opts = opts

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def prepare_filename(self, info, **kwargs):
        return "/tmp/fake/video.mp4"

    def extract_info(self, url, download=False):
        if download:
            return {"requested_downloads": [{"filepath": type(self).output_path}]}
        return {
            "id": "W3q8Od5qJio",
            "title": "Test Video",
            "extractor": "youtube",
            "duration": 212,
            "protocol": "https",
            "url": "https://media.example/video.mp4",
            "ext": "mp4",
            "formats": [{
                "format_id": "18", "ext": "mp4", "protocol": "https",
                "vcodec": "avc1", "acodec": "mp4a", "tbr": 336,
            }],
        }


class YoutubeEjsOptionsTest(unittest.TestCase):
    def test_resolve_passes_ejs_and_youtube_clients(self) -> None:
        with mock.patch.object(engine, "_ydl", lambda opts: FakeYDL(opts)), \
                mock.patch.object(engine, "_node_runtime", return_value={"node": {"path": "/fake/node"}}):
            info = engine.resolve("https://www.youtube.com/watch?v=W3q8Od5qJio")
        self.assertEqual(info["id"], "W3q8Od5qJio")
        opts = FakeYDL.last_opts
        self.assertEqual(opts["js_runtimes"], {"node": {"path": "/fake/node"}})
        clients = opts["extractor_args"]["youtube"]["player_client"]
        self.assertEqual(clients[:2], ["web_music", "web_embedded"])

    def test_download_passes_ejs_and_youtube_clients(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "video.mp4")
            with open(path, "wb") as fh:
                fh.write(b"fake video")
            FakeYDL.output_path = path
            record = {
                "id": "dl1", "url": "https://www.youtube.com/watch?v=W3q8Od5qJio",
                "dir": tmp, "stem": "video", "status": "queued",
                "created": 0.0, "downloaded_bytes": 0, "total_bytes": None,
                "speed": None, "eta": None, "path": None, "size": None,
                "error": None, "_cancel": threading.Event(),
            }
            with mock.patch.object(engine, "_ydl", lambda opts: FakeYDL(opts)), \
                    mock.patch.object(engine, "_node_runtime", return_value={"node": {"path": "/fake/node"}}), \
                    mock.patch.object(engine, "ffmpeg_available", return_value=True):
                engine._run_download(record)
            opts = FakeYDL.last_opts
            self.assertEqual(opts["js_runtimes"], {"node": {"path": "/fake/node"}})
            self.assertEqual(opts["extractor_args"]["youtube"]["player_client"][:2], ["web_music", "web_embedded"])
            self.assertEqual(record["status"], "finished")


if __name__ == "__main__":
    unittest.main()
