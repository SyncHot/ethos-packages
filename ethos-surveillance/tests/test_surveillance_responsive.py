#!/usr/bin/env python3
"""Static guard for ethos-packages#175 (container-queries rollout, slice D).

The EthOS shell used ``@media (max-width: 900px)``, which answers to the
browser viewport — but the package renders as a blob module inside a resizable
ethos-nas window (``MIN_WIN_W = 400``), so narrowing the window on a wide
desktop never triggered the compact layout and clipped the 218 px rail. Since
#175 the width breakpoint is a container query on the *window*: ``render()``
declares the mount element as a named inline-size container
(``surveillance-window``) and the compact rules live under
``@container surveillance-window (max-width: 900px)``. Pattern: backup-manager
#170 (``bm-window``), skill package-ui "Window-width responsiveness". Same
static-assertion layer as ``ethos-cleaner/tests/test_cleaner_responsive.py``.
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class SurveillanceResponsiveShellTests(unittest.TestCase):
    def test_width_breakpoint_is_a_container_query(self):
        self.assertIn("@container surveillance-window (max-width: 900px)", APP_JS)

    def test_old_viewport_media_rule_is_gone(self):
        # No width @media may remain — the compact layout keys on the window.
        self.assertNotIn("@media (max-width:", APP_JS)

    def test_mount_element_is_declared_as_the_container(self):
        # render() must declare the mount element as the named inline-size
        # container, otherwise @container surveillance-window never matches.
        self.assertIn("container.style.containerType = 'inline-size';", APP_JS)
        self.assertIn("container.style.containerName = 'surveillance-window';", APP_JS)

    def test_compact_rules_are_shared_not_duplicated(self):
        # One COMPACT_RULES string feeds the at-rule (no duplication), and it
        # flips the root to column so the full-width rail becomes a strip.
        self.assertIn("const COMPACT_RULES = `", APP_JS)
        self.assertIn("@container surveillance-window (max-width: 900px) {${COMPACT_RULES}}", APP_JS)
        rules = APP_JS.split("const COMPACT_RULES = `", 1)[1].split("`;", 1)[0]
        self.assertIn(".sv-root { flex-direction: column; }", rules)


if __name__ == "__main__":
    unittest.main()
