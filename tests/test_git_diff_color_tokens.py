#!/usr/bin/env python3
"""Regression guard for ethos-packages#131 (audit #17 F-03).

The git-diff UI moved to a ``--gd-*`` palette in 1.0.2, but several literal
colors stayed outside the token block in ``injectStyles()``: file hover and
active backgrounds, the M/A/D/U/R status letters, the diff add/del/gap line
backgrounds, the selection highlight, the dashed hunk separator, the error
card (#133) and the primary-button text color.

This guard pins the contract statically (same layer as the other package
guards — pattern: ``test_git_diff_load_states.py``):

  • no hex/rgba literal may remain in the injected stylesheet outside the
    ``--gd-*`` token definition lines (comments excluded);
  • every functional accent is consumed through ``var(--gd-*)``;
  • the light and dark token blocks define the same token set.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-git-diff" / "frontend" / "app.js"

TOKEN_DEF = re.compile(r"^\s*--gd-[a-z0-9-]+:\s*[^;]+;\s*}?\s*$")
COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")


def _style_block(source: str) -> str:
    start = source.index("style.textContent = `") + len("style.textContent = `")
    end = source.index("`;", start)
    return source[start:end]


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


class TestGitDiffColorTokens(unittest.TestCase):
    """Static pins: zero literals outside the token block, full var() usage."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")
        cls.css = _strip_comments(_style_block(cls.source))

    def test_no_color_literals_outside_token_definitions(self) -> None:
        offenders = []
        for lineno, line in enumerate(self.css.splitlines(), start=1):
            if TOKEN_DEF.match(line):
                continue  # token definition block — the only legal home
            if COLOR_LITERAL.search(line):
                offenders.append((lineno, line.strip()))
        self.assertFalse(
            offenders,
            "literal colors outside the --gd-* token block (#131): "
            + "; ".join(f"L{n}: {t}" for n, t in offenders),
        )

    def test_functional_accents_consumed_via_var(self) -> None:
        for token in (
            "--gd-on-accent",
            "--gd-hover",
            "--gd-active",
            "--gd-letter-m",
            "--gd-letter-a",
            "--gd-letter-d",
            "--gd-letter-u",
            "--gd-letter-r",
            "--gd-diff-del",
            "--gd-diff-add",
            "--gd-diff-gap",
            "--gd-sel-text",
            "--gd-sel-line",
            "--gd-hunk-border",
            "--gd-error-border",
            "--gd-error-bg",
        ):
            self.assertIn(f"var({token})", self.css, f"{token} defined but unused (#131)")

    def test_light_and_dark_blocks_define_same_tokens(self) -> None:
        blocks = re.findall(
            r"(#gdApp|:root\.dark #gdApp)\s*\{([^}]*)\}", self.css
        )
        token_sets = {}
        for selector, body in blocks:
            tokens = {m.group(1) for m in re.finditer(r"(--gd-[a-z0-9-]+):", body)}
            if tokens:
                token_sets[selector] = tokens
        self.assertIn("#gdApp", token_sets, "light token block missing")
        self.assertIn(":root.dark #gdApp", token_sets, "dark token block missing (#131)")
        self.assertEqual(
            token_sets["#gdApp"],
            token_sets[":root.dark #gdApp"],
            "light and dark token blocks define different token sets (#131)",
        )


if __name__ == "__main__":
    unittest.main()
