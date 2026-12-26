#!/usr/bin/env python3
"""Static guard for ethos-packages#296 — mobile polish per package-ui #171.

The Domains shell had the #173 container-query width breakpoint but none of
the three #171 mobile rules the package-ui DoD lists for all shells
(reference implementation: backup-manager, pinned in ``tests/test_mobile_p3.py``):

1. ``env(safe-area-inset-*)`` padding on ``.dm-root`` — notch/home-indicator
   clearance when the window is fullscreen on a phone.
2. ``@media (hover: none)`` → 44 px minimum hit targets for ``.dm-btn``,
   ``.dm-btn.small`` and ``.dm-nav-item`` (desktop metrics unchanged).
3. ``@media (max-height: 500px)`` applies the same compact layout as
   ``@container dm-window (max-width: 780px)`` — both at-rules interpolate the
   single ``COMPACT_RULES`` string (backup-manager #170 pattern), and the
   horizontal nav strip is scrollable with a thin scrollbar.

Same static-assertion layer as ``tests/test_mobile_p3.py`` and
``domains/tests/test_domains_responsive.py``.
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DomainsMobilePolishTests(unittest.TestCase):
    def test_root_respects_safe_area(self):
        self.assertIn(
            ".dm-root { padding: env(safe-area-inset-top) env(safe-area-inset-right)"
            " env(safe-area-inset-bottom) env(safe-area-inset-left); }",
            APP_JS,
        )

    def test_touch_devices_get_44px_targets(self):
        idx = APP_JS.index("@media (hover: none) {")
        block = APP_JS[idx : idx + 400]
        self.assertIn(".dm-btn, .dm-btn.small { min-height: 44px; }", block)
        self.assertIn(".dm-nav-item { min-height: 44px;", block)

    def test_compact_layout_keys_on_window_width_and_height(self):
        # Width keys on the window (container query), height stays @media
        # (landscape phones are fullscreen, viewport ≈ window). Both feed the
        # single COMPACT_RULES string — no duplicated ruleset.
        self.assertIn("@container dm-window (max-width: 780px) {${COMPACT_RULES}}", APP_JS)
        self.assertIn("@media (max-height: 500px) {${COMPACT_RULES}}", APP_JS)

    def test_horizontal_nav_strip_is_scrollable_and_indicated(self):
        idx = APP_JS.index("const COMPACT_RULES = `")
        block = APP_JS[idx : idx + 1400]
        self.assertIn("overflow-x: auto", block)
        self.assertIn("scrollbar-width: thin", block)


if __name__ == "__main__":
    unittest.main()
