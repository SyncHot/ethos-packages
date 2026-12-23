#!/usr/bin/env python3
"""Regression guard for ethos-packages#105 (audit #27 F2).

The `/ws/surveillance` status handler used to call the full ``renderSection()``
on *every* status frame. Because the core sends a frame whenever the JSON
differs (bitrate is recomputed per segment, ~2 s), that destroyed and
re-attached every HLS stream in the Live section every few seconds — visible
as constant video restarts/stutter.

The fix: the handler compares each frame against the previous camera status
(``statusFrameStructural``) and only re-renders when the online state or the
last error changes; telemetry-only frames update the live tiles inline via
``updateLiveTiles()`` without touching the ``<video>`` elements.

Two layers:

  * static pins on the handler shape (runs everywhere, including runners
    without node);
  * a behavioural check that evaluates the self-contained module in node and
    asserts ``statusFrameStructural`` classifies frames correctly and the tile
    markup carries the inline-update hooks (skipped when node is unavailable).
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-surveillance" / "frontend" / "app.js"


class TestStatusHandlerShape(unittest.TestCase):
    """Static pins: telemetry-only frames must not re-render the section."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_structural_helper_exists(self) -> None:
        self.assertIn(
            "function statusFrameStructural(prev, next)",
            self.source,
            "statusFrameStructural() must classify WS frames (#105)",
        )

    def test_handler_gates_render_on_structural_change(self) -> None:
        """The status branch must not call renderSection() unconditionally."""
        self.assertIn(
            "if (structural) renderSection();",
            self.source,
            "the WS status handler must re-render only on structural changes (#105)",
        )
        self.assertIn(
            "else if (_section === 'live') updateLiveTiles();",
            self.source,
            "telemetry-only frames must update live tiles inline (#105)",
        )
        # The old unconditional call is the regression we guard against.
        self.assertNotIn(
            "if (_section === 'live' || _section === 'cameras') renderSection();\n"
            "            } else if (message.type === 'event')",
            self.source,
            "unconditional renderSection() on every status frame regressed (#105)",
        )

    def test_inline_update_hooks_present(self) -> None:
        self.assertIn("data-live-dot=", self.source)
        self.assertIn("data-live-rate=", self.source)
        self.assertIn("function updateLiveTiles()", self.source)


_NODE_HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
// The module is self-contained (no imports, no top-level DOM access);
// evaluate it and grab the helpers under test.
const shim = `
const esc1 = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
_ctx = { escape: { html: esc1, attr: (v) => esc1(v).replace(/\"/g, '&quot;').replace(/'/g, '&#39;') } };
`;
const api = new Function(src + shim + `
;return { statusFrameStructural, liveTileHtml, liveDotClass, liveRateLabel };`)();

const fail = (msg) => { console.error(msg); process.exit(1); };
const { statusFrameStructural, liveTileHtml } = api;

// Telemetry-only change: bitrate differs, online/last_error identical.
if (statusFrameStructural({ online: true, bitrate_kbps: 1200 },
                          { online: true, bitrate_kbps: 1350 }))
    fail('bitrate-only frame classified as structural');

// Unknown telemetry fields must not force a re-render either.
if (statusFrameStructural({ online: true, fps: 25 },
                          { online: true, fps: 24 }))
    fail('fps-only frame classified as structural');

// Online transition both ways is structural.
if (!statusFrameStructural({ online: true }, { online: false }))
    fail('online->offline not structural');
if (!statusFrameStructural({ online: false }, { online: true }))
    fail('offline->online not structural');

// Error text change is structural (dot colour depends on it).
if (!statusFrameStructural({ online: false, last_error: 'a' },
                           { online: false, last_error: 'b' }))
    fail('last_error change not structural');
if (statusFrameStructural({ online: false, last_error: 'a' },
                          { online: false, last_error: 'a', bitrate_kbps: 5 }))
    fail('same error + telemetry churn classified as structural');

// Missing previous status (first frame) is structural when it comes online.
if (!statusFrameStructural({}, { online: true }))
    fail('first online frame not structural');

// Tile markup carries the inline-update hooks and current values.
const html = liveTileHtml({ id: 'cam1', name: 'Front', status: { online: true, bitrate_kbps: 42 } });
if (!html.includes('data-live-dot="cam1"')) fail('tile missing data-live-dot hook');
if (!html.includes('data-live-rate="cam1"')) fail('tile missing data-live-rate hook');
if (!html.includes('42 kb/s')) fail('tile does not render bitrate label');

console.log('ok');
"""


class TestStatusFrameClassification(unittest.TestCase):
    """Behavioural check in node (skipped without node, e.g. on the QA VM)."""

    def test_status_frame_structural(self) -> None:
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
