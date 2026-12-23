#!/usr/bin/env python3
"""Regression guard for ethos-packages#140 (audit #15 F-01).

The ethos-editor stylesheet moved to an ``--ed-*`` token palette: light is the
base, ``:root.dark`` overrides it, ``color-scheme`` is set in both palettes and
every literal hex/rgba outside the token definitions became ``var(--ed-*)``.
The xterm palette lives in JS (terminal.js) and follows the runtime theme
toggle through a MutationObserver on ``<html>``.

This guard pins the contract statically (same layer as the other package
guards — pattern: ``test_git_diff_color_tokens.py``):

  • no hex/rgba literal may remain in the injected stylesheets outside the
    ``--ed-*`` token definition lines (comments excluded);
  • the token block is scoped to the package root plus the body-mounted
    overlay roots, with light base + ``:root.dark`` override;
  • ``color-scheme`` is present in both palettes;
  • the light and dark token blocks define the same token set;
  • terminal.js keeps its theme MutationObserver (no literal reload path).

Note: ``_FILE_BADGES`` in app.js keeps GitHub-linguist brand colours as JS
data — they are file-type identity colours, not theme surface colours, and
are intentionally outside this guard's stylesheet scope.
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-editor" / "frontend" / "app.js"
TERMINAL_JS = REPO / "ethos-editor" / "frontend" / "terminal.js"

COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")
# A token definition line: one or more `--ed-name: value;` declarations only.
TOKEN_LINE = re.compile(r"^\s*(--[a-z0-9-]+:\s*[^;]+;\s*)+$")
TOKEN_NAME = re.compile(r"--(ed-[a-z0-9-]+):")


def _editor_css(source: str) -> str:
    marker = "const _EDITOR_CSS = "
    start = source.index(marker) + len(marker)
    # The literal is a single-line double-quoted JS string (JSON-compatible).
    line_end = source.index("\n", start)
    literal = source[start:line_end].rstrip()
    if not literal.endswith(";"):
        raise ValueError("_EDITOR_CSS literal does not end with ';' — reformat?")
    return json.loads(literal[:-1])


def _chat_css(source: str) -> str:
    start = source.index("const _CHAT_CSS = `") + len("const _CHAT_CSS = `")
    end = source.index("`;", start)
    return source[start:end]


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


def _token_sets(css: str) -> tuple[set[str], set[str]]:
    """Return (light-block tokens, dark-block tokens)."""
    light: set[str] = set()
    dark: set[str] = set()
    in_dark = False
    for line in css.splitlines():
        if ":root.dark" in line and "{" in line:
            in_dark = True
            continue
        if in_dark and line.strip().startswith("}"):
            in_dark = False
            continue
        if TOKEN_LINE.match(line):
            target = dark if in_dark else light
            for name in TOKEN_NAME.findall(line):
                target.add(name)
    return light, dark


class TestEditorColorTokens(unittest.TestCase):
    """Static pins: zero literals outside the token block, both palettes."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")
        cls.css = _strip_comments(_editor_css(cls.source)) + "\n" + _strip_comments(_chat_css(cls.source))

    def test_no_color_literals_outside_token_definitions(self) -> None:
        offenders = []
        for lineno, line in enumerate(self.css.splitlines(), start=1):
            if TOKEN_LINE.match(line):
                continue  # token definition block — the only legal home
            if COLOR_LITERAL.search(line):
                offenders.append((lineno, line.strip()))
        self.assertFalse(
            offenders,
            "literal colors outside the --ed-* token block (#140): "
            + "; ".join(f"L{n}: {t[:90]}" for n, t in offenders[:10]),
        )

    def test_light_base_and_dark_override_scoped_to_root_and_overlays(self) -> None:
        # The body-mounted overlays (menus, quick open/palette, unsaved dialog)
        # live outside .ed-shell and must carry the token block too.
        self.assertRegex(
            self.css,
            r"\.ed-shell,\s*\.ed-menu,\s*\.ed-tree-menu,\s*\.ed-quickopen,\s*\.ed-unsaved-overlay\s*\{",
        )
        self.assertRegex(self.css, r":root\.dark \.ed-shell")

    def test_color_scheme_set_in_both_palettes(self) -> None:
        self.assertIn("color-scheme: light;", self.css)
        self.assertIn("color-scheme: dark;", self.css)

    def test_light_and_dark_define_same_token_set(self) -> None:
        light, dark = _token_sets(self.css)
        self.assertTrue(light, "no --ed-* tokens found in the light block")
        self.assertEqual(light, dark, "light/dark token sets diverge")

    def test_terminal_reacts_to_runtime_theme_toggle(self) -> None:
        src = TERMINAL_JS.read_text(encoding="utf-8")
        self.assertIn("MutationObserver", src)
        self.assertRegex(src, r"attributeFilter:\s*\['class'\]")
        self.assertRegex(src, r"document\.documentElement\.classList\.contains\('dark'\)")


if __name__ == "__main__":
    unittest.main()
