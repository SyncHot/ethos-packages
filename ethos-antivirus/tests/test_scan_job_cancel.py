#!/usr/bin/env python3
"""Regression guard for ethos-packages#281 — cancellable scan jobs with progress.

Manual scans used to be one synchronous ``POST /api/scan`` that could block for
``SCAN_TIMEOUT`` (1800 s) with no cancel and no mid-scan progress: closing the
window did not stop the server-side scan and a mistaken target could not be
stopped. Now ``POST /api/scan`` starts an in-memory job and answers immediately,
``GET /api/scan/{id}`` reports real per-file progress (scanned/total/percent/
current) and ``POST /api/scan/{id}/cancel`` stops the scan between files; the
log entry records the run as cancelled instead of a clean success.

These tests drive the real job lifecycle against a fake clamd with an optional
per-command delay, so a cancel lands mid-scan. Scheduled scans keep the plain
synchronous ``run_scan`` path and must stay untouched.
"""
from __future__ import annotations

import importlib.util
import json
import socket
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent / "server"


def _load_app_module(tmp_data_dir: str, clamd_port: int, allowed_root: str):
    """Import server/app.py with CLAMD env pointed at the fake clamd."""
    spec = importlib.util.spec_from_file_location(
        "av_job_app_under_test", SERVER_DIR / "app.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["av_job_app_under_test"] = module
    spec.loader.exec_module(module)
    setattr(module, "CLAMD_HOST", "127.0.0.1")
    setattr(module, "CLAMD_PORT", clamd_port)
    setattr(module, "DATA_DIR", Path(tmp_data_dir))
    # DATA_DIR-derived constants are computed at import time — repoint them
    # too, or load_state() would touch the real /data volume.
    setattr(module, "STATE_FILE", Path(tmp_data_dir) / "state.json")
    setattr(module, "QUARANTINE_DIR", Path(tmp_data_dir) / "quarantine")
    setattr(module, "ALLOWED_ROOTS", (allowed_root,))
    # In production host paths are mounted at /scan inside the scanner
    # container; in tests point the prefix at nothing so collect_files walks
    # the real tmp directory instead of reporting "not visible".
    setattr(module, "SCAN_PREFIX", "")
    return module


class _FakeClamD:
    """Minimal ClamD stand-in with an optional per-command delay.

    ``commands_per_connection`` mimics clamav:1.5.5 (close after the first
    command); ``delay`` sleeps before every reply so a cancel request lands
    while files are still being scanned.
    """

    def __init__(self, commands_per_connection: int = 1, delay: float = 0.0):
        self.commands_per_connection = commands_per_connection
        self.delay = delay
        self.received: list[str] = []
        self._srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._srv.bind(("127.0.0.1", 0))
        self._srv.listen(16)
        self.port = self._srv.getsockname()[1]
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._serve, daemon=True)

    def start(self) -> "_FakeClamD":
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        try:
            self._srv.close()
        except OSError:
            pass
        self._thread.join(timeout=5)

    def _serve(self) -> None:
        while not self._stop.is_set():
            try:
                conn, _ = self._srv.accept()
            except OSError:
                return
            threading.Thread(target=self._handle, args=(conn,),
                             daemon=True).start()

    def _handle(self, conn: socket.socket) -> None:
        served = 0
        buf = b""
        try:
            while not self._stop.is_set():
                chunk = conn.recv(65536)
                if not chunk:
                    break
                buf += chunk
                while b"\0" in buf:
                    command, _, buf = buf.partition(b"\0")
                    text = command.decode("utf-8", "replace").strip()
                    self.received.append(text)
                    served += 1
                    if self.delay:
                        time.sleep(self.delay)
                    if text.startswith("zSCAN"):
                        target = text.split(" ", 1)[1] if " " in text else ""
                        if target.endswith("-eicar.txt"):
                            reply = f" stream: {Path(target).name}: Eicar-Test-File FOUND"
                        else:
                            reply = f" stream: {Path(target).name}: OK"
                    elif text == "zPING":
                        reply = "PONG"
                    else:
                        reply = "HTTP/1.1 200 OK"
                    conn.sendall(reply.encode("utf-8") + b"\0")
                    if served >= self.commands_per_connection:
                        # clamav:1.5.5 behaviour: close after one command.
                        conn.close()
                        return
        except OSError:
            pass
        finally:
            try:
                conn.close()
            except OSError:
                pass


class ScanJobLifecycleTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name) / "scanroot"
        self.root.mkdir()

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _load(self, fake: _FakeClamD):
        return _load_app_module(self._tmp.name, fake.port, str(self.root))

    def _make_files(self, count: int) -> None:
        for index in range(count):
            (self.root / f"file{index}.txt").write_text("hello world")

    def _wait_job(self, app, job_id: str, timeout: float = 20.0) -> dict:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            payload = app.scan_job_payload(job_id)
            if payload["state"] != "running":
                return payload
            time.sleep(0.05)
        self.fail(f"job {job_id} still running after {timeout}s")

    def test_start_returns_immediately_and_progress_reaches_completion(self):
        """AC1: POST returns at once; the job reports real per-file progress."""
        fake = _FakeClamD(delay=0.1).start()
        self.addCleanup(fake.stop)
        self._make_files(8)
        app = self._load(fake)
        started_at = time.monotonic()
        job = app.start_scan_job([str(self.root)])
        elapsed = time.monotonic() - started_at
        self.assertLess(elapsed, 2.0, "scan start must return immediately")
        self.assertEqual(job["state"], "running")
        # Mid-run the job must report progress while still running.
        seen_progress = False
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            payload = app.scan_job_payload(job["job_id"])
            if payload["state"] == "failed":
                self.fail(f"job failed: {payload['detail']}")
            if payload["state"] != "running":
                break
            if payload["scanned"] > 0:
                seen_progress = True
                self.assertGreater(payload["total"], 0)
                self.assertTrue(payload["current"])
                break
            time.sleep(0.02)
        self.assertTrue(seen_progress, "no mid-run progress was ever reported")
        final = self._wait_job(app, job["job_id"])
        self.assertEqual(final["state"], "done")
        self.assertEqual(final["total"], 8)
        self.assertEqual(final["scanned"], 8)
        self.assertEqual(final["percent"], 100)
        self.assertIsNotNone(final["result"])
        self.assertFalse(final["result"]["cancelled"])
        entry = app.load_state()["logs"][0]
        self.assertFalse(entry.get("cancelled"))
        self.assertEqual(entry["clean"], 8)

    def test_cancel_stops_between_files_and_logs_as_cancelled(self):
        """AC2: cancel stops mid-scan; the log records it, not a clean success."""
        fake = _FakeClamD(delay=0.25).start()
        self.addCleanup(fake.stop)
        self._make_files(40)
        app = self._load(fake)
        job = app.start_scan_job([str(self.root)])
        job_id = job["job_id"]
        # Wait until at least two files were processed while the job runs.
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            payload = app.scan_job_payload(job_id)
            if payload["state"] == "failed":
                self.fail(f"job failed before cancel: {payload['detail']}")
            if payload["state"] != "running":
                self.fail("job finished before the cancel could land")
            if payload["scanned"] >= 2:
                break
            time.sleep(0.05)
        cancel = app.cancel_scan_job(job_id)
        self.assertTrue(cancel["cancelling"])
        final = self._wait_job(app, job_id, timeout=30)
        self.assertEqual(final["state"], "cancelled")
        self.assertLess(final["scanned"], 40, "cancel must stop the scan mid-run")
        self.assertTrue(final["result"]["cancelled"])
        entry = app.load_state()["logs"][0]
        self.assertTrue(entry.get("cancelled"),
                        "log entry must record the cancellation")
        self.assertLess(entry["clean"] + entry["threats"], 40,
                        "a cancelled run is not a clean success")

    def test_unknown_job_id_raises_keyerror(self):
        """GET/cancel of an unknown job id must be a clean 404 path."""
        fake = _FakeClamD().start()
        self.addCleanup(fake.stop)
        app = self._load(fake)
        with self.assertRaises(KeyError):
            app.scan_job_payload("deadbeef")
        with self.assertRaises(KeyError):
            app.cancel_scan_job("deadbeef")

    def test_http_endpoints_drive_the_job_lifecycle(self):
        """The real HTTP surface: 202 + job_id, progress GET, cancel 404."""
        fake = _FakeClamD(delay=0.1).start()
        self.addCleanup(fake.stop)
        self._make_files(5)
        app = self._load(fake)
        server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        base = f"http://127.0.0.1:{port}"
        request = urllib.request.Request(
            f"{base}/api/scan",
            data=json.dumps({"paths": [str(self.root)]}).encode("utf-8"),
            headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertEqual(response.status, 202)
            started = json.loads(response.read())
        job_id = started["job_id"]
        final = None
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            with urllib.request.urlopen(f"{base}/api/scan/{job_id}",
                                        timeout=5) as response:
                payload = json.loads(response.read())
            if payload["state"] != "running":
                final = payload
                break
            time.sleep(0.05)
        if final is None:
            self.fail("job did not finish via HTTP")
        self.assertEqual(final["state"], "done")
        self.assertEqual(final["scanned"], 5)
        try:
            urllib.request.urlopen(
                urllib.request.Request(f"{base}/api/scan/deadbeef/cancel",
                                       data=b"", method="POST"), timeout=5)
            self.fail("expected 404 for an unknown job id")
        except urllib.error.HTTPError as exc:
            self.assertEqual(exc.code, 404)

    def test_scheduled_internal_path_stays_synchronous(self):
        """run_scan without cancel/progress (scheduled scans) is unchanged."""
        fake = _FakeClamD().start()
        self.addCleanup(fake.stop)
        self._make_files(3)
        app = self._load(fake)
        result = app.run_scan([str(self.root)])
        self.assertFalse(result["cancelled"])
        self.assertEqual(result["clean"], 3)
        self.assertEqual(app.load_state()["logs"][0]["clean"], 3)


if __name__ == "__main__":
    unittest.main()