#!/usr/bin/env python3
"""Regression guard for ethos-packages#107 (audit #27 F4/F5).

Two Live-grid affordance gaps:

  * F4 — an offline camera rendered a bare black ``<video>`` tagged "REC"
    (the REC label won over the offline state); the only hint was a small
    status dot. Fix: offline tiles render a readable placeholder (icon +
    camera name + "offline") instead of the ``<video>``, and
    ``liveRateLabel`` reports "offline" even when recording is enabled.

  * F5 — picking more cameras than the grid holds was silently truncated
    (``picked.slice(0, _liveGrid)``); the user never learned how many were
    dropped. Fix: ``renderLive`` shows a "Showing X of Y selected cameras"
    hint whenever the selection exceeds the grid size.

Two layers, mirroring ``test_surveillance_live_rerender.py``:

  * static pins on the render shape (runs everywhere, including runners
    without node);
  * a behavioural check that evaluates the self-contained module in node and
    asserts the offline/online tile markup and label rules (skipped when
    node is unavailable).
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-surveillance" / "frontend" / "app.js"


class TestLiveGridShape(unittest.TestCase):
    """Static pins: offline placeholder + truncation hint must exist."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_offline_placeholder_present(self) -> None:
        self.assertIn(
            'class="sv-offline"',
            self.source,
            "offline live tiles must render a placeholder, not a bare video (#107)",
        )
        self.assertIn(
            "data-testid=\"sv-live-offline-",
            self.source,
            "offline placeholder needs a stable test hook (#107)",
        )

    def test_rec_label_never_wins_over_offline(self) -> None:
        # liveRateLabel must check online before the REC branch.
        body = self.source.split("function liveRateLabel(cam, status) {", 1)[1]
        body = body.split("}", 1)[0]
        self.assertIn("!status.online", body, "offline check missing in liveRateLabel (#107)")
        self.assertLess(
            body.index("!status.online"),
            body.index("'REC'"),
            "offline must be reported before REC in liveRateLabel (#107)",
        )

    def test_truncation_hint_present(self) -> None:
        self.assertIn(
            "data-testid=\"sv-live-truncated\"",
            self.source,
            "grid truncation must be visible to the user (#107)",
        )
        self.assertIn(
            "Showing ${shown.length} of ${picked.length} selected cameras",
            self.source,
            "truncation hint must state how many cameras are shown (#107)",
        )

_NODE_HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
const shim = `
const esc1 = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
_ctx = { escape: { html: esc1, attr: (v) => esc1(v).replace(/"/g, '&quot;').replace(/'/g, '&#39;') } };
`;
const api = new Function(src + shim + `
;return { liveTileHtml, liveRateLabel };`)();

const fail = (msg) => { console.error(msg); process.exit(1); };
const { liveTileHtml, liveRateLabel } = api;

// Offline tile: placeholder instead of <video>, no REC advertising.
const off = liveTileHtml({ id: 'cam1', name: 'Front <b>', status: { online: false }, record: { mode: 'continuous' } });
if (off.includes('<video')) fail('offline tile still renders a <video>');
if (!off.includes('class="sv-offline"')) fail('offline tile missing placeholder');
if (!off.includes('offline')) fail('offline tile missing "offline" label');
if (off.includes('REC')) fail('offline tile advertises REC');
if (!off.includes('&lt;b&gt;')) fail('camera name not escaped in placeholder');

// Online tile: video + bitrate, unchanged.
const on = liveTileHtml({ id: 'cam2', name: 'Back', status: { online: true, bitrate_kbps: 42 } });
if (!on.includes('<video')) fail('online tile lost its <video>');
if (!on.includes('42 kb/s')) fail('online tile lost its bitrate label');

// Label rules.
if (liveRateLabel({ record: { mode: 'continuous' } }, { online: false }) !== 'offline')
    fail('REC camera offline must report offline');
if (liveRateLabel({ record: { mode: 'continuous' } }, { online: true }) !== 'REC')
    fail('online REC camera must report REC');
if (liveRateLabel({}, { online: true, bitrate_kbps: 7 }) !== '7 kb/s')
    fail('online plain camera must report bitrate');

console.log('ok');
"""


class TestLiveTileBehaviour(unittest.TestCase):
    """Behavioural check in node (skipped without node, e.g. on the QA VM)."""

    def test_offline_placeholder_and_labels(self) -> None:
        node = shutil.which("node")
        if not node:
            self.skipTest("node unavailable")
        proc = subprocess.run(
            [node, "-e", _NODE_HARNESS, str(APP_JS)],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertIn("ok", proc.stdout)


if __name__ == "__main__":
    unittest.main()
