#!/usr/bin/env python3
"""Static guard for ethos-packages#169 (UI audit #163 F-2).

The chat dock (``.ed-chat``) used to be a fixed ``flex:none; width:360px``
column with no responsive rules at all, so in a 400 px window it swallowed
~90% of the width and squeezed the editor area to ~0 px. The fix turns the
dock into an overlay drawer below 780 px of *window* width — a container
query on ``.ed-root`` (``container-name: ed-window``), because the package
renders inside a resizable window element, not the viewport.

This guard pins the contract statically (same layer as the other package
guards — pattern: ``test_editor_color_tokens.py``):

  • ``.ed-root`` declares ``container-type:inline-size`` +
    ``container-name:ed-window``;
  • ``.ed-workbench`` is ``position:relative`` so the drawer anchors to it;
  • ``_CHAT_CSS`` carries an ``@container ed-window (max-width: 780px)``
    block that makes ``.ed-chat`` absolutely positioned with
    ``width:min(360px, 100%)`` / ``min-width:0`` and hides the resize grip;
  • ``_chatRestoreWidth`` in chat.js skips the inline localStorage width on
    narrow containers so it cannot defeat the container query.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path
from typing import Optional

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
APP_JS = (FRONTEND / "app.js").read_text(encoding="utf-8")
CHAT_JS = (FRONTEND / "chat.js").read_text(encoding="utf-8")


def _group1(pattern: str, source: str, msg: str, flags: int = 0) -> str:
    """re.search that fails loudly instead of returning a possibly-None match."""
    m: Optional[re.Match[str]] = re.search(pattern, source, flags)
    if m is None:
        raise AssertionError(msg)
    return m.group(1)


def _chat_css(source: str) -> str:
    start = source.index("const _CHAT_CSS = `") + len("const _CHAT_CSS = `")
    end = source.index("`;", start)
    return source[start:end]


_CONTAINER_BLOCK = r"@container ed-window \(max-width: 780px\) \{(.*?)\n        \}"


class RootContainerTests(unittest.TestCase):
    def test_root_declares_the_ed_window_container(self):
        rule = _group1(r"\.ed-root \{([^}]*)\}", APP_JS, ".ed-root rule not found")
        self.assertIn("container-type:inline-size", rule)
        self.assertIn("container-name:ed-window", rule)

    def test_workbench_is_a_positioning_context(self):
        rule = _group1(
            r"\.ed-workbench \{([^}]*)\}", APP_JS, ".ed-workbench rule not found"
        )
        self.assertIn("position:relative", rule)


class DrawerContainerQueryTests(unittest.TestCase):
    def setUp(self):
        self.css = _chat_css(APP_JS)

    def test_container_query_block_exists_at_780px(self):
        self.assertRegex(self.css, r"@container ed-window \(max-width: 780px\)")

    def test_dock_becomes_an_absolute_drawer_capped_at_the_window(self):
        block = _group1(_CONTAINER_BLOCK, self.css, "@container block body not found", re.DOTALL)
        rule = _group1(r"\.ed-chat \{([^}]*)\}", block, ".ed-chat rule inside @container not found")
        self.assertIn("position:absolute", rule)
        self.assertIn("width:min(360px, 100%)", rule)
        self.assertIn("min-width:0", rule)
        self.assertIn("max-width:100%", rule)

    def test_resize_grip_hidden_in_drawer_mode(self):
        block = _group1(_CONTAINER_BLOCK, self.css, "@container block body not found", re.DOTALL)
        self.assertRegex(block, r"\.ed-chat-resize \{ display:none; \}")

    def test_hidden_dock_still_wins_over_the_drawer(self):
        # .ed-chat[hidden] (specificity 0,2,0) must stay display:none — the
        # drawer rule is a plain class selector and must not override it.
        self.assertRegex(APP_JS, r"\.ed-chat\[hidden\] \{ display:none; \}")


class RestoreWidthGuardTests(unittest.TestCase):
    def test_restore_width_skips_narrow_containers(self):
        body = _group1(
            r"function _chatRestoreWidth\(proj\) \{(.*?)\n    \}",
            CHAT_JS,
            "_chatRestoreWidth not found in chat.js",
            re.DOTALL,
        )
        self.assertIn("getBoundingClientRect().width <= 780", body)
        # The guard must run before the localStorage width is applied.
        self.assertLess(
            body.index("getBoundingClientRect().width <= 780"),
            body.index("CHAT_WIDTH_KEY"),
        )


if __name__ == "__main__":
    unittest.main()