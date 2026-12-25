#!/usr/bin/env python3
"""Unit tests for the ethos-replication package service (ethos-packages#250).

Covers the security-critical surface of ``ethos-replication/server/main.py``:
source-path validation (realpath inside /mnt|/media, no traversal), cron
parsing/matching, SSH key storage (mode 0600, never in API responses or logs),
rsync argv construction (argument list only, dry-run, excludes, per-job lock),
bounded + sanitized run history and the corrupt-store quarantine.

rsync/ssh are mocked — no network, no real replication happens here.

Run from the repo root:

    python3 -m unittest tests.test_ethos_replication -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import stat
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
SERVICE = REPO / "ethos-replication" / "server" / "main.py"

FAKE_PEM = "-----BEGIN OPENSSH PRIVATE KEY-----\nsecret-material\n-----END OPENSSH PRIVATE KEY-----\n"


def load_module(data_dir: str):
    """Load a fresh copy of the service module bound to an isolated data dir."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    os.environ["ETHOS_PACKAGE_PORT"] = "0"  # unused by direct-call tests
    spec = importlib.util.spec_from_file_location("ethos_replication_main", SERVICE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class SourceValidationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="replication-src-")
        self.mod = load_module(self.tmp)
        # Point the allowed roots at the temp dir so tests never need /mnt.
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.photos = Path(self.tmp) / "photos"
        self.photos.mkdir()

    def test_folder_inside_root_accepted(self):
        self.assertEqual(self.mod.validate_source(str(self.photos)), str(self.photos.resolve()))

    def test_path_outside_roots_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source("/etc")

    def test_traversal_out_of_root_rejected(self):
        outside = Path(self.tmp).parent / "outside-target"
        outside.mkdir(exist_ok=True)
        link = Path(self.tmp) / "escape"
        link.symlink_to(outside)
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(str(link))

    def test_dotdot_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(f"{self.photos}/../../etc")

    def test_missing_folder_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(f"{self.tmp}/nope")

    def test_file_not_directory_rejected(self):
        plain = Path(self.tmp) / "plain.txt"
        plain.write_text("x")
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(str(plain))

    def test_empty_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source("")


class CronTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="replication-cron-")
        self.mod = load_module(self.tmp)

    def test_valid_expressions(self):
        for expr in ("*/15 * * * *", "0 3 * * *", "30 4 1 * *", "0 0 * * 1", "@invalid".replace("@invalid", "*/5 1-3 * * 1,5")):
            sets, raw = self.mod.compile_cron(expr)
            self.assertEqual(len(sets), 5)
            self.assertEqual(len(raw), 5)

    def test_invalid_expressions_rejected(self):
        for expr in ("* * * *", "61 * * * *", "*/0 * * * *", "0 24 * * *", "* * 32 * *", "a b c d e", ""):
            with self.assertRaises(self.mod.ValidationError, msg=expr):
                self.mod.compile_cron(expr)

    def test_quarter_hour_matching(self):
        sets, raw = self.mod.compile_cron("*/15 * * * *")
        base = datetime(2026, 12, 25, 3, 0, 0)
        for minute in (0, 15, 30, 45):
            moment = base.replace(minute=minute)
            self.assertTrue(self.mod.cron_matches(sets, raw, moment), minute)
        for minute in (5, 14, 31):
            moment = base.replace(minute=minute)
            self.assertFalse(self.mod.cron_matches(sets, raw, moment), minute)

    def test_weekday_and_dom_restriction(self):
        # 2026-12-25 is a Friday.
        friday = datetime(2026, 12, 25, 3, 0, 0)
        monday = datetime(2026, 12, 28, 3, 0, 0)
        sets, raw = self.mod.compile_cron("0 3 * * 1")
        self.assertTrue(self.mod.cron_matches(sets, raw, monday))
        self.assertFalse(self.mod.cron_matches(sets, raw, friday))
        sets, raw = self.mod.compile_cron("0 3 25 * *")
        self.assertTrue(self.mod.cron_matches(sets, raw, friday))

    def test_dom_dow_or_quirk(self):
        # Both restricted → classic cron OR semantics.
        sets, raw = self.mod.compile_cron("0 0 13 * 5")  # the 13th OR Friday
        thirteenth_not_friday = datetime(2026, 6, 13, 0, 0, 0)  # Saturday
        friday_not_13th = datetime(2026, 12, 18, 0, 0, 0)  # Friday
        neither = datetime(2026, 12, 24, 0, 0, 0)  # Thursday
        self.assertTrue(self.mod.cron_matches(sets, raw, thirteenth_not_friday))
        self.assertTrue(self.mod.cron_matches(sets, raw, friday_not_13th))
        self.assertFalse(self.mod.cron_matches(sets, raw, neither))


class TargetValidationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="replication-target-")
        self.mod = load_module(self.tmp)

    def test_hosts(self):
        self.assertEqual(self.mod.validate_host("nas2.local"), "nas2.local")
        self.assertEqual(self.mod.validate_host("192.168.1.10"), "192.168.1.10")
        for bad in ("", "host;rm -rf /", "host name", "a|b", "$(id)", "999.1.1.1"):
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_host(bad)

    def test_users(self):
        self.assertEqual(self.mod.validate_user("backup"), "backup")
        for bad in ("", "a b", "root;id", "x" * 65):
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_user(bad)

    def test_remote_paths(self):
        self.assertEqual(self.mod.validate_remote_path("/volume1/backup"), "/volume1/backup")
        for bad in ("", "relative/path", "/with space", "/a/../b", "/semi;colon"):
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_remote_path(bad)

    def test_ports(self):
        self.assertEqual(self.mod.validate_port(22), 22)
        self.assertEqual(self.mod.validate_port("8022"), 8022)
        for bad in ("0", "70000", "abc", ""):
            if bad == "":
                self.assertEqual(self.mod.validate_port(bad), 22)  # empty → default
                continue
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_port(bad)

    def test_excludes(self):
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.assertEqual(self.mod.validate_excludes("*.tmp, .cache/*"), ["*.tmp", ".cache/*"])
        self.assertEqual(self.mod.validate_excludes(["a", "b"]), ["a", "b"])
        self.assertEqual(self.mod.validate_excludes(""), [])
        for bad in (["x" * 101], ["a b"], [";rm"]):
            with self.assertRaises(self.mod.ValidationError, msg=str(bad)):
                self.mod.validate_excludes(bad)


class JobCrudTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="replication-crud-")
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.photos = Path(self.tmp) / "photos"
        self.photos.mkdir()

    def _payload(self, **over):
        payload = {
            "name": "Photos mirror",
            "source": str(self.photos),
            "host": "nas2.local",
            "port": 22,
            "user": "backup",
            "remote_path": "/volume1/backup/photos",
            "cron": "0 3 * * *",
            "key_pem": FAKE_PEM,
        }
        payload.update(over)
        return payload

    def test_create_stores_key_0600_and_never_exposes_it(self):
        job = self.mod.create_job(self._payload(), user="marcin")
        key_path = Path(self.tmp) / "keys" / f"{job['id']}.pem"
        self.assertTrue(key_path.is_file())
        self.assertEqual(stat.S_IMODE(key_path.stat().st_mode), 0o600)
        public = self.mod._public_job(job)
        self.assertNotIn(FAKE_PEM, json.dumps(public))
        self.assertNotIn("key_pem", public["target"])
        self.assertTrue(public["target"]["has_key"])
        # The raw store must not contain the key either.
        store_text = (Path(self.tmp) / "jobs.json").read_text()
        self.assertNotIn("secret-material", store_text)

    def test_create_requires_key(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.create_job(self._payload(key_pem=""))

    def test_create_rejects_bad_source_and_cron(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.create_job(self._payload(source="/etc"))
        with self.assertRaises(self.mod.ValidationError):
            self.mod.create_job(self._payload(cron="nope"))

    def test_update_keeps_key_when_not_replaced(self):
        job = self.mod.create_job(self._payload())
        updated = self.mod.update_job(job["id"], {"name": "Renamed"}, user="marcin")
        self.assertEqual(updated["name"], "Renamed")
        self.assertTrue(updated["target"]["has_key"])
        key_path = Path(self.tmp) / "keys" / f"{job['id']}.pem"
        self.assertIn("secret-material", key_path.read_text())

    def test_update_rotates_key(self):
        job = self.mod.create_job(self._payload())
        new_pem = "-----BEGIN OPENSSH PRIVATE KEY-----\nrotated\n-----END OPENSSH PRIVATE KEY-----\n"
        updated = self.mod.update_job(job["id"], {"key_pem": new_pem})
        self.assertTrue(updated["target"]["has_key"])
        key_path = Path(self.tmp) / "keys" / f"{job['id']}.pem"
        self.assertIn("rotated", key_path.read_text())
        self.assertNotIn("secret-material", key_path.read_text())

    def test_delete_removes_job_and_key(self):
        job = self.mod.create_job(self._payload())
        self.mod.delete_job(job["id"], user="marcin")
        self.assertEqual(self.mod._load_store()["jobs"], [])
        self.assertFalse((Path(self.tmp) / "keys" / f"{job['id']}.pem").exists())

    def test_corrupt_store_quarantined(self):
        store = Path(self.tmp) / "jobs.json"
        store.write_text("{not json!!")
        data = self.mod._load_store()
        self.assertEqual(data["jobs"], [])
        quarantined = list(Path(self.tmp).glob("jobs.json.corrupt-*"))
        self.assertEqual(len(quarantined), 1)


class RsyncExecutionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="replication-run-")
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.photos = Path(self.tmp) / "photos"
        self.photos.mkdir()
        (self.photos / "a.txt").write_text("hello")
        self.job = self.mod.create_job({
            "name": "mirror",
            "source": str(self.photos),
            "host": "192.168.1.10",
            "port": 22,
            "user": "backup",
            "remote_path": "/vol/backup",
            "cron": "0 3 * * *",
            "excludes": "*.tmp",
            "key_pem": FAKE_PEM,
        })

    def test_argv_is_a_list_with_expected_shape(self):
        args = self.mod.build_rsync_args(self.job, dry_run=False)
        self.assertIsInstance(args, list)
        self.assertEqual(args[:4], ["rsync", "-aHA", "--delete", "--stats"])
        self.assertNotIn("--dry-run", args)
        self.assertIn("--exclude", args)
        self.assertIn("*.tmp", args)
        ssh_index = args.index("-e")
        ssh_opts = args[ssh_index + 1]
        self.assertIn("BatchMode=yes", ssh_opts)  # password auth impossible
        tokens = ssh_opts.split()
        self.assertIn("-i", tokens)
        self.assertEqual(tokens[tokens.index("-i") + 1], str(Path(self.tmp) / "keys" / f"{self.job['id']}.pem"))
        self.assertEqual(args[-2], f"{self.photos}/")  # trailing slash on source
        self.assertEqual(args[-1], "backup@192.168.1.10:/vol/backup")

    def test_dry_run_flag(self):
        args = self.mod.build_rsync_args(self.job, dry_run=True)
        self.assertIn("--dry-run", args)

    def test_successful_run_records_ok_history(self):
        completed = threading.Event()

        def fake_run(args, **kwargs):
            self.assertNotIn("shell", kwargs)  # never shell=True
            completed.set()
            return mock.Mock(returncode=0, stdout="Number of files: 1\nTotal transferred file size: 5 bytes\n", stderr="")

        with mock.patch("subprocess.run", side_effect=fake_run):
            self.assertTrue(self.mod.start_run(self.job["id"], False, "manual", "marcin"))
            self.assertTrue(completed.wait(timeout=10))
            deadline = time.time() + 10
            while time.time() < deadline:
                store = self.mod._load_store()
                job = store["jobs"][0]
                if job.get("last_run") and job["last_run"]["status"] != "running":
                    break
                time.sleep(0.05)
        run = self.mod._load_store()["jobs"][0]["last_run"]
        self.assertEqual(run["status"], "ok")
        self.assertEqual(run["trigger"], "manual")
        self.assertEqual(run["transferred_size"], 5)

    def test_parallel_run_is_rejected(self):
        release = threading.Event()

        def slow_run(args, **kwargs):
            release.wait(timeout=10)
            return mock.Mock(returncode=0, stdout="", stderr="")

        with mock.patch("subprocess.run", side_effect=slow_run):
            self.assertTrue(self.mod.start_run(self.job["id"], False, "manual"))
            time.sleep(0.2)  # let the first run enter subprocess.run
            self.assertFalse(self.mod.start_run(self.job["id"], False, "schedule"))
            release.set()
            deadline = time.time() + 10
            while time.time() < deadline and self.job["id"] in self.mod._RUNNING:
                time.sleep(0.05)

    def test_error_run_sanitizes_message_and_keeps_source(self):
        key_path = str(Path(self.tmp) / "keys" / f"{self.job['id']}.pem")

        def failing_run(args, **kwargs):
            return mock.Mock(
                returncode=23,
                stdout="",
                stderr=f"rsync: error reading key {key_path} password=hunter2 — partial transfer",
            )

        with mock.patch("subprocess.run", side_effect=failing_run):
            self.mod._execute_run(self.job["id"], False, "manual", "marcin")
        run = self.mod._load_store()["jobs"][0]["last_run"]
        self.assertEqual(run["status"], "error")
        self.assertNotIn(key_path, run["message"])
        self.assertIn("<ssh-key>", run["message"])
        self.assertNotIn("hunter2", run["message"])
        # The source folder is untouched by a failed target sync.
        self.assertTrue((self.photos / "a.txt").is_file())

    def test_history_capped_at_max(self):
        with mock.patch("subprocess.run", return_value=mock.Mock(returncode=0, stdout="", stderr="")):
            for _ in range(self.mod.MAX_HISTORY + 5):
                self.mod._execute_run(self.job["id"], False, "manual", "marcin")
        job = self.mod._load_store()["jobs"][0]
        self.assertEqual(len(job["history"]), self.mod.MAX_HISTORY)


class HttpApiTest(unittest.TestCase):
    """End-to-end route checks against the real handler on a loopback port."""

    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="replication-http-")
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.photos = Path(self.tmp) / "photos"
        self.photos.mkdir()
        import socket

        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.server = self.mod.ThreadingHTTPServer(("127.0.0.1", self.port), self.mod.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def _request(self, method: str, path: str, payload: dict | None = None):
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        req.add_header("X-Ethos-User", "marcin")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode() or "{}")
        except urllib.error.HTTPError as exc:
            body = exc.read().decode() or "{}"
            try:
                return exc.code, json.loads(body)
            except ValueError:
                return exc.code, {}

    def test_health_and_crud_roundtrip(self):
        status, health = self._request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertIn("version", health)

        payload = {
            "name": "api job",
            "source": str(self.photos),
            "host": "nas2.local",
            "port": 22,
            "user": "backup",
            "remote_path": "/vol/backup",
            "cron": "0 3 * * *",
            "key_pem": FAKE_PEM,
        }
        status, created = self._request("POST", "/api/replication/jobs", payload)
        self.assertEqual(status, 201)
        job_id = created["id"]
        self.assertNotIn("secret-material", json.dumps(created))

        status, listing = self._request("GET", "/api/replication/jobs")
        self.assertEqual(status, 200)
        self.assertEqual(len(listing["jobs"]), 1)

        status, updated = self._request("PUT", f"/api/replication/jobs/{job_id}", {"name": "renamed"})
        self.assertEqual(status, 200)
        self.assertEqual(updated["name"], "renamed")

        status, _missing = self._request("GET", "/api/replication/jobs/job_nope")
        self.assertEqual(status, 404)

        status, _deleted = self._request("DELETE", f"/api/replication/jobs/{job_id}")
        self.assertEqual(status, 200)
        status, listing = self._request("GET", "/api/replication/jobs")
        self.assertEqual(listing["jobs"], [])

    def test_validation_error_is_400(self):
        status, body = self._request("POST", "/api/replication/jobs", {
            "name": "bad", "source": "/etc", "host": "h", "user": "u",
            "remote_path": "/r", "cron": "0 3 * * *", "key_pem": FAKE_PEM,
        })
        self.assertEqual(status, 400)
        self.assertIn("error", body)


if __name__ == "__main__":
    unittest.main()
