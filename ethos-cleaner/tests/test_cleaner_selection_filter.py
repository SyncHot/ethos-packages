#!/usr/bin/env python3
"""Static guard for ethos-packages#247 (cleanup selection vs safety filter).

Audit F-04 (docs/audits/ethos-cleaner-2026-12-25.md): ``state.cleanup.selected``
survived safety-filter switches — select items under **All**, switch to **Safe
only** and the hidden caution rows stayed selected, so **Delete selected**
permanently deleted them while the confirm dialog showed only a count. Since
#247 the fix is option (a) *auto-clear*: ``pruneHiddenSelections()`` drops every
selected path the new filter hides (or that no longer exists) before the
re-render, and the row rendering shares the same ``matchesSafetyFilter()``
predicate so render and prune can never drift apart. ``toggleSelectSafe()``
("Select all safe items") is deliberately unchanged. Same static-assertion
layer as ``tests/test_cleaner_scan_cancel.py`` (#246).
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class CleanerSelectionFilterTests(unittest.TestCase):
    def test_filter_predicate_is_a_single_shared_helper(self):
        # Render and prune must use one predicate, not two drifting copies.
        self.assertIn("function matchesSafetyFilter(item, filter)", APP_JS)
        idx = APP_JS.index("const items = (data.categories[category] || []).filter(")
        head = APP_JS[idx:idx + 200]
        self.assertIn("matchesSafetyFilter(item, filter)", head)
        # The old inline per-category predicate must be gone: the helper is
        # now the only place the filter branches live.
        self.assertEqual(APP_JS.count("if (filter === 'safe')"), 1)
        self.assertEqual(APP_JS.count("if (filter === 'caution')"), 1)

    def test_prune_helper_drops_hidden_and_missing_selections(self):
        idx = APP_JS.index("function pruneHiddenSelections()")
        body = APP_JS[idx:idx + 500]
        self.assertIn("state.cleanup.selected.delete(path)", body)
        self.assertIn("matchesSafetyFilter(item, state.cleanup.filter)", body)
        # Items that vanished from the suggestions must go too.
        self.assertIn("!item ||", body)

    def test_filter_switch_prunes_before_rerender(self):
        idx = APP_JS.index("} else if (action === 'cleanup-filter') {")
        body = APP_JS[idx:idx + 300]
        self.assertIn("state.cleanup.filter = trigger.dataset.filter;", body)
        # Prune must run after the filter is set and before the re-render,
        # so the bulk bar never shows (and Delete selected never hits) rows
        # hidden by the new filter.
        self.assertLess(body.index("pruneHiddenSelections();"),
                        body.index("renderView();"))

    def test_select_all_safe_behavior_unchanged(self):
        # AC2: toggleSelectSafe still selects/deselects every safe item
        # regardless of the active filter — no pruning inside it.
        idx = APP_JS.index("function toggleSelectSafe(checked)")
        body = APP_JS[idx:idx + 600]
        self.assertIn("if (item.safety !== 'safe') continue;", body)
        self.assertNotIn("pruneHiddenSelections", body)


if __name__ == "__main__":
    unittest.main()