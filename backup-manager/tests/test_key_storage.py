#!/usr/bin/env python3
"""Key-storage regression guard for ethos-packages#447.

SSH private keys must live inside the package data dir
(<ETHOS_PACKAGE_DATA_DIR>/ssh-keys/<target>.pem, dir 0700 / files 0600) so the
EthOS package lifecycle owns them, and the two legacy locations (the pre-1.2.5
hardcoded /var/lib path and the even older <STATE_DIR>/keys) are drained on
startup. Pins:

  • KEYS_DIR is derived from STATE_DIR — no live /var/lib key storage;
  • _store_key writes 0600 under ssh-keys/ (dir 0700) and rejects non-PEM or
    oversized input;
  • _migrate_legacy_keys moves the key files with 0600, removes the source dir
    and returns the count; a missing source returns 0; an unreadable source
    returns -1 (logged — the operator re-pastes keys through the UI);
  • README documents the new location and the backup-scope trade-off.

Run: python3 -m unittest discover -s backup-manager/tests -v
"""

from __future__ import annotations

import importlib.util
import os
import stat
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# main.py reads STATE_DIR/KEYS_DIR from the environment at import time — point
# ETHOS_PACKAGE_DATA_DIR at a throwaway dir BEFORE importing it.
_TMP_DATA = tempfile.mkdtemp(prefix="bm-key-storage-")
os.environ["ETHOS_PACKAGE_DATA_DIR"] = _TMP_DATA

_spec = importlib.util.spec_from_file_location(
    "bm_main_under_test", ROOT / "server" / "main.py")
assert _spec is not None and _spec.loader is not None
main = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(main)

PEM = "-----BEGIN OPENSSH PRIVATE KEY-----\nabc123\n-----END OPENSSH PRIVATE KEY-----\n"


class KeyLocationTests(unittest.TestCase):
    def test_keys_dir_derived_from_state_dir(self):
        self.assertEqual(main.KEYS_DIR, os.path.join(main.STATE_DIR, "ssh-keys"))
        self.assertNotIn("/var/lib", main.KEYS_DIR)

    def test_no_live_var_lib_key_storage(self):
        source = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
        self.assertIn('KEYS_DIR = os.path.join(STATE_DIR, "ssh-keys")', source)
        # /var/lib may appear only as the legacy migration source, never as a
        # live store: no assignment of a /var/lib path to KEYS_DIR.
        self.assertNotIn('KEYS_DIR = "/var/lib', source)


class StoreKeyTests(unittest.TestCase):
    def test_store_key_writes_0600_under_ssh_keys(self):
        result = main._store_key("t1", PEM)
        path = os.path.join(main.STATE_DIR, "ssh-keys", "t1.pem")
        self.assertTrue(os.path.isfile(path))
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(os.stat(main.KEYS_DIR).st_mode), 0o700)
        with open(path, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), PEM)
        self.assertEqual(result, {"key_name": "t1.pem", "has_key": True})

    def test_store_key_rejects_non_pem(self):
        with self.assertRaises(main.ValidationError):
            main._store_key("t2", "not a key")

    def test_store_key_rejects_oversized(self):
        with self.assertRaises(main.ValidationError):
            main._store_key("t3", "-----BEGIN\n" + "x" * (64 * 1024))


class MigrateLegacyKeysTests(unittest.TestCase):
    def test_migrates_files_and_removes_source(self):
        legacy = tempfile.mkdtemp(prefix="bm-legacy-")
        for name in ("a.pem", "b.pem"):
            with open(os.path.join(legacy, name), "w", encoding="utf-8") as fh:
                fh.write(PEM)
        moved = main._migrate_legacy_keys(legacy)
        self.assertEqual(moved, 2)
        for name in ("a.pem", "b.pem"):
            dst = os.path.join(main.KEYS_DIR, name)
            self.assertTrue(os.path.isfile(dst))
            self.assertEqual(stat.S_IMODE(os.stat(dst).st_mode), 0o600)
        self.assertFalse(os.path.exists(legacy))  # source dir removed

    def test_missing_source_returns_zero(self):
        self.assertEqual(main._migrate_legacy_keys("/nonexistent/path/xyz"), 0)

    @unittest.skipIf(os.geteuid() == 0, "root bypasses directory permissions")
    def test_unreadable_source_returns_minus_one(self):
        legacy = tempfile.mkdtemp(prefix="bm-locked-")
        os.chmod(legacy, 0o000)
        try:
            self.assertEqual(main._migrate_legacy_keys(legacy), -1)
        finally:
            os.chmod(legacy, 0o700)


class ReadmeDocsTests(unittest.TestCase):
    def test_readme_documents_new_location(self):
        readme = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn("<ETHOS_PACKAGE_DATA_DIR>/ssh-keys/<target>.pem", readme)
        self.assertIn("Backup-scope note", readme)


if __name__ == "__main__":
    unittest.main()
