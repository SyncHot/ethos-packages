#!/usr/bin/env python3
"""A11y guard for ethos-packages#583.

Compose group headers must be keyboard-focusable with aria-expanded and
Enter/Space toggle. The images pull input must have an accessible name.
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DockerA11yTests(unittest.TestCase):
    def test_compose_group_header_is_focusable_and_has_aria_expanded(self):
        self.assertIn('class="compose-group-header"', APP_JS)
        self.assertIn('tabindex="0"', APP_JS)
        self.assertIn('role="button"', APP_JS)
        self.assertIn('aria-expanded="${expanded ? \'true\' : \'false\'}"', APP_JS)

    def test_compose_group_header_keyboard_handler_exists(self):
        self.assertIn('function _handleRootKeydown', APP_JS)
        self.assertIn("event.key === 'Enter' || event.key === ' '", APP_JS)
        self.assertIn('groupHeader.setAttribute(\'aria-expanded\'', APP_JS)

    def test_images_pull_input_has_accessible_name(self):
        self.assertIn('id="imagesPullInput"', APP_JS)
        self.assertIn('aria-label="Image name to pull"', APP_JS)

    def test_focus_visible_ring_is_present(self):
        # Package-ui standard focus ring
        self.assertIn(':focus-visible { outline: 2px solid var(--dk-accent);', APP_JS)


if __name__ == "__main__":
    unittest.main()
