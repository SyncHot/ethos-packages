#!/usr/bin/env python3
"""Regression guard for ethos-packages#192 (UI Audit #164 F-2, epic #161).

The mail-server destructive actions — delete account, delete alias and
remove catch-all — were plain ``.ms-btn small`` buttons, visually
indistinguishable from neutral actions. The package-ui contract requires a
danger variant (pattern: backup-manager ``.bm-btn.danger``, ethos-antivirus
``.av-btn.danger``, domains ``.dm-btn.danger``).

Static pins on ``frontend/app.js``:

  • ``.ms-btn.danger`` is defined on the existing ``--ms-red`` /
    ``--ms-red-border`` tokens;
  • both themes (``.ms-root`` light and ``:root.dark .ms-root`` dark) define
    those tokens, so the variant renders correctly in light and dark;
  • all three destructive buttons carry the ``danger`` class.

Run from the repo root:

    python3 -m unittest mail-server.tests.test_danger_buttons -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class TestMailServerDangerButtons(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_danger_rule_defined_on_ms_tokens(self):
        self.assertIn(
            ".ms-btn.danger { border-color: var(--ms-red-border); color: var(--ms-red); }",
            self.source,
        )

    def test_red_tokens_defined_in_both_themes(self):
        # Light theme block (.ms-root { … }) and dark block (:root.dark .ms-root { … }).
        light = self.source.split(":root.dark .ms-root {", 1)[0]
        dark = self.source.split(":root.dark .ms-root {", 1)[1]
        for token in ("--ms-red:", "--ms-red-border:"):
            self.assertIn(token, light, f"light theme missing {token}")
            self.assertIn(token, dark, f"dark theme missing {token}")

    def test_destructive_buttons_use_danger_class(self):
        # Every destructive button must combine ms-btn + danger; the neutral
        # actions (Refresh, password, wizard) must NOT carry it.
        destructive = re.findall(
            r'class="ms-btn[^"]*"[^>]*data-testid="(ms-account-delete|ms-alias-delete|ms-catchall-remove)"',
            self.source,
        )
        self.assertEqual(
            sorted(destructive),
            ["ms-account-delete", "ms-alias-delete", "ms-catchall-remove"],
        )
        for testid in ("ms-account-delete", "ms-alias-delete", "ms-catchall-remove"):
            self.assertRegex(
                self.source,
                r'class="ms-btn[^"]*\bdanger\b[^"]*"[^>]*data-testid="' + re.escape(testid) + '"',
                f"{testid} missing .danger",
            )

    def test_no_danger_class_on_neutral_buttons(self):
        neutral = re.findall(
            r'class="ms-btn[^"]*danger[^"]*"[^>]*data-testid="(ms-refresh|ms-account-pw|ms-accounts-refresh)"',
            self.source,
        )
        self.assertEqual(neutral, [])


if __name__ == "__main__":
    unittest.main()