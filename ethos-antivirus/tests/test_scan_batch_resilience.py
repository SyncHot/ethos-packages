#!/usr/bin/env python3
"""Regression guard for ethos-packages#274 — scan_files truncation.

clamav/clamav:1.5.5 closes the TCP connection after servicing a single
ClamD command. The old ``scan_files`` sent N×zSCAN sequentially over ONE
connection per batch, so only the first file of every directory tree was
ever scanned; the rest were silently dropped while the UI reported success.

The fake clamd below reproduces that behaviour (one command per connection,
then close). Before the fix these tests fail (files 2..N lost or marked
"empty scanner reply"); after the fix every collected file is accounted for
in clean/infected/errors and an EICAR in a non-first position is detected.
"""
from __future__ import annotations

import importlib.util
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent / "server"


def _load_app_module(tmp_data_dir: str, clamd_port: int):
    """Import server/app.py with CLAMD env pointed at the fake clamd."""
    spec = importlib.util.spec_from_file_location(
        "av_app_under_test", SERVER_DIR / "app.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["av_app_under_test"] = module
    spec.loader.exec_module(module)
    setattr(module, "CLAMD_HOST", "127.0.0.1")
    setattr(module, "CLAMD_PORT", clamd_port)
    setattr(module, "DATA_DIR", Path(tmp_data_dir))
    return module


class _FakeClamD:
    """Minimal ClamD stand-in.

    ``commands_per_connection`` mimics clamav:1.5.5 (1 = close after the
    first command); 0 means "always answer with an empty reply".
    """

    def __init__(self, commands_per_connection: int = 1,
                 infected_suffix: str = "-eicar.txt"):
        self.commands_per_connection = commands_per_connection
        self.infected_suffix = infected_suffix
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
                if self.commands_per_connection == 0:
                    conn.sendall(b"\0")  # empty reply, connection stays open
                    continue
                chunk = conn.recv(65536)
                if not chunk:
                    break
                buf += chunk
                while b"\0" in buf:
                    command, _, buf = buf.partition(b"\0")
                    text = command.decode("utf-8", "replace").strip()
                    self.received.append(text)
                    served += 1
                    if text.startswith("zSCAN"):
                        target = text.split(" ", 1)[1] if " " in text else ""
                        if target.endswith(self.infected_suffix):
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


class ScanBatchResilienceTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.app = None

    def tearDown(self) -> None:
        if self.app is not None:
            pass  # module holds no resources beyond sockets closed in scan_files
        self._tmp.cleanup()

    def _run_with_fake(self, fake: _FakeClamD, files):
        self.app = _load_app_module(self._tmp.name, fake.port)
        return self.app.scan_files(files)

    def test_all_files_scanned_when_clamd_closes_after_first_command(self):
        """N>1 files over a one-command-per-connection clamd: every file counted."""
        fake = _FakeClamD(commands_per_connection=1).start()
        self.addCleanup(fake.stop)
        files = [
            ("/home/qa/a.txt", "/scan/home/qa/a.txt"),
            ("/home/qa/b-eicar.txt", "/scan/home/qa/b-eicar.txt"),  # threat, NOT first
            ("/home/qa/c.txt", "/scan/home/qa/c.txt"),
            ("/home/qa/d.txt", "/scan/home/qa/d.txt"),
            ("/home/qa/e.txt", "/scan/home/qa/e.txt"),
        ]
        infected, clean, errors = self._run_with_fake(fake, files)
        self.assertEqual(errors, [], f"files silently dropped: {errors}")
        self.assertEqual(clean, 4)
        self.assertEqual([item["file"] for item in infected],
                         ["/home/qa/b-eicar.txt"])
        # Every file must have reached the scanner at least once.
        scanned = {cmd.split(" ", 1)[1] for cmd in fake.received
                   if cmd.startswith("zSCAN")}
        self.assertEqual(scanned, {container for _, container in files})

    def test_dead_clamd_marks_every_file_as_error_never_drops(self):
        """A clamd that always answers empty must not truncate silently."""
        fake = _FakeClamD(commands_per_connection=0).start()
        self.addCleanup(fake.stop)
        files = [(f"/home/qa/f{i}.txt", f"/scan/home/qa/f{i}.txt")
                 for i in range(4)]
        infected, clean, errors = self._run_with_fake(fake, files)
        self.assertEqual((infected, clean), ([], 0))
        self.assertEqual(len(errors), len(files),
                         f"expected one error per file, got {errors}")
        for host_file, _ in files:
            self.assertTrue(any(host_file in err for err in errors),
                            f"{host_file} missing from errors: {errors}")

    def test_broken_pipe_mid_batch_reconnects_and_finishes(self):
        """Connection dies mid-batch: remaining files still scanned via retry."""
        fake = _FakeClamD(commands_per_connection=2).start()
        self.addCleanup(fake.stop)
        files = [(f"/home/qa/g{i}.txt", f"/scan/home/qa/g{i}.txt")
                 for i in range(5)]
        infected, clean, errors = self._run_with_fake(fake, files)
        self.assertEqual(errors, [], f"files silently dropped: {errors}")
        self.assertEqual(clean, 5)


if __name__ == "__main__":
    unittest.main()