#!/usr/bin/env python3
"""Regression guard for stored XSS via metadata in Video Station (ethos-packages#62).

Audit #30 found that ``ethos-video/frontend/app.js`` interpolated external
metadata (Cinemeta / TVmaze / optional TMDB, cached server-side) into
``innerHTML`` without escaping. The metadata is attacker-influenced: a
malicious or compromised metadata source could inject HTML/JS into the
package window.

Two layers:

  * static pins on the escape sites the audit flagged (the Details-panel
    synopsis and the three render points that neutralise ``tm.rating``,
    ``tm.runtime``, the hero overview and the shared-owner card subtitle) —
    they run everywhere, including runners without node;
  * a behavioural check that renders ``heroHtml``/``cardHtml``/``detailHtml``
    with malicious metadata in node and asserts every payload arrives escaped
    as text, never as markup (skipped when node is unavailable, e.g. on the
    QA VM; CI runs it on the host).
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-video" / "frontend" / "app.js"


class TestMetadataEscapeSites(unittest.TestCase):
    """Static pins: the audit #30 F1 sites must stay escaped."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_detail_overview_is_escaped(self) -> None:
        """The Details-panel synopsis (the one raw site left by the audit)."""
        self.assertIn(
            "this.esc(tm.overview)",
            self.source,
            "detailHtml() must escape tm.overview (audit #30 F1)",
        )
        self.assertNotIn(
            "${tm.overview ||",
            self.source,
            "raw ${tm.overview || …} interpolation regressed in detailHtml()",
        )

    def test_hero_meta_and_overview_render_escaped(self) -> None:
        """heroHtml builds meta from tm.rating/tm.runtime but escapes at render."""
        self.assertIn(
            "<span>${this.esc(m)}</span>",
            self.source,
            "heroHtml() must escape each meta entry (tm.rating/tm.runtime/…) "
            "when rendering — see the behavioural test",
        )
        self.assertIn(
            "${this.esc(overview)}",
            self.source,
            "heroHtml() must escape the overview when rendering",
        )

    def test_card_subtitle_render_escaped(self) -> None:
        """cardHtml folds item.sharedOwner into `sub` and escapes at render."""
        self.assertIn(
            "${this.esc(sub || tm.tagline || '')}",
            self.source,
            "cardHtml() must escape the subtitle (sharedOwner/tagline) when "
            "rendering — see the behavioural test",
        )


_NODE_HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8').replace(/^export /gm, '');
// The module is self-contained (no imports); evaluate it and grab the class.
const VideoStation = new Function(src + '\n;return VideoStation;')();

const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const inst = Object.create(VideoStation.prototype);
inst.token = 'test-token';
inst.esc = esc;
inst.attr = esc;
inst.state = { resume: {}, list: new Set(), downloadQualities: [], downloadQuality: 'balanced' };

const PAYLOAD_IMG = '<img src=x onerror=alert(1)>';
const PAYLOAD_SCRIPT = '<script>alert(2)</script>';
const item = {
    path: '/movies/evil.mp4',
    name: 'evil.mp4',
    size: 123,
    kind: 'movie',
    sharedOwner: 'mal<b>ory</b>',
    tmdb: {
        title: 'Evil ' + PAYLOAD_IMG,
        overview: PAYLOAD_IMG,
        rating: PAYLOAD_SCRIPT,
        runtime: '<b>99</b>',
        tagline: PAYLOAD_SCRIPT,
    },
};

const renders = {
    heroHtml: inst.heroHtml(item, null),
    cardHtml: inst.cardHtml(item, ''),
    detailHtml: (() => { inst.state.detail = item; return inst.detailHtml(); })(),
};

const fail = (msg) => { console.error(msg); process.exit(1); };
for (const [name, html] of Object.entries(renders)) {
    if (html.includes(PAYLOAD_IMG)) fail(name + ': raw <img src=x onerror> reached innerHTML');
    if (html.includes(PAYLOAD_SCRIPT)) fail(name + ': raw <script> reached innerHTML');
    if (html.includes('<b>99</b>')) fail(name + ': raw runtime markup reached innerHTML');
    if (html.includes('mal<b>ory</b>')) fail(name + ': raw sharedOwner markup reached innerHTML');
}
// The payloads must be present, escaped, as text.
if (!renders.heroHtml.includes('&lt;script&gt;alert(2)&lt;/script&gt;')) fail('hero rating not escaped');
if (!renders.cardHtml.includes('Shared by mal&lt;b&gt;ory')) fail('card sharedOwner not escaped');
if (!renders.detailHtml.includes('&lt;img src=x onerror=alert(1)&gt;')) fail('detail overview not escaped');
console.log('ok');
"""


@unittest.skipIf(shutil.which("node") is None, "node not available (QA VM)")
class TestRenderEscapesMaliciousMetadata(unittest.TestCase):
    """Behavioural proof: malicious metadata renders as text, not markup."""

    def test_malicious_metadata_renders_as_text(self) -> None:
        result = subprocess.run(
            ["node", "-e", _NODE_HARNESS, str(APP_JS)],
            capture_output=True,
            text=True,
            timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("ok", result.stdout)


if __name__ == "__main__":
    unittest.main()
