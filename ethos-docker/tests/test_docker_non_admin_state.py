#!/usr/bin/env python3
"""Regression guard for ethos-packages#579 (Docker Manager non-admin 403 handling)."""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DockerNonAdminStateTests(unittest.TestCase):
    def test_engine_status_detects_403(self):
        self.assertIn("const r = await apiFetch('/api/docker/engine');", APP_JS)
        self.assertIn("if (r.status === 403) return { forbidden: true };", APP_JS)

    def test_render_docker_app_checks_forbidden(self):
        self.assertIn("if (engine && engine.forbidden) {", APP_JS)
        self.assertIn("await _renderAdminRequired(body);", APP_JS)

    def test_admin_required_renderer_exists(self):
        self.assertIn("async function _renderAdminRequired(body)", APP_JS)
        self.assertIn('data-testid="docker-admin-required"', APP_JS)
        self.assertIn("Administrator access required", APP_JS)

    def test_admin_required_ui_has_refresh(self):
        self.assertIn('data-testid="docker-admin-refresh-btn"', APP_JS)
        self.assertIn('data-action="refresh"', APP_JS)

    def test_containers_loader_detects_403(self):
        self.assertIn("async function _loadContainersTab()", APP_JS)
        self.assertIn("if (r.status === 403) {", APP_JS)

    def test_images_loader_detects_403(self):
        self.assertIn("async function _loadImagesTab()", APP_JS)
        self.assertIn("if (r.status === 403) {", APP_JS)

    def test_volumes_loader_detects_403(self):
        self.assertIn("async function _loadVolumesTab()", APP_JS)
        self.assertIn("if (r.status === 403) {", APP_JS)

    def test_dead_non_admin_branch_removed(self):
        self.assertNotIn("An administrator can install it from this screen.", APP_JS)

    def test_admin_required_pill_and_status(self):
        self.assertIn("_setEnginePill(body, 'Admin required', 'offline')", APP_JS)
        self.assertIn("Administrator access is required to view Docker resources.", APP_JS)


if __name__ == "__main__":
    unittest.main()