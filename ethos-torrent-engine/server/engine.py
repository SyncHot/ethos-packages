#!/usr/bin/env python3
"""EthOS Torrent Engine — aria2c behind a small loopback HTTP API.

Runs inside the package's private virtualenv (manifest `runtime: "venv"`).
The EthOS core calls it on 127.0.0.1:<python.port> and never imports the
engine itself; the heavy lifting is done by the package-private static
`aria2c` binary (`bin/aria2c-<arch>`), which this process supervises over
JSON-RPC on a random loopback port with a per-startup secret.

Endpoints
    GET  /health                          {"ok", "version", "aria2", "torrents"}
    POST /add   {uri | torrent_b64, dir, out?, select_file?, ...}   {"gid"}
    GET  /status[?gid=&include_stopped=1] {"downloads", "global"}
    GET  /files?gid=<gid>                 {"gid", "info_hash"?, "files": [...]}
    POST /pause /resume /cancel           {gid}                     {}
    GET  /limits                          {"max_overall_download_limit", ...}
    PUT  /limits                          {max_overall_download_limit?, ...}

`dir` on /add must be an absolute path: the EthOS core validates it through
`path_scope` before calling us; the engine only enforces "absolute, no ..".
Speed limits are bytes/sec (aria2 semantics); 0/empty means unlimited.
All endpoints are loopback-only: the server binds 127.0.0.1 and runs as the
`ethos-nas` service user, the same identity as the core.
"""

import base64  # noqa: I001
import json
import os
import platform
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

def _resolve_version() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = []
    package_dir = os.environ.get("ETHOS_PACKAGE_DIR") or ""
    if package_dir:
        candidates.append(os.path.join(package_dir, "ethos-package.json"))
        candidates.append(os.path.join(package_dir, "manifest.json"))
    candidates.append(os.path.join(here, os.pardir, "manifest.json"))
    for path in candidates:
        try:
            with open(path, encoding="utf-8") as handle:
                version = str(json.load(handle).get("version") or "").strip()
        except (OSError, ValueError):
            continue
        if version:
            return version
    return "1.0.0"

ENGINE_VERSION = _resolve_version()
try:
    PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8102"))
except ValueError:
    PORT = 8102
PACKAGE_DIR = os.environ.get("ETHOS_PACKAGE_DIR", "")
DATA_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR", "")

MAX_BODY = 32 * 1024 * 1024           # /add carries base64 .torrent files
MAX_TORRENT_BYTES = 16 * 1024 * 1024  # real .torrent files are tiny; cap anyway
RPC_TIMEOUT = 60
READY_TIMEOUT = 20

# aria2 architectures we ship binaries for (see tools/build-aria2c.sh).
_ARCH_BINARIES = {"x86_64": "x86_64", "aarch64": "aarch64"}


class EngineError(Exception):
    """An error the core should see as an HTTP status, not a 500."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message[:300]


def aria2_binary() -> str:
    """Resolve the package-private static aria2c for this machine."""
    arch = _ARCH_BINARIES.get(platform.machine())
    if arch is None:
        raise EngineError(501, f"no bundled aria2c for architecture {platform.machine()}")
    path = os.path.join(PACKAGE_DIR, "bin", f"aria2c-{arch}")
    if not os.path.isfile(path):
        raise EngineError(500, f"bundled aria2c missing: bin/aria2c-{arch}")
    return path


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class Aria2:
    """Supervises one aria2c process and proxies JSON-RPC calls to it."""

    def __init__(self) -> None:
        self.proc: subprocess.Popen[bytes] | None = None
        self.rpc_port = 0
        self.rpc_secret = ""
        self.session_file = os.path.join(DATA_DIR or tempfile.gettempdir(), "aria2.session")
        self.meta_dir = os.path.join(DATA_DIR or tempfile.gettempdir(), "torrent-meta")
        self._consecutive_fast_crashes = 0

    # ── lifecycle ───────────────────────────────────────────────────────────

    def start(self) -> None:
        self._spawn()
        deadline = time.monotonic() + READY_TIMEOUT
        while time.monotonic() < deadline:
            if self.proc is not None and self.proc.returncode is not None:
                raise EngineError(500, f"aria2c exited during startup: rc={self.proc.returncode}")
            try:
                self.rpc("aria2.getVersion")
                return
            except EngineError:
                time.sleep(0.25)
        raise EngineError(500, "aria2c did not become ready in time")

    def _spawn(self) -> None:
        binary = aria2_binary()
        self.rpc_port = _free_port()
        self.rpc_secret = secrets.token_hex(16)
        try:
            os.makedirs(self.meta_dir, exist_ok=True)
            if not os.path.exists(self.session_file):
                open(self.session_file, "wb").close()  # noqa: SIM115 — touch
        except OSError as exc:
            raise EngineError(500, f"cannot prepare engine state dir: {exc}") from exc
        argv = [
            binary,
            "--enable-rpc",
            "--rpc-listen-all=false",
            f"--rpc-listen-port={self.rpc_port}",
            f"--rpc-secret={self.rpc_secret}",
            # Uploaded .torrent metadata is stored here (sha1-named) so that
            # addTorrent downloads survive --save-session reloads.
            f"--dir={self.meta_dir}",
            # Resume across engine/host restarts: aria2 persists the session
            # and reloads it from --input-file on every start.
            f"--save-session={self.session_file}",
            f"--input-file={self.session_file}",
            "--save-session-interval=60",
            "--max-concurrent-downloads=5",
            "--file-allocation=falloc",
            "--max-download-result=100",
        ]
        self.proc = subprocess.Popen(  # noqa: S603 — fixed argv, no shell
            argv,
            stdout=sys.stderr,
            stderr=sys.stderr,
            cwd=self.meta_dir,
        )

    def ensure_alive(self) -> None:
        if self.proc is not None and self.proc.returncode is None:
            self._consecutive_fast_crashes = 0
            return
        rc = self.proc.returncode if self.proc else None
        if rc is not None and rc != 0 and self._consecutive_fast_crashes >= 5:
            raise EngineError(503, "aria2c keeps crashing; check the package logs")
        self._consecutive_fast_crashes += 1
        print(f"aria2c died (rc={rc}); restarting", file=sys.stderr, flush=True)
        self._spawn()

    def shutdown(self) -> None:
        if self.proc is None or self.proc.returncode is not None:
            return
        self.proc.terminate()  # aria2 saves its session on SIGTERM
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()

    # ── JSON-RPC ────────────────────────────────────────────────────────────

    def _rpc_open(self, request: "urllib.request.Request") -> dict[str, Any]:
        """One RPC round-trip.

        aria2 answers option/parameter errors with HTTP 4xx plus a JSON-RPC
        error body; surface that message verbatim instead of letting the
        caller retry a deterministic rejection.
        """
        try:
            # Scheme+host are pinned to the loopback RPC endpoint (S310).
            with urllib.request.urlopen(request, timeout=RPC_TIMEOUT) as response:  # noqa: S310
                return json.loads(response.read().decode())
        except urllib.error.HTTPError as http_exc:
            message = str(http_exc)
            try:
                err = json.loads(http_exc.read().decode()).get("error") or {}
                message = str(err.get("message") or message)
            except Exception as body_exc:  # noqa: BLE001 — non-JSON body
                # aria2 always answers RPC errors with JSON; anything else is
                # a proxy/gateway artifact — note it and keep the HTTP text.
                print(f"aria2 RPC error body not JSON: {body_exc}",
                      file=sys.stderr, flush=True)
            status = 404 if "not found" in message.lower() else 400
            raise EngineError(status, f"aria2: {message}") from http_exc

    def rpc(self, method: str, *params: Any) -> Any:
        self.ensure_alive()
        # First param carries the RPC auth value; the wire contract is
        # pinned by the fake-server tests in tests/test_engine.py.
        body = json.dumps(
            {"jsonrpc": "2.0", "id": "ethos-torrent-engine", "method": method,
             "params": [f"token:{self.rpc_secret}", *params]}
        ).encode()
        url = f"http://127.0.0.1:{self.rpc_port}/jsonrpc"
        request = _ensure_loopback_request(
            urllib.request.Request(url, data=body,
                                   headers={"Content-Type": "application/json"})
        )
        try:
            payload = self._rpc_open(request)
        except (urllib.error.URLError, OSError, ValueError) as exc:
            # One retry after a restart attempt covers the race where aria2c
            # died between ensure_alive() and the request. HTTP-level errors
            # are deterministic rejections — _rpc_open already raised them
            # as EngineError, and they are never retried.
            self.ensure_alive()
            try:
                payload = self._rpc_open(request)
            except EngineError:
                raise
            except Exception as exc2:  # noqa: BLE001
                raise EngineError(503, f"aria2c RPC failed: {exc2}") from exc2
            raise EngineError(503, f"aria2c RPC failed: {exc}") from exc
        if payload.get("error"):
            error = payload["error"]
            message = str(error.get("message") or error)
            status = 404 if "not found" in message.lower() else 400
            raise EngineError(status, f"aria2: {message}")
        return payload.get("result")


ARIA = Aria2()


def _ensure_loopback_request(req: urllib.request.Request) -> urllib.request.Request:
    """Refuse anything but the loopback http RPC endpoint.

    `urllib` happily speaks `file://`; the engine only ever talks to the
    aria2c it spawned on 127.0.0.1, so the scheme and host are pinned here.
    """
    parsed = urllib.parse.urlparse(req.full_url)
    if parsed.scheme != "http" or parsed.hostname != "127.0.0.1":
        raise EngineError(500, f"refusing to call a non-loopback URL ({req.full_url})")
    return req


# ── mapping helpers ─────────────────────────────────────────────────────────

def _num(value: Any, default: int | None = 0) -> int | None:
    """aria2 returns numbers as strings; tolerate ''/None/'inf'."""
    try:
        text = str(value).strip()
        if not text or text.lower() in {"inf", "∞"}:
            return None
        return int(float(text))
    except (TypeError, ValueError):
        return default


def _map_download(entry: dict[str, Any]) -> dict[str, Any]:
    total = _num(entry.get("totalLength"))
    completed = _num(entry.get("completedLength"), 0) or 0
    progress = round(completed * 100.0 / total, 1) if total else 0.0
    state = str(entry.get("status") or "unknown")
    # aria2 keeps a finished BitTorrent download in "active" state while it
    # seeds (share-ratio tracking, .aria2 control file). For the EthOS
    # contract the download is complete once every selected byte is present;
    # `seeding` below still reports the ongoing upload phase.
    if state == "active" and total and completed >= total:
        state = "complete"
    error_code = _num(entry.get("errorCode"), 0) or 0
    files = entry.get("files") or []
    return {
        "gid": entry.get("gid"),
        "state": "error" if error_code else state,
        "status": state,
        "progress": progress,
        "completed_length": completed,
        "total_length": total,
        "download_speed": _num(entry.get("downloadSpeed"), 0) or 0,
        "upload_speed": _num(entry.get("uploadSpeed"), 0) or 0,
        "upload_length": _num(entry.get("uploadLength"), 0) or 0,
        "eta": _num(entry.get("eta")),
        "error_code": error_code,
        "error_message": str(entry.get("errorMessage") or "")[:200],
        "dir": entry.get("dir"),
        "num_seeders": _num(entry.get("numSeeders")),
        "seeding": str(entry.get("seeder")) == "true",
        "file_count": len(files),
        "names": [str(f.get("path") or "") for f in files][:50],
    }


def _map_file(entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "index": _num(entry.get("index"), 0),  # aria2 indexes are 1-based
        "path": str(entry.get("path") or ""),
        "length": _num(entry.get("length")),
        "completed_length": _num(entry.get("completedLength"), 0) or 0,
        "selected": str(entry.get("selected")) != "false",
    }


def _require_gid(payload: dict[str, Any]) -> str:
    gid = str(payload.get("gid") or "").strip()
    if not gid:
        raise EngineError(400, "gid is required")
    return gid


def _validate_dir(value: Any) -> str:
    directory = str(value or "").strip()
    if not directory:
        raise EngineError(400, "dir is required (absolute path validated by the core)")
    if not os.path.isabs(directory):
        raise EngineError(400, "dir must be an absolute path")
    if ".." in directory.split(os.sep):
        raise EngineError(400, "dir must not contain '..'")
    return directory


def _add_options(payload: dict[str, Any], directory: str) -> dict[str, str]:
    options = {"dir": directory}
    out = str(payload.get("out") or "").strip()
    if out:
        options["out"] = out
    select_file = payload.get("select_file")
    if select_file not in (None, ""):
        options["select-file"] = str(select_file)
    seed_ratio = payload.get("seed_ratio")
    if seed_ratio is not None:
        options["seed-ratio"] = str(seed_ratio)
    # Seeding time limit in minutes (aria2 --seed-time semantics).
    seed_time = payload.get("seed_time")
    if seed_time is not None:
        options["seed-time"] = str(seed_time)
    # Per-download speed limits, bytes/sec (0 = unlimited), aria2 semantics.
    for key, rpc_key in (
        ("max_download_limit", "max-download-limit"),
        ("max_upload_limit", "max-upload-limit"),
    ):
        if payload.get(key) is not None:
            try:
                options[rpc_key] = str(int(payload[key]))
            except (TypeError, ValueError) as exc:
                raise EngineError(400, f"{key} must be an integer (bytes/sec)") from exc
    return options


def add(payload: dict[str, Any]) -> dict[str, Any]:
    directory = _validate_dir(payload.get("dir"))
    options = _add_options(payload, directory)
    torrent_b64 = payload.get("torrent_b64")
    uri = str(payload.get("uri") or "").strip()
    if torrent_b64:
        # aria2.addTorrent takes the .torrent contents base64-encoded, right
        # in the JSON params — no upload form, no temp file.
        try:
            base64.b64decode(str(torrent_b64), validate=True)
        except (ValueError, TypeError) as exc:
            raise EngineError(400, "torrent_b64 is not valid base64") from exc
        if len(base64.b64decode(str(torrent_b64))) > MAX_TORRENT_BYTES:
            raise EngineError(400, "torrent file too large")
        # aria2's signature is addTorrent(torrent, uris, options) — the uris
        # list is required even when empty; omitting it makes aria2 answer
        # HTTP 400 "The parameter at 1 has wrong type" (verified).
        gid = ARIA.rpc("aria2.addTorrent", str(torrent_b64), [], options)
    elif uri:
        if len(uri) > 8192:
            raise EngineError(400, "uri too long")
        gid = ARIA.rpc("aria2.addUri", [uri], options)
    else:
        raise EngineError(400, "either uri (magnet/http/ftp) or torrent_b64 is required")
    return {"gid": str(gid)}


def status(query: dict[str, Any]) -> dict[str, Any]:
    gid = str(query.get("gid") or "").strip()
    if gid:
        entry = ARIA.rpc("aria2.tellStatus", gid)
        return {"downloads": [_map_download(entry)]}
    downloads: list[dict[str, Any]] = []
    for method in ("aria2.tellActive", "aria2.tellWaiting"):
        for entry in ARIA.rpc(method, 0, 1000) or []:
            downloads.append(_map_download(entry))
    if str(query.get("include_stopped") or "") in {"1", "true"}:
        for entry in (ARIA.rpc("aria2.tellStopped", 0, 50) or [])[:50]:
            downloads.append(_map_download(entry))
    stats = ARIA.rpc("aria2.getGlobalStat") or {}
    return {
        "downloads": downloads,
        "global": {
            "download_speed": _num(stats.get("downloadSpeed"), 0) or 0,
            "upload_speed": _num(stats.get("uploadSpeed"), 0) or 0,
            "num_active": _num(stats.get("numActive"), 0) or 0,
            "num_waiting": _num(stats.get("numWaiting"), 0) or 0,
            "num_stopped": _num(stats.get("numStopped"), 0) or 0,
        },
    }


def files(gid: str) -> dict[str, Any]:
    entry = ARIA.rpc("aria2.tellStatus", gid)
    result: dict[str, Any] = {
        "gid": gid,
        "files": [_map_file(f) for f in entry.get("files") or []],
    }
    info = entry.get("bittorrent") or {}
    if info.get("infoHash"):
        result["info_hash"] = info["infoHash"]
    return result


def cancel(gid: str) -> dict[str, Any]:
    """Stop immediately and forget the download where aria2 allows it.

    aria2 only drops *stopped* results (removeDownloadResult); an active or
    paused download stays in the queue as `paused`. Files already written are
    never deleted by the engine — report what happened honestly.
    """
    ARIA.rpc("aria2.forcePause", gid)
    removed = True
    try:
        ARIA.rpc("aria2.removeDownloadResult", gid)
    except EngineError as exc:
        if exc.status != 404:
            removed = False
    return {"removed": removed}


def get_limits() -> dict[str, Any]:
    options = ARIA.rpc("aria2.getGlobalOption") or {}
    return {
        # bytes/sec; 0 means unlimited (aria2 semantics). aria2 reports an
        # unrestricted limit as "", which _num maps to None — coerce to 0 so
        # the API contract stays "0 = unlimited".
        "max_overall_download_limit": _num(options.get("max-overall-download-limit"), 0) or 0,
        "max_overall_upload_limit": _num(options.get("max-overall-upload-limit"), 0) or 0,
    }


def set_limits(payload: dict[str, Any]) -> dict[str, Any]:
    changes: dict[str, str] = {}
    for key, rpc_key in (
        ("max_overall_download_limit", "max-overall-download-limit"),
        ("max_overall_upload_limit", "max-overall-upload-limit"),
    ):
        if key in payload:
            value = payload[key]
            # 0/None/"" → unrestricted. aria2 rejects an empty string for
            # size options with HTTP 400; the literal "0" is its unlimited
            # value (verified against the real binary).
            if value in (None, "", 0, "0"):
                changes[rpc_key] = "0"
            else:
                try:
                    changes[rpc_key] = str(int(value))
                except (TypeError, ValueError) as exc:
                    raise EngineError(400, f"{key} must be an integer (bytes/sec)") from exc
    if not changes:
        raise EngineError(400, "nothing to change")
    ARIA.rpc("aria2.changeGlobalOption", changes)
    return get_limits()


# ── HTTP layer ──────────────────────────────────────────────────────────────

def _health() -> dict[str, Any]:
    version = ARIA.rpc("aria2.getVersion") or {}
    stats = ARIA.rpc("aria2.getGlobalStat") or {}
    return {
        "ok": True,
        "version": ENGINE_VERSION,
        "aria2": str(version.get("version") or ""),
        "torrents": {
            "active": _num(stats.get("numActive"), 0) or 0,
            "waiting": _num(stats.get("numWaiting"), 0) or 0,
            "stopped": _num(stats.get("numStopped"), 0) or 0,
        },
    }


class Handler(BaseHTTPRequestHandler):
    server_version = f"EthosTorrentEngine/{ENGINE_VERSION}"

    def _reply(self, status_code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _query(self) -> dict[str, str]:
        query = urllib.parse.urlsplit(self.path).query
        return {k: v[0] for k, v in urllib.parse.parse_qs(query).items()}

    def _json_body(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError as exc:
            raise EngineError(400, "invalid Content-Length") from exc
        if length <= 0 or length > MAX_BODY:
            raise EngineError(400, "invalid body size")
        try:
            payload = json.loads(self.rfile.read(length).decode())
        except (UnicodeDecodeError, ValueError) as exc:
            raise EngineError(400, "invalid JSON") from exc
        if not isinstance(payload, dict):
            raise EngineError(400, "body must be a JSON object")
        return payload

    def do_GET(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        try:
            if route == "/health":
                self._reply(200, _health())
            elif route == "/status":
                self._reply(200, status(self._query()))
            elif route == "/files":
                self._reply(200, files(_require_gid(self._query())))
            elif route == "/limits":
                self._reply(200, get_limits())
            else:
                self._reply(404, {"error": "not found"})
        except EngineError as exc:
            self._reply(exc.status, {"error": exc.message})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"GET {route} failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error": str(exc)[:300]})

    def do_POST(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        try:
            payload = self._json_body()
            if route == "/add":
                self._reply(200, add(payload))
            elif route in {"/pause", "/resume", "/cancel"}:
                gid = _require_gid(payload)
                if route == "/pause":
                    ARIA.rpc("aria2.pause", gid)
                    self._reply(200, {})
                elif route == "/resume":
                    ARIA.rpc("aria2.unpause", gid)
                    self._reply(200, {})
                else:
                    self._reply(200, cancel(gid))
            else:
                self._reply(404, {"error": "not found"})
        except EngineError as exc:
            self._reply(exc.status, {"error": exc.message})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"POST {route} failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error": str(exc)[:300]})

    def do_PUT(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        try:
            if route == "/limits":
                self._reply(200, set_limits(self._json_body()))
            else:
                self._reply(404, {"error": "not found"})
        except EngineError as exc:
            self._reply(exc.status, {"error": exc.message})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"PUT {route} failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error": str(exc)[:300]})

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 — base-class signature
        # stdout/stderr is captured by the EthOS package supervisor into the
        # unified log as `pkg:ethos-torrent-engine`.
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    if not PACKAGE_DIR or not DATA_DIR:
        print("ETHOS_PACKAGE_DIR/ETHOS_PACKAGE_DATA_DIR not set", file=sys.stderr, flush=True)
        return 2
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True

    def _stop(signum: int, frame: Any) -> None:  # noqa: ARG001
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    try:
        ARIA.start()
        print(f"torrent engine listening on 127.0.0.1:{PORT} "
              f"(aria2 rpc on 127.0.0.1:{ARIA.rpc_port})", file=sys.stderr, flush=True)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    except EngineError as exc:
        print(f"torrent engine failed to start: {exc.message}", file=sys.stderr, flush=True)
        return 1
    finally:
        ARIA.shutdown()
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
