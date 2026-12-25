#!/usr/bin/env python3
"""Unit tests for the ethos-backup-vault package service (ethos-packages#249).

Covers the security-critical surface of ``ethos-backup-vault/server/main.py``:
vault/restore path validation (realpath inside /mnt|/media, no traversal),
generation-id validation (no ``..``, no symlinked components), the generation
scanner (complete/incomplete/corrupt verdicts, bounded depth, symlinks never
followed), quick verify (manifest totals vs. a data/ walk), rsync restore argv
construction (argument list only, merge/exact, target outside the vault) and
the bounded + sanitized operation history with corrupt-store quarantine.

rsync is mocked — no real restore happens here.

Run from the repo root:

    python3 -m unittest tests.test_ethos_backup_vault -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
SERVICE = REPO / "ethos-backup-vault" / "server" / "main.py"


def load_module(data_dir: str):
    """Load a fresh copy of the service module bound to an isolated data dir."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    os.environ["ETHOS_PACKAGE_PORT"] = "0"  # unused by direct-call tests
    spec = importlib.util.spec_from_file_location("ethos_backup_vault_main", SERVICE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make_generation(vault: Path, set_name: str, stamp: str, *, status="complete",
                    files_total=2, size_bytes=20, data_files=None, manifest_extra=None,
                    write_manifest=True, corrupt_manifest=False, missing_data=False):
    """Create a backup generation on disk in the backup-manager layout."""
    gen_dir = vault / set_name / "snapshots" / stamp
    (gen_dir).mkdir(parents=True, exist_ok=True)
    if not missing_data:
        data = gen_dir / "data"
        data.mkdir(exist_ok=True)
        for name, content in (data_files or {"a.txt": "hello", "b.txt": "world!"}).items():
            target = data / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content)
    if write_manifest:
        manifest = {
            "status": status,
            "source": "/mnt/photos",
            "type": "folder",
            "created_at": f"{stamp[:10]}T{stamp[11:13]}:{stamp[13:15]}:{stamp[15:17]}",
            "finished_at": "",
            "files_total": files_total,
            "size_bytes": size_bytes,
        }
        if manifest_extra:
            manifest.update(manifest_extra)
        path = gen_dir / "manifest.json"
        if corrupt_manifest:
            path.write_text("{not json", encoding="utf-8")
        else:
            path.write_text(json.dumps(manifest), encoding="utf-8")
    return gen_dir


class VaultPathValidationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-src-")
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_folder_inside_root_accepted(self):
        folder = Path(self.tmp) / "backups"
        folder.mkdir()
        self.assertEqual(self.mod.validate_vault_dir(str(folder)), str(folder.resolve()))

    def test_path_outside_roots_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_vault_dir("/etc")

    def test_traversal_out_of_root_rejected(self):
        inside = Path(self.tmp) / "backups"
        inside.mkdir()
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_vault_dir(f"{inside}/../../etc")

    def test_symlink_out_of_root_rejected(self):
        outside = Path(self.tmp).parent / "outside-vault"
        outside.mkdir(exist_ok=True)
        link = Path(self.tmp) / "escape"
        link.symlink_to(outside)
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_vault_dir(str(link))

    def test_empty_path_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_vault_dir("")


class GenerationIdTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-gid-")
        self.vault = Path(self.tmp) / "backups"
        self.vault.mkdir()
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_dotdot_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_generation_id("photos/../../etc")

    def test_absolute_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.validate_generation_id("/etc/passwd")

    def test_valid_id_resolves(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        resolved = self.mod.resolve_generation(str(self.vault), "photos/snapshots/2026-12-25T10-00-00")
        self.assertTrue(resolved.endswith("photos/snapshots/2026-12-25T10-00-00"))

    def test_symlinked_generation_rejected(self):
        real = make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        outside = Path(self.tmp) / "outside"
        outside.mkdir()
        link = self.vault / "photos" / "snapshots" / "2026-12-25T11-00-00"
        link.symlink_to(real, target_is_directory=True)
        with self.assertRaises(self.mod.ValidationError):
            self.mod.resolve_generation(str(self.vault), "photos/snapshots/2026-12-25T11-00-00")


class ScannerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-scan-")
        self.vault = Path(self.tmp) / "backups"
        self.vault.mkdir()
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_unconfigured_vault(self):
        listing = self.mod.list_generations("")
        self.assertFalse(listing["configured"])
        self.assertEqual(listing["generations"], [])

    def test_missing_vault_dir_reported(self):
        listing = self.mod.list_generations(str(self.vault / "nope"))
        self.assertTrue(listing["configured"])
        self.assertIn("does not exist", listing["error"])

    def test_complete_incomplete_corrupt_verdicts(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")  # complete
        make_generation(self.vault, "docs", "2026-12-24T10-00-00", status="incomplete")
        make_generation(self.vault, "media", "2026-12-23T10-00-00", corrupt_manifest=True)
        make_generation(self.vault, "nodata", "2026-12-22T10-00-00", missing_data=True)
        listing = self.mod.list_generations(str(self.vault))
        by_set = {g["set"]: g for g in listing["generations"]}
        self.assertEqual(by_set["photos"]["status"], "complete")
        self.assertTrue(by_set["photos"]["restorable"])
        self.assertEqual(by_set["docs"]["status"], "incomplete")
        self.assertFalse(by_set["docs"]["restorable"])
        self.assertEqual(by_set["media"]["status"], "corrupt")
        self.assertFalse(by_set["media"]["restorable"])
        self.assertEqual(by_set["nodata"]["status"], "incomplete")

    def test_newest_first(self):
        make_generation(self.vault, "photos", "2026-12-20T10-00-00")
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        listing = self.mod.list_generations(str(self.vault))
        stamps = [g["generation"] for g in listing["generations"]]
        self.assertEqual(stamps[0], "2026-12-25T10-00-00")

    def test_symlinked_set_never_followed(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        outside = Path(self.tmp) / "outside"
        (outside / "snapshots" / "2026-12-24T10-00-00").mkdir(parents=True)
        (outside / "snapshots" / "2026-12-24T10-00-00" / "manifest.json").write_text("{}")
        link = self.vault / "linked"
        link.symlink_to(outside, target_is_directory=True)
        listing = self.mod.list_generations(str(self.vault))
        ids = [g["id"] for g in listing["generations"]]
        self.assertNotIn("linked/snapshots/2026-12-24T10-00-00", ids)


class VerifyTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-verify-")
        self.vault = Path(self.tmp) / "backups"
        self.vault.mkdir()
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.mod.set_vault_dir(str(self.vault))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_matching_generation_verifies_ok(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        result = self.mod.verify_generation("photos/snapshots/2026-12-25T10-00-00", str(self.vault))
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["files_found"], 2)

    def test_missing_file_reports_differs(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00", files_total=5)
        result = self.mod.verify_generation("photos/snapshots/2026-12-25T10-00-00", str(self.vault))
        self.assertEqual(result["status"], "differs")
        self.assertIn("file count differs", result["detail"])

    def test_corrupt_generation_verify_errors(self):
        make_generation(self.vault, "media", "2026-12-23T10-00-00", corrupt_manifest=True)
        result = self.mod.verify_generation("media/snapshots/2026-12-23T10-00-00", str(self.vault))
        self.assertEqual(result["status"], "error")

    def test_verify_recorded_in_history(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        self.mod.verify_generation("photos/snapshots/2026-12-25T10-00-00", str(self.vault))
        history = self.mod.get_history()
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["op"], "verify")


class RestoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-restore-")
        self.vault = Path(self.tmp) / "backups"
        self.vault.mkdir()
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))
        self.mod.set_vault_dir(str(self.vault))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_rsync_argv_merge_and_exact(self):
        gen = make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        target = Path(self.tmp) / "restored"
        merge_args = self.mod.build_rsync_restore_args(str(gen), str(target), "merge")
        self.assertEqual(merge_args[0], "rsync")
        self.assertNotIn("--delete", merge_args)
        exact_args = self.mod.build_rsync_restore_args(str(gen), str(target), "exact")
        self.assertIn("--delete", exact_args)
        self.assertTrue(merge_args[-2].endswith(os.sep + "data" + os.sep) or merge_args[-2].endswith("data/"))

    def test_bad_mode_rejected(self):
        gen = make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        with self.assertRaises(self.mod.ValidationError):
            self.mod.build_rsync_restore_args(str(gen), str(Path(self.tmp) / "t"), "wipe")

    def test_incomplete_generation_not_restorable(self):
        make_generation(self.vault, "docs", "2026-12-24T10-00-00", status="incomplete")
        result = self.mod.restore_generation(
            "docs/snapshots/2026-12-24T10-00-00", str(Path(self.tmp) / "out"), "merge")
        self.assertEqual(result["status"], "error")
        self.assertIn("cannot be restored", result["detail"])

    def test_target_outside_scope_rejected(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        result = self.mod.restore_generation(
            "photos/snapshots/2026-12-25T10-00-00", "/etc/evil", "merge")
        self.assertEqual(result["status"], "error")
        self.assertIn("/mnt or /media", result["detail"])

    def test_target_inside_vault_rejected(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        result = self.mod.restore_generation(
            "photos/snapshots/2026-12-25T10-00-00", str(self.vault / "stolen"), "merge")
        self.assertEqual(result["status"], "error")
        self.assertIn("inside the vault", result["detail"])

    def test_restore_runs_rsync_and_records_history(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        target = Path(self.tmp) / "restored"
        completed = mock.Mock(returncode=0, stdout="done\n", stderr="")
        with mock.patch.object(self.mod.subprocess, "run", return_value=completed) as run:
            result = self.mod.restore_generation(
                "photos/snapshots/2026-12-25T10-00-00", str(target), "merge")
        self.assertEqual(result["status"], "ok")
        run.assert_called_once()
        argv = run.call_args.args[0]
        self.assertIsInstance(argv, list)
        self.assertEqual(argv[0], "rsync")
        history = self.mod.get_history()
        self.assertEqual(history[0]["op"], "restore")
        self.assertEqual(history[0]["status"], "ok")

    def test_rsync_failure_recorded_as_error(self):
        make_generation(self.vault, "photos", "2026-12-25T10-00-00")
        target = Path(self.tmp) / "restored"
        failed = mock.Mock(returncode=23, stdout="", stderr="rsync: some files unreadable")
        with mock.patch.object(self.mod.subprocess, "run", return_value=failed):
            result = self.mod.restore_generation(
                "photos/snapshots/2026-12-25T10-00-00", str(target), "merge")
        self.assertEqual(result["status"], "error")
        self.assertIn("unreadable", result["detail"])


class HistoryTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-hist-")
        self.mod = load_module(self.tmp)

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_history_capped(self):
        for i in range(self.mod.MAX_HISTORY + 20):
            self.mod.record_operation({"id": f"op{i}", "op": "verify", "status": "ok", "at": "now"})
        entries = self.mod.get_history(limit=self.mod.MAX_HISTORY)
        self.assertEqual(len(entries), self.mod.MAX_HISTORY)
        self.assertEqual(entries[0]["id"], f"op{self.mod.MAX_HISTORY + 19}")

    def test_corrupt_history_quarantined(self):
        path = Path(self.tmp) / "history.json"
        path.write_text("{broken", encoding="utf-8")
        entries = self.mod._load_history()
        self.assertEqual(entries, [])
        quarantined = list(Path(self.tmp).glob("history.json.corrupt-*"))
        self.assertEqual(len(quarantined), 1)

    def test_message_sanitized(self):
        cleaned = self.mod._sanitize_message("failed password=hunter2 token=***")
        self.assertNotIn("hunter2", cleaned)
        self.assertIn("password=<redacted>", cleaned)


class SettingsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="vault-settings-")
        self.mod = load_module(self.tmp)
        setattr(self.mod, "SOURCE_ROOTS", (self.tmp,))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_set_and_get_vault_dir(self):
        folder = Path(self.tmp) / "backups"
        folder.mkdir()
        self.mod.set_vault_dir(str(folder))
        self.assertEqual(self.mod.get_vault_dir(), str(folder.resolve()))
        # persisted across module reloads (fresh load on the same data dir)
        again = load_module(self.tmp)
        self.assertEqual(again.get_vault_dir(), str(folder.resolve()))

    def test_out_of_scope_vault_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.set_vault_dir("/etc")


if __name__ == "__main__":
    unittest.main()