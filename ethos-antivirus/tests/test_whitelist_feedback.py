#!/usr/bin/env python3
"""Regression guard for ethos-packages#278 — whitelist feedback.

The Settings whitelist used to accept any string client-side while the server
silently dropped entries outside /home, /mnt and /media (`_clean_whitelist`
skipped them), so a typo'd path vanished after Apply with no explanation.

Layers, matching the repo's package-guard pattern:
  • server behaviour — ``_clean_whitelist`` reports rejected entries and
    ``POST /api/settings`` replies with ``dropped_whitelist`` (real HTTP on an
    ephemeral port, temp DATA_DIR);
  • client behaviour — ``normalizeHostPath``/``whitelistPathProblem`` driven
    through Node from a temp copy with an appended export hook (production
    source is not modified);
  • static pins on ``frontend/app.js`` (inline warning element, add-handler
    validation, save-response handling).
"""
from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"
SERVER_DIR = ROOT / "server"


def _load_app_module(tmp_data_dir: str):
    """Import server/app.py with DATA_DIR pointed at a temp directory."""
    spec = importlib.util.spec_from_file_location(
        "av_whitelist_app_under_test", SERVER_DIR / "app.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["av_whitelist_app_under_test"] = module
    spec.loader.exec_module(module)
    data_dir = Path(tmp_data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    setattr(module, "DATA_DIR", data_dir)
    # STATE_FILE/QUARANTINE_DIR are derived from DATA_DIR at import time.
    setattr(module, "STATE_FILE", data_dir / "state.json")
    setattr(module, "QUARANTINE_DIR", data_dir / "quarantine")
    return module


class CleanWhitelistUnit(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmpdir = tempfile.TemporaryDirectory()
        cls.app = _load_app_module(cls.tmpdir.name)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmpdir.cleanup()

    def test_reports_rejected_entries(self):
        accepted, dropped = self.app._clean_whitelist(
            ["/home/a", "/tmp/x", "rel/path", "/mnt/ok", "/tmp/x"])
        self.assertEqual(accepted, ["/home/a", "/mnt/ok"])
        # Rejected entries are reported (deduplicated), not silently skipped.
        self.assertEqual(dropped, ["/tmp/x", "rel/path"])

    def test_normalise_paths_still_clean(self):
        settings = self.app.normalize_settings(
            {"whitelist": ["/tmp/x", "/home/y", "/media/z/../z"]})
        self.assertEqual(settings["whitelist"], ["/home/y", "/media/z"])

    def test_non_list_whitelist_is_safe(self):
        accepted, dropped = self.app._clean_whitelist("not-a-list")
        self.assertEqual((accepted, dropped), ([], []))


class SettingsEndpointDroppedReport(unittest.TestCase):
    """POST /api/settings must tell the client which whitelist entries it dropped."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmpdir = tempfile.TemporaryDirectory()
        cls.app = _load_app_module(cls.tmpdir.name)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), cls.app.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)
        cls.tmpdir.cleanup()

    def _post_settings(self, payload: dict) -> dict:
        url = f"http://127.0.0.1:{self.server.server_address[1]}/api/settings"
        request = urllib.request.Request(
            url, data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.loads(response.read().decode("utf-8"))

    def test_dropped_entries_are_reported(self):
        reply = self._post_settings({"settings": {
            "whitelist": ["/home/good", "/tmp/bad", "oops"],
        }})
        self.assertEqual(reply["settings"]["whitelist"], ["/home/good"])
        self.assertEqual(reply["dropped_whitelist"], ["/tmp/bad", "oops"])

    def test_all_valid_yields_empty_dropped(self):
        reply = self._post_settings({"settings": {"whitelist": ["/mnt/data"]}})
        self.assertEqual(reply["settings"]["whitelist"], ["/mnt/data"])
        self.assertEqual(reply["dropped_whitelist"], [])


class StaticClientPins(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_inline_warning_element_exists(self):
        self.assertIn("data-whitelist-warning", self.source)
        # The warning is hidden by default and rendered with the warn colour.
        self.assertRegex(
            self.source,
            r'<div class="av-warn" data-whitelist-warning hidden></div>',
        )

    def test_add_handler_validates_before_accepting(self):
        self.assertIn("whitelistPathProblem(value, state.allowedRoots)", self.source)
        # Invalid input shows the warning and never reaches the whitelist.
        self.assertRegex(
            self.source,
            r"if \(problem\) \{\s*whitelistWarning\.textContent = problem;"
            r"\s*whitelistWarning\.hidden = false;\s*return;",
        )

    def test_warning_clears_on_input(self):
        self.assertRegex(
            self.source,
            r"whitelistInput\.addEventListener\('input', \(\) => \{\s*"
            r"whitelistWarning\.hidden = true;",
        )

    def test_save_reports_server_dropped_entries(self):
        self.assertIn("data.dropped_whitelist", self.source)
        # Dropped entries surface through the status line and a notification.
        self.assertRegex(
            self.source,
            r"the server rejected \$\{dropped\.length\} whitelist path\(s\)",
        )


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class ClientPathValidationBehaviour(unittest.TestCase):
    """Drive normalizeHostPath/whitelistPathProblem through Node."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmpdir = tempfile.TemporaryDirectory()
        target = Path(cls.tmpdir.name) / "app.mjs"
        hook = (
            "\nexport const __test = { normalizeHostPath, whitelistPathProblem };\n"
        )
        target.write_text(APP_JS.read_text(encoding="utf-8") + hook, encoding="utf-8")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmpdir.cleanup()

    def _run(self, expression: str):
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        script = (
            f"import {{ __test }} from {json.dumps(str(Path(self.tmpdir.name) / 'app.mjs'))};\n"
            f"const out = ({expression});\n"
            "console.log(JSON.stringify(out));\n"
        )
        result = subprocess.run(
            [node, "--input-type=module", "-e", script],
            capture_output=True, text=True, timeout=30)
        if result.returncode != 0:
            raise AssertionError(f"node hook failed: {result.stderr}")
        return json.loads(result.stdout.strip().splitlines()[-1])

    def test_normalize_matches_posix_normpath(self):
        cases = [
            ("/home/user/backup", "/home/user/backup"),
            ("/home/user/../user/./backup", "/home/user/backup"),
            ("/mnt//data/", "/mnt/data"),
            ("/media/../home/x", "/home/x"),
            ("/..", "/"),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(
                    self._run(f"__test.normalizeHostPath({json.dumps(raw)})"),
                    expected)

    def test_problem_messages(self):
        roots = ["/home", "/mnt", "/media"]
        self.assertEqual(
            self._run(f"__test.whitelistPathProblem('/tmp/x', {json.dumps(roots)})"),
            "Path must be under /home, /mnt or /media.")
        self.assertEqual(
            self._run(f"__test.whitelistPathProblem('rel/path', {json.dumps(roots)})"),
            "Path must be absolute (start with /).")
        self.assertEqual(
            self._run(f"__test.whitelistPathProblem('/home/../etc/passwd', {json.dumps(roots)})"),
            "Path must be under /home, /mnt or /media.")
        # Valid paths (including a root itself and a nested path) pass.
        for value in ("/home", "/home/user/backup", "/mnt/data/x/../y"):
            with self.subTest(value=value):
                self.assertEqual(
                    self._run(f"__test.whitelistPathProblem({json.dumps(value)}, {json.dumps(roots)})"),
                    "")

    def test_missing_roots_falls_back_to_defaults(self):
        self.assertEqual(
            self._run("__test.whitelistPathProblem('/opt/x', null)"),
            "Path must be under /home, /mnt or /media.")


if __name__ == "__main__":
    unittest.main(verbosity=2)