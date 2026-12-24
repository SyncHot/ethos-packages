#!/usr/bin/env python3
"""Regression guard for ethos-packages#168 (UI audit #166 F-2).

``ethos-sticky-notes/frontend/app.js`` injects one ``STYLE`` template literal.
The audit found hard-coded hex/rgba literals in component rules outside the
``--sn-*`` token block — most visibly the delete-button hover
(``rgba(190, 30, 30, 0.55)`` / ``#ffffff``) and the generic icon-button hover
(``rgba(0, 0, 0, 0.26)``, unreadable against dark surfaces). Every component
rule now resolves through ``var(--sn-*)``; light is the base block on
``.sn-root``, ``:root.dark .sn-root`` overrides it, and ``color-scheme`` is set
in both palettes (contract: ``.github/skills/package-theme/SKILL.md``).

This guard pins the contract statically (same layer as the other package
guards — pattern: ``test_editor_color_tokens.py``):

  • no hex/rgba literal may remain in the injected stylesheet outside the
    ``--sn-*`` token definition lines;
  • the light and dark blocks define the same token set;
  • ``color-scheme`` is present in both palettes;
  • the delete hover resolves through tokens (no literal red/white left).

Note: ``ribbon.js`` ships its own ``--sn-r-*`` block and is intentionally out
of scope here (the audit rated it correct).
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-sticky-notes" / "frontend" / "app.js"

COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")
# A token definition line: one or more `--sn-name: value;` declarations only.
TOKEN_LINE = re.compile(r"^\s*(--[a-z0-9-]+:\s*[^;]+;\s*)+$")
TOKEN_NAME = re.compile(r"--(sn-[a-z0-9-]+):")


def _style_css(source: str) -> str:
    start = source.index("const STYLE = `") + len("const STYLE = `")
    end = source.index("\n`;", start)
    return source[start:end]


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


def _token_sets(css: str) -> tuple[set[str], set[str]]:
    """Return (tokens of the ``.sn-root`` light block, tokens of the
    ``:root.dark .sn-root`` override block). Component-level token aliases
    (``--sn-note-bg`` on ``.sn-note.c-*``) are deliberately excluded — they
    are not palette definitions."""
    light: set[str] = set()
    dark: set[str] = set()
    block: str | None = None
    for line in css.splitlines():
        stripped = line.strip()
        if block is None:
            if stripped == ":root.dark .sn-root {":
                block = "dark"
            elif stripped == ".sn-root {":
                block = "light"
            continue
        if stripped.startswith("}"):
            block = None
            continue
        target = dark if block == "dark" else light
        for name in TOKEN_NAME.findall(line):
            target.add(name)
    return light, dark


class TestStickyNotesColorTokens(unittest.TestCase):
    """Static pins: zero literals outside the token block, both palettes."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")
        cls.css = _strip_comments(_style_css(cls.source)) + "\n"

    def test_no_color_literals_outside_token_definitions(self) -> None:
        offenders = []
        for lineno, line in enumerate(self.css.splitlines(), start=1):
            if TOKEN_LINE.match(line):
                continue  # token definition block — the only legal home
            if COLOR_LITERAL.search(line):
                offenders.append((lineno, line.strip()))
        self.assertFalse(
            offenders,
            "literal colors outside the --sn-* token block (#168): "
            + "; ".join(f"L{n}: {t[:90]}" for n, t in offenders[:10]),
        )

    def test_light_base_and_dark_override_scoped_to_root(self) -> None:
        self.assertRegex(self.css, r"\.sn-root\s*\{")
        self.assertRegex(self.css, r":root\.dark \.sn-root\s*\{")

    def test_color_scheme_set_in_both_palettes(self) -> None:
        self.assertIn("color-scheme: light;", self.css)
        self.assertIn("color-scheme: dark;", self.css)

    def test_light_and_dark_define_same_token_set(self) -> None:
        light, dark = _token_sets(self.css)
        self.assertTrue(light, "no --sn-* tokens found in the light block")
        self.assertEqual(light, dark, "light/dark token sets diverge")

    def test_delete_hover_resolves_through_tokens(self) -> None:
        # The audit's headline finding: the delete hover must not carry a
        # literal red/white; it resolves through --sn-icon-btn-del-* tokens.
        self.assertRegex(
            self.css,
            r"\.sn-icon-btn\.del:hover\s*\{[^}]*var\(--sn-icon-btn-del-bg\)[^}]*var\(--sn-icon-btn-del-fg\)",
        )
        self.assertNotRegex(self.css, r"\.sn-icon-btn\.del:hover\s*\{[^}]*(rgba|#[0-9a-fA-F])")


if __name__ == "__main__":
    unittest.main()
