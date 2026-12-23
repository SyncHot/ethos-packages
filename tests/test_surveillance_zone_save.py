#!/usr/bin/env python3
"""Regression guard for ethos-packages#104 (audit #27 F1).

The motion-zones editor (``wireMaskEditor`` / ``#sv-mask-save``) used to send
a PUT with a hardcoded ``motion.sensitivity: 0.3`` alongside the zone mask.
The core merges motion dicts (``camera_service.update_camera``:
``{**existing, **fields["motion"]}``), so saving zones silently clobbered the
camera's own sensitivity (e.g. 0.7 set via the API reset to 0.3).

The fix: the Save-zones payload carries ``zones`` only — the backend merge
keeps whatever sensitivity the camera already has (a camera without a motion
dict still gets the 0.3 default from ``_new_motion()``).

Two layers, mirroring ``test_surveillance_live_rerender.py``:

  * static pins on the handler shape (runs everywhere);
  * a behavioural check that evaluates the module in node, clicks Save and
    asserts the captured PUT body has no ``sensitivity`` key (skipped when
    node is unavailable).
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-surveillance" / "frontend" / "app.js"


class TestMaskSavePayloadShape(unittest.TestCase):
    """Static pins: the Save-zones PUT must not carry a sensitivity key."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_hardcoded_sensitivity_removed(self) -> None:
        self.assertNotIn(
            "sensitivity: 0.3",
            self.source,
            "the hardcoded sensitivity in the zones payload regressed (#104)",
        )

    def test_mask_save_handler_sends_zones_without_sensitivity(self) -> None:
        marker = "view.querySelector('#sv-mask-save')"
        index = self.source.find(marker)
        self.assertNotEqual(index, -1, "#sv-mask-save handler not found")
        region = self.source[index : index + 900]
        self.assertIn("zones:", region, "the zones payload must still be sent (#104)")
        self.assertNotIn(
            "sensitivity:",
            region,
            "the Save-zones PUT must not send a sensitivity key (#104)",
        )


_NODE_HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
// The module is self-contained (no imports, no top-level DOM access);
// evaluate it, swap the IO helpers for capture shims and click Save zones.
const harness = `
let __captured = null;
apiJson = async (path, options = {}) => {
    if (options && options.method === 'PUT') {
        __captured = { path, method: options.method, body: JSON.parse(options.body) };
    }
    return {};
};
refresh = async () => {};
toast = () => {};
_maskDraft = { camera_id: 'cam1', mask: new Array(TOTAL_CELLS).fill(true) };
const __handlers = {};
const __fakeEl = (sel) => ({
    dataset: {},
    classList: { toggle() {} },
    addEventListener(ev, fn) { __handlers[sel] = fn; },
});
const __view = {
    querySelectorAll: () => [],
    querySelector: (sel) => __fakeEl(sel),
};
wireMaskEditor(__view);
`;
const api = new Function(src + harness + `
;return { get captured() { return __captured; }, handlers: __handlers };`)();

const fail = (msg) => { console.error(msg); process.exit(1); };

(async () => {
    if (typeof api.handlers['#sv-mask-save'] !== 'function')
        fail('Save-zones click handler not wired');
    await api.handlers['#sv-mask-save']();
    const cap = api.captured;
    if (!cap) fail('Save-zones did not issue a PUT');
    if (!cap.path.endsWith('/cameras/cam1')) fail('PUT went to the wrong path: ' + cap.path);
    const motion = cap.body.motion;
    if (!motion || typeof motion !== 'object') fail('payload has no motion object');
    if ('sensitivity' in motion)
        fail('Save-zones payload still carries motion.sensitivity (#104 regression)');
    if (JSON.stringify(cap.body).includes('sensitivity'))
        fail('Save-zones payload mentions sensitivity anywhere (#104 regression)');
    const zones = motion.zones;
    if (!zones || !Array.isArray(zones.mask) || zones.mask.length !== 144)
        fail('zones mask missing or wrong length');
    if (zones.cols !== 16 || zones.rows !== 9) fail('zones grid dims wrong');
    console.log('ok');
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
"""


class TestMaskSaveBehaviour(unittest.TestCase):
    """Behavioural check in node (skipped without node, e.g. on the QA VM)."""

    def test_save_zones_payload_has_no_sensitivity(self) -> None:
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
