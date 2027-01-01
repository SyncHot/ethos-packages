#!/usr/bin/env python3
"""Static guard for ethos-packages#584 (visual standard & responsiveness)."""
from __future__ import annotations
import re
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DockerVisualStandardTests(unittest.TestCase):
    def test_table_scroll_wrapper_exists(self):
        self.assertIn(".dk-table-scroll { overflow-x: auto; }", APP_JS)

    def test_tables_wrapped_in_scroll_div(self):
        # containers, images, volumes tables should be wrapped
        self.assertIn('<div class="dk-table-scroll"><table class="dk-table" data-testid="containers-table">', APP_JS)
        self.assertIn('<div class="dk-table-scroll"><table class="dk-table"', APP_JS)

    def test_max_height_media_query_present(self):
        self.assertIn("@media (max-height: 500px)", APP_JS)

    def test_safe_area_insets_present(self):
        self.assertIn("padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);", APP_JS)

    def test_touch_targets_media_query_present(self):
        self.assertIn("@media (hover: none)", APP_JS)
        self.assertIn("min-height: 44px", APP_JS)

    def test_button_small_min_height(self):
        self.assertIn(".dk-btn.small { padding: 4px 9px; font-size: 10px; min-height: 32px; }", APP_JS)

    def test_primary_button_uses_accent_soft(self):
        # primary should use accent-soft background and accent-border
        self.assertIn(".dk-btn.primary { background: var(--dk-accent-soft); border-color: var(--dk-accent-border);", APP_JS)
        # solid accent should be gone
        self.assertNotIn(".dk-btn.primary { background: var(--dk-accent); border-color: var(--dk-accent);", APP_JS)

    def test_no_host_text_variable_in_format_ports(self):
        self.assertNotIn("var(--text-2)", APP_JS)

    def test_no_host_surface_variables_in_skeleton(self):
        self.assertNotIn("var(--surface-1)", APP_JS)
        self.assertNotIn("var(--surface-2)", APP_JS)

    def test_no_raw_hex_outside_token_block(self):
        # raw hex colors should not appear outside --dk-* definitions
        # simple check: no #fff or #04121f literals in STYLE
        style_match = re.search(r"const STYLE = `(.+?)`;", APP_JS, re.DOTALL)
        self.assertIsNotNone(style_match)
        style = style_match.group(1)
        # allow hex in --dk-* definitions
        # remove token definitions
        style_no_tokens = re.sub(r"--dk-[a-z-]+:\s*#[0-9a-fA-F]{3,8};", "", style)
        self.assertNotIn("#fff", style_no_tokens)
        self.assertNotIn("#04121f", style_no_tokens)


if __name__ == "__main__":
    unittest.main()