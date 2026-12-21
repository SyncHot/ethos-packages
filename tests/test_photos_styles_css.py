#!/usr/bin/env python3
"""Regression guard for the Photos stylesheet (ethos-nas#262).

The 1.4.8 header comment of ``frontend/styles.css`` contained the sequence
``.ps-*/`` — the ``*/`` inside it ended the CSS comment *early*. Everything
after that point became garbage prelude text up to the next ``{``, so the CSS
parser consumed the first real rule (``.ps-app{display:flex;...}``) as the
block of an invalid selector and dropped the whole rule. The app then rendered
with ``.ps-app { display: block }`` (the UA default): sidebar, topbar and grid
stacked vertically and the menu/photos ended up thousands of pixels down —
"Photos zle się renderuje", issue ethos-nas#262.

These tests reproduce the browser's comment parsing (a comment ends at the
FIRST ``*/`` after ``/*``) and fail on any stray comment terminator or on a
top-level rule whose selector prelude contains characters that can only come
from broken comment nesting (``/`` or ``;``). They also pin the load-bearing
rule itself: ``.ps-app`` must keep ``display:flex`` as its own top-level rule.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STYLES = REPO / "ethos-photos" / "frontend" / "styles.css"


def strip_comments(css: str) -> str:
    """Remove CSS comments with browser semantics: a comment starts at ``/*``
    and ends at the FIRST following ``*/`` (never nested)."""
    out = []
    i = 0
    n = len(css)
    while i < n:
        if css.startswith("/*", i):
            end = css.find("*/", i + 2)
            i = n if end == -1 else end + 2
            continue
        out.append(css[i])
        i += 1
    return "".join(out)


def top_level_rules(stripped: str) -> list[tuple[str, str]]:
    """Split comment-free CSS into (selector_prelude, block_body) pairs.

    Mirrors the CSS tokenizer's qualified-rule consumption closely enough for
    a guard: preludes run up to the first ``{``; blocks are the balanced
    ``{...}`` region that follows. Returns [] for text without any rule.
    """
    rules = []
    pos = 0
    n = len(stripped)
    while pos < n:
        brace = stripped.find("{", pos)
        if brace == -1:
            break
        # Walk to the matching close brace (no nesting of {} in normal CSS,
        # but stay balanced anyway).
        depth = 0
        end = brace
        while end < n:
            ch = stripped[end]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    break
            end += 1
        prelude = stripped[pos:brace].strip()
        body = stripped[brace + 1 : end]
        rules.append((prelude, body))
        pos = end + 1
    return rules


class PhotosStylesheetCommentGuard(unittest.TestCase):
    def setUp(self) -> None:
        self.assertTrue(STYLES.is_file(), f"missing stylesheet: {STYLES}")
        self.css = STYLES.read_text(encoding="utf-8")

    def test_no_stray_comment_terminator_after_stripping(self):
        """A ``*/`` left over after comment removal means a comment was ended
        early by a terminator inside it (the ethos-nas#262 bug shape)."""
        stripped = strip_comments(self.css)
        self.assertNotIn(
            "*/",
            stripped,
            "styles.css contains a comment whose terminator appears inside the "
            "comment body — the browser ends such a comment early and the CSS "
            "parser swallows the following rule (ethos-nas#262). Reword the "
            "comment so no terminator sequence occurs before its real end.",
        )

    def test_no_broken_rule_preludes(self):
        """After comment removal, every top-level rule prelude must be a
        plausible selector: no ``/`` and no ``;`` can appear in one. Their
        presence means garbage text (leftover comment body) was consumed as a
        selector, dragging the next real rule's block into an invalid rule."""
        stripped = strip_comments(self.css)
        for prelude, _body in top_level_rules(stripped):
            self.assertNotIn(
                "/",
                prelude,
                f"invalid rule prelude (stray '/'): {prelude[:80]!r} — broken "
                "comment nesting swallows the rule after it (ethos-nas#262).",
            )
            self.assertNotIn(
                ";",
                prelude,
                f"invalid rule prelude (stray ';'): {prelude[:80]!r} — broken "
                "comment nesting swallows the rule after it (ethos-nas#262).",
            )

    def test_ps_app_flex_rule_survives(self):
        """The load-bearing layout rule: ``.ps-app`` must be its own top-level
        rule carrying ``display:flex`` (the sidebar/topbar/grid shell)."""
        stripped = strip_comments(self.css)
        ps_app_bodies = [
            body
            for prelude, body in top_level_rules(stripped)
            if prelude == ".ps-app"
        ]
        self.assertTrue(
            ps_app_bodies,
            "no standalone `.ps-app{...}` rule found after comment stripping — "
            "the rule was swallowed by a broken comment (ethos-nas#262).",
        )
        self.assertTrue(
            any(re.search(r"display\s*:\s*flex", body) for body in ps_app_bodies),
            "`.ps-app` lost its `display:flex` declaration — the Photos shell "
            "would render as display:block and stack menu/grid vertically "
            "(ethos-nas#262).",
        )

    def test_no_other_package_css_has_stray_terminators(self):
        """Guard every CSS file shipped by the package, not just styles.css."""
        for css_file in sorted((REPO / "ethos-photos" / "frontend").glob("*.css")):
            with self.subTest(css=css_file.name):
                text = css_file.read_text(encoding="utf-8")
                self.assertNotIn(
                    "*/",
                    strip_comments(text),
                    f"{css_file.name}: stray comment terminator (ethos-nas#262 shape).",
                )


if __name__ == "__main__":
    unittest.main()
