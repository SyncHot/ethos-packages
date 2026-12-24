#!/usr/bin/env python3
"""Regression guard for ethos-packages#187 (UI audit #162 F1, P2).

In the **light** theme (the EthOS default) ethos-photos used dark-tuned
literal colours for status badges and inline affordances, breaking WCAG AA
(≥ 4.5:1) for small text:

  • ``.ps-badge.moments`` ``#a78bfa`` on its rgba tint → 2.4:1
  • ``.ps-badge.private`` ``#f59e0b`` on its rgba tint → 1.95:1
  • the "＋ New album" button and the lightbox "map" link ``#60a5fa``
  • the PIN-overlay error text ``#f87171``

All of them now resolve through ``--ps-*`` tokens defined in BOTH palettes
(contract: ``.github/skills/package-theme`` → "Contrast … ≥ 4.5:1"). This
guard pins the contract two ways (pattern:
``test_photos_share_modal_tokens.py``, #167/#168):

  • **computed contrast** — the WCAG relative-luminance ratio of every
    tokenised foreground against its effective background (tint blended
    over the theme surface) is ≥ 4.5:1 in light *and* dark;
  • **static pins** — the touched CSS rules carry no hex/rgba literals
    outside the token block, and the audited JS templates use
    ``var(--ps-*)`` instead of literal colours.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STYLES = REPO / "ethos-photos" / "frontend" / "styles.css"
ALBUMS = REPO / "ethos-photos" / "frontend" / "albums.js"
LIGHTBOX = REPO / "ethos-photos" / "frontend" / "lightbox.js"
SHELL = REPO / "ethos-photos" / "frontend" / "shell.js"

TOKEN_NAME = re.compile(r"--(ps-[a-z0-9-]+):")
COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")
NEW_TOKENS = {
    "ps-badge-moments-text",
    "ps-badge-moments-bg",
    "ps-badge-private-text",
    "ps-badge-private-bg",
    "ps-link",
    "ps-error",
}


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


def _token_block(css: str, header: str) -> dict[str, str]:
    """Token name → raw value inside the ``header{...}`` block (e.g. ``:root{``)."""
    start = css.index(header)
    end = css.index("}", start)
    return {m.group(1): m.group(2) for m in re.finditer(r"--(ps-[a-z0-9-]+):\s*([^;]+);", css[start:end])}


def _hex(value: str) -> tuple[int, int, int]:
    value = value.strip().lstrip("#")
    if len(value) == 3:
        value = "".join(c * 2 for c in value)
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def _rgba(value: str) -> tuple[float, float, float, float]:
    m = re.match(r"rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)", value.strip())
    assert m, f"not an rgb(a) literal: {value!r}"
    return float(m.group(1)), float(m.group(2)), float(m.group(3)), float(m.group(4) or 1.0)


def _blend(fg: tuple[float, ...], bg: tuple[int, int, int]) -> tuple[int, int, int]:
    a = fg[3]
    return tuple(round(a * fg[i] + (1 - a) * bg[i]) for i in range(3))  # type: ignore[return-value]


def _luminance(rgb: tuple[int, int, int]) -> float:
    def channel(c: float) -> float:
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contrast(a: tuple[int, int, int], b: tuple[int, int, int]) -> float:
    la, lb = _luminance(a), _luminance(b)
    if la < lb:
        la, lb = lb, la
    return (la + 0.05) / (lb + 0.05)


class TestPhotosContrastTokens(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.css = _strip_comments(STYLES.read_text(encoding="utf-8")) + "\n"
        cls.light = _token_block(cls.css, ":root{")
        cls.dark = _token_block(cls.css, ":root.dark{")

    # ── token contract ────────────────────────────────────────────────

    def test_new_tokens_defined_in_both_palettes(self) -> None:
        for name in NEW_TOKENS:
            self.assertIn(name, self.light, f"--{name} missing from the light palette")
            self.assertIn(name, self.dark, f"--{name} missing from the dark palette")

    def test_light_and_dark_define_same_token_set(self) -> None:
        self.assertEqual(set(self.light), set(self.dark))

    # ── computed WCAG contrast (≥ 4.5:1, small text) ──────────────────

    def _check_pair(self, palette: dict[str, str], surface: tuple[int, int, int], panel: tuple[int, int, int], theme: str) -> None:
        # Badge text on its tint blended over the app background (topbar sits on --ps-bg).
        for kind in ("moments", "private"):
            fg = _hex(palette[f"ps-badge-{kind}-text"])
            bg = _blend(_rgba(palette[f"ps-badge-{kind}-bg"]), surface)
            ratio = _contrast(fg, bg)
            self.assertGreaterEqual(ratio, 4.5, f"{theme}: .ps-badge.{kind} text {ratio:.2f}:1 < 4.5:1")
        # Link / error text on a panel (lightbox metadata, PIN overlay).
        for token in ("ps-link", "ps-error"):
            fg = _hex(palette[token])
            ratio = _contrast(fg, panel)
            self.assertGreaterEqual(ratio, 4.5, f"{theme}: --{token} {ratio:.2f}:1 < 4.5:1 on panel")
        # Album button: link text on --ps-accent-soft tint over the surface.
        fg = _hex(palette["ps-link"])
        bg = _blend(_rgba(palette["ps-accent-soft"]), surface)
        ratio = _contrast(fg, bg)
        self.assertGreaterEqual(ratio, 4.5, f"{theme}: album button --ps-link {ratio:.2f}:1 < 4.5:1")

    def test_light_palette_meets_wcag_aa(self) -> None:
        self._check_pair(self.light, surface=_hex(self.light["ps-bg"]), panel=_hex(self.light["ps-panel"]), theme="light")

    def test_dark_palette_meets_wcag_aa(self) -> None:
        self._check_pair(self.dark, surface=_hex(self.dark["ps-bg"]), panel=_hex(self.dark["ps-panel"]), theme="dark")

    # ── static pins: no literals outside the token block ──────────────

    def _rule_body(self, selector: str) -> str:
        m = re.search(re.escape(selector) + r"\{([^}]*)\}", self.css)
        assert m, f"rule {selector} not found"
        return m.group(1)

    def test_badge_rules_use_only_tokens(self) -> None:
        for selector in (".ps-badge.moments", ".ps-badge.private"):
            body = self._rule_body(selector)
            self.assertFalse(COLOR_LITERAL.search(body), f"{selector} still carries a literal colour: {body}")
            self.assertIn("var(--ps-badge-", body)

    def test_js_templates_use_tokens_not_literals(self) -> None:
        for path, needle in ((ALBUMS, "ps-album-modal-new"), (LIGHTBOX, "🗺 map"), (SHELL, "ps-pin-error")):
            source = path.read_text(encoding="utf-8")
            line = next((ln for ln in source.splitlines() if needle in ln), None)
            if line is None:
                self.fail(f"{path.name}: anchor {needle!r} gone — update this guard")
            self.assertNotRegex(line, COLOR_LITERAL, f"{path.name}: literal colour back in the {needle!r} template")
            self.assertIn("var(--ps-", line)


if __name__ == "__main__":
    unittest.main()
