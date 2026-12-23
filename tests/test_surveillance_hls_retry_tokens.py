#!/usr/bin/env python3
"""Regression guard for ethos-packages#108 (audit #27 F6/F7).

Two low-severity audit findings:

  * F6 — ``loadHls()`` cached its promise in ``_hlsPromise``. A single failed
    fetch of ``/static/vendor/hls.min.js`` stored a *rejected* promise, so
    every later attach fell back to MJPEG for the whole session (until a page
    reload). The fix resets ``_hlsPromise`` when the load rejects, so the next
    attach retries the download.

  * F7 — hard-coded colours outside the token block: ``.sv-mask button`` used
    ``#1e293b``, the playback ``<video>`` used ``#000`` and the event-image
    placeholder used ``#111``. All three are video surfaces and now use the
    package's own ``--sv-video`` token (light #05070b / dark #000).

Two layers:

  * static pins on the source (runs everywhere);
  * a behavioural check that evaluates the self-contained module in node with
    stubbed DOM globals and asserts the retry actually re-downloads the script
    (skipped when node is unavailable).
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-surveillance" / "frontend" / "app.js"


class TestHlsRetryAndVideoTokens(unittest.TestCase):
    """Static pins: rejected loads are not cached; video colours use tokens."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_hls_promise_reset_on_failure(self) -> None:
        # Declaration plus the reset inside the failure path.
        self.assertGreaterEqual(
            self.source.count("_hlsPromise = null;"), 2,
            "loadHls() must reset _hlsPromise when the load fails (#108)",
        )
        self.assertIn(
            "_hlsPromise = null;\n            throw error;",
            self.source,
            "the rejection path must clear the cache and rethrow (#108)",
        )

    def test_no_hardcoded_video_backgrounds(self) -> None:
        for needle in ("#1e293b", "background:#000", "background:#111"):
            self.assertNotIn(
                needle, self.source,
                f"hard-coded video colour {needle} regressed (#108)",
            )

    def test_video_surfaces_use_sv_video_token(self) -> None:
        self.assertIn(
            ".sv-mask button { border:0; padding:0; aspect-ratio:16/9; "
            "background:var(--sv-video); cursor:pointer; }",
            self.source,
            ".sv-mask button must use --sv-video (#108)",
        )
        self.assertIn(
            'id="sv-pb-video" controls playsinline style="width:100%;'
            'aspect-ratio:16/9;background:var(--sv-video);',
            self.source,
            "playback <video> must use --sv-video (#108)",
        )
        self.assertIn(
            '<div style="aspect-ratio:16/9;background:var(--sv-video);"></div>',
            self.source,
            "event placeholder must use --sv-video (#108)",
        )


_NODE_HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
const shim = `
_ctx = { escape: { html: (v) => String(v ?? ''), attr: (v) => String(v ?? '') } };
`;
// Stub the DOM globals loadHls() touches; head.appendChild captures scripts.
const appended = [];
globalThis.document = {
    createElement: () => ({ src: '', onload: null, onerror: null }),
    head: { appendChild: (s) => { appended.push(s); } },
};
globalThis.window = {};
const api = new Function(src + shim + ';return { loadHls };')();

const fail = (msg) => { console.error(msg); process.exit(1); };
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
    // First attempt: script appended, then the fetch fails.
    const p1 = api.loadHls();
    if (appended.length !== 1) fail('first loadHls() did not append a script');
    let rejected = false;
    p1.catch(() => { rejected = true; });
    appended[0].onerror();
    await tick(); await tick();
    if (!rejected) fail('loadHls() did not reject when the script failed');

    // #108: the rejection must not be cached — a retry re-downloads.
    const p2 = api.loadHls();
    if (appended.length !== 2) fail('retry after failure did not re-download hls.min.js (#108)');
    globalThis.window.Hls = { isSupported: () => true };
    appended[1].onload();
    const Hls = await p2;
    if (!Hls || typeof Hls.isSupported !== 'function') fail('retry did not resolve window.Hls');

    console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
"""


class TestHlsRetryBehaviour(unittest.TestCase):
    """Behavioural check in node (skipped without node, e.g. on the QA VM)."""

    def test_failed_load_is_retried(self) -> None:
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
