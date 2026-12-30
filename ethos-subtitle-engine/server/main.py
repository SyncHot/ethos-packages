#!/usr/bin/env python3
"""EthOS Subtitle Engine — local SRT generation via faster-whisper.

Runs inside package private venv.
Endpoints:
  GET  /health          {"ok": true}
  POST /transcribe      {"video_path": "..."} -> {"srt_path": "...", "status": "queued"}
"""

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOOL_VERSION = "1.0.0"
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8110"))
MAX_BODY = 16 * 1024 * 1024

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
            video_path = req.get("video_path","")
            # Stub implementation: return dummy SRT path
            srt_path = video_path.rsplit(".",1)[0] + ".srt" if video_path else ""
            # In real implementation: extract audio, run faster-whisper, write SRT
            self._reply(200, {"status":"queued","video_path":video_path,"srt_path":srt_path})
        except Exception as exc:
            print(f"/transcribe failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error":str(exc)[:300]})

    def log_message(self, fmt: str, *args) -> None:
        print(f"{self.address_string()} {fmt % args}", file=sys.stderr, flush=True)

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