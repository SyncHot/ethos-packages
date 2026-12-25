#!/usr/bin/env python3
"""EthOS NZB Engine — NNTP segment fetching behind a small loopback HTTP API.

Runs inside the package's private virtualenv (manifest `runtime: "venv"`).
The EthOS core calls it on 127.0.0.1:<python.port> and never imports the
engine itself. The core owns NZB parsing, news-server configuration and
multi-segment reassembly; this engine only fetches raw article bodies by
message-id and decodes single yEnc segments.

Endpoints
    GET  /health                       {"ok", "version"}
    POST /fetch   {host, port?, username?, password?, message_id, timeout?}
                                      {"message_id", "size", "body_b64"}
    POST /decode-yenc {body_b64}       {"size", "crc32", "name"?, "part_begin"?,
                                        "part_end"?, "crc_verified", "body_b64"}

NNTP notes
    `nntplib` was removed from the Python standard library in 3.13 (PEP 594)
    and this package targets Python 3.14, so NNTP is implemented directly on
    `socket`: greeting -> optional AUTHINFO USER/PASS -> MODE READER
    (best effort) -> BODY <message-id>, reading until the terminating dot and
    undoing dot-stuffing. Host/port/credentials are passed per request by the
    core; the engine validates them (no CR/LF/space injection into the NNTP
    stream) but does not own server configuration or SSRF policy — that stays
    with the core, which is the only caller.

yEnc notes
    Decoding follows the yEnc 1.x spec: each output byte is O = (I + 42) %
    256; critical encoded values (00h, 0Ah, 0Dh, 3Dh) are escaped as "=" +
    (O + 64) % 256, so decoding an escape pair is I = (c - 106) % 256.
    `=ybegin`/`=ypart` headers are parsed for name/size/crc32/part range and
    verified when they cover the decoded range (single-segment scope).

All endpoints are loopback-only: the server binds 127.0.0.1 and runs as the
`ethos-nas` service user, the same identity as the core.
"""

import base64
import binascii
import json
import os
import re
import signal
import socket
import sys
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

ENGINE_VERSION = "1.0.0"
try:
    PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8110"))
except ValueError:
    PORT = 8110

MAX_BODY = 24 * 1024 * 1024            # /decode-yenc carries base64 segments
MAX_ARTICLE_BYTES = 64 * 1024 * 1024   # cap on a single fetched article
NNTP_DEFAULT_PORT = 119
NNTP_TIMEOUT = 30.0
NNTP_MAX_LINE = 65536

# Printable ASCII without space/control chars — message-ids never contain
# whitespace, and rejecting it blocks command injection into the NNTP stream.
_MSGID_RE = re.compile(r"^[\x21-\x7e]{1,998}$")
# Hostname / IPv4 / IPv6 literal; no schemes, no spaces, no control chars.
_HOST_RE = re.compile(r"^[A-Za-z0-9._:-]{1,253}$")

# yEnc critical *encoded* values (spec: 00h NULL, 0Ah LF, 0Dh CR, 3Dh '=').
_YENC_CRITICAL = frozenset((0x00, 0x0A, 0x0D, 0x3D))


class EngineError(Exception):
    """An error the core should see as an HTTP status, not a 500."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message[:300]


class YEncError(Exception):
    """A yEnc fixture/header problem (size or CRC mismatch, malformed data)."""


# ── yEnc decoding ───────────────────────────────────────────────────────────

def _parse_ybegin(line: str) -> dict[str, Any]:
    """Parse a `=ybegin` header line into the meta dict."""
    meta: dict[str, Any] = {"line": None}
    # name= may contain spaces and runs to end of line — parse it first.
    m = re.search(r"name=(.*)$", line)
    if m and m.group(1):
        meta["name"] = m.group(1).strip()
    for key in ("line", "size", "crc32"):
        km = re.search(rf"\b{key}=(\S+)", line)
        if not km:
            continue
        try:
            if key == "crc32":
                meta[key] = km.group(1).lower()
            else:
                meta[key] = int(km.group(1))
        except ValueError:
            continue  # malformed optional field — ignore, keep decoding
    return meta


def _decode_yenc_line(line: bytes, out: bytearray) -> None:
    """Decode one yEnc body line into `out` (escape pairs and plain bytes)."""
    j = 0
    n = len(line)
    while j < n:
        c = line[j]
        if c == 0x3D:  # '=' escape marker: next byte is (O + 64) % 256
            if j + 1 >= n:
                break  # dangling escape at end of line — ignore
            out.append((line[j + 1] - 106) & 0xFF)
            j += 2
        else:
            out.append((c - 42) & 0xFF)
            j += 1


def yenc_decode(data: bytes) -> tuple[bytes, dict[str, Any]]:
    """Decode a yEnc body (one segment) into raw bytes.

    Returns `(decoded, meta)` where meta carries `name`, `size`, `crc32`,
    `part_begin`, `part_end`, `line` and `crc_verified` (True when the header
    CRC covered the decoded range and matched, None when not verifiable).
    Raises `YEncError` on a size mismatch or a verifiable CRC mismatch.
    Bodies without a `=ybegin` header are decoded leniently (no verification).
    """
    lines = data.split(b"\n")
    lines = [ln[:-1] if ln.endswith(b"\r") else ln for ln in lines]
    n = len(lines)

    meta: dict[str, Any] = {
        "name": None, "size": None, "crc32": None,
        "part_begin": None, "part_end": None, "line": None,
        "crc_verified": None,
    }
    i = 0
    header_found = False
    while i < n:
        if lines[i].startswith(b"=ybegin"):
            header_found = True
            meta.update(_parse_ybegin(lines[i].decode("utf-8", "replace")))
            i += 1
            if i < n and lines[i].startswith(b"=ypart"):
                bm = re.search(rb"begin=(\d+)", lines[i])
                em = re.search(rb"end=(\d+)", lines[i])
                if bm:
                    meta["part_begin"] = int(bm.group(1))
                if em:
                    meta["part_end"] = int(em.group(1))
                i += 1
            break
        i += 1
    if not header_found:
        i = 0  # lenient: treat the whole input as body

    out = bytearray()
    while i < n:
        ln = lines[i]
        if ln.startswith(b"=yend"):
            break
        _decode_yenc_line(ln, out)
        i += 1
    decoded = bytes(out)

    # Verification: a part range gives the expected segment length; the header
    # CRC is only meaningful when the decoded range covers the whole file.
    if meta["part_begin"] is not None and meta["part_end"] is not None:
        expected = meta["part_end"] - meta["part_begin"] + 1
        whole = (meta["part_begin"] == 1 and meta["size"] is not None
                 and meta["part_end"] == meta["size"])
    else:
        expected = meta["size"]
        whole = True
    if expected is not None and len(decoded) != expected:
        raise YEncError(
            f"yEnc size mismatch: header says {expected}, decoded {len(decoded)}")
    if whole and meta["crc32"]:
        actual = format(zlib.crc32(decoded) & 0xFFFFFFFF, "08x")
        if actual != meta["crc32"]:
            raise YEncError(
                f"yEnc CRC32 mismatch: header {meta['crc32']}, decoded {actual}")
        meta["crc_verified"] = True
    return decoded, meta


# ── minimal NNTP client (stdlib sockets; nntplib is gone since 3.13) ────────

def _nntp_status_for(code: int) -> int:
    if code in (481, 482, 502, 503):  # authentication rejected/unavailable
        return 401
    if code == 430:                   # no such article
        return 404
    if 400 <= code < 500:
        return 400
    return 502


def _nntp_read_line(sock_file) -> bytes:
    line = sock_file.readline(NNTP_MAX_LINE + 1)
    if not line:
        raise EngineError(502, "NNTP connection closed unexpectedly")
    return line


def _nntp_response(sock_file, context: str) -> tuple[int, bytes]:
    line = _nntp_read_line(sock_file)
    try:
        return int(line[:3]), line
    except ValueError:
        raise EngineError(502, f"NNTP {context}: malformed response") from None


def _nntp_command(sock_file, command: str) -> None:
    sock_file.write(command.encode("ascii") + b"\r\n")
    sock_file.flush()


def nntp_fetch_body(host: str, port: int, username: str | None,
                    password: str | None, message_id: str,
                    timeout: float) -> bytes:
    """Fetch one article body by message-id; returns the raw body bytes.

    Body lines are returned joined with CRLF (NNTP wire format) after
    dot-stuffing has been undone. Raises `EngineError` with a mapped status:
    401 auth rejected, 404 article not found, 502 connect/server failure,
    504 timeout. Credentials never appear in exception messages or logs.
    """
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
    except TimeoutError as exc:
        raise EngineError(504, f"NNTP connect to {host}:{port} timed out") from exc
    except (OSError, ValueError) as exc:
        raise EngineError(502, f"cannot connect to NNTP server {host}:{port}: {exc}") from exc
    sock.settimeout(timeout)
    try:
        sock_file = sock.makefile("rwb")
        code, _ = _nntp_response(sock_file, "greeting")
        if code not in (200, 201):
            raise EngineError(502, f"NNTP greeting failed ({code})")

        if username:
            _nntp_command(sock_file, f"AUTHINFO USER {username}")
            code, _ = _nntp_response(sock_file, "AUTHINFO USER")
            if code in (281, 381):  # first factor accepted — send password
                _nntp_command(sock_file, f"AUTHINFO PASS {password or ''}")
                code, _ = _nntp_response(sock_file, "AUTHINFO PASS")
            if code not in (200, 202, 281):
                raise EngineError(401, f"NNTP authentication rejected ({code})")

        # MODE READER: required by some providers, rejected by open servers —
        # best effort, never fatal.
        _nntp_command(sock_file, "MODE READER")
        try:
            _nntp_response(sock_file, "MODE READER")
        except EngineError:
            pass

        _nntp_command(sock_file, f"BODY {message_id}")
        code, _ = _nntp_response(sock_file, "BODY")
        if code != 223:
            raise EngineError(_nntp_status_for(code),
                              f"NNTP BODY failed ({code})")

        body_lines: list[bytes] = []
        total = 0
        while True:
            line = _nntp_read_line(sock_file)
            if line in (b".\r\n", b".\n"):
                break
            total += len(line)
            if total > MAX_ARTICLE_BYTES:
                raise EngineError(502, "NNTP article exceeds the size limit")
            if line.startswith(b".."):  # undo dot-stuffing
                line = line[1:]
            if line.endswith(b"\r\n"):
                line = line[:-2]
            elif line.endswith(b"\n"):
                line = line[:-1]
            body_lines.append(line)
        body = b"\r\n".join(body_lines)

        _nntp_command(sock_file, "QUIT")
        return body
    except EngineError:
        raise
    except TimeoutError as exc:
        raise EngineError(504, f"NNTP transfer from {host}:{port} timed out") from exc
    except OSError as exc:
        raise EngineError(502, f"NNTP transfer failed: {exc}") from exc
    finally:
        try:
            sock.close()
        except OSError:
            pass


# ── request validation ───────────────────────────────────────────────────────

def _clean_str(value: Any, field: str, limit: int) -> str:
    if not isinstance(value, str):
        raise EngineError(400, f"{field} must be a string")
    value = value.strip()
    if not value or len(value) > limit:
        raise EngineError(400, f"{field} must be 1..{limit} characters")
    return value


def _clean_secret(value: Any, field: str) -> str | None:
    """Optional credential: printable + space allowed, control chars banned."""
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise EngineError(400, f"{field} must be a string")
    if len(value) > 256:
        raise EngineError(400, f"{field} too long (max 256)")
    if any(ch < "\x20" or ch == "\x7f" for ch in value):
        raise EngineError(400, f"{field} contains control characters")
    return value


def handle_fetch(payload: dict[str, Any]) -> dict[str, Any]:
    host = _clean_str(payload.get("host"), "host", 253)
    if not _HOST_RE.match(host):
        raise EngineError(400, "host must be a hostname or IP literal")
    raw_port = payload.get("port", NNTP_DEFAULT_PORT)
    try:
        port = int(raw_port)
    except (TypeError, ValueError):
        # bool is an int subclass — reject it explicitly.
        raise EngineError(400, "port must be an integer") from None
    if isinstance(raw_port, bool) or not 1 <= port <= 65535:
        raise EngineError(400, "port must be between 1 and 65535")

    message_id = _clean_str(payload.get("message_id"), "message_id", 998)
    if not _MSGID_RE.match(message_id):
        raise EngineError(400, "message_id contains invalid characters")

    username = _clean_secret(payload.get("username"), "username")
    password = _clean_secret(payload.get("password"), "password")

    raw_timeout = payload.get("timeout", NNTP_TIMEOUT)
    try:
        timeout = float(raw_timeout)
    except (TypeError, ValueError):
        raise EngineError(400, "timeout must be a number") from None
    if isinstance(raw_timeout, bool) or not 1.0 <= timeout <= 300.0:
        raise EngineError(400, "timeout must be between 1 and 300 seconds")

    body = nntp_fetch_body(host, port, username, password, message_id, timeout)
    return {
        "message_id": message_id,
        "size": len(body),
        "body_b64": base64.b64encode(body).decode("ascii"),
    }


def handle_decode_yenc(payload: dict[str, Any]) -> dict[str, Any]:
    body_b64 = payload.get("body_b64")
    if not isinstance(body_b64, str) or not body_b64:
        raise EngineError(400, "body_b64 must be a non-empty base64 string")
    try:
        data = base64.b64decode(body_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise EngineError(400, "body_b64 is not valid base64") from exc
    try:
        decoded, meta = yenc_decode(data)
    except YEncError as exc:
        raise EngineError(400, str(exc)) from exc
    return {
        "size": len(decoded),
        "crc32": format(zlib.crc32(decoded) & 0xFFFFFFFF, "08x"),
        "name": meta["name"],
        "part_begin": meta["part_begin"],
        "part_end": meta["part_end"],
        "crc_verified": meta["crc_verified"],
        "body_b64": base64.b64encode(decoded).decode("ascii"),
    }


# ── HTTP layer ───────────────────────────────────────────────────────────────

class Handler(BaseHTTPRequestHandler):
    server_version = f"EthosNzbEngine/{ENGINE_VERSION}"

    def _reply(self, status_code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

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
                self._reply(200, {"ok": True, "version": ENGINE_VERSION})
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
            if route == "/fetch":
                self._reply(200, handle_fetch(payload))
            elif route == "/decode-yenc":
                self._reply(200, handle_decode_yenc(payload))
            else:
                self._reply(404, {"error": "not found"})
        except EngineError as exc:
            self._reply(exc.status, {"error": exc.message})
        except Exception as exc:  # noqa: BLE001 — report every engine failure to the core
            print(f"POST {route} failed: {exc}", file=sys.stderr, flush=True)
            self._reply(500, {"error": str(exc)[:300]})

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 — base-class signature
        # stdout/stderr is captured by the EthOS package supervisor into the
        # unified log as `pkg:ethos-nzb-engine`. Never log request bodies —
        # /fetch carries news-server credentials.
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True

    def _stop(signum: int, frame: Any) -> None:  # noqa: ARG001
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    try:
        print(f"nzb engine listening on 127.0.0.1:{PORT}", file=sys.stderr, flush=True)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())