#!/usr/bin/env python3
"""Static guard for ethos-packages#173 (container-queries rollout, slice A).

The Books shell used two viewport width queries — ``@media (max-width:
760px)`` for the detail grid and ``@media (max-width: 780px)`` for the compact
shell — which answer to the browser viewport. But the package renders as a
blob module inside a resizable ethos-nas window (``MIN_WIN_W = 400``), so
narrowing the window on a wide desktop never triggered either compact layout.
Since #173 both width breakpoints are container queries on the *window*:
``render()`` declares the mount element as a named inline-size container
(``bk-window``) and the rules live under ``@container bk-window (max-width:
760px)`` / ``@container bk-window (max-width: 780px)``. Pattern:
backup-manager #170 (``bm-window``), skill package-ui "Window-width
responsiveness". Same static-assertion layer as ``tests/test_mobile_p3.py``.
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class BooksResponsiveShellTests(unittest.TestCase):
    def test_both_width_breakpoints_are_container_queries(self):
        self.assertIn("@container bk-window (max-width: 760px)", APP_JS)
        self.assertIn("@container bk-window (max-width: 780px)", APP_JS)

    def test_old_viewport_media_rules_are_gone(self):
        # No width @media may remain — both compact layouts key on the window.
        self.assertNotIn("@media (max-width:", APP_JS)

    def test_mount_element_is_declared_as_the_container(self):
        # render() must declare the mount element as the named inline-size
        # container, otherwise @container bk-window never matches.
        self.assertIn("container.style.containerType = 'inline-size';", APP_JS)
        self.assertIn("container.style.containerName = 'bk-window';", APP_JS)


if __name__ == "__main__":
    unittest.main()
