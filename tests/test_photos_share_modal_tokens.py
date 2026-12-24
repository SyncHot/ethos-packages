#!/usr/bin/env python3
"""Regression guard for ethos-packages#167 (UI audit #166 F-1).

The bulk-share options modal in ``ethos-photos/frontend/grid-actions.js``
used to carry hard-coded colours outside the ``--ps-*`` token block: the
"Create link" button was ``background:#0e7490;color:#fff`` and the select /
number inputs fell back to a dark surface (``var(--ps-surface,#1e293b)``),
so in the light theme the modal rendered dark controls on a light panel.
Every colour of the modal now resolves through ``var(--ps-*)``; the scrim,
panel shadow and on-accent text live in new ``--ps-scrim`` / ``--ps-shadow``
/ ``--ps-on-accent`` tokens defined identically in both palettes (contract:
``.github/skills/package-ui`` → "Theme vocabulary — one rule, no drift").

This guard pins the contract statically (pattern:
``test_sticky_notes_color_tokens.py``, #168/#140):

  • the share-modal markup in ``grid-actions.js`` carries no inline
    ``style=`` attribute at all (layout + colours live in ``.ps-share-*``);
  • no ``.ps-share-*`` rule in ``styles.css`` contains a hex/rgba literal —
    colours resolve through ``var(--ps-*)`` only;
  • the new tokens are defined in BOTH the light (``:root``) and dark
    (``:root.dark``) blocks, and the two token sets stay equal;
  • the overlay (mounted on ``document.body``, outside ``.ps-app``) sets
    ``color-scheme`` in both palettes so native select/number controls
    follow the theme.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
GRID_ACTIONS = REPO / "ethos-photos" / "frontend" / "grid-actions.js"
STYLES = REPO / "ethos-photos" / "frontend" / "styles.css"

COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")
TOKEN_NAME = re.compile(r"--(ps-[a-z0-9-]+):")
NEW_TOKENS = {"ps-scrim", "ps-shadow", "ps-on-accent"}


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


def _share_modal_source(source: str) -> str:
    """The ``_psShareOptionsModal`` function body — the audit's surface."""
    start = source.index("function _psShareOptionsModal")
    end = source.find("\nasync function ", start)
    if end == -1:
        end = source.find("\nfunction ", start + 1)
    return source[start : end if end != -1 else len(source)]


def _rules_with_selector(css: str, needle: str) -> list[str]:
    """Bodies of top-level rules whose selector prelude contains ``needle``."""
    bodies = []
    pos = 0
    n = len(css)
    while pos < n:
        brace = css.find("{", pos)
        if brace == -1:
            break
        depth = 0
        end = brace
        while end < n:
            ch = css[end]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    break
            end += 1
        prelude = css[pos:brace].strip()
        if needle in prelude:
            bodies.append(css[brace + 1 : end])
        pos = end + 1
    return bodies


def _token_block(css: str, header: str) -> set[str]:
    """Token names defined inside the ``header{...}`` block (e.g. ``:root{``)."""
    start = css.index(header)
    end = css.index("}", start)
    return set(TOKEN_NAME.findall(css[start:end]))


class TestPhotosShareModalTokens(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.js = GRID_ACTIONS.read_text(encoding="utf-8")
        cls.css = _strip_comments(STYLES.read_text(encoding="utf-8")) + "\n"
        cls.modal = _share_modal_source(cls.js)

    def test_share_modal_has_no_inline_styles(self) -> None:
        offenders = re.findall(r'style="[^"]*"', self.modal)
        self.assertFalse(
            offenders,
            "inline style attributes in the share modal (#167): "
            + "; ".join(o[:80] for o in offenders[:5]),
        )

    def test_share_rules_use_only_ps_tokens(self) -> None:
        bodies = _rules_with_selector(self.css, "ps-share")
        self.assertTrue(bodies, "no .ps-share-* rules found in styles.css")
        offenders = [b.strip() for b in bodies if COLOR_LITERAL.search(b)]
        self.assertFalse(
            offenders,
            "literal colours in .ps-share-* rules (#167): "
            + "; ".join(o[:90] for o in offenders[:5]),
        )

    def test_share_rules_reference_tokens(self) -> None:
        joined = " ".join(_rules_with_selector(self.css, "ps-share"))
        self.assertIn("var(--ps-scrim)", joined)
        self.assertIn("var(--ps-shadow)", joined)
        self.assertIn("var(--ps-on-accent)", joined)
        self.assertIn("var(--ps-accent)", joined)

    def test_new_tokens_defined_in_both_palettes(self) -> None:
        light = _token_block(self.css, ":root{")
        dark = _token_block(self.css, ":root.dark{")
        for token in NEW_TOKENS:
            self.assertIn(token, light, f"--ps-{token} missing from the light block")
            self.assertIn(token, dark, f"--ps-{token} missing from the dark block")

    def test_light_and_dark_define_same_token_set(self) -> None:
        light = _token_block(self.css, ":root{")
        dark = _token_block(self.css, ":root.dark{")
        self.assertTrue(light, "no --ps-* tokens found in the light block")
        self.assertEqual(light, dark, "light/dark --ps-* token sets diverge")

    def test_overlay_color_scheme_in_both_palettes(self) -> None:
        # The overlay mounts on document.body outside .ps-app, so it needs
        # its own color-scheme or native controls stay light in dark mode.
        self.assertRegex(self.css, r"\.ps-share-overlay\{[^}]*color-scheme:light;")
        self.assertRegex(
            self.css, r":root\.dark[^{]*\.ps-share-overlay\{[^}]*color-scheme:dark;"
        )


if __name__ == "__main__":
    unittest.main()
