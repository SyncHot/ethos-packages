#!/usr/bin/env python3
"""Regression guard for ethos-packages#209 (frontend/PWA browser-error audit #157).

``rememberSearch()`` in ``ethos-video/frontend/app.js`` wrote the search
history with an unguarded ``localStorage.setItem``. In Safari private
browsing — and any quota-exceeded / storage-blocked context — ``setItem``
throws a ``DOMException``. The throw escaped the debounced ``onInput`` timer
callback *before* ``renderView()`` ran, so the search results view stopped
refreshing while the user typed, plus a console error on every keystroke
debounce.

The read path (``recentSearches()``) was already guarded; this is the write
path. The fix wraps ``setItem`` in try/catch — a silent no-op on failure,
matching every other ``localStorage.setItem`` site in the repo.

Two layers:

  * static pins on the source (runs everywhere);
  * a behavioural check that evaluates the module in node with a throwing
    ``localStorage`` stub and asserts ``rememberSearch()`` does not throw
    (skipped when node is unavailable, e.g. on the QA VM).

    .venv/bin/python tests/test_video_search_storage_guard.py   # or unittest
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-video" / "frontend" / "app.js"


class TestVideoSearchStoragePins(unittest.TestCase):
    """Static pins: the search-history write must stay guarded."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_setitem_is_wrapped_in_try_catch(self) -> None:
        """The vd-recent-searches write must sit inside a try/catch (#209)."""
        self.assertIn(
            "try { localStorage.setItem('vd-recent-searches', JSON.stringify(list)); }",
            self.source,
            "rememberSearch() must guard the setItem write (#209)",
        )
        # The read path stays guarded too (pre-existing).
        self.assertIn(
            "try { return JSON.parse(localStorage.getItem('vd-recent-searches') || '[]').slice(0, 8); }",
            self.source,
            "recentSearches() must keep its JSON.parse guard (#209)",
        )


_NODE_HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
// localStorage stub: reads work, writes THROW (Safari private mode / quota).
globalThis.localStorage = {
    getItem: () => null,
    setItem: () => { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); },
    removeItem: () => {},
};
class DOMException extends Error {}
const api = new Function(src + ';return { VideoStation };')();
const fail = (msg) => { console.error(msg); process.exit(1); };

// 1. rememberSearch() must not throw when the storage write fails (#209).
const app = new api.VideoStation({}, { escape: { html: (v) => v, attr: (v) => v } });
try {
    app.rememberSearch('dune');
} catch (e) {
    fail('rememberSearch() must swallow storage write failures (#209): ' + e);
}

// 2. Empty query is a no-op and also cannot throw.
try {
    app.rememberSearch('');
} catch (e) {
    fail('rememberSearch("") must be a silent no-op (#209): ' + e);
}

console.log('ok');
"""


class TestVideoSearchStorageBehaviour(unittest.TestCase):
    """Behavioural check in node (skipped without node, e.g. on the QA VM)."""

    def test_remember_search_swallows_storage_failure(self) -> None:
        node = shutil.which("node")
        if not node:
            self.skipTest("node unavailable")
        proc = subprocess.run(
            [node, "-e", _NODE_HARNESS, str(APP_JS)],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)


if __name__ == "__main__":
    unittest.main()