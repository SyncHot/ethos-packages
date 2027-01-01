#!/usr/bin/env python3
"""Regression test for ethos-packages#507 — undefined name exc in backup-manager error handling.

The bug was F821 Undefined name exc in _execute_run verification timeout handling.
After fix, except subprocess.TimeoutExpired as exc binds the exception and logs with exc_info=True,
so a TimeoutExpired during verify_replication is recorded as skipped without raising NameError.

Run: python3 -m unittest discover -s backup-manager/tests -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parent.parent


class TimeoutExcRegressionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="bm-timeout-test-")
        os.environ["ETHOS_PACKAGE_DATA_DIR"] = cls.tmp
        spec = importlib.util.spec_from_file_location(
            "bm_main_under_test", ROOT / "server" / "main.py"
        )
        assert spec is not None and spec.loader is not None
        main = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(main)
        cls.main = main

    def setUp(self):
        store_path = os.path.join(self.tmp, "replication.json")
        data = {
            "targets": [],
            "runs": [
                {
                    "id": "run1",
                    "target_id": "t1",
                    "target_name": "test",
                    "generation": "2025-01-01",
                    "source": "/src",
                    "remote": "user@host:/remote/2025-01-01",
                    "status": "running",
                    "attempts": 0,
                    "error": "",
                    "verify": None,
                    "started_at": "now",
                    "finished_at": None,
                    "duration_s": None,
                }
            ]
        }
        with open(store_path, "w", encoding="utf-8") as fh:
            json.dump(data, fh)

        self.patcher_have = patch.object(self.main, "_have_binary", return_value=True)
        self.patcher_have.start()

        self.patcher_build = patch.object(
            self.main, "build_rsync_args", return_value=["rsync", "src", "dst"]
        )
        self.patcher_build.start()

        mock_proc = MagicMock()
        mock_proc.communicate.return_value = ("", "")
        mock_proc.returncode = 0
        self.patcher_popen = patch("subprocess.Popen", return_value=mock_proc)
        self.patcher_popen.start()

        self.patcher_verify = patch.object(
            self.main,
            "verify_replication",
            side_effect=subprocess.TimeoutExpired("verify cmd", 10),
        )
        self.patcher_verify.start()

    def tearDown(self):
        self.patcher_have.stop()
        self.patcher_build.stop()
        self.patcher_popen.stop()
        self.patcher_verify.stop()

    def test_timeout_exc_does_not_raise_name_error_and_records_skipped(self):
        target = {"id": "t1", "name": "test"}
        # Should not raise NameError (the original bug)
        try:
            self.main._execute_run("run1", target, "/src", "2025-01-01")
        except NameError as e:
            self.fail(f"NameError raised during verification timeout handling: {e}")

        store_path = os.path.join(self.tmp, "replication.json")
        with open(store_path, encoding="utf-8") as fh:
            data = json.load(fh)

        run = next(r for r in data["runs"] if r["id"] == "run1")
        # Verification timeout is recorded as skipped, not as a crash
        self.assertIsNotNone(run["verify"])
        self.assertEqual(run["verify"]["status"], "skipped")
        self.assertIn("verification timed out", run["verify"]["detail"])
        # Overall run status becomes ok_unverified (verify skipped)
        self.assertEqual(run["status"], "ok_unverified")
        self.assertEqual(run["attempts"], 1)
        self.assertEqual(run["error"], "")


if __name__ == "__main__":
    unittest.main()
