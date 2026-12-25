#!/usr/bin/env python3
"""Regression guard for ethos-packages#220 (Feature Audit #151 F-2).

The Kanban frontend had no ``maxlength`` on any title field while the server
enforces caps (card title 200, column title 60, board name 80 —
``ethos-kanban/server/main.py``). Users could type arbitrarily long titles and
only hit a 400 "title is too long" toast after submit.

The fix mirrors the server caps in the UI:

* card composer textarea and the edit-card modal title input carry
  ``maxlength="200"``,
* ``showPrompt`` accepts ``options.maxLength`` and renders it as a
  ``maxlength`` attribute on the prompt input,
* the board-name prompt passes ``{ maxLength: 80 }`` and both column-title
  prompts (new + rename) pass ``{ maxLength: 60 }``.

These are static source guards (no browser needed), matching the pattern of
``tests/test_kanban_prompt_feedback.py``.

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-kanban" / "frontend" / "app.js"


class KanbanTitleMaxLengthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.src = APP_JS.read_text(encoding="utf-8")

    def test_composer_textarea_has_maxlength_200(self):
        match = re.search(
            r'<textarea data-testid="kanban-composer-input-[^>]*>', self.src)
        self.assertIsNotNone(match, "card composer textarea not found")
        self.assertRegex(match.group(0), r'maxlength="200"')

    def test_card_modal_title_input_has_maxlength_200(self):
        match = re.search(
            r'<input name="title" data-testid="kanban-modal-title"[^>]*>',
            self.src)
        self.assertIsNotNone(match, "card modal title input not found")
        self.assertRegex(match.group(0), r'maxlength="200"')

    def test_show_prompt_renders_maxlength_from_options(self):
        # showPrompt must turn options.maxLength into a maxlength attribute.
        self.assertIn("options.maxLength", self.src)
        self.assertRegex(self.src, r'maxlength="\$\{options\.maxLength\}"')

    def test_board_prompt_uses_maxlength_80(self):
        match = re.search(
            r"showPrompt\('Kanban', 'Name for the new board:'.*?\n    \}, \{ maxLength: 80 \}\);",
            self.src, re.DOTALL)
        self.assertIsNotNone(
            match, "new-board prompt does not pass { maxLength: 80 }")

    def test_column_prompts_use_maxlength_60(self):
        for message in ('Title for the new column:', 'New column title:'):
            pattern = (
                r"showPrompt\('Kanban', '" + re.escape(message)
                + r".*?\n    \}, \{ maxLength: 60 \}\);")
            self.assertIsNotNone(
                re.search(pattern, self.src, re.DOTALL),
                f"column prompt {message!r} does not pass {{ maxLength: 60 }}")


if __name__ == "__main__":
    unittest.main()