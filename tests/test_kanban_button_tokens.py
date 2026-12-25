#!/usr/bin/env python3
"""Regression guard for ethos-packages#191 (UI Audit #164 F-1, epic #161).

``ethos-kanban/frontend/app.js`` styled all 12 of its buttons with the HOST's
``.btn-ghost`` class plus per-button inline styles — a core rename would have
broken the whole toolbar, and the main action ("New board") looked identical to
"Delete board"/"Refresh" (no action hierarchy).

The fix defines the package's own ``.kb-btn`` family in
``ethos-kanban/frontend/styles.css`` on the existing ``--kb-*`` tokens
(pattern: package-ui "Required class inventory" — ``.btn`` with ``.primary``,
``.danger``, ``.small``; same approach as mail-server #192, backup-manager
``.bm-btn``, ethos-antivirus ``.av-btn``), and every button now carries a
``kb-btn*`` class instead of ``btn-ghost`` + inline style.

Static pins (no browser needed):

  • ``styles.css`` defines ``.kb-btn`` plus the ``.primary`` / ``.danger`` /
    ``.small`` variants on ``--kb-*`` tokens;
  • ``app.js`` contains no ``btn-ghost`` and no inline ``style=`` on any
    ``<button>``;
  • every ``<button>`` carries a ``kb-btn`` class;
  • destructive actions (delete board, delete column, delete card) carry
    ``danger``; the main actions (new board ×2, composer save) carry
    ``primary``; neutral buttons carry neither.

Run from the repo root:

    python3 -m unittest tests.test_kanban_button_tokens -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-kanban" / "frontend" / "app.js"
STYLES_CSS = REPO / "ethos-kanban" / "frontend" / "styles.css"


class KanbanButtonTokensTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.js = APP_JS.read_text(encoding="utf-8")
        cls.css = STYLES_CSS.read_text(encoding="utf-8")
        cls.buttons = re.findall(r"<button\b[^>]*>", cls.js, re.S)

    # ── styles.css: the .kb-btn family exists on --kb-* tokens ──────────────

    def test_base_button_rule_defined(self):
        self.assertRegex(
            self.css,
            r"\.kb-btn\s*\{[^}]*border:[^}]*var\(--kb-border\)[^}]*"
            r"background:[^}]*var\(--kb-surface-2\)[^}]*color:[^}]*var\(--kb-text-2\)",
            ".kb-btn base rule must render on --kb-* tokens",
        )

    def test_variants_defined_on_kb_tokens(self):
        self.assertRegex(
            self.css,
            r"\.kb-btn\.primary\s*\{[^}]*background:\s*var\(--kb-accent\)",
            ".kb-btn.primary must use --kb-accent",
        )
        self.assertRegex(
            self.css,
            r"\.kb-btn\.danger\s*\{[^}]*border-color:\s*var\(--kb-danger-border\)"
            r"[^}]*color:\s*var\(--kb-danger\)",
            ".kb-btn.danger must use --kb-danger / --kb-danger-border",
        )
        self.assertRegex(self.css, r"\.kb-btn\.small\s*\{", ".kb-btn.small variant missing")

    def test_no_host_class_dependency_in_css(self):
        # Comments may mention the old host class (documentation); actual
        # selectors must not use it.
        css_no_comments = re.sub(r"/\*.*?\*/", " ", self.css, flags=re.S)
        self.assertNotIn("btn-ghost", css_no_comments)

    # ── app.js: every button uses .kb-btn*, no btn-ghost, no inline style ───

    def test_no_btn_ghost_anywhere(self):
        self.assertNotIn("btn-ghost", self.js)

    def test_every_button_has_kb_btn_class(self):
        self.assertTrue(self.buttons, "no <button> found — guard is broken")
        for tag in self.buttons:
            self.assertRegex(tag, r'class="[^"]*\bkb-btn\b', f"button without .kb-btn: {tag[:90]}")

    def test_no_inline_style_on_buttons(self):
        for tag in self.buttons:
            self.assertNotIn("style=", tag, f"button with inline style: {tag[:90]}")

    # ── action hierarchy: primary / danger where it matters ─────────────────

    def _button_attrs(self, testid):
        """Return the full <button> tag whose data-testid matches, or None.

        Attribute order differs across buttons (type/class/testid), so the
        class and data-testid are checked independently on the whole tag.
        """
        for tag in self.buttons:
            if f'data-testid="{testid}' in tag:
                return tag
        return None

    def _class_of(self, tag):
        m = re.search(r'class="([^"]*)"', tag)
        self.assertIsNotNone(m, f"button without class: {tag[:90]}")
        return m.group(1)

    def test_destructive_actions_carry_danger(self):
        destructive = (
            "kanban-delete-board-btn",  # delete current board
            "kanban-col-delete-",       # delete column (per-column template)
            "kanban-modal-delete",      # delete card (card editor modal)
        )
        for testid in destructive:
            tag = self._button_attrs(testid)
            self.assertIsNotNone(tag, f"{testid} not found")
            cls = self._class_of(tag)
            self.assertRegex(cls, r"\bkb-btn\b", f"{testid} missing .kb-btn: {cls}")
            self.assertRegex(cls, r"\bdanger\b", f"{testid} must carry .danger: {cls}")

    def test_main_actions_carry_primary(self):
        primary = (
            "kanban-new-board-btn",      # toolbar "+ New Board"
            "kanban-empty-new-board",    # empty state "+ Create your first board"
            "kanban-composer-save-",     # inline card composer "Add card"
        )
        for testid in primary:
            tag = self._button_attrs(testid)
            self.assertIsNotNone(tag, f"{testid} not found")
            cls = self._class_of(tag)
            self.assertRegex(cls, r"\bkb-btn\b", f"{testid} missing .kb-btn: {cls}")
            self.assertRegex(cls, r"\bprimary\b", f"{testid} must carry .primary: {cls}")

    def test_neutral_buttons_have_no_danger_or_primary(self):
        neutral = ("kanban-refresh-btn", "kanban-composer-cancel-")
        for testid in neutral:
            tag = self._button_attrs(testid)
            self.assertIsNotNone(tag, f"{testid} not found")
            cls = self._class_of(tag)
            self.assertNotIn("danger", cls, f"{testid} must not be danger: {cls}")
            self.assertNotIn("primary", cls, f"{testid} must not be primary: {cls}")


if __name__ == "__main__":
    unittest.main()