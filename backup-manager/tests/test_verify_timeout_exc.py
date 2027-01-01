#!/usr/bin/env python3
"""Regression test for issue #507: undefined name exc in backup-manager/server/main.py.

The bug was F821 undefined name exc in the verification timeout handler.
After fix, except subprocess.TimeoutExpired as exc: binds the exception and
logger.error is called with exc_info=True. This test exercises the real
_execute_run path with a mocked TimeoutExpired to ensure the run record is
updated with status 'ok_unverified' (verify skipped) and the detail message
contains the timeout.

Run: python3 -m unittest discover -s backup-manager/tests -v
"""

from __future__ import annotations

import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parent.parent
TMP_DATA = tempfile.mkdtemp(prefix="bm-test-timeout-")
os.environ["ETHOS_PACKAGE_DATA_DIR"] = TMP_DATA

main = None


class VerifyTimeoutExcTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        global main
        _spec = importlib.util.spec_from_file_location(
            "bm_main_test", ROOT / "server" / "main.py"
        )
        assert _spec is not None and _spec.loader is not None
        main_module = importlib.util.module_from_spec(_spec)
        _spec.loader.exec_module(main_module)
        main = main_module
    def setUp(self):
        self.run_id = "test-run-507"
        self.target = {"id": "t1", "host": "example.com"}
        self.source = "/mnt/backup/src"
        self.generation = "2026-01-01"

        # Ensure a run entry exists so _record_run can find it
        store = {"runs": [{"id": self.run_id, "status": "running"}]}
        # Patch the internal store mutation to use our in-memory store
        self._store = store

        def fake_mutate_store(applier):
            applier(store)

        self.patcher_store = patch.object(main, "_mutate_store", side_effect=fake_mutate_store)
        self.patcher_store.start()

        # Patch helpers
        self.patcher_have_binary = patch.object(main, "_have_binary", return_value=True)
        self.patcher_have_binary.start()

        self.patcher_build_rsync = patch.object(main, "build_rsync_args", return_value=["rsync", "--dry-run"])
        self.patcher_build_rsync.start()

        # Mock subprocess.Popen
        mock_proc = MagicMock()
        mock_proc.communicate.return_value = ("", "")
        mock_proc.returncode = 0
        self.patcher_popen = patch("subprocess.Popen", return_value=mock_proc)
        self.patcher_popen.start()

        # Mock verify_replication to raise TimeoutExpired
        import subprocess
        self.patcher_verify = patch.object(main, "verify_replication", side_effect=subprocess.TimeoutExpired("cmd", 1))
        self.patcher_verify.start()

        # Avoid real sleep
        self.patcher_sleep = patch("time.sleep", return_value=None)
        self.patcher_sleep.start()

    def tearDown(self):
        self.patcher_store.stop()
        self.patcher_have_binary.stop()
        self.patcher_build_rsync.stop()
        self.patcher_popen.stop()
        self.patcher_verify.stop()
        self.patcher_sleep.stop()

    def test_verification_timeout_is_handled_without_name_error(self):
        # Call the real _execute_run; it should not raise NameError
        try:
            main._execute_run(self.run_id, self.target, self.source, self.generation)
        except NameError as e:
            self.fail(f"NameError raised during verification timeout handling: {e}")

        # Verify run record was updated
        runs = self._store.get("runs", [])
        self.assertTrue(len(runs) > 0, "run store empty")
        run_entry = next((r for r in runs if r.get("id") == self.run_id), None)
        self.assertIsNotNone(run_entry, "run entry not found")

        # After timeout, verify is skipped and status becomes ok_unverified
        verify = run_entry.get("verify")  # type: ignore[union-attr]
        self.assertIsNotNone(verify, "verify not recorded")
        self.assertEqual(verify.get("status"), "skipped", "verify status should be skipped")  # type: ignore[union-attr]
        detail = verify.get("detail", "")  # type: ignore[union-attr]
        self.assertIn("verification timed out after", detail)
        self.assertIn(str(main.VERIFY_TIMEOUT_SEC), detail)

        # Status should be ok_unverified (not failed)
        self.assertEqual(run_entry.get("status"), "ok_unverified")  # type: ignore[union-attr]


if __name__ == "__main__":
    unittest.main()
