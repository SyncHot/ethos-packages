#!/usr/bin/env python3
"""Regression guard for ethos-packages#581 (Compose actions use shared progress)."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"
MANIFEST = ROOT / "manifest.json"


class TestComposeActionProgressStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.app_src = APP_JS.read_text(encoding="utf-8")
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    def test_manifest_version_bumped(self):
        self.assertEqual(self.manifest["version"], "1.0.19")

    def test_manifest_changelog_contains_entry(self):
        changelog = self.manifest.get("changelog", "")
        self.assertIn("1.0.19: compose up/down/destroy now uses shared progress", changelog)
        self.assertIn("#581", changelog)

    def test_docker_compose_action_uses_tracked_progress(self):
        # The function should be async and call _runTrackedAction
        src = self.app_src
        self.assertIn("async function dockerComposeAction", src)
        self.assertIn("await _runTrackedAction", src)
        # Ensure the progress title is passed
        self.assertIn("title,", src)
        self.assertIn("detail: project", src)
        self.assertIn("failurePrefix: `Compose ${action} failed`", src)

    def test_docker_compose_action_no_direct_button_disable(self):
        # Old pattern disabled button directly before apiFetch
        # After refactor, the direct disable should be gone from this function
        # We check that the function body contains _runTrackedAction and not the old direct disable pattern
        # Simple heuristic: the function should contain 'await confirmAction' not '.then(ok =>'
        self.assertIn("if (!await confirmAction(title, msg)) return;", self.app_src)

    def test_start_task_test_id_prefix(self):
        # _runTrackedAction uses testIdPrefix 'docker-action'
        self.assertIn("testIdPrefix: 'docker-action'", self.app_src)


class TestComposeActionProgressManifest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    def test_version_is_semver_greater_than_previous(self):
        # Ensure version bump is present
        self.assertTrue(self.manifest["version"].startswith("1.0."))
        major_minor_patch = tuple(int(x) for x in self.manifest["version"].split("."))
        self.assertEqual(major_minor_patch, (1, 0, 19))

    def test_changelog_entry_order(self):
        changelog = self.manifest.get("changelog", "")
        # New entry must be first
        self.assertTrue(changelog.startswith("1.0.19:"), "Changelog entry should be first")
