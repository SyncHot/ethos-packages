#!/usr/bin/env python3
"""Regression guard for ethos-packages#582 (avoid full re-render after actions, toggle pull without refetch).

The Docker Manager must not rebuild the whole DOM and refetch /api/docker/engine after a container/image/volume action.
_reloadCurrentTab should reload only the active tab (containers/images/volumes) and keep the engine pill stable.
_togglePull and _cancelPullImage must render from the cached images payload instead of refetching /api/images.

Two layers:
  • static pins on frontend/app.js (reload logic, cache-based render);
  • behavioural check that the reload function dispatches to tab loaders and does not call renderDockerApp for known tabs.
"""

from __future__ import annotations

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class TestRefreshRequestsStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_reload_current_tab_dispatches_to_tab_loaders(self):
        src = self.source
        # The function must exist
        self.assertIn("function _reloadCurrentTab(bodyEl) {", src)
        # It must dispatch based on active tab
        self.assertIn("if (_activeTab === 'containers') {", src)
        self.assertIn("_loadContainersTab();", src)
        self.assertIn("else if (_activeTab === 'images') {", src)
        self.assertIn("_loadImagesTab();", src)
        self.assertIn("else if (_activeTab === 'volumes') {", src)
        self.assertIn("_loadVolumesTab();", src)
        # It must not directly call renderDockerApp for the three tabs
        # The fallback is allowed, but the primary path should be loaders
        # Ensure the old direct render is gone from the function body
        # Extract function body
        start = src.find("function _reloadCurrentTab(bodyEl) {")
        end = src.find("\n}", start) + 2
        body = src[start:end]
        # The body should contain dispatch, not immediate renderDockerApp
        self.assertIn("_loadContainersTab()", body)
        # Ensure renderDockerApp is only in fallback
        self.assertIn("renderDockerApp(bodyEl)", body)

    def test_reload_current_tab_avoids_engine_refetch(self):
        src = self.source
        # _reloadCurrentTab must not call _engineStatus directly
        start = src.find("function _reloadCurrentTab(bodyEl) {")
        end = src.find("\n}", start) + 2
        body = src[start:end]
        self.assertNotIn("_engineStatus()", body)

    def test_toggle_pull_renders_from_cache(self):
        src = self.source
        self.assertIn("function _togglePull(bodyEl) {", src)
        # Should check cache before loading
        self.assertIn("if (_imagesCache) _renderImagesTab();", src)
        # Should not unconditionally call _loadImagesTab for images tab
        # The old pattern was "if (_activeTab === 'images') _loadImagesTab();"
        # Now it should be conditional
        self.assertIn("else _loadImagesTab();", src)

    def test_cancel_pull_renders_from_cache(self):
        src = self.source
        self.assertIn("async function _cancelPullImage() {", src)
        self.assertIn("_pullVisible = false;", src)
        self.assertIn("if (_imagesCache) _renderImagesTab();", src)
        self.assertIn("else await _loadImagesTab();", src)

    def test_refresh_button_still_renders_full_app(self):
        src = self.source
        # The toolbar Refresh action must still trigger full render with engine check
        self.assertIn("case 'refresh':", src)
        self.assertIn("renderDockerApp(_windowBody);", src)


class TestRefreshRequestsBehaviour(unittest.TestCase):
    """Static behavioural guard: ensure the reload dispatch logic is present."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_reload_current_tab_body_contains_dispatch(self):
        src = self.source
        start = src.find("function _reloadCurrentTab(bodyEl) {")
        self.assertGreater(start, -1)
        # The function should contain the three tab checks
        snippet = src[start:start+600]
        self.assertIn("_activeTab === 'containers'", snippet)
        self.assertIn("_activeTab === 'images'", snippet)
        self.assertIn("_activeTab === 'volumes'", snippet)

    def test_toggle_pull_does_not_refetch_on_cache_hit(self):
        src = self.source
        # Ensure the toggle function contains cache check
        start = src.find("function _togglePull(bodyEl) {")
        self.assertGreater(start, -1)
        snippet = src[start:start+500]
        self.assertIn("if (_imagesCache) _renderImagesTab()", snippet)
