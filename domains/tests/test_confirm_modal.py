#!/usr/bin/env python3
"""Regression guard for ethos-packages#295.

``deleteRoute()`` used the native ``window.confirm``: unstyled, page-blocking
and inconsistent with the rest of Package Center. The package-ui contract
(``.github/skills/package-ui/SKILL.md``, decision #194) requires
``ctx.modal.confirm`` (the shared EthOS unified-confirm dialog, testid
``unified-confirm-dialog``) for every confirm. This test pins that no native
confirm remains and that the destructive call site goes through the shared
modal helper. Pattern: ``ethos-antivirus/tests/test_confirm_modal.py`` (#277).
"""
from __future__ import annotations
import re
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class ConfirmModalGuard(unittest.TestCase):
    def test_no_native_window_confirm(self):
        # AC1: no window.confirm left in the module — the shared modal is the
        # only confirm path (a fallback would reintroduce the native dialog).
        self.assertNotIn(
            "window.confirm",
            APP_JS,
            "domains must use ctx.modal.confirm, not native window.confirm (#295)",
        )

    def test_shared_modal_helper_wired_to_ctx(self):
        # AC3: the helper must call the core-provided ctx.modal.confirm
        # (object form → unified-confirm dialog with onConfirm/onCancel).
        self.assertIn("ctx.modal.confirm(", APP_JS)
        self.assertIn("onConfirm: () => resolve(true)", APP_JS)
        self.assertIn("onCancel: () => resolve(false)", APP_JS)

    def test_delete_route_uses_confirm_dialog(self):
        # AC2: deleteRoute gates on confirmDialog(...) before acting; cancel
        # keeps the route, confirm performs the delete as before.
        handler = re.search(
            r"async function deleteRoute\(routeId\) \{(.*?)\n    \}",
            APP_JS,
            re.S,
        )
        self.assertIsNotNone(handler, "deleteRoute handler not found")
        if handler is None:  # pragma: no cover
            return
        body = handler.group(1)
        self.assertIn("await confirmDialog(ctx,", body)
        self.assertIn("if (!ok) return;", body)
        self.assertIn("api/routes/delete", body)


if __name__ == "__main__":
    unittest.main()