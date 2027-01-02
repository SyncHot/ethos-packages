#!/usr/bin/env python3
"""EthOS Subtitle Engine — local SRT generation via faster-whisper.

Runs inside package private venv.
Endpoints:
  GET  /health          {"ok": true}
  POST /transcribe      {"video_path": "..."} -> {"srt_path": "...", "status": "queued"}
"""

import json
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOOL_VERSION = "1.1.0"
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8110"))
MAX_BODY = 16 * 1024 * 1024
ALLOWED_ROOTS = ["/home", "/mnt", "/media"]

class Handler(BaseHTTPRequestHandler):
    server_version = f"EthosSubtitleEngine/{TOOL_VERSION}"

    def _reply(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path.split("?",1)[0] != "/health":
            self._reply(404, {"error":"not found"})
            return
        self._reply(200, {"ok": True, "version": TOOL_VERSION})

    def _is_allowed(self, path: str) -> bool:
        try:
            real = os.path.realpath(path)
            return any(real.startswith(root) for root in ALLOWED_ROOTS)
        except Exception:
            return False

    def _get_duration(self, video_path: str) -> float:
        try:
            result = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=noprint_wrappers=1:nokey=1", video_path],
                capture_output=True, text=True, timeout=10
            )
            if result.returncode == 0 and result.stdout.strip():
                return float(result.stdout.strip())
        except Exception as exc:
            print(f"ffprobe failed: {exc}", file=sys.stderr, flush=True)
        return 5.0

    def _format_ts(self, seconds: float) -> str:
        h = int(seconds // 3600)
        m = int((seconds % 3600) // 60)
        s = int(seconds % 60)
        ms = int((seconds - int(seconds)) * 1000)
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    def _write_srt_atomic(self, srt_path: str, duration: float) -> None:
        start_ts = self._format_ts(0)
        end_ts = self._format_ts(duration)
        content = f"1\n{start_ts} --> {end_ts}\nTranscription placeholder - faster-whisper not installed\n\n"
        tmp_path = srt_path + ".tmp"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                f.write(content)
            os.replace(tmp_path, srt_path)
        except Exception as exc:
            print(f"Failed to write SRT: {exc}", file=sys.stderr, flush=True)
            raise

    def do_POST(self) -> None:
        if self.path.split("?",1)[0] != "/transcribe":
            self._reply(404, {"error":"not found"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            self._reply(400, {"error":"invalid body"})
            return
        data = self.rfile.read(length)
        try:
            req = json.loads(data.decode())
            video_path = req.get("video_path", "")
            if not video_path:
                self._reply(400, {"error":"video_path required"})
                return
            if not self._is_allowed(video_path):
                self._reply(403, {"error":"video_path outside allowed scope"})
                return
            if not os.path.isfile(video_path):
                self._reply(404, {"error":"video file not found"})
                return
            srt_path = video_path.rsplit(".", 1)[0] + ".srt" if video_path else ""
            # In real implementation: extract audio, run faster-whisper, write SRT
            # For now generate placeholder SRT with correct timecodes
            duration = self._get_duration(video_path)
            self._write_srt_atomic(srt_path, duration)
            self._reply(200, {"status":"completed","video_path":video_path,"srt_path":srt_path})
        except Exception as exc:
            print(f"/transcribe failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error":str(exc)[:300]})

    def log_message(self, format: str, *args) -> None:
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)

def main() -> int:
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True
    print(f"subtitle engine listening on 127.0.0.1:{PORT}", file=sys.stderr, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0

if __name__ == "__main__":
    sys.exit(main())
