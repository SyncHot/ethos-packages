"""Regression tests for ethos-music-engine YouTube extraction options (#138).

yt-dlp 2026.12+ needs the EJS solver (yt-dlp-ejs + a JS runtime) and an
EJS-friendly player client (`web_music` / `web_embedded`); otherwise YouTube
answers LOGIN_REQUIRED ("Sign in to confirm you're not a bot") even with the
latest yt-dlp. A fake yt_dlp module keeps this suite offline.
"""
from __future__ import annotations

import os
import sys
import tempfile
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

    def __init__(self, opts):
        self.opts = opts
        type(self).last_opts = opts

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def extract_info(self, url, download=False):
        return {
            "id": "W3q8Od5qJio",
            "title": "Test Song",
            "uploader": "Test Artist",
            "duration": 212,
            "thumbnail": "https://i.ytimg.com/vi/W3q8Od5qJio/mqdefault.jpg",
            "url": "https://media.example/audio.mp4",
            "ext": "mp4",
        }

    def download(self, urls):
        outtmpl = self.opts["outtmpl"]
        with open(outtmpl.replace("%(ext)s", "m4a"), "wb") as fh:
            fh.write(b"fake audio")


class YoutubeEjsOptionsTest(unittest.TestCase):
    def test_preferred_clients_and_format_fallback(self) -> None:
        self.assertEqual(engine.PLAYER_CLIENTS[:2], ["web_music", "web_embedded"])
        self.assertEqual(engine._client_order()[:2], ["web_music", "web_embedded"])
        self.assertTrue(engine.DOWNLOAD_FORMAT.endswith("/best"))

    def test_node_runtime_detection(self) -> None:
        with mock.patch.object(engine.shutil, "which", side_effect=lambda name: "/fake/node" if name == "node" else None):
            self.assertEqual(engine._node_runtime(), {"node": {"path": "/fake/node"}})

    def test_resolve_passes_ejs_runtime_and_web_music_client(self) -> None:
        with mock.patch.object(engine, "_ydl", lambda opts: FakeYDL(opts)), \
                mock.patch.object(engine, "_node_runtime", return_value={"node": {"path": "/fake/node"}}):
            info = engine.resolve("W3q8Od5qJio", "bestaudio[ext=m4a]/bestaudio/best")
        self.assertEqual(info["id"], "W3q8Od5qJio")
        opts = FakeYDL.last_opts
        self.assertEqual(opts["js_runtimes"], {"node": {"path": "/fake/node"}})
        clients = opts["extractor_args"]["youtube"]["player_client"]
        self.assertEqual(clients[:2], ["web_music", "web_embedded"])

    def test_download_passes_ejs_runtime_and_best_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.object(engine, "_ydl", lambda opts: FakeYDL(opts)), \
                    mock.patch.object(engine, "_node_runtime", return_value={"node": {"path": "/fake/node"}}):
                result = engine.download("W3q8Od5qJio", tmp, "song")
            opts = FakeYDL.last_opts
            self.assertEqual(opts["js_runtimes"], {"node": {"path": "/fake/node"}})
            self.assertEqual(opts["extractor_args"]["youtube"]["player_client"][:2], ["web_music", "web_embedded"])
            self.assertTrue(opts["format"].endswith("/best"))
            self.assertEqual(os.path.basename(result["path"]), "song.m4a")


if __name__ == "__main__":
    unittest.main()
