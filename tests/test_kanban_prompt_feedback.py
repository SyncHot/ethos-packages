#!/usr/bin/env python3
"""Regression guard for ethos-packages#129 (audit #18 F-04).

``ethos-kanban/frontend/app.js`` defined its own validated ``showPrompt`` on top
of ``ctx.modal.form`` but only exposed it as a fallback:

    if (typeof window.showPrompt !== 'function') window.showPrompt = showPrompt;

In the EthOS shell ``window.showPrompt`` already exists (core ``modal.js`` — a
plain prompt without validation), so every package prompt went through the
global one and submitting an empty board/column name closed the dialog with
zero feedback.

The fix routes every kanban prompt through the package's own validated
``showPrompt`` (``ctx.modal.form`` with an "Enter a value" validator), keeps
the WIP-limit prompt accepting an empty value (empty = unlimited), and drops
the dead ``window.showPrompt`` fallback so there is exactly one prompt path.

These are static source guards (no browser needed): they fail on the old code
and pass on the fixed one.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-kanban" / "frontend" / "app.js"


class KanbanPromptFeedbackTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.src = APP_JS.read_text(encoding="utf-8")

    def _function_body(self, name: str) -> str:
        """Extract a top-level ``function <name>(...) { ... }`` body by brace
        counting (good enough for this hand-formatted file)."""
        match = re.search(rf"function {re.escape(name)}\(", self.src)
        if match is None:
            self.fail(f"{name}() not found in app.js")
        # Skip the parameter list: the body opens at the first '{' AFTER the
        # closing ')' of the signature (defaults like ``options = {}`` contain
        # braces that would otherwise truncate the extraction).
        paren = self.src.index("(", match.end() - 1)
        depth = 0
        close = None
        for i in range(paren, len(self.src)):
            if self.src[i] == "(":
                depth += 1
            elif self.src[i] == ")":
                depth -= 1
                if depth == 0:
                    close = i
                    break
        if close is None:
            self.fail(f"unbalanced parens in {name}() signature")
        start = self.src.index("{", close)
        depth = 0
        for i in range(start, len(self.src)):
            if self.src[i] == "{":
                depth += 1
            elif self.src[i] == "}":
                depth -= 1
                if depth == 0:
                    return self.src[start : i + 1]
        self.fail(f"unbalanced braces in {name}()")

    def test_no_dead_window_showprompt_fallback(self):
        """AC3: the dead fallback is gone — one prompt path only."""
        self.assertNotIn(
            "window.showPrompt = showPrompt",
            self.src,
            "dead window.showPrompt fallback must be removed (#129)",
        )

    def test_no_caller_uses_window_showprompt(self):
        """AC3: nothing calls the unvalidated global prompt anymore."""
        self.assertNotIn(
            "window.showPrompt(",
            self.src,
            "package prompts must use the validated ctx.modal.form path (#129)",
        )

    def test_prompt_has_nonempty_validation(self):
        """AC1: the package prompt validates non-empty values."""
        body = self._function_body("showPrompt")
        self.assertIn("Enter a value", body)
        self.assertIn("_ctx.modal.form(", body)

    def test_name_prompts_use_validated_path(self):
        """AC1: board/column name prompts go through the validated prompt."""
        for fn in ("window_kanbanNewBoard", "window_kanbanAddColumn", "window_kanbanRenameColumn"):
            body = self._function_body(fn)
            self.assertRegex(
                body,
                r"(?<!window\.)\bshowPrompt\(",
                f"{fn}() must call the local validated showPrompt (#129)",
            )

    def test_wip_limit_prompt_allows_empty(self):
        """AC2: the WIP-limit prompt keeps empty as a valid value (unlimited)."""
        body = self._function_body("window_kanbanSetWipLimit")
        self.assertIn("{ required: false }", body)
        # Empty must still clear the limit server-side.
        self.assertRegex(body, r"wip_limit:\s*limit")


if __name__ == "__main__":
    unittest.main()
