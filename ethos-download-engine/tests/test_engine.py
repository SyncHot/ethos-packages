#!/usr/bin/env python3
"""Tests for the EthOS Download Engine (ethos-download-engine).

Two layers:

1. **Contract tests with a fake yt-dlp** — the HTTP API, validation, resolve
   mapping, download lifecycle (progress/cancel/error) and registry bounds.
   A fake `yt_dlp` module is injected before the engine import when the real
   one is unavailable, so the suite runs anywhere without network access.
2. **End-to-end with the real yt-dlp** — skipped unless `yt_dlp` is
   importable. Downloads run against a local HTTP file server (the generic
   extractor), so no external network is required.

Run:  python3 -m unittest discover -s ethos-download-engine/tests -v
"""

import http.server
import json
import os
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.error
import urllib.request
from typing import Any, Callable, Optional

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE_DIR = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PACKAGE_DIR, "server"))


# ── fake yt-dlp (installed only when the real module is missing) ─────────────

def _install_fake_yt_dlp() -> None:
    module = types.ModuleType("yt_dlp")
    setattr(module, "version", types.SimpleNamespace(__version__="2026.10.26-fake"))

    class FakeYoutubeDL:  # pragma: no cover — behaviour lives in the tests
        def __init__(self, opts):
            self.opts = opts

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def prepare_filename(self, info_dict, **kwargs):
            return "/tmp/fake/Fake Title [abc123].mp4"

        def extract_info(self, url, download=False):
            return {}

    setattr(module, "YoutubeDL", FakeYoutubeDL)
    sys.modules["yt_dlp"] = module


try:  # real yt-dlp when available (e2e layer); fake otherwise
    import yt_dlp as _REAL_YT_DLP  # noqa: F401

    HAVE_REAL_YTDLP = True
except ImportError:
    HAVE_REAL_YTDLP = False
    _install_fake_yt_dlp()

import engine  # noqa: E402  (module lives in ../server; sys.path set above)
# pyright: reportMissingImports=false


# ── helpers ──────────────────────────────────────────────────────────────────

def _free_port() -> int:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _wait_for(predicate, timeout: float = 10.0, interval: float = 0.02) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return predicate()


class QuietHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # Engine 4xx/5xx replies are part of the contract; socket noise is not.
        pass


class QuietEngineHandler(engine.Handler):
    def log_message(self, format, *args):  # silence
        pass


class EngineHTTP:
    """Runs the engine's HTTP layer (Handler) on an ephemeral loopback port."""

    def __init__(self):
        self.port = _free_port()
        # pyright: ignore[reportArgumentType] — typeshed limitation for
        # http.server handler classes; runtime behaviour is covered by tests.
        self.server = QuietHTTPServer(("127.0.0.1", self.port), QuietEngineHandler)  # pyright: ignore[reportArgumentType]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()

    def url(self, path: str) -> str:
        return f"http://127.0.0.1:{self.port}{path}"

    def get(self, path: str):
        try:
            with urllib.request.urlopen(self.url(path), timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode())

    def post(self, path: str, payload: dict, raw: bytes | None = None):
        data = raw if raw is not None else json.dumps(payload).encode()
        request = urllib.request.Request(
            self.url(path), data=data, headers={"Content-Type": "application/json"}
        )
        try:
            with urllib.request.urlopen(request, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode())


class FakeScript:
    """Per-test behaviour for the fake YoutubeDL (patched onto engine._ydl)."""

    def __init__(self):
        self.info: dict[str, Any] = {}
        self.resolve_error: Optional[Exception] = None
        self.download_fn: Optional[Callable[[Any, str], dict]] = None
        self.calls: list[dict] = []

    def factory(self, opts):
        script = self

        class FakeYoutubeDL:
            def __init__(self, o):
                self.opts = o

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def prepare_filename(self, info_dict, **kwargs):
                return "/tmp/fake/Fake Title [abc123].mp4"

            def extract_info(self, url, download=False):
                script.calls.append({"url": url, "download": download, "opts": self.opts})
                if download:
                    if script.download_fn is not None:
                        return script.download_fn(FakeYoutubeDL(self.opts), url)
                    return {}
                if script.resolve_error is not None:
                    raise script.resolve_error
                return dict(script.info)

        return FakeYoutubeDL(opts)


SAMPLE_INFO = {
    "id": "abc123",
    "title": "Fake Title",
    "extractor": "YouTube",
    "duration": 212,
    "is_live": False,
    "thumbnail": "https://example.invalid/t.jpg",
    "ext": "mp4",
    "filesize": 1234,
    "formats": [
        {"format_id": "18", "ext": "mp4", "protocol": "https", "vcodec": "vp9",
         "acodec": "opus", "tbr": 500, "width": 640, "height": 360, "url": "https://example.invalid/direct"},
        {"format_id": "248", "ext": "webm", "protocol": "https", "vcodec": "vp9",
         "acodec": "none", "tbr": 100, "width": 1280, "height": 720, "url": "https://example.invalid/video"},
        {"format_id": "140", "ext": "m4a", "protocol": "https", "vcodec": "none",
         "acodec": "aac", "tbr": 128, "url": "https://example.invalid/audio"},
    ],
}


class EngineTestCase(unittest.TestCase):
    def setUp(self):
        engine._downloads.clear()
        self._saved_ydl = engine._ydl
        self.script = FakeScript()
        engine._ydl = self.script.factory

    def tearDown(self):
        engine._ydl = self._saved_ydl
        engine._downloads.clear()


# ── pure helpers ─────────────────────────────────────────────────────────────

class TestHelpers(unittest.TestCase):
    def test_clean_stem_strips_directories_and_percent(self):
        self.assertEqual(engine._clean_stem("../../etc/passwd"), "passwd")
        self.assertEqual(engine._clean_stem("%(title)s"), "(title)s")
        self.assertEqual(engine._clean_stem("  my song  "), "my song")
        self.assertEqual(engine._clean_stem(""), "")
        self.assertLessEqual(len(engine._clean_stem("x" * 400)), 150)

    def test_contained_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            inner = os.path.join(tmp, "a.bin")
            open(inner, "wb").write(b"x")
            self.assertTrue(engine._contained_in(tmp, inner))
            self.assertFalse(engine._contained_in(tmp, "/etc/passwd"))
            outside = os.path.join(os.path.dirname(tmp), "escaped.bin")
            self.assertFalse(engine._contained_in(tmp, outside))

    def test_best_direct_prefers_progressive_and_bitrate(self):
        direct = engine._best_direct(SAMPLE_INFO)
        self.assertEqual(direct["format_id"], "18")  # only progressive format
        self.assertIsNone(engine._best_direct({"formats": []}))
        video_only = {"formats": [SAMPLE_INFO["formats"][1]]}
        self.assertEqual(engine._best_direct(video_only)["format_id"], "248")

    def test_first_entry_collapses_playlist(self):
        playlist = {"_type": "playlist", "entries": [None, {"id": "first"}, {"id": "second"}]}
        self.assertEqual(engine._first_entry(playlist)["id"], "first")
        self.assertEqual(engine._first_entry({"id": "solo"})["id"], "solo")

    def test_validate_url(self):
        self.assertEqual(engine._validate_url(" https://example.invalid/a "), "https://example.invalid/a")
        for bad in ("", "ftp://example.invalid/x", "file:///etc/passwd", "magnet:?xt=x"):
            with self.assertRaises(ValueError):
                engine._validate_url(bad)

    def test_validate_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(engine._validate_dir(tmp), os.path.abspath(tmp))
            for bad in ("", "relative/dir", "/nonexistent-ethos-test-dir"):
                with self.assertRaises(ValueError):
                    engine._validate_dir(bad)

    def test_prune_drops_oldest_finished(self):
        now = time.time()
        for i in range(engine.MAX_TRACKED + 5):
            engine._downloads[f"id{i}"] = {
                "id": f"id{i}", "url": "https://example.invalid", "dir": "/tmp", "stem": "",
                "status": "finished" if i % 2 == 0 else "downloading",
                "created": now + i, "downloaded_bytes": 0, "total_bytes": None,
                "speed": None, "eta": None, "path": None, "size": None, "error": None,
                "_cancel": threading.Event(),
            }
        engine._prune_locked()
        self.assertLessEqual(len(engine._downloads), engine.MAX_TRACKED)
        # running downloads are never pruned
        self.assertIn("id1", engine._downloads)


# ── resolve mapping ──────────────────────────────────────────────────────────

class TestResolve(EngineTestCase):
    def test_resolve_maps_formats_and_direct(self):
        self.script.info = dict(SAMPLE_INFO)
        result = engine.resolve("https://example.invalid/watch")
        self.assertTrue(result["direct"])
        self.assertEqual(result["url"], "https://example.invalid/direct")
        self.assertEqual(result["ext"], "mp4")
        self.assertEqual(result["title"], "Fake Title")
        self.assertEqual(result["filename"], "Fake Title [abc123].mp4")
        self.assertEqual(len(result["formats"]), 3)
        self.assertNotIn("url", result["formats"][0])  # no raw URLs in the list view

    def test_resolve_generic_direct_file_falls_back_to_info_url(self):
        self.script.info = {"id": "probe", "title": "probe", "extractor": "generic",
                            "protocol": "http", "url": "https://example.invalid/file.bin",
                            "formats": []}
        result = engine.resolve("https://example.invalid/file.bin")
        self.assertTrue(result["direct"])
        self.assertEqual(result["url"], "https://example.invalid/file.bin")

    def test_resolve_no_direct(self):
        self.script.info = {"id": "x", "title": "x", "formats": [
            {"format_id": "hls", "protocol": "m3u8_native", "url": "https://example.invalid/x.m3u8"}]}
        result = engine.resolve("https://example.invalid/page")
        self.assertFalse(result["direct"])
        self.assertEqual(result["url"], "")

    def test_resolve_extractor_error_propagates(self):
        self.script.resolve_error = RuntimeError("unsupported URL")
        with self.assertRaises(RuntimeError):
            engine.resolve("https://example.invalid/x")


# ── download lifecycle (fake yt-dlp) ─────────────────────────────────────────

class TestDownloadLifecycle(EngineTestCase):
    def _finished_download(self, dest: str, name: str = "file.mp4", payload: bytes = b"x" * 1024):
        path = os.path.join(dest, name)

        def download_fn(ydl, url):
            hooks = ydl.opts.get("progress_hooks") or []
            if hooks:
                hooks[0]({"status": "downloading", "downloaded_bytes": 512,
                          "total_bytes": len(payload), "speed": 100.0, "eta": 5})
            with open(path, "wb") as fh:
                fh.write(payload)
            if hooks:
                hooks[0]({"status": "finished", "downloaded_bytes": len(payload),
                          "total_bytes": len(payload)})
            return {"requested_downloads": [{"filepath": path}]}

        self.script.download_fn = download_fn
        return path

    def test_start_download_happy_path(self):
        with tempfile.TemporaryDirectory() as dest:
            path = self._finished_download(dest)
            result = engine.start_download("https://example.invalid/v", dest)
            self.assertIn(result["status"], ("queued", "downloading"))
            self.assertTrue(_wait_for(lambda: engine.get_status(result["id"])["status"] == "finished"))
            final = engine.get_status(result["id"])
            self.assertEqual(final["path"], path)
            self.assertEqual(final["filename"], "file.mp4")
            self.assertEqual(final["size"], 1024)
            self.assertIsNone(final["error"])

    def test_download_error_is_captured(self):
        def download_fn(ydl, url):
            raise RuntimeError("boom")

        self.script.download_fn = download_fn
        with tempfile.TemporaryDirectory() as dest:
            result = engine.start_download("https://example.invalid/v", dest)
            self.assertTrue(_wait_for(lambda: engine.get_status(result["id"])["status"] == "error"))
            snapshot = engine.get_status(result["id"])
            self.assertIn("boom", snapshot["error"])

    def test_cancel_marks_cancelled(self):
        release = threading.Event()

        def download_fn(ydl, url):
            hooks = ydl.opts.get("progress_hooks") or []
            if hooks:
                hooks[0]({"status": "downloading", "downloaded_bytes": 10, "total_bytes": 100})
            release.wait(timeout=5)
            if hooks:
                hooks[0]({"status": "downloading", "downloaded_bytes": 20, "total_bytes": 100})
            return {}

        self.script.download_fn = download_fn
        with tempfile.TemporaryDirectory() as dest:
            result = engine.start_download("https://example.invalid/v", dest)
            self.assertTrue(_wait_for(lambda: engine.get_status(result["id"])["downloaded_bytes"] == 10))
            snapshot = engine.cancel_download(result["id"])
            self.assertIsNotNone(snapshot)
            release.set()
            self.assertTrue(_wait_for(lambda: engine.get_status(result["id"])["status"] == "cancelled"))

    def test_cancel_unknown_id(self):
        self.assertIsNone(engine.cancel_download("nope"))

    def test_escape_outside_dir_is_refused(self):
        with tempfile.TemporaryDirectory() as dest:
            outside = os.path.join(tempfile.gettempdir(), "ethos-escape-test.bin")

            def download_fn(ydl, url):
                with open(outside, "wb") as fh:
                    fh.write(b"escaped")
                return {"requested_downloads": [{"filepath": outside}]}

            self.script.download_fn = download_fn
            try:
                result = engine.start_download("https://example.invalid/v", dest)
                self.assertTrue(_wait_for(lambda: engine.get_status(result["id"])["status"] == "error"))
                snapshot = engine.get_status(result["id"])
                self.assertIn("escaped the target directory", snapshot["error"])
            finally:
                if os.path.exists(outside):
                    os.unlink(outside)

    def test_missing_produced_file_is_error(self):
        self.script.download_fn = lambda ydl, url: {}
        with tempfile.TemporaryDirectory() as dest:
            result = engine.start_download("https://example.invalid/v", dest)
            self.assertTrue(_wait_for(lambda: engine.get_status(result["id"])["status"] == "error"))

    def test_stem_reaches_outtmpl_sanitized(self):
        with tempfile.TemporaryDirectory() as dest:
            self._finished_download(dest, name="my song.mp4")
            engine.start_download("https://example.invalid/v", dest, stem="../../my song")
            self.assertTrue(_wait_for(lambda: len(self.script.calls) == 1))
            outtmpl = self.script.calls[0]["opts"]["outtmpl"]
            self.assertIn(os.path.join(dest, "my song.%(ext)s"), outtmpl)

    def test_default_outtmpl_when_no_stem(self):
        with tempfile.TemporaryDirectory() as dest:
            self._finished_download(dest)
            engine.start_download("https://example.invalid/v", dest)
            self.assertTrue(_wait_for(lambda: len(self.script.calls) == 1))
            outtmpl = self.script.calls[0]["opts"]["outtmpl"]
            self.assertIn(engine.DEFAULT_OUTTMPL, outtmpl)

    def test_format_selection_depends_on_ffmpeg(self):
        with tempfile.TemporaryDirectory() as dest:
            self._finished_download(dest)
            engine.start_download("https://example.invalid/v", dest)
            self.assertTrue(_wait_for(lambda: len(self.script.calls) == 1))
            fmt = self.script.calls[0]["opts"]["format"]
            if engine.ffmpeg_available():
                self.assertIn("bestvideo*+bestaudio", fmt)
            else:
                self.assertNotIn("+", fmt)


# ── concurrency limit + stall guards (#208) ──────────────────────────────────

class TestConcurrencyAndStall(EngineTestCase):
    def _blocking_download(self, timeout: float = 10.0):
        """download_fn that blocks until released and reports no progress."""
        release = threading.Event()

        def download_fn(ydl, url):
            release.wait(timeout=timeout)
            return {}

        self.script.download_fn = download_fn
        return release

    def test_concurrency_limit_queues_surplus(self):
        release = self._blocking_download()
        total = engine.MAX_CONCURRENT_DOWNLOADS + 2
        with tempfile.TemporaryDirectory() as dest:
            ids = [engine.start_download(f"https://example.invalid/v{i}", dest)["id"]
                   for i in range(total)]
            # Every worker blocks inside extract_info, so exactly MAX calls can
            # be in flight; the surplus must stay queued, never start a thread.
            self.assertTrue(_wait_for(
                lambda: len(self.script.calls) >= engine.MAX_CONCURRENT_DOWNLOADS, timeout=5))
            self.assertEqual(len(self.script.calls), engine.MAX_CONCURRENT_DOWNLOADS)
            for download_id in ids[engine.MAX_CONCURRENT_DOWNLOADS:]:
                self.assertEqual(engine.get_status(download_id)["status"], "queued")
            release.set()
            self.assertTrue(_wait_for(
                lambda: all(engine.get_status(i)["status"] in ("error", "finished")
                            for i in ids), timeout=10))

    def test_cancel_queued_download_skips_execution(self):
        release = self._blocking_download()
        urls = [f"https://example.invalid/v{i}"
                for i in range(engine.MAX_CONCURRENT_DOWNLOADS + 1)]
        with tempfile.TemporaryDirectory() as dest:
            ids = [engine.start_download(u, dest)["id"] for u in urls]
            queued_id = ids[-1]
            self.assertTrue(_wait_for(
                lambda: len(self.script.calls) >= engine.MAX_CONCURRENT_DOWNLOADS, timeout=5))
            snapshot = engine.cancel_download(queued_id)
            self.assertIsNotNone(snapshot)
            release.set()
            self.assertTrue(_wait_for(
                lambda: all(engine.get_status(i)["status"] in ("error", "finished", "cancelled")
                            for i in ids), timeout=10))
            self.assertEqual(engine.get_status(queued_id)["status"], "cancelled")
            self.assertNotIn(urls[-1], [call["url"] for call in self.script.calls])

    def test_stalled_download_is_settled_with_error(self):
        saved = (engine.STALL_TIMEOUT, engine.WATCHDOG_INTERVAL)
        engine.STALL_TIMEOUT = 0.3
        engine.WATCHDOG_INTERVAL = 0.05
        release = self._blocking_download()
        try:
            with tempfile.TemporaryDirectory() as dest:
                result = engine.start_download("https://example.invalid/stall", dest)
                download_id = result["id"]
                # No progress ticks at all — the watchdog must settle it.
                self.assertTrue(_wait_for(
                    lambda: (engine.get_status(download_id) or {}).get("status") == "error",
                    timeout=10))
                self.assertIn("stalled", engine.get_status(download_id)["error"])
                release.set()
                # The worker returns late; the terminal status must not change.
                self.assertTrue(_wait_for(lambda: engine._download_queue.empty(), timeout=5))
                snapshot = engine.get_status(download_id)
                self.assertEqual(snapshot["status"], "error")
                self.assertIn("stalled", snapshot["error"])
        finally:
            engine.STALL_TIMEOUT, engine.WATCHDOG_INTERVAL = saved

    def test_socket_timeout_reaches_ydl_opts(self):
        self.script.download_fn = lambda ydl, url: {}
        with tempfile.TemporaryDirectory() as dest:
            engine.start_download("https://example.invalid/v", dest)
            self.assertTrue(_wait_for(lambda: len(self.script.calls) == 1, timeout=5))
            self.assertEqual(
                self.script.calls[0]["opts"]["socket_timeout"], engine.DOWNLOAD_SOCKET_TIMEOUT)

    def test_cancel_without_progress_ticks_marks_cancelled(self):
        release = self._blocking_download()
        with tempfile.TemporaryDirectory() as dest:
            result = engine.start_download("https://example.invalid/v", dest)
            download_id = result["id"]
            self.assertTrue(_wait_for(lambda: len(self.script.calls) == 1, timeout=5))
            snapshot = engine.cancel_download(download_id)
            self.assertIsNotNone(snapshot)
            release.set()
            # No progress hook ever fired; the post-extract cancel check settles it.
            self.assertTrue(_wait_for(
                lambda: engine.get_status(download_id)["status"] == "cancelled", timeout=5))


# ── HTTP contract ────────────────────────────────────────────────────────────

class TestHttpApi(EngineTestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = EngineHTTP()
        cls.http.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.http.__exit__(None, None, None)

    def test_health(self):
        status, payload = self.http.get("/health")
        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["version"], engine.TOOL_VERSION)
        self.assertIn("yt_dlp", payload)
        self.assertIsInstance(payload["ffmpeg"], bool)
        self.assertEqual(payload["active"], 0)

    def test_unknown_route(self):
        status, _ = self.http.get("/nope")
        self.assertEqual(status, 404)
        status, _ = self.http.post("/nope", {})
        self.assertEqual(status, 404)

    def test_invalid_json_body(self):
        status, payload = self.http.post("/resolve", {}, raw=b"{not json")
        self.assertEqual(status, 400)
        self.assertIn("invalid JSON", payload["error"])

    def test_non_object_body(self):
        status, _ = self.http.post("/resolve", {}, raw=b"[1,2,3]")
        self.assertEqual(status, 400)

    def test_resolve_via_http(self):
        self.script.info = dict(SAMPLE_INFO)
        status, payload = self.http.post("/resolve", {"url": "https://example.invalid/watch"})
        self.assertEqual(status, 200)
        self.assertTrue(payload["direct"])
        self.assertEqual(payload["title"], "Fake Title")

    def test_resolve_missing_url(self):
        status, payload = self.http.post("/resolve", {})
        self.assertEqual(status, 400)
        self.assertIn("url is required", payload["error"])

    def test_download_validation_via_http(self):
        with tempfile.TemporaryDirectory() as dest:
            status, payload = self.http.post("/download", {"dir": dest})
            self.assertEqual(status, 400)
            self.assertIn("url is required", payload["error"])

            status, payload = self.http.post(
                "/download", {"url": "https://example.invalid/v", "dir": "/nonexistent-ethos-dir"})
            self.assertEqual(status, 400)
            self.assertIn("not a directory", payload["error"])

            status, payload = self.http.post(
                "/download", {"url": "ftp://example.invalid/v", "dir": dest})
            self.assertEqual(status, 400)
            self.assertIn("scheme", payload["error"])

    def test_download_lifecycle_via_http(self):
        with tempfile.TemporaryDirectory() as dest:
            path = os.path.join(dest, "via-http.mp4")

            def download_fn(ydl, url):
                hooks = ydl.opts.get("progress_hooks") or []
                if hooks:
                    hooks[0]({"status": "downloading", "downloaded_bytes": 1,
                              "total_bytes": 2, "speed": 3.0, "eta": 4})
                with open(path, "wb") as fh:
                    fh.write(b"ab")
                if hooks:
                    hooks[0]({"status": "finished", "downloaded_bytes": 2, "total_bytes": 2})
                return {"requested_downloads": [{"filepath": path}]}

            self.script.download_fn = download_fn
            status, payload = self.http.post(
                "/download", {"url": "https://example.invalid/v", "dir": dest})
            self.assertEqual(status, 202)
            download_id = payload["id"]

            self.assertTrue(_wait_for(
                lambda: self.http.get(f"/status?id={download_id}")[1]["status"] == "finished"))
            final = self.http.get(f"/status?id={download_id}")[1]
            self.assertEqual(final["path"], path)
            self.assertEqual(final["size"], 2)

            status, listing = self.http.get("/downloads")
            self.assertEqual(status, 200)
            self.assertEqual(listing["downloads"][0]["id"], download_id)

    def test_status_unknown_id(self):
        status, payload = self.http.get("/status?id=nope")
        self.assertEqual(status, 404)
        self.assertIn("unknown download id", payload["error"])

    def test_cancel_unknown_id(self):
        status, _ = self.http.post("/cancel", {"id": "nope"})
        self.assertEqual(status, 404)

    def test_resolve_error_maps_to_500(self):
        self.script.resolve_error = RuntimeError("extractor exploded")
        status, payload = self.http.post("/resolve", {"url": "https://example.invalid/x"})
        self.assertEqual(status, 500)
        self.assertIn("extractor exploded", payload["error"])


# ── end-to-end with the real yt-dlp (local HTTP server only) ─────────────────

@unittest.skipUnless(HAVE_REAL_YTDLP, "real yt-dlp not importable — contract layer only")
class TestEndToEndRealYtDlp(unittest.TestCase):
    PAYLOAD = bytes(range(256)) * 800  # 200 KiB

    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.mkdtemp(prefix="ethos-download-engine-e2e-")
        with open(os.path.join(cls.root, "sample.bin"), "wb") as fh:
            fh.write(cls.PAYLOAD)

        payload = cls.PAYLOAD

        class FileHandler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, format, *args):  # noqa: A002 — base-class signature
                pass

        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FileHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_address[1]}/sample.bin"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        import shutil

        shutil.rmtree(cls.root, ignore_errors=True)

    def setUp(self):
        engine._downloads.clear()

    def tearDown(self):
        engine._downloads.clear()

    def test_resolve_direct_file(self):
        result = engine.resolve(self.url)
        self.assertTrue(result["direct"], result)
        self.assertEqual(result["url"], self.url)

    def test_download_local_file(self):
        dest = tempfile.mkdtemp(prefix="ethos-dle2e-dest-", dir=self.root)
        result = engine.start_download(self.url, dest)
        download_id = result["id"]
        self.assertTrue(_wait_for(
            lambda: engine.get_status(download_id)["status"] in ("finished", "error"), timeout=30))
        snapshot = engine.get_status(download_id)
        self.assertEqual(snapshot["status"], "finished", snapshot)
        self.assertIsNotNone(snapshot["path"])
        self.assertEqual(snapshot["size"], len(self.PAYLOAD))
        with open(snapshot["path"], "rb") as fh:
            self.assertEqual(fh.read(), self.PAYLOAD)


if __name__ == "__main__":
    unittest.main()
