#!/usr/bin/env python3
"""EthOS Music Engine — yt-dlp behind a small loopback HTTP API.

Runs inside the package's private virtualenv (manifest `runtime: "venv"`).
The EthOS core calls it on 127.0.0.1:<python.port> and never imports yt-dlp
itself, which keeps the ~17 MB extractor out of the core environment.

Endpoints
    GET  /health                     {"ok", "version", "ffmpeg"}
    POST /search  {query, limit}     {"items": [{id, title, artist, duration, thumbnail}]}
    POST /resolve {video_id, fmt}    {id, title, artist, duration, thumbnail, url, ext}
    POST /download {video_id, dest_dir, stem}   {"path": "<absolute path>"}

All endpoints are loopback-only: the server binds 127.0.0.1 and runs as the
`ethos-nas` service user, the same identity as the core.
"""

import json  # noqa: I001
import os
import random
import shutil
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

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
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8096"))
MAX_BODY = 64 * 1024

# YouTube rotates which player clients are allowed per video/IP: some videos
# refuse the default client while serving the same request from another one
# (yt-dlp issue #11528). yt-dlp tries the list in order and falls back. The
# wider the rotation, the fewer requests hit a dead-end client (#210).
PLAYER_CLIENTS = [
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
AUDIO_EXTS = {".m4a", ".mp3", ".opus", ".webm", ".ogg", ".aac"}

# The bot check ("Sign in to confirm you're not a bot") hits individual
# extraction requests at random (#210): the same video resolves seconds later,
# often from a different client. Retry a few times with a fresh client order
# before giving up; each attempt still walks PLAYER_CLIENTS inside yt-dlp.
RESOLVE_ATTEMPTS = 3
_BOT_CHECK_MARKERS = ("sign in to confirm", "not a bot")

import yt_dlp  # noqa: E402  (imported after the env is read; package venv only)
import yt_dlp.version  # noqa: E402,F401  (submodule: makes yt_dlp.version visible to type checkers)


def _ydl(opts: dict):
    return yt_dlp.YoutubeDL(opts)  # type: ignore[arg-type] — yt-dlp stubs want a narrower params type


def _is_bot_check(exc: Exception) -> bool:
    text = str(exc).lower()
    return any(marker in text for marker in _BOT_CHECK_MARKERS)


# yt-dlp 2026.12+ solves YouTube's JS challenges through EJS (the separate
# yt-dlp-ejs package) with a JS runtime. Without it the player API returns
# LOGIN_REQUIRED ("Sign in to confirm you're not a bot") even with the latest
# extractor. `web_music` is the audio-first client YouTube serves without a
# PO Token; `web_embedded` is the fallback that works from the same IP (#138).
def _node_runtime() -> dict:
    node = shutil.which("node") or ("/usr/local/bin/node" if os.path.exists("/usr/local/bin/node") else "")
    if not node:
        return {}
    return {"node": {"path": node}}


def _js_runtime_opts() -> dict:
    runtime = _node_runtime()
    return {"js_runtimes": runtime} if runtime else {}


def _client_order() -> list[str]:
    """Keep the EJS-friendly music clients first; shuffle the rest for retries."""
    preferred = PLAYER_CLIENTS[:2]
    rest = [c for c in PLAYER_CLIENTS if c not in preferred]
    random.shuffle(rest)
    return [*preferred, *rest]


def _extract_with_retry(run, opts_for):
    """Run ``run(opts)``; on a YouTube bot check retry with a fresh client order.

    ``opts_for(clients)`` builds the YoutubeDL options for one attempt. Only
    bot-check failures are retried — hard errors (private/deleted video) must
    surface immediately instead of burning three attempts.
    """
    for attempt in range(RESOLVE_ATTEMPTS):
        try:
            return run(opts_for(_client_order()))
        except Exception as exc:  # noqa: BLE001 — yt-dlp raises many error types
            if not _is_bot_check(exc) or attempt == RESOLVE_ATTEMPTS - 1:
                raise
            time.sleep(0.7 + random.uniform(0.3, 1.2))
    raise RuntimeError("unreachable: the retry loop always returns or raises")  # pragma: no cover


def search(query: str, limit: int) -> list[dict]:
    """Flat search — cheap (no per-video extraction)."""
    opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": "in_playlist",
        "noplaylist": False,
    }
    with _ydl(opts) as ydl:
        info = ydl.extract_info(f"ytsearch{limit}:{query}", download=False)
    items = []
    for entry in info.get("entries") or []:
        if not entry:
            continue
        video_id = entry.get("id") or ""
        if not video_id:
            continue
        items.append({
            "id": video_id,
            "title": (entry.get("title") or "Bez tytułu").strip(),
            "artist": (entry.get("uploader") or entry.get("channel") or "").strip()
            or "Nieznany artysta",
            "duration": int(entry.get("duration") or 0),
            "thumbnail": entry.get("thumbnail") or f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
        })
    return items


def resolve(video_id: str, fmt: str) -> dict:
    """Metadata + a direct (IP-bound) stream URL for one video."""
    url = f"https://www.youtube.com/watch?v={video_id}"

    def run(opts):  # noqa: ANN202 — yt-dlp's _InfoDict is a dict subclass; keep it unannotated
        with _ydl(opts) as ydl:
            return ydl.extract_info(url, download=False)

    def opts_for(clients: list[str]) -> dict:
        opts = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "format": fmt or "bestaudio/best",
            "extractor_args": {"youtube": {"player_client": clients}},
        }
        opts.update(_js_runtime_opts())
        return opts

    info = _extract_with_retry(run, opts_for)
    return {
        "id": info.get("id") or video_id,
        "title": (info.get("title") or "").strip(),
        "artist": (info.get("uploader") or info.get("channel") or "").strip(),
        "duration": int(info.get("duration") or 0),
        "thumbnail": info.get("thumbnail") or f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
        "url": info.get("url") or "",
        "ext": info.get("ext") or "",
    }


# 128 kbps AAC: transparent enough for music at roughly a third of the size of
# the old 192 kbps setting, and long podcasts stay ~1 MB per minute.
AUDIO_QUALITY = "128"
AUDIO_BITRATE_KBPS = 160
# `/best` is the safety net for clients that only expose a progressive mp4
# (web_music format 18 / web_embedded format 96); ffmpeg extracts the audio to
# m4a. Without the fallback those clients fail with "Requested format is not available".
DOWNLOAD_FORMAT = (
    f"bestaudio[abr<={AUDIO_BITRATE_KBPS}]/bestaudio[acodec!=none]/bestaudio[ext=m4a]/bestaudio/best"
)
# A file above this is re-encoded down (96 kbps) instead of being rejected.
MAX_AUDIO_BYTES = 60 * 1024 * 1024
SHRINK_BITRATE = "96k"


def _shrink(path: str) -> bool:
    """Re-encode an over-sized audio file to 96 kbps in place (ffmpeg required)."""
    if not shutil.which("ffmpeg"):
        return False
    temp = f"{path}.shrink.m4a"
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", path, "-vn", "-c:a", "aac", "-b:a", SHRINK_BITRATE,
        "-movflags", "+faststart", temp,
    ]
    try:
        subprocess.run(cmd, check=True, timeout=900)
        if os.path.getsize(temp) >= os.path.getsize(path):
            os.unlink(temp)
            return False
        os.replace(temp, path)
        return True
    except (subprocess.SubprocessError, OSError):
        try:
            if os.path.exists(temp):
                os.unlink(temp)
        except OSError:
            pass
        return False


def download(video_id: str, dest_dir: str, stem: str) -> dict:
    """Download bestaudio into ``dest_dir`` and return the produced file."""
    target = os.path.abspath(dest_dir)
    if not os.path.isdir(target):
        raise ValueError(f"dest_dir is not a directory: {target}")
    clean_stem = os.path.basename(stem or video_id).strip() or video_id

    url = f"https://www.youtube.com/watch?v={video_id}"

    def run(opts: dict) -> bool:
        with _ydl(opts) as ydl:
            ydl.download([url])
        return True

    def opts_for(clients: list[str]) -> dict:
        opts = {
            "quiet": True,
            "no_warnings": True,
            # Audio only, bitrate-capped and never the whole video: plain "best" falls
            # back to a video stream when no audio-only format is served, which is how
            # a 4-minute song turned into a 100 MB file.
            "format": DOWNLOAD_FORMAT,
            "outtmpl": os.path.join(target, f"{clean_stem}.%(ext)s"),
            "noplaylist": True,
            # The download must use a client YouTube actually serves this video to.
            "extractor_args": {"youtube": {"player_client": clients}},
        }
        opts.update(_js_runtime_opts())
        if shutil.which("ffmpeg"):
            opts["postprocessors"] = [{
                "key": "FFmpegExtractAudio",
                "preferredcodec": "m4a",
                "preferredquality": AUDIO_QUALITY,
            }]
        return opts

    # A bot check fires during extraction, before any byte is written, so a
    # retry can never duplicate or corrupt a partial download.
    _extract_with_retry(run, opts_for)

    # Exact prefix match on purpose — glob() would treat [ ] * ? in titles as
    # wildcards and miss files like "… [Lyrics Video 4k] …".
    prefix = clean_stem + "."
    candidates = sorted(
        (
            os.path.join(target, name) for name in os.listdir(target)
            if name.startswith(prefix) and os.path.splitext(name)[1].lower() in AUDIO_EXTS
        ),
        key=lambda path: os.path.getmtime(path),
        reverse=True,
    )
    if not candidates:
        raise RuntimeError("download finished but no audio file was produced")
    produced = candidates[0]
    shrunk = False
    try:
        if os.path.getsize(produced) > MAX_AUDIO_BYTES:
            shrunk = _shrink(produced)
    except OSError:
        shrunk = False
    return {"path": produced, "shrunk": shrunk, "size": os.path.getsize(produced)}


class Handler(BaseHTTPRequestHandler):
    server_version = f"EthosMusicEngine/{TOOL_VERSION}"

    def _reply(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        if self.path.split("?", 1)[0] != "/health":
            self._reply(404, {"error": "not found"})
            return
        self._reply(200, {
            "ok": True,
            "version": getattr(yt_dlp.version, "__version__", ""),
            "ffmpeg": bool(shutil.which("ffmpeg")),
        })

    def do_POST(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            self._reply(400, {"error": "invalid body size"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode())
        except (UnicodeDecodeError, ValueError):
            self._reply(400, {"error": "invalid JSON"})
            return
        try:
            if route == "/search":
                query = str(payload.get("query") or "").strip()
                if not query:
                    raise ValueError("query is required")
                limit = max(1, min(int(payload.get("limit") or 10), 100))
                self._reply(200, {"items": search(query, limit)})
            elif route == "/resolve":
                video_id = str(payload.get("video_id") or "").strip()
                if not video_id:
                    raise ValueError("video_id is required")
                self._reply(200, resolve(video_id, str(payload.get("fmt") or "")))
            elif route == "/download":
                video_id = str(payload.get("video_id") or "").strip()
                if not video_id:
                    raise ValueError("video_id is required")
                result = download(
                    video_id,
                    str(payload.get("dest_dir") or ""),
                    str(payload.get("stem") or ""),
                )
                self._reply(200, result)
            else:
                self._reply(404, {"error": "not found"})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"{route} failed: {exc}", file=sys.stderr, flush=True)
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

    def log_message(self, format: str, *args) -> None:  # noqa: A002 — must match BaseHTTPRequestHandler
        # stdout/stderr is captured by the EthOS package supervisor into the
        # unified log as `pkg:ethos-music-engine`.
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as exc:
        # A busy port is an operator misconfiguration (ETHOS_PACKAGE_PORT set
        # by hand, or a stale process), not a crash: exit with a readable
        # message instead of a traceback the supervisor would restart-loop on (#207).
        print(f"music engine cannot bind 127.0.0.1:{PORT}: {exc}. "
              f"Another process holds this port — set ETHOS_PACKAGE_PORT to a "
              f"free one (the core remaps busy ports automatically) and restart "
              f"the package.", file=sys.stderr, flush=True)
        return 2
    server.daemon_threads = True
    print(f"music engine listening on 127.0.0.1:{PORT} (yt-dlp "
          f"{getattr(yt_dlp.version, '__version__', '?')})", file=sys.stderr, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
