"""Regression guard for ethos-packages#276.

The Logs panel copy says "The last 200 scans, newest first" but ``loadLogs()``
used to fetch ``api/logs?limit=50`` — users with >50 scans never saw the older
half. The server clamps at ``LOG_LIMIT = 200`` (``server/app.py``), so the fix
is to fetch 200 and keep the copy true. This test pins both sides so they
cannot drift apart again.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"
SERVER_PY = ROOT / "server" / "app.py"


class LogsLimitPins(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")
        cls.server = SERVER_PY.read_text(encoding="utf-8")

    def test_load_logs_fetches_200(self):
        self.assertIn("api/logs?limit=200", self.source)
        self.assertNotIn("api/logs?limit=50", self.source)

    def test_panel_copy_matches_fetch(self):
        # The copy must state the same number the fetch requests.
        m = re.search(r"api/logs\?limit=(\d+)", self.source)
        self.assertIsNotNone(m, "loadLogs() must fetch api/logs with an explicit limit")
        if m is None:  # pragma: no cover — assertIsNotNone already failed
            return
        fetched = int(m.group(1))
        self.assertIn(
            f"The last {fetched} scans",
            self.source,
            "Logs panel copy must match the fetched limit",
        )

    def test_server_still_clamps_at_200(self):
        # The server keeps LOG_LIMIT entries and clamps the query param; if
        # this changes, the frontend fetch/copy pair above needs updating too.
        self.assertRegex(self.server, r"LOG_LIMIT\s*=\s*200")
        self.assertIn("min(limit, LOG_LIMIT)", self.server)


if __name__ == "__main__":
    unittest.main()