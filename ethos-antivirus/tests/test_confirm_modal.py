"""Regression guard for ethos-packages#277.

The destructive actions — quarantine "Delete all" and logs "Clear log" — used
native ``window.confirm``: unstyled, page-blocking and inconsistent with the
rest of Package Center. The package-ui contract (``.github/skills/package-ui/
SKILL.md``) requires ``ctx.modal.confirm`` (the shared EthOS unified-confirm
dialog, testid ``unified-confirm-dialog``) for every confirm. This test pins
that no native confirm remains and that both destructive call sites go through
the shared modal helper.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class ConfirmModalGuard(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_no_native_window_confirm(self):
        # AC3: no window.confirm left in the module (the shared modal is the
        # only confirm path; a fallback would reintroduce the native dialog).
        self.assertNotIn(
            "window.confirm",
            self.source,
            "ethos-antivirus must use ctx.modal.confirm, not native window.confirm (#277)",
        )

    def test_shared_modal_helper_wired_to_ctx(self):
        # The helper must call the core-provided ctx.modal.confirm (object form
        # → unified-confirm dialog with onConfirm/onCancel callbacks).
        self.assertIn("ctx.modal.confirm(", self.source)
        self.assertIn("onConfirm: () => resolve(true)", self.source)
        self.assertIn("onCancel: () => resolve(false)", self.source)

    def test_destructive_actions_use_confirm_dialog(self):
        # Both destructive handlers gate on confirmDialog(...) before acting.
        quarantine = re.search(
            r"quarantineClear\.addEventListener\('click', async \(\) => \{(.*?)\n    \}\);",
            self.source,
            re.S,
        )
        logs = re.search(
            r"logsClear\.addEventListener\('click', async \(\) => \{(.*?)\n    \}\);",
            self.source,
            re.S,
        )
        self.assertIsNotNone(quarantine, "quarantineClear handler not found")
        self.assertIsNotNone(logs, "logsClear handler not found")
        if quarantine is None or logs is None:  # pragma: no cover
            return
        self.assertIn("await confirmDialog(", quarantine.group(1))
        self.assertIn("if (!ok) return;", quarantine.group(1))
        self.assertIn("api/quarantine/clear", quarantine.group(1))
        self.assertIn("await confirmDialog(", logs.group(1))
        self.assertIn("if (!ok) return;", logs.group(1))
        self.assertIn("api/logs/clear", logs.group(1))


if __name__ == "__main__":
    unittest.main()