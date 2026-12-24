#!/usr/bin/env python3
"""Regression guard for ethos-packages#194 (UI audit #164 F-4).

The bulk-share options modal in ``ethos-photos/frontend/grid-actions.js``
used to be a hand-rolled overlay (``ps-share-overlay`` on ``document.body``,
its own Escape/Enter/backdrop handlers and Cancel/Create buttons) — a second
modal implementation next to the host's unified modal system, against the
package-ui contract "Dialogs: ctx.modal.confirm/alert/form; never a second
modal implementation".

The dialog now renders through ``ctx.modal.form`` (host ``core/modal.js``
``showFormModal``), so focus trap, Escape/backdrop close, Enter submit and
the header/footer come from the one shared implementation. This guard pins
the contract statically:

  • ``_psShareOptionsModal`` calls ``H._ctx.modal.form`` and creates no DOM
    overlay of its own (no ``document.createElement``, no ``ps-share-overlay``
    anywhere in the package);
  • the form fields carry ``name`` attributes (``expiry``, ``maxdl``) so the
    host modal's ``collect()`` resolves them;
  • the share-modal markup carries no inline ``style=`` attribute — layout +
    colours live in ``.ps-share-*`` (kept from #167);
  • no ``.ps-share-*`` rule in ``styles.css`` contains a hex/rgba literal —
    colours resolve through ``var(--ps-*)`` only (#167 contract retained for
    the remaining field rules);
  • the light and dark ``--ps-*`` token blocks stay equal.

The former overlay-only tokens (``--ps-scrim``, ``--ps-shadow``,
``--ps-on-accent``) were removed together with the overlay (#194).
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

    def test_share_dialog_uses_host_modal_form(self) -> None:
        # #194: one modal implementation — the host's ctx.modal.form.
        self.assertIn("H._ctx.modal.form(", self.modal)

    def test_no_custom_overlay(self) -> None:
        # The hand-rolled overlay (ps-share-overlay) must stay gone: no DOM
        # creation inside the dialog function, no overlay class in CSS/JS.
        self.assertNotIn("document.createElement", self.modal)
        self.assertNotIn("ps-share-overlay", self.js)
        self.assertNotIn("ps-share-overlay", self.css)
        for dead in ("ps-share-panel", "ps-share-title", "ps-share-actions",
                     "ps-share-cancel", "ps-share-ok"):
            self.assertNotIn(dead, self.js, f"dead overlay class {dead} in grid-actions.js")
            self.assertNotIn(dead, self.css, f"dead overlay rule .{dead} in styles.css")

    def test_form_fields_are_named_for_host_collect(self) -> None:
        # core/modal.js collect() reads el.name — both fields must carry one.
        self.assertRegex(self.modal, r'name="expiry"')
        self.assertRegex(self.modal, r'name="maxdl"')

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

    def test_overlay_tokens_removed(self) -> None:
        # --ps-scrim/--ps-shadow/--ps-on-accent existed only for the overlay.
        for token in ("ps-scrim", "ps-shadow", "ps-on-accent"):
            self.assertNotIn(f"--{token}:", self.css, f"dead token --{token} left behind")

    def test_light_and_dark_define_same_token_set(self) -> None:
        light = _token_block(self.css, ":root{")
        dark = _token_block(self.css, ":root.dark{")
        self.assertTrue(light, "no --ps-* tokens found in the light block")
        self.assertEqual(light, dark, "light/dark --ps-* token sets diverge")


if __name__ == "__main__":
    unittest.main()
