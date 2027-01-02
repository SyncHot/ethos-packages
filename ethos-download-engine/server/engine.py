#!/usr/bin/env python3
"""EthOS Download Engine — yt-dlp behind a small loopback HTTP API.

Runs inside the package's private virtualenv (manifest `runtime: "venv"`).
The EthOS core calls it on 127.0.0.1:<python.port> and never imports yt-dlp
itself, which keeps the extractor out of the core environment (the same split
`ethos-music-engine` made for Music).

Endpoints
    GET  /health                    {"ok", "version", "yt_dlp", "ffmpeg", "active"}
    POST /resolve {url}             metadata + direct URL + format list
    POST /download {url, dir, stem} {"id"} — starts an async download; more
      than MAX_CONCURRENT_DOWNLOADS stay "queued" until a worker frees up
    GET  /status?id=<id>            progress: bytes/total/speed/eta/path/error
    GET  /downloads                 all tracked downloads (newest first)
    POST /cancel {id}               cancel of a queued/running download — works
      without a live progress tick (socket timeout + stall watchdog settle it)

The server binds 127.0.0.1 only and runs as the `ethos-nas` service user, the
same identity as the core. URL validation and SSRF/private-address guards are
the core's job (it is the only caller); the engine enforces that downloads
land in an existing absolute directory and never escape it (realpath
containment of the final file).

ffmpeg is optional: when present the engine may merge separate video+audio
streams; without it only single-file formats are selected. `/health` reports
availability so the core can degrade visibly.
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: I001

import json  # noqa: I001
import os
import queue
import shutil
import sys
import threading
import time
import uuid  # noqa: I001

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

TOOL_VERSION = _resolve_version()
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8103"))
MAX_BODY = 64 * 1024
ALLOWED_SCHEMES = ("http", "https")
# Formats reported per /resolve and download records kept in memory — the
# registry is a polling aid for the core, not a store; it must stay bounded.
MAX_FORMATS = 30
MAX_TRACKED = 200
# Concurrency + stall guards (#208): the core fires downloads in bursts; a
# thread-per-request pool exhausts threads, fds and bandwidth under load.
# Surplus requests stay "queued" until one of the workers frees up.
MAX_CONCURRENT_DOWNLOADS = 3
# yt-dlp socket timeout (seconds): a dead/stalled connection raises instead of
# holding a worker thread forever with no progress ticks to check.
DOWNLOAD_SOCKET_TIMEOUT = 30
# A download reporting no progress hook for this long is settled as an error
# by the watchdog and released via _cancel.
STALL_TIMEOUT = 300
WATCHDOG_INTERVAL = 5.0
# Default output template: title truncated to 180 bytes + id keeps names
# deterministic and collision-free without user input.
DEFAULT_OUTTMPL = "%(title).180B-[%(id)s].%(ext)s"

import yt_dlp  # noqa: E402  (imported after the env is read; package venv only)

# getattr chain: some yt-dlp builds ship no type stubs for `yt_dlp.version`.
YT_DLP_VERSION = str(getattr(getattr(yt_dlp, "version", None), "__version__", "") or "")


class DownloadCancelled(Exception):
    """Raised from a progress hook when /cancel was requested."""


def _ydl(opts: dict):
    # pyright: ignore[reportArgumentType] — yt-dlp stubs type params as a
    # _Params TypedDict; plain dicts are the documented runtime contract.
    return yt_dlp.YoutubeDL(opts)  # pyright: ignore[reportArgumentType]


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None


# yt-dlp 2026.12+ needs EJS (yt-dlp-ejs) + a JS runtime to solve YouTube's
# challenges; without it the player API answers LOGIN_REQUIRED ("Sign in to
# confirm you're not a bot"). `web_music`/`web_embedded` are the clients that
# work without a PO Token from the NAS IP (#139).
YOUTUBE_PLAYER_CLIENTS = [
    "web_music",
    "web_embedded",
    "default",
    "tv",
    "web_safari",
    "mweb",
    "android_vr",
    "ios",
    "android",
]


def _node_runtime() -> dict:
    node = shutil.which("node") or ("/usr/local/bin/node" if os.path.exists("/usr/local/bin/node") else "")
    if not node:
        return {}
    return {"node": {"path": node}}


def _youtube_opts() -> dict:
    opts = {"extractor_args": {"youtube": {"player_client": YOUTUBE_PLAYER_CLIENTS}}}
    runtime = _node_runtime()
    if runtime:
        opts["js_runtimes"] = runtime
    return opts


# ── download registry (in-memory, bounded) ───────────────────────────────────

_state_lock = threading.Lock()
_downloads: dict[str, dict] = {}


def _new_record(download_id: str, url: str, dest_dir: str, stem: str) -> dict:
    return {
        "id": download_id,
        "url": url,
        "dir": dest_dir,
        "stem": stem,
        "status": "queued",
        "created": time.time(),
        "downloaded_bytes": 0,
        "total_bytes": None,
        "speed": None,
        "eta": None,
        "path": None,
        "size": None,
        "error": None,
        "_cancel": threading.Event(),
        "_last_tick": time.time(),
    }


def _snapshot(record: dict) -> dict:
    """Serialize one record. Callers must hold `_state_lock` — this never
    acquires it, so it is safe to call from list-building loops."""
    return {
            "id": record["id"],
            "url": record["url"],
            "status": record["status"],
            "created": record["created"],
            "downloaded_bytes": record["downloaded_bytes"],
            "total_bytes": record["total_bytes"],
            "speed": record["speed"],
            "eta": record["eta"],
            "path": record["path"],
            "filename": os.path.basename(record["path"]) if record["path"] else None,
            "size": record["size"],
            "error": record["error"],
        }


def _prune_locked() -> None:
    """Drop the oldest finished records once the registry exceeds MAX_TRACKED."""
    if len(_downloads) <= MAX_TRACKED:
        return
    finished = sorted(
        (rec for rec in _downloads.values() if rec["status"] in ("finished", "error", "cancelled")),
        key=lambda rec: rec["created"],
    )
    overflow = len(_downloads) - MAX_TRACKED
    for rec in finished[:overflow]:
        _downloads.pop(rec["id"], None)


def _update(record: dict, **fields) -> None:
    with _state_lock:
        record.update(fields)


_TERMINAL_STATUSES = ("finished", "error", "cancelled")


def _settle(record: dict, **fields) -> None:
    """Terminal transition — first writer wins (worker vs stall watchdog)."""
    with _state_lock:
        if record["status"] in _TERMINAL_STATUSES:
            return
        record.update(fields)


# ── URL / path validation ────────────────────────────────────────────────────

def _validate_url(url: str) -> str:
    url = (url or "").strip()
    if not url:
        raise ValueError("url is required")
    scheme = url.split(":", 1)[0].lower() if ":" in url.split("/", 1)[0] else ""
    if scheme not in ALLOWED_SCHEMES:
        raise ValueError(f"unsupported URL scheme (allowed: {', '.join(ALLOWED_SCHEMES)})")
    return url


def _validate_dir(dest_dir: str) -> str:
    """The core validates the scope (download_dir/path_scope); the engine only
    insists on an existing absolute directory and contains the final file."""
    dest_dir = (dest_dir or "").strip()
    if not dest_dir:
        raise ValueError("dir is required")
    if not os.path.isabs(dest_dir):
        raise ValueError("dir must be an absolute path")
    target = os.path.abspath(dest_dir)
    if not os.path.isdir(target):
        raise ValueError(f"dir is not a directory: {target}")
    return target


def _clean_stem(stem: str) -> str:
    """Basename-only, no '%' (would be an outtmpl injection), bounded length."""
    stem = os.path.basename((stem or "").strip()).replace("%", "").strip()
    return stem[:150]


def _contained_in(root: str, path: str) -> bool:
    root = os.path.realpath(root)
    final = os.path.realpath(path)
    return final == root or final.startswith(root + os.sep)


# ── resolve ──────────────────────────────────────────────────────────────────

def _first_entry(info):
    """`--no-playlist` should already collapse playlists; be defensive anyway."""
    entries = info.get("entries")
    if isinstance(entries, list):
        for entry in entries:
            if entry:
                return entry
    return info


def _best_direct(info) -> dict | None:
    """Best single-file (progressive) HTTP format — the core can turn it into
    a plain `http` task without delegating to /download."""
    formats = [
        f for f in (info.get("formats") or [])
        if isinstance(f, dict) and str(f.get("protocol") or "").startswith("http")
    ]
    progressive = [
        f for f in formats
        if f.get("vcodec", "none") != "none" and f.get("acodec", "none") != "none"
    ]
    pool = progressive or formats
    if not pool:
        return None

    def _rank(f: dict):
        bitrate = f.get("tbr") or f.get("vbr") or f.get("abr") or 0
        return (bitrate or 0, f.get("width") or 0, f.get("height") or 0)

    return max(pool, key=_rank)


def _format_view(f: dict) -> dict:
    return {
        "format_id": f.get("format_id"),
        "ext": f.get("ext"),
        "width": f.get("width"),
        "height": f.get("height"),
        "fps": f.get("fps"),
        "vcodec": f.get("vcodec"),
        "acodec": f.get("acodec"),
        "tbr": f.get("tbr"),
        "filesize": f.get("filesize") or f.get("filesize_approx"),
        "protocol": f.get("protocol"),
    }


def resolve(url: str) -> dict:
    """Metadata + a direct URL (when one exists) for a single media URL."""
    url = _validate_url(url)
    opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "noplaylist": True,
        **_youtube_opts(),
    }
    with _ydl(opts) as ydl:
        info = _first_entry(ydl.extract_info(url, download=False))
        try:
            filename = os.path.basename(ydl.prepare_filename(info)) or None
        except Exception:  # noqa: BLE001 — cosmetic hint only
            filename = None

    direct = _best_direct(info)
    direct_url = (direct or {}).get("url") or ""
    if not direct_url and str(info.get("protocol") or "").startswith("http"):
        # Generic extractors for plain files expose no format list; the info
        # dict itself carries the downloadable URL.
        direct_url = info.get("url") or ""
    return {
        "id": info.get("id"),
        "title": (info.get("title") or "").strip() or None,
        "extractor": info.get("extractor"),
        "duration": info.get("duration"),
        "is_live": bool(info.get("is_live")),
        "thumbnail": info.get("thumbnail"),
        "direct": bool(direct_url),
        "url": direct_url,
        "ext": (direct or {}).get("ext") or info.get("ext"),
        "filename": filename,
        "filesize": (direct or {}).get("filesize") or info.get("filesize"),
        "formats": [_format_view(f) for f in (info.get("formats") or [])[:MAX_FORMATS]],
    }


# ── download ─────────────────────────────────────────────────────────────────

def _progress_hook(record: dict):
    def hook(dct: dict) -> None:
        if record["_cancel"].is_set():
            raise DownloadCancelled()
        record["_last_tick"] = time.time()
        # yt-dlp reports "finished" when the byte transfer ends — before
        # merging/post-processing and before the final file is verified. The
        # record only becomes "finished" in _run_download (with a validated
        # path), so a polling core never sees finished-without-file.
        _update(
            record,
            status="downloading",
            downloaded_bytes=dct.get("downloaded_bytes") or record["downloaded_bytes"],
            total_bytes=dct.get("total_bytes") or dct.get("total_bytes_estimate") or record["total_bytes"],
            speed=dct.get("speed") if dct.get("speed") is not None else record["speed"],
            eta=dct.get("eta") if dct.get("eta") is not None else record["eta"],
        )

    return hook


def _produced_path(info) -> str | None:
    for entry in info.get("requested_downloads") or []:
        path = (entry or {}).get("filepath")
        if path:
            return path
    return info.get("filepath") or None


def _run_download(record: dict) -> None:
    if record["_cancel"].is_set():
        # Cancelled while queued — never touch the network.
        _settle(record, status="cancelled")
        print(f"download {record['id']} cancelled before start", file=sys.stderr, flush=True)
        return
    opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": DOWNLOAD_SOCKET_TIMEOUT,
        "progress_hooks": [_progress_hook(record)],
        **_youtube_opts(),
    }
    if ffmpeg_available():
        # Merge separate video+audio when the site serves them apart.
        opts["format"] = "bestvideo*+bestaudio/best"
    else:
        # No ffmpeg → no merge: prefer a progressive single file, else any
        # single format (visible degradation; /health reports ffmpeg=false).
        opts["format"] = "best[acodec!=none][vcodec!=none]/best"
    stem = record["stem"]
    opts["outtmpl"] = os.path.join(record["dir"], f"{stem}.%(ext)s" if stem else DEFAULT_OUTTMPL)

    _update(record, status="downloading")
    try:
        with _ydl(opts) as ydl:
            info = ydl.extract_info(record["url"], download=True)
        # /cancel may have arrived while the blocking call was stuck (no
        # progress ticks): honour it before treating the result as final.
        if record["_cancel"].is_set():
            raise DownloadCancelled()
        path = _produced_path(info)
        if not path or not os.path.isfile(path):
            raise RuntimeError("download finished but no file was produced")
        if not _contained_in(record["dir"], path):
            raise RuntimeError("download escaped the target directory — refused")
        _settle(
            record,
            status="finished",
            path=path,
            size=os.path.getsize(path),
            downloaded_bytes=os.path.getsize(path),
        )
    except DownloadCancelled:
        _settle(record, status="cancelled")
        print(f"download {record['id']} cancelled", file=sys.stderr, flush=True)
    except Exception as exc:  # noqa: BLE001 — every failure must reach the core
        message = str(exc)[:300]
        _settle(record, status="error", error=message)
        print(f"download {record['id']} failed: {message}", file=sys.stderr, flush=True)


# ── bounded worker pool + stall watchdog (#208) ───────────────────────────────

_download_queue: "queue.Queue[dict]" = queue.Queue()
_pool_lock = threading.Lock()
_pool_started = False


def _worker_loop() -> None:
    while True:
        record = _download_queue.get()
        try:
            _run_download(record)
        finally:
            _download_queue.task_done()


def _ensure_workers() -> None:
    """Start the bounded pool once; surplus downloads wait in the queue."""
    global _pool_started
    with _pool_lock:
        if _pool_started:
            return
        _pool_started = True
        for index in range(MAX_CONCURRENT_DOWNLOADS):
            threading.Thread(
                target=_worker_loop, name=f"ethos-download-worker-{index}", daemon=True
            ).start()


def _watchdog_loop() -> None:
    """Settle downloads that stopped reporting progress (stalled connection)."""
    while True:
        time.sleep(WATCHDOG_INTERVAL)
        deadline = time.time() - STALL_TIMEOUT
        with _state_lock:
            running = [rec for rec in _downloads.values() if rec["status"] == "downloading"]
        for record in running:
            if record["_last_tick"] < deadline:
                _settle(record, status="error",
                        error=f"stalled: no progress for {STALL_TIMEOUT:g}s")
                record["_cancel"].set()


_watchdog_lock = threading.Lock()
_watchdog_started = False


def _ensure_watchdog() -> None:
    global _watchdog_started
    with _watchdog_lock:
        if _watchdog_started:
            return
        _watchdog_started = True
        threading.Thread(target=_watchdog_loop, name="ethos-download-watchdog", daemon=True).start()


def start_download(url: str, dest_dir: str, stem: str = "") -> dict:
    url = _validate_url(url)
    target = _validate_dir(dest_dir)
    download_id = uuid.uuid4().hex
    record = _new_record(download_id, url, target, _clean_stem(stem))
    with _state_lock:
        _downloads[download_id] = record
        _prune_locked()
    _ensure_workers()
    _ensure_watchdog()
    _download_queue.put(record)
    return {"id": download_id, "status": record["status"]}


def get_status(download_id: str) -> dict | None:
    with _state_lock:
        record = _downloads.get(download_id)
        return _snapshot(record) if record else None


def list_downloads() -> list[dict]:
    with _state_lock:
        records = sorted(_downloads.values(), key=lambda rec: rec["created"], reverse=True)
        return [_snapshot(rec) for rec in records]


def cancel_download(download_id: str) -> dict | None:
    with _state_lock:
        record = _downloads.get(download_id)
        if not record:
            return None
        # Queued downloads are skipped by the worker; running ones settle on
        # the next progress tick, the socket timeout or the stall watchdog —
        # cancel no longer needs a live progress hook (#208).
        record["_cancel"].set()
        return _snapshot(record)


# ── HTTP layer ───────────────────────────────────────────────────────────────

class Handler(BaseHTTPRequestHandler):
    server_version = f"EthosDownloadEngine/{TOOL_VERSION}"

    def _reply(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _query(self) -> dict[str, str]:
        from urllib.parse import parse_qs, urlparse

        query = urlparse(self.path).query
        return {k: v[0] for k, v in parse_qs(query).items()}

    def _json_body(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            raise ValueError("invalid body size")
        try:
            payload = json.loads(self.rfile.read(length).decode())
        except (UnicodeDecodeError, ValueError) as exc:
            raise ValueError("invalid JSON") from exc
        if not isinstance(payload, dict):
            raise ValueError("body must be a JSON object")
        return payload

    def do_GET(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        try:
            if route == "/health":
                with _state_lock:
                    active = sum(
                        1 for rec in _downloads.values() if rec["status"] in ("queued", "downloading")
                    )
                self._reply(200, {
                    "ok": True,
                    "version": TOOL_VERSION,
                    "yt_dlp": YT_DLP_VERSION,
                    "ffmpeg": ffmpeg_available(),
                    "active": active,
                })
            elif route == "/status":
                download_id = self._query().get("id") or ""
                snapshot = get_status(download_id)
                if snapshot is None:
                    self._reply(404, {"error": "unknown download id"})
                else:
                    self._reply(200, snapshot)
            elif route == "/downloads":
                self._reply(200, {"downloads": list_downloads()})
            else:
                self._reply(404, {"error": "not found"})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"GET {route} failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error": str(exc)[:300]})

    def do_POST(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        try:
            payload = self._json_body()
        except ValueError as exc:
            self._reply(400, {"error": str(exc)})
            return
        try:
            if route == "/resolve":
                self._reply(200, resolve(str(payload.get("url") or "")))
            elif route == "/download":
                result = start_download(
                    str(payload.get("url") or ""),
                    str(payload.get("dir") or ""),
                    str(payload.get("stem") or ""),
                )
                self._reply(202, result)
            elif route == "/cancel":
                download_id = str(payload.get("id") or "")
                snapshot = cancel_download(download_id)
                if snapshot is None:
                    self._reply(404, {"error": "unknown download id"})
                else:
                    self._reply(200, snapshot)
            else:
                self._reply(404, {"error": "not found"})
        except ValueError as exc:
            self._reply(400, {"error": str(exc)})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"POST {route} failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error": str(exc)[:300]})

    def log_request(self, code='-', size='-'):  # noqa: A002 — base-class signature
        # Access-log noise reduction (#207): successful requests (2xx/3xx) are
        # not mirrored to the supervisor's unified log; 4xx/5xx lines and the
        # exception prints below still reach stderr for diagnostics.
        try:
            if int(code) < 400:
                return
        except (TypeError, ValueError):
            pass
        super().log_request(code, size)

    def log_message(self, format: str, *args) -> None:  # noqa: A002 — base-class signature
        # stdout/stderr is captured by the EthOS package supervisor into the
        # unified log as `pkg:ethos-download-engine`.
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as exc:
        # A busy port is an operator misconfiguration (ETHOS_PACKAGE_PORT set
        # by hand, or a stale process), not a crash: exit with a readable
        # message instead of a traceback the supervisor would restart-loop on (#207).
        print(f"download engine cannot bind 127.0.0.1:{PORT}: {exc}. "
              f"Another process holds this port — set ETHOS_PACKAGE_PORT to a "
              f"free one (the core remaps busy ports automatically) and restart "
              f"the package.", file=sys.stderr, flush=True)
        return 2
    server.daemon_threads = True
    print(f"download engine listening on 127.0.0.1:{PORT} (yt-dlp "
          f"{YT_DLP_VERSION or '?'}, ffmpeg="
          f"{'yes' if ffmpeg_available() else 'no'})", file=sys.stderr, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
