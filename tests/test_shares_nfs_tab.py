#!/usr/bin/env python3
"""Regression guard for ethos-packages#146 (NFS exports tab in ethos-shares).

The NFS export UI used to live only in the core Storage app. This package now
ships an "NFS exports" view that talks exclusively to the admin-only
``/api/shares/nfs*`` endpoints: list + host status, add/edit (modal form with
comma-separated clients), enable/disable toggle, delete, and one-click server
installation when ``nfs-kernel-server`` is missing.

Static pins on the source — the same layer as the other package guards.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_JS = REPO / "ethos-shares" / "frontend" / "app-shell.js"
MANIFEST = REPO / "ethos-shares" / "manifest.json"


class TestSharesNfsTab(unittest.TestCase):
    """Static pins: NFS view wiring, endpoints, manifest dependency."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))

    def test_nfs_view_registered(self) -> None:
        self.assertIn("nfs: 'NFS exports'", self.source)
        self.assertIn("else if (state.view === 'nfs') renderNfs();", self.source)

    def test_uses_only_core_nfs_endpoints(self) -> None:
        # The package must not implement NFS itself — core owns the API (#146).
        self.assertIn("await api(ctx, '/api/shares/nfs')", self.source)
        self.assertIn("`/api/shares/nfs/${encodeURIComponent(id)}`", self.source)
        self.assertIn("'/api/shares/nfs/install-server'", self.source)
        self.assertIn("method: 'POST', headers: { 'Content-Type': 'application/json' },\n"
                      "                            body: JSON.stringify({ path: String(values.path).trim(), clients })",
                      self.source)

    def test_load_state_machine_for_nfs(self) -> None:
        # Same discipline as shares/accounts (#114): no misleading empty state.
        self.assertIn("nfsState: 'idle', nfsLoaded: false, nfsError: ''", self.source)
        self.assertIn("state.nfsState = 'ready'; state.nfsLoaded = true;", self.source)
        self.assertIn("? errorCard(state.nfsError, 'nfs-error-card')", self.source)
        # loadNfs never throws — callers read state.nfsState.
        self.assertIn("// Never throws: the NFS view shows a retryable error card instead (#146).",
                      self.source)

    def test_crud_actions_present(self) -> None:
        for action in ("add-nfs", "edit-nfs", "toggle-nfs", "delete-nfs", "install-nfs"):
            self.assertIn(f"action === '{action}'", self.source, f"missing click handler {action}")
        # Errors are logged without secrets and surfaced in the UI.
        self.assertIn("ctx.log('error', 'Could not load NFS exports'", self.source)
        self.assertIn("setError(error.message); return false;", self.source)

    def test_manifest_declares_nfs_dependency(self) -> None:
        self.assertEqual(self.manifest["system_requires"], ["samba", "nfs-kernel-server"])
        self.assertIn("NFS", self.manifest["description"])
        self.assertIn("1.4.0:", self.manifest["changelog"])
        self.assertIn("#146", self.manifest["changelog"])

    def test_version_bumped(self) -> None:
        # Package Center only offers updates when the version moves (#146).
        self.assertGreaterEqual(tuple(int(p) for p in self.manifest["version"].split(".")), (1, 4, 0))


if __name__ == "__main__":
    unittest.main()
