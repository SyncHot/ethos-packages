#!/usr/bin/env python3
"""Regression guard for ethos-packages#123 (parity with ethos-nas#378).

When the ``ethos-music-engine`` package is missing (or down), the stream
proxy answers ``503`` with the ``ENGINE_MISSING`` detail. The music package
window used to fail silently: ``_onError()`` retried once and then simply
returned — the mini player kept showing the track with play controls while
nothing played and no message appeared.

The fix (``ethos-music/frontend/app.js``):

  * after the retry is exhausted, ``_reportFailure()`` probes the stream URL
    once (HEAD); a 503 answer's ``detail`` (the Music Engine install
    instruction) becomes the message, otherwise a generic one;
  * the engine records ``playError = { key, message }`` and emits ``error``;
  * the UI toasts the message and renders an error state (full-player banner
    ``em-playback-error`` + mini-bar ``em-mini-error``) instead of pretending
    to play; a new track or real playback clears the error.

Two layers:

  * static pins on the source (runs everywhere);
  * a behavioural check that evaluates the module in node with stubbed DOM
    globals and asserts the probe/toast/error-state flow (skipped when node
    is unavailable).

    .venv/bin/python tests/test_music_playback_error.py   # or unittest
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-music" / "frontend" / "app.js"


class TestMusicPlaybackErrorPins(unittest.TestCase):
    """Static pins: probe on retry exhaustion, toast, visible error state."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_second_failure_probes_and_reports(self) -> None:
        # _onError keeps the single retry, then hands over to _reportFailure.
        self.assertIn(
            "        // Second failure: never end in silence (#123, parity with ethos-nas#378).\n"
            "        this._reportFailure();",
            self.source,
            "_onError() must report the failure after the retry (#123)",
        )
        # The probe: HEAD on the stream URL, 503 detail wins over generic text.
        self.assertIn(
            "const probe = await fetch(streamUrl(t), { method: 'HEAD' });",
            self.source,
            "_reportFailure() must probe the stream proxy (#123)",
        )
        self.assertIn("if (probe.status === 503) {", self.source)
        self.assertIn(
            "this.playError = { key, message };",
            self.source,
            "the engine must record the error state (#123)",
        )
        self.assertIn(
            "this._emit('error', { track: t, message });",
            self.source,
            "the engine must emit 'error' so the UI can react (#123)",
        )

    def test_error_state_is_cleared_on_new_track_and_playback(self) -> None:
        self.assertIn(
            "this.playError = null;   // a new track clears the last failure (#123)",
            self.source,
            "_playCurrent() must clear a stale error (#123)",
        )
        self.assertIn(
            "this.audio.addEventListener('play', () => { this.playError = null;",
            self.source,
            "real playback must clear the error state (#123)",
        )

    def test_ui_toasts_and_renders_error_state(self) -> None:
        # Toast through the global Notification Center wrapper.
        self.assertIn(
            "toast(message || 'Playback failed', 'error');",
            self.source,
            "the UI must toast the failure message (#123)",
        )
        self.assertIn("engine.on('error'", self.source)
        # Full-player banner + mini-bar error line, both addressable by testid.
        self.assertIn("'data-testid': 'em-playback-error'", self.source)
        self.assertIn("role: 'alert'", self.source)
        self.assertIn("em-mini-sub em-mini-error", self.source)
        self.assertIn("'data-testid': 'em-mini-error'", self.source)


_NODE_HARNESS = r"""
const fs = require('fs');
process.on('unhandledRejection', () => {}); // radioStore.load() fires at import; offline is fine
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
// Stub the DOM/browser globals the module touches at import time.
const storeMap = new Map();
globalThis.localStorage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => storeMap.set(k, String(v)),
    removeItem: (k) => storeMap.delete(k),
};
class FakeAudio {
    constructor() { this.paused = true; this.ended = false; this.currentTime = 0; this.duration = NaN; }
    addEventListener() {}
    removeEventListener() {}
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; return Promise.resolve(); }
    load() {}
}
globalThis.Audio = FakeAudio;
globalThis.document = { addEventListener() {}, createElement: () => ({ style: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, appendChild() {} }) };
globalThis.window = { addEventListener() {}, innerWidth: 1280, innerHeight: 800 };
globalThis.navigator = {};
globalThis._ctx = { apiFetch: () => Promise.reject(new Error('offline')), notifications: { toast() {} } };

// Probe control: the harness flips this per scenario.
globalThis.__probe = { status: 503, detail: 'Music Engine is not installed — install the "Music Engine" package from Packages.', calls: 0 };
globalThis.fetch = async (url, opts) => {
    globalThis.__probe.calls += 1;
    if (!String(url).includes('/api/music/stream')) return { status: 200, json: async () => ({}) };
    const p = globalThis.__probe;
    if (p.status === null) throw new Error('network down');
    return { status: p.status, json: async () => ({ detail: p.detail }) };
};

const api = new Function(src + ';return { Engine };')();
const fail = (msg) => { console.error(msg); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    const ENGINE_MSG = globalThis.__probe.detail;

    // 1. First failure only retries — no error event yet.
    let eng = new api.Engine();
    let events = [];
    eng.on('error', (d) => events.push(d));
    eng.queue = [{ id: 'vid00000001', title: 'Pierwszy', artist: 'Test' }];
    eng.index = 0;
    eng._onError();
    await sleep(50);
    if (events.length !== 0) fail('first failure must only retry, not report (#123)');
    if (globalThis.__probe.calls !== 0) fail('first failure must not probe yet (#123)');

    // 2. Second failure with a 503 ENGINE_MISSING stream → error event with
    //    the backend install instruction + playError state (no fake playing).
    eng._onError();
    await sleep(50);
    if (events.length !== 1) fail('second failure must emit exactly one error event (#123)');
    if (!/Music Engine/.test(events[0].message) || !/Packages/.test(events[0].message)) {
        fail('error message must carry the ENGINE_MISSING install instruction, got: ' + events[0].message);
    }
    if (!eng.playError || eng.playError.key !== 'vid00000001') fail('playError state not recorded (#123)');
    if (eng.isPlaying) fail('engine must not claim to be playing after a failure (#123)');

    // 3. A repeated error for the same track does not re-toast.
    eng._onError();
    await sleep(50);
    if (events.length !== 1) fail('duplicate error events must be suppressed (#123)');

    // 4. Non-503 stream → generic message, still reported (never silent).
    globalThis.__probe.status = 200;
    eng = new api.Engine();
    events = [];
    eng.on('error', (d) => events.push(d));
    eng.queue = [{ id: 'vid00000002', title: 'Drugi', artist: 'Test' }];
    eng.index = 0;
    eng._onError();
    eng._onError();
    await sleep(50);
    if (events.length !== 1 || !/Could not play/.test(events[0].message)) {
        fail('a plain stream failure must still surface a generic message (#123)');
    }

    // 5. Probe unavailable (network down) → generic message, no crash.
    globalThis.__probe.status = null;
    eng = new api.Engine();
    events = [];
    eng.on('error', (d) => events.push(d));
    eng.queue = [{ id: 'vid00000003', title: 'Trzeci', artist: 'Test' }];
    eng.index = 0;
    eng._onError();
    eng._onError();
    await sleep(50);
    if (events.length !== 1 || !/Could not play/.test(events[0].message)) {
        fail('probe failure must fall back to the generic message (#123)');
    }

    // 6. Selecting another track clears the stale error state.
    globalThis.__probe.status = 503;
    eng.queue = [{ id: 'vid00000004', title: 'Czwarty', artist: 'Test' }];
    eng.index = 0;
    eng._playCurrent();
    if (eng.playError !== null) fail('a new track must clear playError (#123)');

    console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
"""


class TestMusicPlaybackErrorBehaviour(unittest.TestCase):
    """Behavioural check in node (skipped without node, e.g. on the QA VM)."""

    def test_engine_missing_flow(self) -> None:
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
