#!/usr/bin/env python3
"""Regression guard for ethos-packages#298 (staging checkbox poll reset).

``renderSettings()`` runs on every ``loadState(true)`` poll (15s, any tab) and
used to unconditionally write ``checked = !!settings.staging`` on the staging
checkbox. Ticking "Use the Let's Encrypt staging CA" and pausing before Save
made the tick vanish within 15s with no feedback — the email field was already
guarded (``document.activeElement !== email``), the checkbox was not.

The fix keeps a local tick until it is saved:

  • ``state.settingsDirty`` starts false; the staging checkbox's ``change``
    listener sets it true;
  • ``renderSettings()`` only overwrites ``checked`` while not dirty, and the
    warning callout follows the checkbox state the user actually sees;
  • a successful save clears ``settingsDirty`` so the server value wins again.

Static pins on ``frontend/app.js`` (the repo's package-guard pattern, same as
``test_sort_toggle.py`` for #197).

    python3 -m unittest discover -s domains/tests -v
"""

from __future__ import annotations

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class StagingGuardStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_state_has_settings_dirty_flag(self):
        self.assertIn("settingsDirty: false", self.source)

    def test_staging_change_listener_marks_dirty(self):
        # The staging checkbox sets the dirty flag on change, before any poll.
        self.assertIn(
            "settingsForm.querySelector('[name=\"staging\"]').addEventListener('change'",
            self.source,
        )
        self.assertIn("state.settingsDirty = true;", self.source)

    def test_render_settings_guarded_by_dirty_flag(self):
        # renderSettings must not overwrite the checkbox while dirty.
        self.assertIn("if (!state.settingsDirty) stagingBox.checked = !!settings.staging;", self.source)
        # The old unguarded write is gone.
        self.assertNotIn(
            "settingsForm.querySelector('[name=\"staging\"]').checked = !!settings.staging;",
            self.source,
        )

    def test_warning_callout_follows_local_checkbox(self):
        # AC1: the callout stays in sync with the checkbox state the user set.
        self.assertIn("$('[data-staging-warning]').hidden = !stagingBox.checked;", self.source)

    def test_save_clears_dirty_flag(self):
        # AC2: after a successful save the server value wins again.
        self.assertIn("state.settingsDirty = false;", self.source)


if __name__ == "__main__":
    unittest.main()