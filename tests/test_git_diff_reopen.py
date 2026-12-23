#!/usr/bin/env python3
"""Regression guard for ethos-packages#132 (audit #17 F-01).

After the Git Diff window was closed, the package module stayed loaded and
``liveApi`` kept pointing at the detached DOM. The next
``window.openGitDiffFor(repo, path, side)`` call (the bridge used by the Code
Editor's Source Control panel) took the ``liveApi.open(...)`` fast path and
wrote into invisible nodes — the window never reopened and no feedback was
shown, breaking the advertised open → close → editor-handoff flow.

The fix adds ``_isMounted()`` (``liveApi`` + ``els.repoInput`` still attached
to the document) and makes ``openGitDiffFor()`` fall back to
``window.__gitDiffRequest`` + ``window.openApp('git-diff')`` (core alias
``git-diff → pkg-ethos-git-diff``) whenever the window is not mounted,
dropping the stale references first. The relaunch imports a *fresh* module
instance (package-windows.js builds a new blob URL per open), so the request
must travel through the global ``__gitDiffRequest`` that ``render()`` consumes
on the new DOM — module-level state like ``pendingOpen`` would not survive.

Static pins on the source — the same layer as the other package guards
(pattern: ``test_photos_error_state.py``).
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-git-diff" / "frontend" / "app.js"
MANIFEST = REPO / "ethos-git-diff" / "manifest.json"


class TestGitDiffReopen(unittest.TestCase):
    """Static pins: mount detection, fallback relaunch, no stale liveApi."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_is_mounted_helper_checks_attached_dom(self) -> None:
        # The helper must exist and verify the cached DOM node is still in the
        # document — closing a window only detaches it (winEl.remove()).
        self.assertIn("function _isMounted()", self.source)
        self.assertRegex(
            self.source,
            r"function _isMounted\(\) \{[\s\S]*?document\.contains\(els\.repoInput\)",
            "_isMounted() must check document.contains(els.repoInput) (#132)",
        )

    def test_open_git_diff_for_uses_mount_check_not_raw_liveapi(self) -> None:
        # The fast path must gate on _isMounted(), never on bare `liveApi` —
        # a stale liveApi after close was the bug.
        self.assertIn("if (_isMounted()) { liveApi.open(repo, path, side); return; }", self.source)
        self.assertNotIn(
            "if (liveApi) { liveApi.open(repo, path, side); return; }",
            self.source,
            "openGitDiffFor() must not take the fast path on a stale liveApi (#132)",
        )

    def test_fallback_drops_stale_refs_and_relaunches(self) -> None:
        # Fallback: clear liveApi/els, queue the request on the global bridge
        # and relaunch through the core alias so render() consumes it on the
        # fresh DOM (a new module instance per open — pendingOpen would not
        # survive the relaunch).
        self.assertRegex(
            self.source,
            r"liveApi = null;\s*\n\s*els = \{\};\s*\n\s*window\.__gitDiffRequest = \{ repo, path, side \};\s*\n\s*window\.openApp\('git-diff'\);",
            "fallback must drop stale refs, queue __gitDiffRequest and relaunch via openApp('git-diff') (#132)",
        )

    def test_render_consumes_global_request_on_fresh_dom(self) -> None:
        # render() reads window.__gitDiffRequest before rendering and applies
        # it through the fresh liveApi — the channel the fallback relies on.
        self.assertIn("const request = window.__gitDiffRequest || null;", self.source)
        self.assertRegex(
            self.source,
            r"if \(request && liveApi\) \{",
            "render() must apply the queued request after the fresh DOM is mounted (#132)",
        )

    def test_core_alias_for_relaunch_exists(self) -> None:
        # The relaunch target `git-diff` must resolve to the package window in
        # the core alias table (ethos-nas frontend/static/package-windows.js).
        core = REPO.parent / "ethos-nas" / "frontend" / "static" / "package-windows.js"
        if core.exists():  # sibling checkout — skip when absent (CI runs repo-only)
            self.assertIn("'git-diff': 'pkg-ethos-git-diff'", core.read_text(encoding="utf-8"))


class TestGitDiffVersionBump(unittest.TestCase):
    """AC3: version bumped and changelog mentions the fix."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    def test_version_above_1_0_2(self) -> None:
        version = self.manifest.get("version", "0")
        parts = [int(p) for p in version.split(".")]
        self.assertGreaterEqual(parts, [1, 0, 4], f"expected >= 1.0.4, got {version}")

    def test_changelog_mentions_reopen_fix(self) -> None:
        changelog = str(self.manifest.get("changelog", ""))
        self.assertIn("1.0.4", changelog)
        self.assertRegex(changelog.lower(), r"reopen|closed window|handoff")


if __name__ == "__main__":
    unittest.main()
