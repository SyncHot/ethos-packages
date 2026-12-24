#!/usr/bin/env python3
"""Regression guard for the mobile/PWA P3 shell fixes (ethos-packages#171).

UI audit #163 found three small desktop-first gaps in the native package shells:

1. ``env(safe-area-inset-*)`` was only used by ``ethos-video`` — on a notched
   phone in fullscreen the shell edges hid under the cutout. The reference
   implementations (``backup-manager`` shell root, ``ethos-music`` bottom nav +
   immersive player) must keep their safe-area rules (pattern: ethos-nas
   ``frontend/static/css/books.css``, documented in skill ``package-ui``).
2. Touch targets: ``.bm-btn.small`` measured ~20 px tall. Interactive controls
   keep a 32 px desktop minimum and 44 px under ``@media (hover: none)``.
3. Landscape phones (812×375) are wider than the 780 px breakpoint but far too
   short for the desktop rail — the compact layout must also key on height.
   Since #170 the *width* breakpoint is a container query on the window (the
   package renders inside a resizable window, not the viewport):
   ``@container bm-window (max-width: 780px)`` + ``@media (max-height: 500px)``,
   both fed from the single ``COMPACT_RULES`` string.

These tests pin the rules as plain source assertions; they fail when a future
edit drops one of them.
"""

from __future__ import annotations

import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
BM_APP = (REPO / "backup-manager" / "frontend" / "app.js").read_text(encoding="utf-8")
MUSIC_APP = (REPO / "ethos-music" / "frontend" / "app.js").read_text(encoding="utf-8")


class BackupManagerShellTests(unittest.TestCase):
    def test_root_respects_safe_area(self):
        self.assertIn(
            ".bm-root { padding: env(safe-area-inset-top) env(safe-area-inset-right)"
            " env(safe-area-inset-bottom) env(safe-area-inset-left); }",
            BM_APP,
        )

    def test_small_buttons_have_desktop_minimum_height(self):
        self.assertIn("min-height: 32px", rule(BM_APP, ".bm-btn.small"))
        self.assertIn("min-height: 32px", rule(BM_APP, ".bm-btn "))

    def test_touch_devices_get_44px_targets(self):
        idx = BM_APP.index("@media (hover: none) {")
        block = BM_APP[idx : idx + 400]
        self.assertIn(".bm-btn, .bm-btn.small { min-height: 44px; }", block)
        self.assertIn(".bm-nav-item { min-height: 44px;", block)

    def test_compact_layout_keys_on_window_width_and_height(self):
        # #170: width keys on the window (container query), height stays @media
        # (landscape phones are fullscreen, viewport ≈ window).
        self.assertIn("@container bm-window (max-width: 780px) {${COMPACT_RULES}}", BM_APP)
        self.assertIn("@media (max-height: 500px) {${COMPACT_RULES}}", BM_APP)
        self.assertNotIn("@media (max-width: 780px)", BM_APP)

    def test_mount_element_is_declared_as_the_container(self):
        # render() must declare the mount element as a named inline-size
        # container, otherwise @container bm-window never matches.
        self.assertIn("container.style.containerType = 'inline-size';", BM_APP)
        self.assertIn("container.style.containerName = 'bm-window';", BM_APP)

    def test_horizontal_nav_strip_is_scrollable_and_indicated(self):
        idx = BM_APP.index("const COMPACT_RULES = `")
        block = BM_APP[idx : idx + 1400]
        self.assertIn("overflow-x: auto", block)
        self.assertIn("scrollbar-width: thin", block)


def rule(source: str, selector: str, span: int = 300) -> str:
    """Return the text window starting at ``selector{`` / ``selector {`` (CSS
    rules here are single-line; the window avoids dumping whole files into
    failure messages)."""
    for opener in (selector + "{", selector + " {"):
        if opener in source:
            idx = source.index(opener)
            return source[idx : idx + span]
    raise AssertionError(f"rule {selector!r} not found")


class EthosMusicShellTests(unittest.TestCase):
    def test_bottom_nav_respects_safe_area(self):
        self.assertIn(
            "padding:6px 14px calc(8px + env(safe-area-inset-bottom))",
            rule(MUSIC_APP, ".em-nav"),
        )

    def test_immersive_player_respects_safe_area(self):
        body = rule(MUSIC_APP, ".em-full-inner")
        self.assertIn("padding:calc(14px + env(safe-area-inset-top))", body)
        self.assertIn("calc(26px + env(safe-area-inset-bottom))", body)

    def test_card_hearts_meet_32px_minimum(self):
        self.assertIn("width:32px;height:32px", rule(MUSIC_APP, ".em-card-heart"))

    def test_touch_devices_get_larger_nav_and_row_targets(self):
        self.assertIn(
            "@media (hover: none) { .em-navitem{min-height:44px}"
            " .em-row-heart{min-width:32px;min-height:32px",
            MUSIC_APP,
        )


if __name__ == "__main__":
    unittest.main()
