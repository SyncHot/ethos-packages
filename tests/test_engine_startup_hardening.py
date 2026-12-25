"""Engine startup/shutdown hardening (#207, follow-up of audit #159).

Guards two P3 resilience fixes in both venv engines
(`ethos-music-engine`, `ethos-download-engine`):

1. **Port conflict** — `main()` must exit with a readable message (port +
   `ETHOS_PACKAGE_PORT` hint) instead of an `OSError` traceback when the port
   is busy, so the supervisor does not restart-loop on a misconfiguration.
2. **Access-log noise** — successful requests (2xx/3xx) must NOT be mirrored
   to the unified log; 4xx/5xx lines and error logging still reach stderr.

The engines import `yt_dlp` at module level (package venv only), so a fake
module is injected before loading — the same pattern as
`ethos-download-engine/tests/test_engine.py`. No network, no real yt-dlp.

Run:  python3 -m unittest tests.test_engine_startup_hardening -v
"""
from __future__ import annotations

import contextlib
import io
import socket
import sys
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINES = ("ethos-music-engine", "ethos-download-engine")


def _install_fake_yt_dlp() -> None:
    """Inject a fake `yt_dlp` (with `.version`) when the real one is absent."""
    try:
        import yt_dlp  # noqa: F401
        return
    except ImportError:
        pass
    module = types.ModuleType("yt_dlp")
    version = types.ModuleType("yt_dlp.version")
    setattr(version, "__version__", "2026.10.26-fake")
    setattr(module, "version", version)

    class FakeYoutubeDL:  # pragma: no cover — never exercised by these tests
        def __init__(self, opts):
            self.opts = opts

    setattr(module, "YoutubeDL", FakeYoutubeDL)
    sys.modules["yt_dlp"] = module
    sys.modules["yt_dlp.version"] = version


def _load_engine(package: str):
    """Load `<package>/server/engine.py` as a fresh module (fake yt-dlp)."""
    _install_fake_yt_dlp()
    import importlib.util

    path = ROOT / package / "server" / "engine.py"
    spec = importlib.util.spec_from_file_location(f"_engine_{package.replace('-', '_')}", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _busy_port() -> socket.socket:
    """Bind (and keep) an ephemeral loopback port so a second bind fails."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)
    return sock


class TestPortConflict(unittest.TestCase):
    def test_busy_port_exits_readable_without_traceback(self):
        for package in ENGINES:
            with self.subTest(package=package):
                engine = _load_engine(package)
                with _busy_port() as busy:
                    port = busy.getsockname()[1]
                    setattr(engine, "PORT", port)  # main() reads the module global at call time
                    err = io.StringIO()
                    with contextlib.redirect_stderr(err):
                        rc = engine.main()
                self.assertNotEqual(rc, 0, f"{package}: main() must exit non-zero on a busy port")
                message = err.getvalue()
                self.assertIn(str(port), message, "message must name the busy port")
                self.assertIn("ETHOS_PACKAGE_PORT", message, "message must hint at ETHOS_PACKAGE_PORT")
                self.assertNotIn("Traceback", message, "no raw traceback for an operator misconfiguration")


class TestAccessLogNoise(unittest.TestCase):
    def _handler(self, engine):
        # A Handler instance without a live socket: log_request/log_message
        # only need requestline + address_string.
        handler = engine.Handler.__new__(engine.Handler)
        handler.requestline = 'GET /health HTTP/1.1'
        handler.address_string = lambda: "127.0.0.1"
        return handler

    def test_success_lines_are_not_logged(self):
        for package in ENGINES:
            with self.subTest(package=package):
                engine = _load_engine(package)
                handler = self._handler(engine)
                err = io.StringIO()
                with contextlib.redirect_stderr(err):
                    handler.log_request(200)
                    handler.log_request(304)
                self.assertEqual(err.getvalue(), "", f"{package}: 2xx/3xx access lines must stay silent")

    def test_error_lines_still_reach_stderr(self):
        for package in ENGINES:
            with self.subTest(package=package):
                engine = _load_engine(package)
                handler = self._handler(engine)
                err = io.StringIO()
                with contextlib.redirect_stderr(err):
                    handler.log_request(404)
                    handler.log_request(500)
                    handler.log_error("code %d, message %s", 500, "boom")
                logged = err.getvalue()
                self.assertIn("404", logged, f"{package}: 4xx access lines must still be logged")
                self.assertIn("500", logged, f"{package}: 5xx access lines must still be logged")
                self.assertIn("boom", logged, f"{package}: log_error output must still reach stderr")


if __name__ == "__main__":
    unittest.main()
