#!/usr/bin/env python3
"""Unit tests for the backup-manager SSH replication service (ethos-packages#241).

Covers the security-critical surface of ``backup-manager/server/main.py``:
target validation (host/user/remote path/port/name charsets), generation and
source-path validation (folder must be named after the generation, system roots
rejected, no traversal), SSH key storage (mode 0600, never in API responses),
rsync argv construction (argument list only, remote dir = <remote_path>/<gen>),
sha256 manifest comparison, retry/backoff attempt counting, sanitized failure
records that never touch the source, the bounded run history and the corrupt-
store quarantine. Plus static UI guards for the frontend wiring.

rsync/ssh are mocked — no network, no real replication happens here.

Run from the repo root:

    python3 -m unittest tests.test_backup_manager_replication -v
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
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
SERVICE = REPO / "backup-manager" / "server" / "main.py"
APP_JS = REPO / "backup-manager" / "frontend" / "app.js"

FAKE_PEM = "-----BEGIN OPENSSH PRIVATE KEY-----\nsecret-material\n-----END OPENSSH PRIVATE KEY-----\n"


def load_module(data_dir: str):
    """Load a fresh copy of the service module bound to an isolated data dir."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    os.environ["ETHOS_PACKAGE_PORT"] = "0"  # unused by direct-call tests
    spec = importlib.util.spec_from_file_location("bm_replication_main", SERVICE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    setattr(module, "RETRY_BACKOFF_SEC", (0.0, 0.0))  # keep retry tests instant
    return module


def make_generation(tmp: str, name: str = "2026-12-25T02-00-00") -> str:
    """Create a generation folder with two files; returns its path."""
    gen_dir = Path(tmp) / "snapshots" / name
    gen_dir.mkdir(parents=True, exist_ok=True)
    (gen_dir / "a.txt").write_text("alpha")
    (gen_dir / "b.txt").write_text("beta")
    return str(gen_dir)


def fake_proc(returncode: int = 0, stdout: str = "", stderr: str = ""):
    import subprocess

    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout=stdout, stderr=stderr)


def wait_for_run(mod, run_id: str, timeout: float = 10.0) -> dict:
    """Poll the store until the run leaves 'running' (tests run locally)."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with mod._LOCK:
            store = mod._load_store()
        for run in store.get("runs") or []:
            if run.get("id") == run_id and run.get("status") != "running":
                return run
        time.sleep(0.02)
    raise AssertionError(f"run {run_id} did not finish within {timeout}s")


class TargetValidationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="bm-repl-target-")
        self.mod = load_module(self.tmp)

    def test_valid_hostnames_and_ipv4(self):
        for host in ("nas.local", "192.168.1.10", "backup-01", "a"):
            self.assertEqual(self.mod.validate_host(host), host)

    def test_invalid_hosts_rejected(self):
        for host in ("", "has space", "semi;colon", "999.1.1.1", "host\nname", "-lead"):
            with self.assertRaises(self.mod.ValidationError, msg=host):
                self.mod.validate_host(host)

    def test_user_and_remote_path(self):
        self.assertEqual(self.mod.validate_user("backup"), "backup")
        self.assertEqual(self.mod.validate_remote_path("/backups/ethos/"), "/backups/ethos")
        for bad in ("", "relative/path", "/has space", "/a/../b"):
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_remote_path(bad)
        for bad_user in ("", "a b", "x" * 65):
            with self.assertRaises(self.mod.ValidationError):
                self.mod.validate_user(bad_user)

    def test_port_bounds(self):
        self.assertEqual(self.mod.validate_port("2222"), 2222)
        self.assertEqual(self.mod.validate_port(None), 22)
        for bad in ("0", "65536", "abc", ""):
            if bad == "":
                continue  # empty defaults to 22
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_port(bad)

    def test_generation_charset(self):
        self.assertEqual(self.mod.validate_generation("2026-12-25T02-00-00"), "2026-12-25T02-00-00")
        for bad in ("", "../etc", "a/b", "has space", ".hidden", "x" * 122):
            with self.assertRaises(self.mod.ValidationError, msg=bad):
                self.mod.validate_generation(bad)


class SourceValidationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="bm-repl-src-")
        self.mod = load_module(self.tmp)

    def test_generation_named_folder_accepted(self):
        gen = make_generation(self.tmp)
        self.assertEqual(self.mod.validate_source(gen, "2026-12-25T02-00-00"), os.path.realpath(gen))

    def test_folder_not_named_after_generation_rejected(self):
        other = Path(self.tmp) / "snapshots" / "2026-12-24T02-00-00"
        other.mkdir(parents=True)
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(str(other), "2026-12-25T02-00-00")

    def test_missing_and_relative_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(f"{self.tmp}/snapshots/nope", "2026-12-25T02-00-00")
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source("relative/path", "x")

    def test_traversal_rejected(self):
        gen = make_generation(self.tmp)
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_source(f"{gen}/../../etc", "2026-12-25T02-00-00")

    def test_system_roots_rejected(self):
        for root in ("/etc", "/usr", "/var", "/bin", "/proc"):
            with self.assertRaises(self.mod.ValidationError, msg=root):
                self.mod.validate_source(root, Path(root).name)


class KeyStorageTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="bm-repl-key-")
        self.mod = load_module(self.tmp)
        # Redirect KEYS_DIR to tmp for isolated tests after #425 key isolation change
        self.mod.KEYS_DIR = os.path.join(self.tmp, "keys")

    def test_key_stored_0600_and_never_public(self):
        target = self.mod.create_target({
            "name": "offsite", "host": "nas.local", "port": 22,
            "user": "backup", "remote_path": "/backups/ethos", "key_pem": FAKE_PEM,
        }, user="admin")
        key_path = os.path.join(self.tmp, "keys", f"{target['id']}.pem")
        self.assertTrue(os.path.isfile(key_path))
        self.assertEqual(stat.S_IMODE(os.stat(key_path).st_mode), 0o600)
        self.assertNotIn(FAKE_PEM, json.dumps(target))
        self.assertNotIn("key_pem", target)
        self.assertTrue(target["has_key"])
        # the store on disk keeps the key file reference, never the PEM
        with self.mod._LOCK:
            raw = open(os.path.join(self.tmp, "replication.json"), encoding="utf-8").read()
        self.assertNotIn("secret-material", raw)

    def test_invalid_pem_rejected(self):
        for pem in ("", "not a key", "x" * (70 * 1024)):
            with self.assertRaises(self.mod.ValidationError, msg=pem[:20]):
                self.mod.create_target({
                    "name": "offsite", "host": "nas.local", "user": "backup",
                    "remote_path": "/backups", "key_pem": pem,
                })

    def test_update_requires_key_when_missing(self):
        target = self.mod.create_target({
            "name": "offsite", "host": "nas.local", "user": "backup",
            "remote_path": "/backups", "key_pem": FAKE_PEM,
        })
        updated = self.mod.update_target(target["id"], {"host": "other.local"})
        self.assertEqual(updated["host"], "other.local")
        self.assertTrue(updated["has_key"])

    def test_delete_removes_key_file(self):
        target = self.mod.create_target({
            "name": "offsite", "host": "nas.local", "user": "backup",
            "remote_path": "/backups", "key_pem": FAKE_PEM,
        })
        key_path = os.path.join(self.tmp, "keys", f"{target['id']}.pem")
        self.mod.delete_target(target["id"])
        self.assertFalse(os.path.exists(key_path))
        with self.assertRaises(KeyError):
            self.mod.delete_target(target["id"])


class RsyncArgsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="bm-repl-args-")
        self.mod = load_module(self.tmp)
        # Redirect KEYS_DIR to tmp for isolated tests after #425 key isolation change
        self.mod.KEYS_DIR = os.path.join(self.tmp, "keys")
        self.target = self.mod.create_target({
            "name": "offsite", "host": "nas.local", "port": 2222,
            "user": "backup", "remote_path": "/backups/ethos", "key_pem": FAKE_PEM,
        })
        self.gen = make_generation(self.tmp)

    def test_argv_list_with_generation_dir_and_key(self):
        args = self.mod.build_rsync_args(
            {**self.target, "id": self.target["id"]}, self.gen, "2026-12-25T02-00-00")
        self.assertIsInstance(args, list)
        self.assertEqual(args[0], "rsync")
        self.assertIn("-aHA", args)
        self.assertIn("--delete", args)
        # remote receives <remote_path>/<generation>
        self.assertEqual(args[-1], "backup@nas.local:/backups/ethos/2026-12-25T02-00-00")
        self.assertTrue(args[-2].endswith(self.gen + "/"))
        # the key path reaches ssh -i inside the -e transport, never the material
        joined = " ".join(args)
        self.assertIn("-i ", joined)
        self.assertNotIn("secret-material", joined)
        self.assertIn("BatchMode=yes", joined)

    def test_missing_key_rejected(self):
        broken = {**self.target, "id": "tgt_missing"}
        with self.assertRaises(self.mod.ValidationError):
            self.mod.build_rsync_args(broken, self.gen, "2026-12-25T02-00-00")


class ManifestTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="bm-repl-manifest-")
        self.mod = load_module(self.tmp)

    def test_parse_sha256_output(self):
        line_hash = "a" * 64
        parsed = self.mod._parse_sha256_output(
            f"{line_hash}  ./a.txt\n{'b' * 64}  sub/b.txt\nnot-a-line\n")
        self.assertEqual(parsed, {"a.txt": line_hash, "sub/b.txt": "b" * 64})

    def test_compare_manifests_ok_and_mismatch(self):
        local = {"a.txt": "x", "b.txt": "y"}
        ok = self.mod.compare_manifests(local, dict(local))
        self.assertEqual(ok["status"], "ok")
        self.assertEqual(ok["checked"], 2)
        bad = self.mod.compare_manifests(local, {"a.txt": "x", "b.txt": "CHANGED"})
        self.assertEqual(bad["status"], "mismatch")
        self.assertEqual(bad["mismatched"], 1)
        missing = self.mod.compare_manifests(local, {"a.txt": "x"})
        self.assertEqual(missing["status"], "mismatch")
        self.assertEqual(missing["missing_on_target"], 1)
        extra = self.mod.compare_manifests({"a.txt": "x"}, {"a.txt": "x", "junk": "z"})
        self.assertEqual(extra["extra_on_target"], 1)

    def test_local_manifest_hashes_files(self):
        gen = make_generation(self.tmp)
        manifest = self.mod.local_manifest(gen)
        import hashlib

        self.assertEqual(set(manifest), {"a.txt", "b.txt"})
        self.assertEqual(manifest["a.txt"], hashlib.sha256(b"alpha").hexdigest())


class RunFlowTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="bm-repl-run-")
        self.mod = load_module(self.tmp)
        # Redirect KEYS_DIR to tmp for isolated tests after #425 key isolation change
        self.mod.KEYS_DIR = os.path.join(self.tmp, "keys")
        self.target = self.mod.create_target({
            "name": "offsite", "host": "nas.local", "user": "backup",
            "remote_path": "/backups/ethos", "key_pem": FAKE_PEM,
        })
        self.gen = make_generation(self.tmp)
        self.generation = "2026-12-25T02-00-00"

    def _run(self, rsync_results, remote_manifest_stdout=""):
        """Execute one run with a scripted sequence of rsync outcomes."""
        calls = {"rsync": 0}
        gen_dir = os.path.realpath(self.gen)

        def fake_run_argv(argv, timeout):
            if argv[0] == "rsync":
                index = min(calls["rsync"], len(rsync_results) - 1)
                calls["rsync"] += 1
                return rsync_results[index]
            if argv[0] == "ssh":
                # verification ssh call — report the true hashes of the two files
                if remote_manifest_stdout:
                    return fake_proc(0, stdout=remote_manifest_stdout)
                import hashlib

                a = hashlib.sha256(b"alpha").hexdigest()
                b = hashlib.sha256(b"beta").hexdigest()
                return fake_proc(0, stdout=f"{a}  ./a.txt\n{b}  ./b.txt\n")
            return fake_proc(1, stderr="unexpected argv")

        # Mock subprocess.Popen for rsync calls (new implementation uses Popen)
        class FakePopen:
            def __init__(self, argv, **kwargs):
                self.argv = argv
                self.returncode = 0
            def communicate(self, timeout=None):
                if self.argv and self.argv[0] == "rsync":
                    idx = min(calls["rsync"], len(rsync_results) - 1)
                    res = rsync_results[idx]
                    calls["rsync"] += 1
                    self.returncode = res.returncode
                    return res.stdout or "", res.stderr or ""
                return "", ""
            def poll(self):
                return self.returncode
            def terminate(self):
                pass
            def kill(self):
                pass
            def wait(self, timeout=None):
                return self.returncode

        with mock.patch.object(self.mod, "_run_argv", side_effect=fake_run_argv):
            with mock.patch("subprocess.Popen", side_effect=lambda *a, **kw: FakePopen(a[0], **kw)):
                run_id = self.mod.start_run(self.target, self.gen, self.generation)
                return wait_for_run(self.mod, run_id), calls["rsync"]

    def test_successful_replication_verified_ok(self):
        run, rsync_calls = self._run([fake_proc(0, stdout="done")])
        self.assertEqual(run["status"], "ok")
        self.assertEqual(run["attempts"], 1)
        self.assertEqual(rsync_calls, 1)
        self.assertEqual(run["verify"]["status"], "ok")
        self.assertEqual(run["error"], "")
        # AC#1 — the target receives the generation name in the remote path
        self.assertTrue(run["remote"].endswith(f"/backups/ethos/{self.generation}"))
        # the source is untouched
        self.assertTrue(os.path.isdir(self.gen))

    def test_connection_failure_retries_then_fails_without_touching_source(self):
        run, rsync_calls = self._run([
            fake_proc(255, stderr="ssh: connect to host nas.local port 22: Connection refused"),
            fake_proc(255, stderr="ssh: connect to host nas.local port 22: Connection refused"),
            fake_proc(255, stderr="ssh: connect to host nas.local port 22: Connection refused"),
        ])
        # AC#3 — failure is recorded with attempts + message; source survives
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["attempts"], 3)
        self.assertEqual(rsync_calls, 3)
        self.assertIn("Connection refused", run["error"])
        self.assertIsNone(run["verify"])
        self.assertTrue(os.path.isdir(self.gen))
        self.assertTrue(os.path.isfile(os.path.join(self.gen, "a.txt")))

    def test_retry_succeeds_on_third_attempt(self):
        run, rsync_calls = self._run([
            fake_proc(255, stderr="timeout"),
            fake_proc(255, stderr="timeout"),
            fake_proc(0, stdout="done"),
        ])
        self.assertEqual(run["status"], "ok")
        self.assertEqual(run["attempts"], 3)
        self.assertEqual(rsync_calls, 3)

    def test_sha256_mismatch_recorded_in_status(self):
        import hashlib

        a = hashlib.sha256(b"alpha").hexdigest()
        run, _ = self._run(
            [fake_proc(0, stdout="done")],
            remote_manifest_stdout=f"{a}  ./a.txt\n{'c' * 64}  ./b.txt\n",
        )
        # AC#2 — the ok/mismatch result is stored in the replication status
        self.assertEqual(run["status"], "verify_mismatch")
        self.assertEqual(run["verify"]["status"], "mismatch")
        self.assertEqual(run["verify"]["mismatched"], 1)

    def test_second_run_while_busy_is_rejected(self):
        gate = threading.Event()

        def blocking(argv, timeout):
            if argv[0] == "rsync":
                gate.wait(timeout=5)
                return fake_proc(0, stdout="done")
            return fake_proc(1, stderr="no verify in this test")

        class FakePopen:
            def __init__(self, argv, **kwargs):
                self.argv = argv
                self.returncode = 0
            def communicate(self, timeout=None):
                if self.argv and self.argv[0] == "rsync":
                    gate.wait(timeout=5)
                    return "done", ""
                return "", ""
            def poll(self):
                return None
            def terminate(self):
                pass
            def kill(self):
                pass
            def wait(self, timeout=None):
                return self.returncode

        with mock.patch.object(self.mod, "_run_argv", side_effect=blocking):
            with mock.patch("subprocess.Popen", side_effect=lambda *a, **kw: FakePopen(a[0], **kw)):
                self.mod.start_run(self.target, self.gen, self.generation)
                time.sleep(0.05)  # let the worker pick up the gate
                with self.assertRaises(self.mod.BusyError):
                    self.mod.start_run(self.target, self.gen, self.generation)
                gate.set()

    def test_invalid_source_rejected_before_queueing(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.start_run(self.target, "/etc", "etc")
        with self.assertRaises(self.mod.ValidationError):
            self.mod.start_run(self.target, self.gen, "../escape")

    def test_run_history_is_bounded(self):
        class FakePopen:
            def __init__(self, argv, **kwargs):
                self.argv = argv
                self.returncode = 1
            def communicate(self, timeout=None):
                return "", "x"
            def poll(self):
                return self.returncode
            def terminate(self):
                pass
            def kill(self):
                pass
            def wait(self, timeout=None):
                return self.returncode
        for _ in range(self.mod.MAX_RUNS + 5):
            with mock.patch.object(self.mod, "_run_argv", return_value=fake_proc(1, stderr="x")):
                with mock.patch("subprocess.Popen", side_effect=lambda *a, **kw: FakePopen(a[0], **kw)):
                    run_id = self.mod.start_run(self.target, self.gen, self.generation)
                    wait_for_run(self.mod, run_id)
        with self.mod._LOCK:
            store = self.mod._load_store()
        self.assertLessEqual(len(store["runs"]), self.mod.MAX_RUNS)

    def test_error_message_is_sanitized(self):
        key_path = os.path.join(self.tmp, "keys", f"{self.target['id']}.pem")
        run, _ = self._run([fake_proc(255, stderr=f"bad permission on {key_path} token=***")])
        self.assertNotIn(key_path, run["error"])
        self.assertNotIn("supersecret123", run["error"])
        self.assertIn("<ssh-key>", run["error"])


class CorruptStoreTest(unittest.TestCase):
    def test_corrupt_store_quarantined(self):
        tmp = tempfile.mkdtemp(prefix="bm-repl-corrupt-")
        mod = load_module(tmp)
        with open(os.path.join(tmp, "replication.json"), "w", encoding="utf-8") as handle:
            handle.write("{not json")
        store = mod._load_store()
        self.assertEqual(store["targets"], [])
        quarantined = [name for name in os.listdir(tmp) if name.startswith("replication.json.corrupt-")]
        self.assertEqual(len(quarantined), 1)


class FrontendWiringTest(unittest.TestCase):
    """Static guards for the #241 frontend surface (no browser needed)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.js = APP_JS.read_text(encoding="utf-8")

    def test_uses_authenticated_package_proxy(self):
        # #242 refactored sshApi into packageProxyApi(prefix, …) — the proxy
        # prefix is now passed as an argument; both surfaces stay behind it.
        self.assertIn("/proxy${prefix}", self.js)
        self.assertIn("'/api/replication'", self.js)
        self.assertIn("sshApi('/targets'", self.js)
        self.assertIn("sshApi('/runs'", self.js)

    def test_no_inline_event_handlers(self):
        self.assertNotIn("onclick=", self.js)
        self.assertNotIn("onchange=", self.js)

    def test_dynamic_values_escaped(self):
        # every data-testid row interpolates through esc()
        self.assertIn('data-testid="bm-ssh-target-row-${esc(target.id)}"', self.js)
        self.assertIn('data-testid="bm-ssh-run-row-${esc(run.id)}"', self.js)

    def test_replicate_action_wired(self):
        for action in ("replicate-pick", "replicate-submit", "ssh-save-target", "ssh-delete-target"):
            self.assertIn(f'data-action="{action}"', self.js)

    def test_key_never_rendered_from_state(self):
        # the UI only shows has_key — the PEM textarea is an input, never seeded
        self.assertNotIn("value=\"${esc(target.key", self.js)


if __name__ == "__main__":
    unittest.main()
