"""Guard for #299 — audit #8 finding F-01.

The Overview "How it works" panel used to always render the primary CTA
"Create your first backup", even when the user already had destinations or
schedules — misleading wording that also duplicated "+ New backup" in the
Destinations toolbar (same ``data-action="new-schedule"``).

Static guard in the repo's package-guard style (see test_schedule_toggle.py):
renderOverview() computes ``hasBackups`` from the overview payload and emits
the first-backup CTA only in the empty state. Both states are asserted:

* empty state  — no targets and no schedules → the "first backup" CTA renders;
* existing     — targets or schedules present → the CTA is suppressed and the
  toolbar "+ New backup" remains the only primary action.
"""
import unittest
from pathlib import Path

PKG = Path(__file__).resolve().parents[1]


class TestOverviewFirstBackupCta(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = (PKG / "frontend" / "app.js").read_text(encoding="utf-8")

    # ── the guard variable covers both signals ────────────────────────────
    def test_has_backups_guard_considers_targets_and_schedules(self):
        self.assertIn(
            "const hasBackups = targets.length > 0 || (summary.schedules ?? 0) > 0;",
            self.app,
        )

    # ── empty state: CTA present, guarded by hasBackups ───────────────────
    def test_first_backup_cta_renders_only_when_no_backups_exist(self):
        # The CTA row is the false-branch of a hasBackups ternary …
        self.assertIn(
            "${hasBackups ? '' : `<div class=\"bm-row\" style=\"margin-top:12px\">\n"
            "                    <button class=\"bm-btn primary\" type=\"button\" "
            "data-action=\"new-schedule\">Create your first backup</button>\n"
            "                </div>`}",
            self.app,
        )
        # … and that is its only occurrence: it is never rendered unconditionally.
        self.assertEqual(self.app.count("Create your first backup"), 1)

    # ── existing state: toolbar CTA stays the primary action ──────────────
    def test_new_backup_toolbar_button_is_unguarded(self):
        # "+ New backup" in the Destinations toolbar keeps rendering in both
        # states, so suppressing the panel CTA never removes the action.
        self.assertIn(
            '<button class="bm-btn primary" type="button" data-action="new-schedule">'
            "+ New backup</button>",
            self.app,
        )


if __name__ == "__main__":
    unittest.main()