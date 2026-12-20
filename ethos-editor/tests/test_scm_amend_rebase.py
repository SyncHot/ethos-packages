#!/usr/bin/env python3
"""SCM amend & rebase UI for the Code Editor (ethos-packages#59).

Static wiring checks against frontend/app.js — the amend checkbox in the
commit area, the rebase banner/abort flow and the "Rebase onto branch…"
menu action. The backend contract (POST /git/commit with amend, POST
/git/rebase, POST /git/rebase/abort, /git/status rebase_in_progress) is
covered by ethos-nas tests/test_editor.py on the QA VM gate.
"""

import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "frontend", "app.js")


def _read_app():
    with open(APP, encoding="utf-8") as handle:
        return handle.read()


class ScmAmendRebaseWiringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = _read_app()

    def test_amend_checkbox_is_in_the_commit_area(self):
        self.assertIn('data-testid="ed-commit-amend"', self.source)
        # The checkbox lives inside the .ed-scm-commit block, before the button.
        commit_block = re.search(
            r'<div class="ed-scm-commit">(.*?)</div>', self.source, re.DOTALL
        )
        if commit_block is None:
            self.fail("ed-scm-commit block not found")
        block = commit_block.group(1)
        self.assertIn("ed-commit-amend", block)
        self.assertLess(block.find("ed-commit-amend"), block.find("ed-commit\""))

    def test_rebase_banner_container_exists(self):
        self.assertIn('data-testid="ed-scm-rebase-warn"', self.source)

    def test_rebase_functions_exist(self):
        for needle in (
            "async function _scmRebaseBranch(proj)",
            "async function _scmRebaseAbort(proj)",
            "_scmRebaseBranch(proj)",
            "_scmRebaseAbort(proj)",
        ):
            self.assertIn(needle, self.source, f"missing {needle}")

    def test_more_menu_offers_rebase_and_abort(self):
        self.assertIn("'⎇ Rebase onto branch…'", self.source)
        self.assertIn("'✕ Abort rebase'", self.source)
        # Abort rebase only shows while a rebase is in progress.
        self.assertRegex(
            self.source,
            r"status\.rebase_in_progress.*?Abort rebase",
        )

    def test_commit_sends_amend_and_tolerates_empty_message(self):
        match = re.search(
            r"^async function _scmCommit\(proj\).*?^\}", self.source,
            re.MULTILINE | re.DOTALL,
        )
        if match is None:
            self.fail("_scmCommit not found")
        body = match.group(0)
        self.assertIn("ed-commit-amend", body, "commit does not read the amend checkbox")
        self.assertIn("amend", body, "commit body does not send amend")
        # Empty message must be allowed when amending (backend recycles HEAD's
        # message / folds staged changes).
        self.assertRegex(body, r"!msg && !amend")
        # After a successful commit the amend toggle resets.
        self.assertIn("checked = false", body)

    def test_render_reflects_rebase_state(self):
        match = re.search(
            r"^async function _renderScmView\(proj, status\).*?^\}",
            self.source, re.MULTILINE | re.DOTALL,
        )
        if match is None:
            self.fail("_renderScmView not found")
        body = match.group(0)
        self.assertIn("rebase_in_progress", body, "render ignores rebase state")
        self.assertIn("ed-scm-rebase-warn", body)
        # Amend is disabled while a rebase is stopped.
        self.assertRegex(body, r"amendEl\.disabled = !!status\.rebase_in_progress")

    def test_rebase_uses_existing_git_api_helper(self):
        match = re.search(
            r"^async function _scmRebaseBranch\(proj\).*?^\}",
            self.source, re.MULTILINE | re.DOTALL,
        )
        if match is None:
            self.fail("_scmRebaseBranch not found")
        body = match.group(0)
        # No bespoke fetch/shell-out: branches via /git/branches, rebase via
        # the shared _scmGitApi helper (POST /api/editor/git/rebase {onto}).
        self.assertIn("/git/branches", body)
        self.assertIn("_scmGitApi(proj, 'rebase', { onto:", body)
        self.assertIn("rebase_in_progress", body, "rebase does not guard against a stopped rebase")

    def test_rebase_abort_uses_shared_helper(self):
        match = re.search(
            r"^async function _scmRebaseAbort\(proj\).*?^\}",
            self.source, re.MULTILINE | re.DOTALL,
        )
        if match is None:
            self.fail("_scmRebaseAbort not found")
        body = match.group(0)
        self.assertIn("_scmGitApi(proj, 'rebase/abort', {})", body)


if __name__ == "__main__":
    unittest.main()
