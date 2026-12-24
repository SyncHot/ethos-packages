#!/usr/bin/env python3
"""Static guard for ethos-packages#173 (container-queries rollout, slice A).

The Download Manager shell used ``@media (max-width: 780px)``, which answers
to the browser viewport — but the package renders as a blob module inside a
resizable ethos-nas window (``MIN_WIN_W = 400``), so narrowing the window on a
wide desktop never triggered the compact layout and clipped the rail. Since
#173 the width breakpoint is a container query on the *window*: ``render()``
declares the mount element as a named inline-size container (``dlm-window`` —
distinct from domains' ``dm-window``, since both shells share the ``dm-``
class prefix) and the compact rules live under ``@container dlm-window
(max-width: 780px)``. The ``prefers-reduced-motion`` rules stay ``@media``
(they are not width queries). Pattern: backup-manager #170 (``bm-window``),
skill package-ui "Window-width responsiveness".
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DownloadManagerResponsiveShellTests(unittest.TestCase):
    def test_width_breakpoint_is_a_container_query(self):
        self.assertIn("@container dlm-window (max-width: 780px)", APP_JS)

    def test_old_viewport_media_rule_is_gone(self):
        # No width @media may remain — the compact layout keys on the window.
        # (prefers-reduced-motion @media rules are not width queries.)
        self.assertNotIn("@media (max-width:", APP_JS)

    def test_mount_element_is_declared_as_the_container(self):
        # render() must declare the mount element as the named inline-size
        # container, otherwise @container dlm-window never matches.
        self.assertIn("container.style.containerType = 'inline-size';", APP_JS)
        self.assertIn("container.style.containerName = 'dlm-window';", APP_JS)


if __name__ == "__main__":
    unittest.main()
