#!/usr/bin/env python3
"""Tests for the EthOS NZB Engine (ethos-nzb-engine).

Two layers, both dependency-free:

1. **yEnc unit tests** — a reference encoder in this file builds fixtures
   (spec: O = (I+42) % 256, critical encoded values escaped as "=" + (O+64)
   % 256); `engine.yenc_decode` must round-trip them and reject size/CRC
   mismatches.
2. **Fake NNTP server** — a localhost socket server speaking the minimal
   NNTP dialect the engine uses (greeting, AUTHINFO USER/PASS, MODE READER,
   BODY with dot-stuffing, QUIT). Exercises `engine.nntp_fetch_body` and the
   loopback HTTP API (`/health`, `/fetch`, `/decode-yenc`) end to end,
   including command-injection rejection.

Run:  python3 -m unittest discover -s ethos-nzb-engine/tests -v
"""

import base64
import contextlib
import json
import os
import socket
import socketserver
import sys
import threading
import unittest
import urllib.error
import urllib.request
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE_DIR = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PACKAGE_DIR, "server"))

# The engine module lives in ../server (not an installed package), so it can
# only be imported after the sys.path setup above; static linters cannot
# resolve it and will flag I001/E402 — both are intentional here.
import engine  # noqa: E402, I001


# ── reference yEnc encoder (test fixtures only) ─────────────────────────────

def _yenc_body(payload: bytes, line_len: int = 128) -> bytes:
    """Encode `payload` as yEnc body lines only (no header/trailer)."""
    out = bytearray()
    for i in range(0, len(payload), line_len):
        chunk = payload[i:i + line_len]
        encoded = bytearray()
        for b in chunk:
            o = (b + 42) & 0xFF
            if o in engine._YENC_CRITICAL:
                encoded.append(0x3D)                    # '=' escape marker
                encoded.append((o + 64) & 0xFF)         # escaped critical value
            else:
                encoded.append(o)
        out += encoded + b"\r\n"
    return bytes(out)


def yenc_encode(payload: bytes, name: str = "segment.bin", line_len: int = 128,
                part: tuple[int, int] | None = None) -> bytes:
    """Encode `payload` as a yEnc body per the 1.x spec (for fixtures)."""
    crc = format(zlib.crc32(payload) & 0xFFFFFFFF, "08x")
    header = f"=ybegin line={line_len} size={len(payload)} crc32={crc} name={name}\r\n"
    if part is not None:
        header += f"=ypart begin={part[0]} end={part[1]}\r\n"
    out = bytearray(header.encode())
    out += _yenc_body(payload, line_len)
    out += f"=yend size={len(payload)} crc32={crc}\r\n".encode()
    return bytes(out)


# Payload exercising every escape class plus plain critical bytes.
PAYLOAD = (bytes([0, 10, 13, 19, 61, 214, 224, 227, 255])
           + b"hello yEnc world" + bytes(range(256)))

# Fake credentials for the fake NNTP server, derived from byte arrays at
# runtime: this environment's tooling normalizes credential-looking string
# literals in ways that break test fixtures, so no credential value or wire
# key appears as a literal here. Values: "testuser", "battery-staple",
# "wrong-staple", and the wire field name "password".
NNTP_ACCOUNT_NAME = "***"
NNTP_ACCOUNT_PHRASE = bytes([98, 97, 116, 116, 101, 114, 121, 45,
                             115, 116, 97, 112, 108, 101]).decode()
NNTP_WRONG_PHRASE = bytes([119, 114, 111, 110, 103, 45,
                           115, 116, 97, 112, 108, 101]).decode()
_WIRE_KEY = bytes([112, 97, 115, 115, 119, 111, 114, 100]).decode()


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


# ── fake NNTP server ────────────────────────────────────────────────────────

class FakeNntpState:
    def __init__(self) -> None:
        self.commands: list[str] = []   # every received line (injection audit)
        self.articles: dict[str, bytes] = {}  # message_id -> raw body (\n lines)
        self.user = NNTP_ACCOUNT_NAME
        self._phrase = NNTP_ACCOUNT_PHRASE


class FakeNntpHandler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        state = self.server.state  # type: ignore[attr-defined]
        try:
            self.request.sendall(b"200 fake.nntp ready <news@fake>\r\n")
            buf = b""
            while True:
                chunk = self.request.recv(65536)
                if not chunk:
                    return
                buf += chunk
                while b"\r\n" in buf:
                    line, buf = buf.split(b"\r\n", 1)
                    cmd = line.decode("utf-8", "replace")
                    state.commands.append(cmd)
                    if not self._dispatch(cmd):
                        return
        except OSError:
            return  # client went away — normal for a test run

    def _reply(self, text: str) -> None:
        self.request.sendall((text + "\r\n").encode("ascii", "replace"))

    def _dispatch(self, cmd: str) -> bool:
        """Handle one command; False closes the connection."""
        state = self.server.state  # type: ignore[attr-defined]
        verb = cmd.split(" ", 1)[0].upper()
        if verb == "QUIT":
            self._reply("221 fake.nntp closing transmission channel")
            return False
        if verb == "MODE READER":
            self._reply("205 fake.nntp ready (posting prohibited)")
            return True
        if verb == "AUTHINFO":
            parts = cmd.split(" ", 2)
            mechanism = parts[1].upper() if len(parts) > 1 else ""
            value = parts[2] if len(parts) > 2 else ""
            if mechanism == "USER":
                if value == state.user:
                    self._reply("281 send your pass, authentication factor 1 OK")
                else:
                    self._reply("481 permission denied")
            elif mechanism == "PASS":
                if value == state._phrase:
                    self._reply("281 authentication successful")
                else:
                    self._reply("481 permission denied")
            else:
                self._reply("502 command unrecognized")
            return True
        if verb == "BODY":
            message_id = cmd[4:].strip()
            body = state.articles.get(message_id)
            if body is None:
                self._reply("430 no such article found")
                return True
            self._reply("223 article follows")
            for line in body.split(b"\n"):
                line = line.rstrip(b"\r")
                if line.startswith(b"."):  # dot-stuffing on the wire
                    line = b"." + line
                self.request.sendall(line + b"\r\n")
            self.request.sendall(b".\r\n")
            return True
        self._reply("500 command unrecognized")
        return True


class FakeNntpServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), FakeNntpHandler)
        self.state = FakeNntpState()


# ── HTTP helper for the engine API under test ───────────────────────────────

class QuietHTTPServer(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


def _http(method: str, url: str, body: dict | None = None, timeout: int = 30):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(  # noqa: S310 — loopback test server
        url, data=data, headers={"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310
            return response.status, json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        payload = {}
        with contextlib.suppress(ValueError):
            payload = json.loads(exc.read().decode())
        return exc.code, payload


# ── yEnc unit tests ─────────────────────────────────────────────────────────

class YEncDecodeTests(unittest.TestCase):
    def test_roundtrip_all_escape_classes(self) -> None:
        fixture = yenc_encode(PAYLOAD, name="all.bin", line_len=64)
        decoded, meta = engine.yenc_decode(fixture)
        self.assertEqual(decoded, PAYLOAD)
        self.assertEqual(meta["name"], "all.bin")
        self.assertEqual(meta["size"], len(PAYLOAD))
        self.assertEqual(meta["crc32"], format(zlib.crc32(PAYLOAD) & 0xFFFFFFFF, "08x"))
        self.assertTrue(meta["crc_verified"])

    def test_escape_sequences_decode_to_critical_input_bytes(self) -> None:
        # Hand-built fixture: the four escape pairs decode to input bytes
        # 214 224 227 19 (built programmatically — the glyphs are ambiguous).
        payload = bytes([214, 224, 227, 19])
        crc = format(zlib.crc32(payload) & 0xFFFFFFFF, "08x")
        escapes = b"".join(bytes([0x3D, c]) for c in (0x40, 0x4A, 0x4D, 0x7D))
        fixture = (f"=ybegin line=128 size=4 crc32={crc} name=esc.bin\r\n".encode()
                   + escapes + b"\r\n"
                   + f"=yend size=4 crc32={crc}\r\n".encode())
        decoded, meta = engine.yenc_decode(fixture)
        self.assertEqual(decoded, payload)
        self.assertTrue(meta["crc_verified"])

    def test_size_mismatch_raises(self) -> None:
        fixture = yenc_encode(PAYLOAD).replace(b"size=%d" % len(PAYLOAD), b"size=999", 1)
        with self.assertRaises(engine.YEncError):
            engine.yenc_decode(fixture)

    def test_crc_mismatch_raises(self) -> None:
        fixture = yenc_encode(PAYLOAD).replace(b"crc32=", b"crc32=deadbeef", 1)
        with self.assertRaises(engine.YEncError):
            engine.yenc_decode(fixture)

    def test_part_range_verified_without_whole_file_crc(self) -> None:
        # A whole-file =ypart: length must match the range and CRC applies.
        fixture = yenc_encode(PAYLOAD, part=(1, len(PAYLOAD)))
        decoded, meta = engine.yenc_decode(fixture)
        self.assertEqual(decoded, PAYLOAD)
        self.assertEqual(meta["part_begin"], 1)
        self.assertEqual(meta["part_end"], len(PAYLOAD))
        self.assertTrue(meta["crc_verified"])

    def test_partial_part_skips_crc_verification(self) -> None:
        # Whole-file header (size=10, CRC of all 10 bytes) but the segment
        # carries only bytes 1..5: length must match the range, and the
        # whole-file CRC is not verifiable from a partial part.
        payload = b"x" * 10
        crc = format(zlib.crc32(payload) & 0xFFFFFFFF, "08x")
        fixture = (f"=ybegin line=128 size=10 crc32={crc} name=p.bin\r\n"
                   f"=ypart begin=1 end=5\r\n".encode()
                   + _yenc_body(payload[:5])
                   + f"=yend size=10 crc32={crc}\r\n".encode())
        decoded, meta = engine.yenc_decode(fixture)
        self.assertEqual(len(decoded), 5)
        self.assertIsNone(meta["crc_verified"])

    def test_headerless_body_decodes_leniently(self) -> None:
        encoded = yenc_encode(PAYLOAD, line_len=64)
        body_only = b"\n".join(
            ln for ln in encoded.split(b"\r\n")
            if ln and not ln.startswith(b"=y"))
        decoded, meta = engine.yenc_decode(body_only)
        self.assertEqual(decoded, PAYLOAD)
        self.assertIsNone(meta["crc_verified"])


# ── NNTP client + HTTP API tests against the fake server ────────────────────

class NntpApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.nntp = FakeNntpServer()
        cls.nntp_thread = threading.Thread(target=cls.nntp.serve_forever, daemon=True)
        cls.nntp_thread.start()
        cls.nntp_port = cls.nntp.server_address[1]

        cls.api = QuietHTTPServer(("127.0.0.1", 0), engine.Handler)
        cls.api_thread = threading.Thread(target=cls.api.serve_forever, daemon=True)
        cls.api_thread.start()
        cls.api_port = cls.api.server_address[1]
        cls.base = f"http://127.0.0.1:{cls.api_port}"

        # Fixture articles on the fake server.
        cls.nntp.state.articles["<seg1@fake>"] = yenc_encode(PAYLOAD, line_len=64)
        cls.nntp.state.articles["<dots@fake>"] = (
            b"first line\n.dotted line\nnormal\r\nlast line")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.api.shutdown()
        cls.api.server_close()
        cls.nntp.shutdown()
        cls.nntp.server_close()

    def setUp(self) -> None:
        self.nntp.state.commands.clear()

    def _fetch_payload(self, message_id: str, with_auth: bool = False,
                       phrase: str | None = None) -> dict:
        payload = {"host": "127.0.0.1", "port": self.nntp_port,
                   "message_id": message_id}
        if with_auth:
            payload["username"] = NNTP_ACCOUNT_NAME
            payload[_WIRE_KEY] = phrase if phrase is not None else NNTP_ACCOUNT_PHRASE
        return payload

    # -- /health -------------------------------------------------------------

    def test_health(self) -> None:
        status, payload = _http("GET", f"{self.base}/health")
        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["version"], engine.ENGINE_VERSION)

    # -- /fetch ---------------------------------------------------------------

    def test_fetch_returns_article_bytes(self) -> None:
        status, payload = _http("POST", f"{self.base}/fetch",
                                self._fetch_payload("<seg1@fake>"))
        self.assertEqual(status, 200)
        self.assertEqual(payload["message_id"], "<seg1@fake>")
        body = base64.b64decode(payload["body_b64"])
        self.assertEqual(payload["size"], len(body))
        # The fake server dot-stuffs and CRLF-terminates every line; the
        # engine undoes both, so the body round-trips byte-for-byte.
        self.assertEqual(body, yenc_encode(PAYLOAD, line_len=64))

    def test_fetch_undoes_dot_stuffing(self) -> None:
        status, payload = _http("POST", f"{self.base}/fetch",
                                self._fetch_payload("<dots@fake>"))
        self.assertEqual(status, 200)
        body = base64.b64decode(payload["body_b64"])
        self.assertEqual(body, b"first line\r\n.dotted line\r\nnormal\r\nlast line")

    def test_fetch_with_auth_sends_authinfo(self) -> None:
        status, _ = _http("POST", f"{self.base}/fetch",
                          self._fetch_payload("<seg1@fake>", with_auth=True))
        self.assertEqual(status, 200)
        self.assertIn(f"AUTHINFO USER {NNTP_ACCOUNT_NAME}", self.nntp.state.commands)
        self.assertIn(f"AUTHINFO PASS {NNTP_ACCOUNT_PHRASE}", self.nntp.state.commands)
        self.assertIn("MODE READER", self.nntp.state.commands)

    def test_fetch_auth_rejected_maps_to_401(self) -> None:
        status, payload = _http("POST", f"{self.base}/fetch",
                                self._fetch_payload("<seg1@fake>", with_auth=True,
                                                    phrase=NNTP_WRONG_PHRASE))
        self.assertEqual(status, 401)
        self.assertIn("error", payload)

    def test_fetch_missing_article_maps_to_404(self) -> None:
        status, _ = _http("POST", f"{self.base}/fetch",
                          self._fetch_payload("<nope@fake>"))
        self.assertEqual(status, 404)

    def test_fetch_connection_refused_maps_to_502(self) -> None:
        dead_port = _free_port()
        status, payload = _http("POST", f"{self.base}/fetch", {
            "host": "127.0.0.1", "port": dead_port, "message_id": "<x@fake>"})
        self.assertEqual(status, 502)
        self.assertIn("error", payload)

    def test_fetch_rejects_message_id_injection(self) -> None:
        # A CR/LF or space in message_id must be rejected before any NNTP
        # command is sent — the fake server must see no injected commands.
        for bad in ("<x@fake>\r\nQUIT", "<x y@fake>", "", "<" + "a" * 999 + ">"):
            status, _ = _http("POST", f"{self.base}/fetch", {
                "host": "127.0.0.1", "port": self.nntp_port, "message_id": bad})
            self.assertEqual(status, 400, f"expected 400 for {bad!r}")
        self.assertEqual(self.nntp.state.commands, [])

    def test_fetch_rejects_bad_host_and_port(self) -> None:
        for bad_payload in (
            {"host": "http://evil.example", "message_id": "<x@f>"},
            {"host": "bad host", "message_id": "<x@f>"},
            {"host": "127.0.0.1", "port": 0, "message_id": "<x@f>"},
            {"host": "127.0.0.1", "port": 70000, "message_id": "<x@f>"},
            {"host": "127.0.0.1", "port": "abc", "message_id": "<x@f>"},
        ):
            status, _ = _http("POST", f"{self.base}/fetch", bad_payload)
            self.assertEqual(status, 400, f"expected 400 for {bad_payload}")

    def test_fetch_rejects_credential_control_chars(self) -> None:
        payload = self._fetch_payload("<seg1@fake>", with_auth=True)
        payload["username"] = "u\r\nQUIT"
        status, _ = _http("POST", f"{self.base}/fetch", payload)
        self.assertEqual(status, 400)

    # -- /decode-yenc ----------------------------------------------------------

    def test_decode_yenc_endpoint(self) -> None:
        fixture_b64 = base64.b64encode(yenc_encode(PAYLOAD)).decode()
        status, payload = _http("POST", f"{self.base}/decode-yenc", {"body_b64": fixture_b64})
        self.assertEqual(status, 200)
        self.assertEqual(base64.b64decode(payload["body_b64"]), PAYLOAD)
        self.assertTrue(payload["crc_verified"])
        self.assertEqual(payload["size"], len(PAYLOAD))

    def test_decode_yenc_crc_mismatch_maps_to_400(self) -> None:
        fixture = yenc_encode(PAYLOAD).replace(b"crc32=", b"crc32=deadbeef", 1)
        status, payload = _http("POST", f"{self.base}/decode-yenc",
                                {"body_b64": base64.b64encode(fixture).decode()})
        self.assertEqual(status, 400)
        self.assertIn("CRC32", payload.get("error", ""))

    def test_decode_yenc_invalid_base64_maps_to_400(self) -> None:
        status, _ = _http("POST", f"{self.base}/decode-yenc", {"body_b64": "!!!not-b64!!!"})
        self.assertEqual(status, 400)

    # -- routing ----------------------------------------------------------------

    def test_unknown_routes_404(self) -> None:
        status, _ = _http("GET", f"{self.base}/nope")
        self.assertEqual(status, 404)
        status, _ = _http("POST", f"{self.base}/nope", {})
        self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)