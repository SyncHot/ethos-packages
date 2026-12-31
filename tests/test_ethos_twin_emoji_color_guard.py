#!/usr/bin/env python3
"""
Regression guard for ethos-packages#524 (task(ethos-twin): CI guard for emoji in content / colours outside token block).

Prevents regression of visual standard by failing CI when emoji appear in .tw-main / content
strings or literal colours are used outside the --tw-* token block in ethos-twin/frontend/app.js.
Pattern: tests/test_mobile_p3.py (unittest style) + test_git_diff_color_tokens.py (color literal guard).
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-twin" / "frontend" / "app.js"

# Emoji range (basic + common supplementary). Covers 🔄 and other UI emoji.
EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001F9FF"  # Misc symbols & pictographs
    "\U0001F100-\U0001F1FF"  # Alphabetic symbols
    "\U0001F600-\U0001F64F"  # Emoticons
    "\U0001F680-\U0001F6FF"  # Transport & map symbols
    "\U0001F700-\U0001F77F"  # Alchemical symbols
    "]"
)

COLOR_LITERAL_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")

TOKEN_DEF_RE = re.compile(r"^\s*--tw-[a-z0-9-]+:\s*[^;]+;")

def _style_block(source: str) -> str:
    start = source.index("const STYLE = `") + len("const STYLE = `")
    end = source.index("`;", start)
    return source[start:end]

def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)

def _extract_js_strings(source: str) -> list[str]:
    # Very small heuristic: pull quoted literals from source for emoji scan.
    # We avoid parsing full JS; this is a static guard.
    strings = re.findall(r"""(['"])(?:\\.|(?!\1).)*\1""", source, flags=re.DOTALL)
    # Actually re.findall returns groups; simplify:
    # Use finditer for full matches
    matches = []
    for m in re.finditer(r"""(['"])(?:\\.|(?!\1).)*\1""", source, flags=re.DOTALL):
        matches.append(m.group(0))
    return matches

class EthosTwinEmojiColorGuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")
        cls.style = _strip_comments(_style_block(cls.source))

    def test_no_emoji_in_content_strings(self):
        # Allow the single brand-icon fallback emoji 🔄 and comments.
        # Remove comments first.
        source_no_comments = re.sub(r"/\*.*?\*/", "", self.source, flags=re.DOTALL)
        # Remove the allowed brand icon fallback line
        allowed = "brandIcon.textContent = ctx?.pkg?.icon || '🔄'"
        source_no_comments = source_no_comments.replace(allowed, "")
        # Find emoji characters
        offenders = []
        for m in EMOJI_RE.finditer(source_no_comments):
            # Capture surrounding context
            idx = m.start()
            window = source_no_comments[max(0, idx-40):idx+40]
            offenders.append(window)
        self.assertFalse(
            offenders,
            "emoji characters found in ethos-twin/frontend/app.js content strings (#524): "
            + "; ".join(offenders[:5])
        )

    def test_no_color_literals_outside_token_definitions(self):
        offenders = []
        for lineno, line in enumerate(self.style.splitlines(), start=1):
            # Token definition lines are the only legal home for literals
            if TOKEN_DEF_RE.match(line):
                continue
            if COLOR_LITERAL_RE.search(line):
                offenders.append((lineno, line.strip()))
        self.assertFalse(
            offenders,
            "literal colours outside the --tw-* token block (#524): "
            + "; ".join(f"L{n}: {t}" for n, t in offenders[:10])
        )

    def test_style_block_contains_token_block(self):
        # Ensure the guard is meaningful: STYLE must contain the --tw-* definitions
        self.assertIn("--tw-bg:", self.style, "STYLE token block missing --tw-bg")
        self.assertIn(":root.dark .tw-root {", self.style, "dark palette missing")
        self.assertIn("color-scheme: light;", self.style)
        self.assertIn("color-scheme: dark;", self.style)

    def test_emoji_not_in_tw_main_content(self):
        # Quick sanity: .tw-main related strings should not contain emoji
        # Extract JS literals and ensure none contain emoji except the allowed brand fallback
        strings = _extract_js_strings(self.source)
        found = []
        for s in strings:
            if EMOJI_RE.search(s):
                # Allow the brand fallback
                if "🔄" in s and "ctx?.pkg?.icon" in s:
                    continue
                # Allow comments? strings don't include comments
                found.append(s)
        self.assertFalse(
            found,
            "emoji found in JS string literals (#524): " + "; ".join(found[:5])
        )

if __name__ == "__main__":
    unittest.main()