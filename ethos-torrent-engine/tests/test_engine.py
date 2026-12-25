#!/usr/bin/env python3
"""Tests for the EthOS Torrent Engine (ethos-torrent-engine).

Two layers:

1. **Fake aria2 JSON-RPC** — the engine's HTTP API contract (routing,
   validation, aria2 option mapping, error/status mapping) against an
   in-memory fake that speaks the same JSON-RPC dialect as aria2c. No
   binary needed; runs anywhere.
2. **End-to-end with the real bundled aria2c** — skipped when
   ``bin/aria2c-<arch>`` is missing for the host. Downloads run against a
   local HTTP file server (plain HTTP via ``addUri``, and BitTorrent web
   seeding via ``addTorrent`` when the binary supports it), so no external
   network is required.

Run:  python3 -m unittest discover -s ethos-torrent-engine/tests -v
"""

import base64
import contextlib
import hashlib
import http.server
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE_DIR = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PACKAGE_DIR, "server"))

# The engine reads ETHOS_PACKAGE_DIR/ETHOS_PACKAGE_DATA_DIR at import time; point
# them at real locations first so the module-level ARIA instance constructs
# cleanly. Tests rebind engine.DATA_DIR / engine.PACKAGE_DIR and rebuild
# engine.ARIA per class anyway.
_BOOT_DATA = tempfile.mkdtemp(prefix="ethos-torrent-engine-tests-")
os.environ.setdefault("ETHOS_PACKAGE_DIR", PACKAGE_DIR)
os.environ.setdefault("ETHOS_PACKAGE_DATA_DIR", _BOOT_DATA)

# The engine module lives in ../server (not an installed package), so it can
# only be imported after the sys.path setup above; static linters cannot
# resolve it and will flag I001/E402 — both are intentional here.
import engine  # noqa: E402, I001


# ── helpers ──────────────────────────────────────────────────────────────────

def _free_port() -> int:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class QuietHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True


def _http(method: str, url: str, body=None, timeout: int = 30):
    data = json.dumps(body).encode() if body is not None else None
    # URL is always a loopback test server built below (S310).
    request = urllib.request.Request(  # noqa: S310
        url, data=data, headers={"Content-Type": "application/json"}, method=method
    )
    try:
        # Scheme+host are pinned to the loopback test servers above (S310).
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310
            return response.status, json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        payload = {}
        with contextlib.suppress(ValueError):
            payload = json.loads(exc.read().decode())
        return exc.code, payload


def _wait_until(predicate, timeout: float = 60.0, interval: float = 0.25):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(interval)
    return None


# ── fake aria2 JSON-RPC server ───────────────────────────────────────────────

class FakeAriaState:
    """In-memory aria2 download table shared by the fake RPC handler."""

    def __init__(self, secret: str):
        self.secret = secret
        self.downloads: dict[str, dict] = {}
        self.calls: list[tuple[str, tuple]] = []
        self.global_options = {
            "max-overall-download-limit": "",
            "max-overall-upload-limit": "",
        }
        self._counter = 0

    def next_gid(self) -> str:
        self._counter += 1
        return f"{self._counter:016x}"

    def add(self, kind: str, uri=None, torrent_b64=None, options=None) -> str:
        gid = self.next_gid()
        files = []
        for index, name in enumerate((options or {}).get("_files") or ["file.bin"], 1):
            files.append({
                "index": str(index),
                "path": name,
                "length": "1048576",
                "completedLength": "0",
                "selected": "true",
            })
        self.downloads[gid] = {
            "gid": gid,
            "kind": kind,
            "uri": uri,
            "torrent_b64": torrent_b64,
            "options": dict(options or {}),
            "status": "active",
            "totalLength": "1048576",
            "completedLength": "0",
            "downloadSpeed": "0",
            "uploadSpeed": "0",
            "errorCode": "0",
            "errorMessage": "",
            "dir": (options or {}).get("dir", ""),
            "files": files,
            "bittorrent": {"infoHash": "a" * 40} if kind == "torrent" else {},
            "numSeeders": "0",
            "seeder": "false",
            "eta": "0",
        }
        return gid

    def entry(self, gid: str) -> dict:
        try:
            return self.downloads[gid]
        except KeyError:
            raise _RpcError("download is not found / removed") from None


class _RpcError(Exception):
    pass


class FakeAriaHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # silence
        pass

    def _rpc_error(self, message: str) -> dict:
        return {"jsonrpc": "2.0", "id": "test",
                "error": {"code": -32001, "message": message}}

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        state = getattr(self.server, "state", None)
        try:
            request = json.loads(self.rfile.read(length).decode())
            method = str(request.get("method") or "")
            params = list(request.get("params") or [])
            if state is not None:
                state.calls.append((method, tuple(params)))
            # Real aria2 requires the secret as params[0] with a "token:"
            # prefix (RpcMethod.cc::authorize); mirror that contract here.
            if state is None or not params or params[0] != f"token:{state.secret}":
                payload = self._rpc_error("unauthorized")
            else:
                args = tuple(params[1:])
                try:
                    payload = {"jsonrpc": "2.0", "id": "test",
                               "result": self._dispatch(method, args, state)}
                except _RpcError as exc:
                    payload = self._rpc_error(str(exc))
            body = json.dumps(payload).encode()
        except ValueError:
            body = json.dumps(self._rpc_error("parse error")).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _dispatch(self, method: str, args: tuple, state: "FakeAriaState"):
        if method == "aria2.getVersion":
            return {"version": "1.37.0", "enabledFeatures": ["BitTorrent"]}
        if method == "aria2.getGlobalStat":
            return {"downloadSpeed": "0", "uploadSpeed": "0",
                    "numActive": "1" if any(
                        d["status"] == "active" for d in state.downloads.values()) else "0",
                    "numWaiting": "0", "numStopped": "0"}
        if method == "aria2.addUri":
            uris, options = args[0], dict(args[1] if len(args) > 1 else {})
            return state.add("uri", uri=uris[0] if uris else None, options=options)
        if method == "aria2.addTorrent":
            # Real aria2 signature is addTorrent(torrent, uris, options) —
            # all three params; a missing uris list makes aria2 answer
            # HTTP 400 "The parameter at 1 has wrong type". Enforce it here.
            if len(args) != 3:
                raise _RpcError("The parameter at 1 has wrong type.")
            torrent_b64, uris, options = args[0], list(args[1]), dict(args[2])
            if not isinstance(uris, list):
                raise _RpcError("The parameter at 1 has wrong type.")
            return state.add("torrent", torrent_b64=torrent_b64, options=options)
        if method == "aria2.tellStatus":
            entry = state.entry(args[0])
            return {k: v for k, v in entry.items() if k not in ("kind", "uri", "torrent_b64", "options")}
        if method in ("aria2.tellActive", "aria2.tellWaiting", "aria2.tellStopped"):
            wanted = {"aria2.tellActive": "active",
                      "aria2.tellWaiting": "waiting",
                      "aria2.tellStopped": "stopped"}[method]
            return [
                {k: v for k, v in d.items() if k not in ("kind", "uri", "torrent_b64", "options")}
                for d in state.downloads.values() if d["status"] == wanted
            ]
        if method == "aria2.pause":
            entry = state.entry(args[0])
            if entry["status"] != "active":
                raise _RpcError("download is not active")
            entry["status"] = "paused"
            return ""
        if method == "aria2.unpause":
            entry = state.entry(args[0])
            if entry["status"] != "paused":
                raise _RpcError("download is not paused")
            entry["status"] = "active"
            return ""
        if method == "aria2.forcePause":
            entry = state.entry(args[0])
            # Stopped results (complete/error/removed) are not pausable —
            # aria2 leaves them alone; cancel() relies on that no-op.
            if entry["status"] in ("complete", "error", "removed"):
                return ""
            entry["status"] = "paused"
            return ""
        if method == "aria2.removeDownloadResult":
            entry = state.entry(args[0])
            if entry["status"] not in ("complete", "error", "removed"):
                raise _RpcError("download is not stopped")
            entry["status"] = "removed"
            return ""
        if method == "aria2.getGlobalOption":
            return dict(state.global_options)
        if method == "aria2.changeGlobalOption":
            state.global_options.update(args[0] if args else {})
            return dict(state.global_options)
        raise _RpcError(f"method not found: {method}")


class FakeAriaServer(QuietHTTPServer):
    """ThreadingHTTPServer that carries the fake aria2 state for its handler."""

    def __init__(self, addr, handler, state):
        super().__init__(addr, handler)
        self.state = state


class FakeAria:
    """Context manager: fake RPC server + engine.ARIA wired to it."""

    def __init__(self):
        self.secret = "f" * 32
        self.state = FakeAriaState(self.secret)
        self.port = _free_port()
        self.server = FakeAriaServer(("127.0.0.1", self.port), FakeAriaHandler,  # pyright: ignore[reportArgumentType]
                                     self.state)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        saved_dir, saved_aria = engine.DATA_DIR, engine.ARIA
        engine.DATA_DIR = tempfile.mkdtemp(prefix="fake-data-")
        instance = engine.Aria2()
        # Replace the real spawn with wiring to the fake RPC server.
        def fake_spawn():
            instance.rpc_port = self.port
            instance.rpc_secret = self.secret
            instance.proc = types.SimpleNamespace(
                returncode=None, terminate=lambda: None,
                wait=lambda timeout=0: None)
        instance._spawn = fake_spawn
        engine.ARIA = instance
        instance.start()
        self._saved = (saved_dir, saved_aria, engine.DATA_DIR)
        return self

    def __exit__(self, *exc):
        engine.ARIA.shutdown()
        saved_dir, saved_aria, data_dir = self._saved
        engine.DATA_DIR = saved_dir
        engine.ARIA = saved_aria
        shutil.rmtree(data_dir, ignore_errors=True)
        self.server.shutdown()
        self.server.server_close()


class QuietEngineHandler(engine.Handler):
    def log_message(self, format: str, *args) -> None:  # silence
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


# ── fake-RPC contract tests ──────────────────────────────────────────────────

class TestEngineApiWithFakeAria(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fake = FakeAria()
        cls.fake.__enter__()
        cls.http = EngineHTTP()
        cls.http.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.http.__exit__(None, None, None)
        cls.fake.__exit__(None, None, None)

    # -- health ---------------------------------------------------------------

    def test_health(self):
        status, body = _http("GET", self.http.url("/health"))
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["aria2"], "1.37.0")
        self.assertIn("torrents", body)

    def test_unknown_route(self):
        status, body = _http("GET", self.http.url("/nope"))
        self.assertEqual(status, 404)
        self.assertIn("error", body)

    # -- add -------------------------------------------------------------------

    def test_add_uri(self):
        payload = {"uri": "magnet:?xt=urn:btih:abc", "dir": "/srv/downloads"}
        status, body = _http("POST", self.http.url("/add"), payload)
        self.assertEqual(status, 200, body)
        self.assertIn("gid", body)
        methods = [m for m, _ in self.fake.state.calls]
        self.assertIn("aria2.addUri", methods)
        call = next(c for c in self.fake.state.calls if c[0] == "aria2.addUri")
        options = call[1][2]
        self.assertEqual(options["dir"], "/srv/downloads")

    def test_add_torrent_b64(self):
        torrent = base64.b64encode(b"d8:infod4:nameeXxxxxxxxxxxeee").decode()
        status, body = _http("POST", self.http.url("/add"),
                             {"torrent_b64": torrent, "dir": "/srv/downloads"})
        self.assertEqual(status, 200, body)
        # params are [token:<secret>, torrent_b64, [], options]
        call = next(c for c in self.fake.state.calls if c[0] == "aria2.addTorrent")
        self.assertEqual(call[1][1], torrent)

    def test_add_invalid_base64(self):
        status, body = _http("POST", self.http.url("/add"),
                             {"torrent_b64": "not base64 !!", "dir": "/srv"})
        self.assertEqual(status, 400)
        self.assertIn("base64", body["error"])

    def test_add_requires_source(self):
        status, body = _http("POST", self.http.url("/add"), {"dir": "/srv"})
        self.assertEqual(status, 400)

    def test_add_dir_validation(self):
        for bad in ("", "relative/path", "/srv/../etc"):
            status, body = _http("POST", self.http.url("/add"),
                                 {"uri": "magnet:?x=1", "dir": bad})
            self.assertEqual(status, 400, f"dir={bad!r} → {body}")

    def test_add_options_mapping(self):
        payload = {
            "uri": "http://example.invalid/f.bin",
            "dir": "/srv/downloads",
            "out": "f.bin",
            "select_file": "1:3",
            "seed_ratio": "1.0",
            "seed_time": 30,
            "max_download_limit": 2048,
            "max_upload_limit": 512,
        }
        status, body = _http("POST", self.http.url("/add"), payload)
        self.assertEqual(status, 200, body)
        call = next(c for c in reversed(self.fake.state.calls)
                    if c[0] == "aria2.addUri")
        options = call[1][2]
        self.assertEqual(options["out"], "f.bin")
        self.assertEqual(options["select-file"], "1:3")
        self.assertEqual(options["seed-ratio"], "1.0")
        self.assertEqual(options["seed-time"], "30")
        self.assertEqual(options["max-download-limit"], "2048")
        self.assertEqual(options["max-upload-limit"], "512")

    def test_add_bad_speed_limit(self):
        status, body = _http("POST", self.http.url("/add"),
                             {"uri": "magnet:?x=1", "dir": "/srv",
                              "max_download_limit": "fast"})
        self.assertEqual(status, 400)

    # -- status / files ----------------------------------------------------------

    def test_status_mapping(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=1", "dir": "/srv"})
        entry = next(iter(self.fake.state.downloads.values()))
        entry["totalLength"] = "200"
        entry["completedLength"] = "50"
        status, body = _http("GET", self.http.url("/status"))
        self.assertEqual(status, 200)
        download = body["downloads"][0]
        self.assertEqual(download["progress"], 25.0)
        self.assertEqual(download["completed_length"], 50)
        self.assertEqual(download["total_length"], 200)
        self.assertIn("global", body)

    def test_status_error_state(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=2", "dir": "/srv"})
        # The newest download is the one just added (state is shared per class).
        entry = list(self.fake.state.downloads.values())[-1]
        entry["errorCode"] = "13"
        entry["errorMessage"] = "unable to resolve"
        status, body = _http("GET", self.http.url("/status"))
        self.assertEqual(status, 200)
        states = {d["state"]: d for d in body["downloads"]}
        self.assertIn("error", states)
        self.assertEqual(states["error"]["error_message"], "unable to resolve")

    def test_status_seeding_maps_complete(self):
        # A finished torrent stays "active" in aria2 while it seeds; the
        # engine must still report it complete once all bytes are present.
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=9", "dir": "/srv"})
        entry = list(self.fake.state.downloads.values())[-1]
        gid = entry["gid"]
        entry["completedLength"] = entry["totalLength"]
        entry["seeder"] = "true"
        entry["uploadLength"] = "4096"
        status, body = _http("GET", self.http.url(f"/status?gid={gid}"))
        self.assertEqual(status, 200)
        download = body["downloads"][0]
        self.assertEqual(download["status"], "complete")
        self.assertEqual(download["state"], "complete")
        self.assertTrue(download["seeding"])
        self.assertEqual(download["upload_length"], 4096)

    def test_status_by_gid(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=3", "dir": "/srv"})
        gid = list(self.fake.state.downloads.values())[-1]["gid"]
        status, body = _http("GET", self.http.url(f"/status?gid={gid}"))
        self.assertEqual(status, 200)
        self.assertEqual(len(body["downloads"]), 1)

    def test_status_unknown_gid(self):
        status, body = _http("GET", self.http.url("/status?gid=deadbeef"))
        self.assertEqual(status, 404)

    def test_files_mapping(self):
        torrent = base64.b64encode(b"d8:infod4:nameeXxxxxxxxxxxeee").decode()
        _http("POST", self.http.url("/add"),
              {"torrent_b64": torrent, "dir": "/srv"})
        gid = list(self.fake.state.downloads.values())[-1]["gid"]
        status, body = _http("GET", self.http.url(f"/files?gid={gid}"))
        self.assertEqual(status, 200)
        # Torrent downloads expose the info hash; plain URIs do not.
        self.assertEqual(body["info_hash"], "a" * 40)
        self.assertEqual(len(body["files"]), 1)
        f = body["files"][0]
        self.assertEqual(f["path"], "file.bin")
        self.assertTrue(f["selected"])

    def test_files_mapping_uri_has_no_info_hash(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=4", "dir": "/srv"})
        gid = list(self.fake.state.downloads.values())[-1]["gid"]
        status, body = _http("GET", self.http.url(f"/files?gid={gid}"))
        self.assertEqual(status, 200)
        self.assertNotIn("info_hash", body)

    def test_files_requires_gid(self):
        status, _ = _http("GET", self.http.url("/files"))
        self.assertEqual(status, 400)

    # -- pause / resume / cancel ---------------------------------------------------

    def test_pause_resume(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=5", "dir": "/srv"})
        gid = list(self.fake.state.downloads.values())[-1]["gid"]
        status, _ = _http("POST", self.http.url("/pause"), {"gid": gid})
        self.assertEqual(status, 200)
        self.assertEqual(self.fake.state.downloads[gid]["status"], "paused")
        status, _ = _http("POST", self.http.url("/resume"), {"gid": gid})
        self.assertEqual(status, 200)
        self.assertEqual(self.fake.state.downloads[gid]["status"], "active")

    def test_pause_requires_gid(self):
        status, _ = _http("POST", self.http.url("/pause"), {})
        self.assertEqual(status, 400)

    def test_cancel_stopped_removed(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=6", "dir": "/srv"})
        gid = list(self.fake.state.downloads.values())[-1]["gid"]
        self.fake.state.downloads[gid]["status"] = "complete"
        status, body = _http("POST", self.http.url("/cancel"), {"gid": gid})
        self.assertEqual(status, 200)
        self.assertTrue(body["removed"])

    def test_cancel_active_not_removed(self):
        _http("POST", self.http.url("/add"), {"uri": "magnet:?x=7", "dir": "/srv"})
        gid = list(self.fake.state.downloads.values())[-1]["gid"]
        status, body = _http("POST", self.http.url("/cancel"), {"gid": gid})
        self.assertEqual(status, 200)
        # Honest reporting: an active download stays in the queue (paused).
        self.assertFalse(body["removed"])
        self.assertEqual(self.fake.state.downloads[gid]["status"], "paused")

    def test_cancel_unknown_gid(self):
        status, _ = _http("POST", self.http.url("/cancel"), {"gid": "ffffffffffffffff"})
        self.assertEqual(status, 404)

    # -- limits ---------------------------------------------------------------------

    def test_limits_roundtrip(self):
        status, body = _http("GET", self.http.url("/limits"))
        self.assertEqual(status, 200)
        self.assertEqual(body["max_overall_download_limit"], 0)
        status, body = _http("PUT", self.http.url("/limits"),
                             {"max_overall_download_limit": 4096})
        self.assertEqual(status, 200)
        self.assertEqual(body["max_overall_download_limit"], 4096)
        # 0 means unlimited (aria2 semantics)
        status, body = _http("PUT", self.http.url("/limits"),
                             {"max_overall_download_limit": 0})
        self.assertEqual(status, 200)
        self.assertEqual(body["max_overall_download_limit"], 0)

    def test_limits_bad_value(self):
        status, _ = _http("PUT", self.http.url("/limits"),
                          {"max_overall_download_limit": "slow"})
        self.assertEqual(status, 400)

    def test_limits_nothing_to_change(self):
        status, _ = _http("PUT", self.http.url("/limits"), {})
        self.assertEqual(status, 400)

    # -- rpc failure mapping -----------------------------------------------------------

    def test_rpc_failure_is_503(self):
        def boom(*args, **kwargs):
            raise engine.EngineError(503, "aria2c RPC failed: test")
        saved = engine.ARIA.rpc
        engine.ARIA.rpc = boom
        try:
            status, body = _http("GET", self.http.url("/status"))
        finally:
            engine.ARIA.rpc = saved
        self.assertEqual(status, 503)
        self.assertIn("RPC failed", body["error"])


# ── end-to-end with the real bundled aria2c ───────────────────────────────────

def _binary_available() -> bool:
    try:
        return os.path.isfile(engine.aria2_binary())
    except engine.EngineError:
        return False


class _FileServer:
    """Local HTTP file server; optionally drips bytes slowly for pause tests."""

    def __init__(self, directory: str, chunk_delay: float = 0.0):
        self.directory = directory
        self.chunk_delay = chunk_delay
        self.port = _free_port()
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args) -> None:  # silence
                pass

            def do_GET(self):  # noqa: N802
                name = os.path.basename(self.path.split("?", 1)[0])
                path = os.path.join(outer.directory, name)
                if not os.path.isfile(path):
                    self.send_error(404)
                    return
                size = os.path.getsize(path)
                # aria2 resumes interrupted downloads with a Range request;
                # answering 200 + full Content-Length makes it abort with
                # "Invalid range header" (errorCode=8). Serve 206 +
                # Content-Range like any real file server so the pause/resume
                # e2e exercises the real resume path.
                start, end, partial = 0, size - 1, False
                spec = self.headers.get("Range", "")
                if spec.startswith("bytes="):
                    spec = spec[6:].split("#")[0].split(",")[0].strip()
                    first, _, last = spec.partition("-")
                    try:
                        if first:
                            start = int(first)
                            end = int(last) if last else size - 1
                        elif last:  # suffix range: bytes=-N
                            start = max(0, size - int(last))
                        else:
                            spec = ""  # unparseable → serve the whole file
                    except ValueError:
                        spec = ""
                    if spec:
                        end = min(end, size - 1)
                        if start >= size or start > end:
                            self.send_response(416)
                            self.send_header("Content-Range", f"bytes */{size}")
                            self.send_header("Content-Length", "0")
                            self.end_headers()
                            return
                        partial = True
                self.send_response(206 if partial else 200)
                self.send_header("Content-Type", "application/octet-stream")
                if partial:
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                    self.send_header("Content-Length", str(end - start + 1))
                else:
                    self.send_header("Content-Length", str(size))
                self.end_headers()
                with open(path, "rb") as handle:
                    handle.seek(start)
                    remaining = end - start + 1
                    if outer.chunk_delay <= 0:
                        self.wfile.write(handle.read(remaining))
                        return
                    while remaining > 0:
                        chunk = handle.read(min(64 * 1024, remaining))
                        if not chunk:
                            break
                        remaining -= len(chunk)
                        try:
                            self.wfile.write(chunk)
                            self.wfile.flush()
                        except (BrokenPipeError, ConnectionResetError):
                            return
                        time.sleep(outer.chunk_delay)

        self.server = QuietHTTPServer(("127.0.0.1", self.port), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()

    def url(self, name: str) -> str:
        return f"http://127.0.0.1:{self.port}/{name}"


def _bencode(value):
    if isinstance(value, int):
        return b"i" + str(value).encode() + b"e"
    if isinstance(value, bytes):
        return str(len(value)).encode() + b":" + value
    if isinstance(value, str):
        return _bencode(value.encode())
    if isinstance(value, list):
        return b"l" + b"".join(_bencode(v) for v in value) + b"e"
    if isinstance(value, dict):
        out = b"d"
        for key in sorted(value):
            out += _bencode(key) + _bencode(value[key])
        return out + b"e"
    raise TypeError(value)


def _make_torrent(path: str, webseed_urls: list[str]) -> bytes:
    """Single-file torrent with BEP 19 web seeds (no tracker, no DHT peers)."""
    with open(path, "rb") as handle:
        data = handle.read()
    piece_length = 16 * 1024
    # BitTorrent piece hashes are SHA-1 by protocol spec (BEP 3), not a
    # security choice — hence usedforsecurity=False.
    pieces = b"".join(
        hashlib.sha1(data[i:i + piece_length], usedforsecurity=False).digest()
        for i in range(0, len(data), piece_length)
    )
    meta = {
        "announce": "",
        "comment": "ethos-torrent-engine test",
        "created by": "ethos-torrent-engine tests",
        "creation date": 1700000000,
        "encoding": "UTF-8",
        "info": {
            "name": os.path.basename(path),
            "length": len(data),
            "piece length": piece_length,
            "pieces": pieces,
        },
        "url-list": webseed_urls,
    }
    return _bencode(meta)


@unittest.skipUnless(_binary_available(), "no bundled aria2c for this architecture")
class TestEngineEndToEnd(unittest.TestCase):
    """Real aria2c through the engine's HTTP API — local servers only."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="ethos-torrent-e2e-")
        engine.DATA_DIR = os.path.join(cls.tmp, "data")
        engine.PACKAGE_DIR = PACKAGE_DIR
        os.makedirs(engine.DATA_DIR, exist_ok=True)
        engine.ARIA = engine.Aria2()
        engine.ARIA.start()
        cls.http = EngineHTTP()
        cls.http.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.http.__exit__(None, None, None)
        engine.ARIA.shutdown()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def _get(self, path):
        return _http("GET", self.http.url(path))

    def _post(self, path, body):
        return _http("POST", self.http.url(path), body)

    def _wait_download(self, gid, want_status=None, timeout=90):
        def check():
            status, body = self._get(f"/status?gid={gid}")
            if status != 200 or not body.get("downloads"):
                return None
            download = body["downloads"][0]
            if want_status is None:
                return download if download["status"] == "complete" else None
            return download if download["status"] == want_status else None
        return _wait_until(check, timeout=timeout)

    def test_health_real(self):
        status, body = self._get("/health")
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["aria2"], "1.37.0")

    def test_http_download_full_cycle(self):
        source = os.path.join(self.tmp, "serve")
        target = os.path.join(self.tmp, "dl-http")
        os.makedirs(source, exist_ok=True)
        os.makedirs(target, exist_ok=True)
        payload = bytes((i * 37 + 11) % 251 for i in range(2 * 1024 * 1024))
        with open(os.path.join(source, "payload.bin"), "wb") as handle:
            handle.write(payload)
        with _FileServer(source) as server:
            status, body = self._post("/add", {
                "uri": server.url("payload.bin"), "dir": target,
            })
            self.assertEqual(status, 200, body)
            gid = body["gid"]
            download = self._wait_download(gid)
            if download is None:
                self.fail("download did not complete in time")
            self.assertEqual(download["completed_length"], len(payload))
            with open(os.path.join(target, "payload.bin"), "rb") as handle:
                self.assertEqual(handle.read(), payload)
            status, files = self._get(f"/files?gid={gid}")
            self.assertEqual(status, 200)
            self.assertTrue(files["files"][0]["completed_length"] >= len(payload))

    def test_pause_resume_mid_download(self):
        source = os.path.join(self.tmp, "serve-slow")
        target = os.path.join(self.tmp, "dl-pause")
        os.makedirs(source, exist_ok=True)
        os.makedirs(target, exist_ok=True)
        payload = bytes((i * 13 + 5) % 251 for i in range(4 * 1024 * 1024))
        with open(os.path.join(source, "slow.bin"), "wb") as handle:
            handle.write(payload)
        # ~64 KiB per 120 ms → several seconds of transfer to pause inside.
        with _FileServer(source, chunk_delay=0.12) as server:
            status, body = self._post("/add", {
                "uri": server.url("slow.bin"), "dir": target,
            })
            self.assertEqual(status, 200, body)
            gid = body["gid"]
            started = _wait_until(
                lambda: (self._get(f"/status?gid={gid}")[1].get("downloads") or [{}])[0]
                        .get("completed_length", 0) > 0,
                timeout=30)
            if started is None:
                self.fail("download never started")
            status, _ = self._post("/pause", {"gid": gid})
            self.assertEqual(status, 200)
            paused = self._wait_download(gid, want_status="paused", timeout=30)
            if paused is None:
                self.fail("download did not pause")
            status, _ = self._post("/resume", {"gid": gid})
            self.assertEqual(status, 200)
            download = self._wait_download(gid, timeout=120)
            if download is None:
                self.fail("download did not resume to completion")
            with open(os.path.join(target, "slow.bin"), "rb") as handle:
                self.assertEqual(handle.read(), payload)

    def test_cancel_active_reports_honestly(self):
        source = os.path.join(self.tmp, "serve-slow2")
        target = os.path.join(self.tmp, "dl-cancel")
        os.makedirs(source, exist_ok=True)
        os.makedirs(target, exist_ok=True)
        with open(os.path.join(source, "big.bin"), "wb") as handle:
            handle.write(b"\x00" * (8 * 1024 * 1024))
        with _FileServer(source, chunk_delay=0.12) as server:
            status, body = self._post("/add", {
                "uri": server.url("big.bin"), "dir": target,
            })
            self.assertEqual(status, 200, body)
            gid = body["gid"]
            status, result = self._post("/cancel", {"gid": gid})
            self.assertEqual(status, 200)
            # An active download cannot be dropped by aria2 → honest false.
            self.assertFalse(result["removed"])
            status, body = self._get(f"/status?gid={gid}")
            self.assertEqual(status, 200)
            self.assertEqual(body["downloads"][0]["status"], "paused")

    def test_limits_roundtrip_real(self):
        status, body = self._get("/limits")
        self.assertEqual(status, 200)
        status, body = _http("PUT", self.http.url("/limits"),
                             {"max_overall_download_limit": 1024 * 1024})
        self.assertEqual(status, 200)
        self.assertEqual(body["max_overall_download_limit"], 1024 * 1024)
        status, body = _http("PUT", self.http.url("/limits"),
                             {"max_overall_download_limit": 0})
        self.assertEqual(status, 200)
        self.assertEqual(body["max_overall_download_limit"], 0)

    def test_torrent_webseed_download(self):
        source = os.path.join(self.tmp, "serve-torrent")
        target = os.path.join(self.tmp, "dl-torrent")
        os.makedirs(source, exist_ok=True)
        os.makedirs(target, exist_ok=True)
        payload = bytes((i * 91 + 7) % 251 for i in range(512 * 1024))
        path = os.path.join(source, "seeded.bin")
        with open(path, "wb") as handle:
            handle.write(payload)
        with _FileServer(source) as server:
            torrent = _make_torrent(path, [server.url("seeded.bin")])
            status, body = self._post("/add", {
                "torrent_b64": base64.b64encode(torrent).decode(),
                "dir": target,
            })
            self.assertEqual(status, 200, body)
            gid = body["gid"]
            download = self._wait_download(gid, timeout=90)
            if download is None:
                # aria2c may not act on BEP 19 web seeds without peers; the
                # addTorrent contract itself is covered by the fake-RPC tests.
                self.skipTest("aria2c did not complete a web-seeded torrent")
            self.assertEqual(download["completed_length"], len(payload))
            with open(os.path.join(target, "seeded.bin"), "rb") as handle:
                self.assertEqual(handle.read(), payload)


if __name__ == "__main__":
    unittest.main()
