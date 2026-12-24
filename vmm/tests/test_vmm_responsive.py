#!/usr/bin/env python3
"""Static guard for ethos-packages#174 (rollout of #172; audit #163 F-1).

The shell keyed the compact layout on ``@media (max-width: 780px)``, which
answers to the browser viewport — but a native package renders as a blob
module inside a resizable ethos-nas window (MIN_WIN_W = 400), so narrowing
the window on a wide desktop never switched the 218 px rail to the horizontal
strip. Following the backup-manager reference (#170, commit ``0aeafe4``) and
the skill ``package-ui`` ("Window-width responsiveness"), the width
breakpoint is now a container query on the mount element.

The guard pins the contract statically (pattern: ``tests/test_mobile_p3.py``,
``ethos-editor/tests/test_editor_chat_responsive.py``):

  • ``render()`` declares the mount element as a named inline-size container
    (``vmm-window``);
  • STYLE carries ``@container vmm-window (max-width: 780px)`` and
    ``@media (max-height: 500px)``, both interpolating one ``COMPACT_RULES``
    string;
  • the old viewport rule ``@media (max-width: 780px)`` is gone.
"""

from __future__ import annotations

import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class ContainerQueryTests(unittest.TestCase):
    def test_mount_element_is_declared_as_the_container(self):
        # render() must declare the mount element as a named inline-size
        # container, otherwise @container vmm-window never matches.
        self.assertIn("container.style.containerType = 'inline-size';", APP_JS)
        self.assertIn("container.style.containerName = 'vmm-window';", APP_JS)

    def test_width_breakpoint_keys_on_the_window(self):
        self.assertIn("@container vmm-window (max-width: 780px) {${COMPACT_RULES}}", APP_JS)

    def test_height_breakpoint_stays_media(self):
        # Landscape phones (812×375) are fullscreen: viewport ≈ window.
        self.assertIn("@media (max-height: 500px) {${COMPACT_RULES}}", APP_JS)

    def test_old_viewport_media_rule_is_gone(self):
        self.assertNotIn("@media (max-width: 780px)", APP_JS)
        self.assertNotIn("@media(max-width:780px)", APP_JS)

    def test_compact_rules_defined_once_and_flip_the_rail(self):
        self.assertEqual(APP_JS.count("const COMPACT_RULES = `"), 1)
        idx = APP_JS.index("const COMPACT_RULES = `")
        block = APP_JS[idx : idx + 1400]
        self.assertIn(".vmm-root { flex-direction: column; }", block)
        self.assertIn("flex-direction: row", block)


if __name__ == "__main__":
    unittest.main()
