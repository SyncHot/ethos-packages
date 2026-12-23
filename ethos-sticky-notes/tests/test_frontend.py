"""Frontend guard tests for the Sticky Notes package (#113).

The delete flow must be guarded: clicking the × button without confirming
must never send DELETE. The confirm dialog goes through the core's shared
modal (`ctx.modal.confirm`, ethos-music pattern) with a window.confirm
fallback for older cores — packages never hand-roll their own dialog.

Run from the repository root:

    python -m unittest discover -s ethos-sticky-notes/tests -v

The behavioral checks extract `confirmAction` and `deleteNote` from
frontend/app.js and run them under node with stubbed dependencies (same
pattern as ethos-editor/tests/test_frontend.py); they skip when node is
unavailable.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "frontend", "app.js")


def _read_app():
    with open(APP, encoding="utf-8") as handle:
        return handle.read()


def _extract(source, header):
    """Return one top-level (4-space indented) function body by header."""
    match = re.search(
        r"^([ \t]*)" + re.escape(header) + r".*?^\1\}",
        source,
        re.MULTILINE | re.DOTALL,
    )
    if not match:
        raise AssertionError(f"{header} not found in app.js")
    return match.group(0)


class DeleteConfirmStaticTests(unittest.TestCase):
    def test_delete_note_is_gated_by_confirm(self):
        source = _read_app()
        body = _extract(source, "async function deleteNote(id) {")
        confirm_at = body.find("await confirmAction(")
        delete_at = body.find("method: 'DELETE'")
        self.assertNotEqual(confirm_at, -1, "deleteNote no longer confirms")
        self.assertNotEqual(delete_at, -1, "deleteNote no longer sends DELETE")
        self.assertLess(confirm_at, delete_at, "confirm must run before DELETE")
        self.assertIn("if (!ok) return;", body, "cancel must abort the delete")

    def test_confirm_action_uses_shared_core_modal(self):
        source = _read_app()
        body = _extract(source, "function confirmAction(")
        self.assertIn("ctx.modal", body)
        self.assertIn("ctx.modal.confirm(", body)
        # Fallback for older cores without ctx.modal — a delete is never silent.
        self.assertIn("window.confirm(", body)

    def test_ribbon_has_no_delete_flow(self):
        # Scope note (#113): the ribbon must stay free of destructive actions;
        # if delete ever lands there it needs the same guard.
        ribbon = os.path.join(ROOT, "frontend", "ribbon.js")
        with open(ribbon, encoding="utf-8") as handle:
            source = handle.read()
        self.assertNotIn('data-action="delete"', source)


@unittest.skipUnless(shutil.which("node"), "node not available")
class DeleteConfirmBehaviorTests(unittest.TestCase):
    """Clicking × and cancelling (or dismissing) must not delete the note."""

    @classmethod
    def setUpClass(cls):
        source = _read_app()
        cls.confirm_src = _extract(source, "function confirmAction(")
        cls.delete_src = _extract(source, "async function deleteNote(id) {")

    def _run(self, scenario):
        script = f"""
const calls = [];
let windowConfirmResult = {scenario["window_confirm"]};
globalThis.window = {{ confirm: () => windowConfirmResult }};
const ctx = {{ modal: {scenario["ctx_modal"]}, log: () => {{}} }};
const noteById = (id) => ({{ id, text: 'hello world' }});
const flushAll = async () => {{}};
const api = async (path, options) => {{ calls.push([path, options.method]); return {{ notes: [] }}; }};
const updateNotes = () => {{}};
const renderView = () => {{}};
const setStatus = () => {{}};
const notify = () => {{}};
const errorText = (error) => String(error);
{self.confirm_src}
{self.delete_src}
(async () => {{
  await deleteNote('n1');
  console.log(JSON.stringify(calls));
}})();
"""
        result = subprocess.run(
            ["node", "-e", script],
            check=False,
            capture_output=True,
            text=True,
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip()

    def test_cancel_does_not_delete(self):
        calls = self._run(
            {
                "ctx_modal": "{ confirm: (opts) => opts.onCancel() }",
                "window_confirm": "true",
            }
        )
        self.assertEqual(calls, "[]", "DELETE sent although the user cancelled")

    def test_close_dismiss_does_not_delete(self):
        # onCancel doubles as the dismiss path; a throwing dialog falls back to
        # window.confirm — dismissed there too must not delete.
        calls = self._run({"ctx_modal": "null", "window_confirm": "false"})
        self.assertEqual(
            calls, "[]", "DELETE sent although window.confirm was dismissed"
        )

    def test_confirm_deletes(self):
        calls = self._run(
            {
                "ctx_modal": "{ confirm: (opts) => opts.onConfirm() }",
                "window_confirm": "false",
            }
        )
        self.assertEqual(calls, '[["/n1","DELETE"]]', "confirm did not send DELETE")

    def test_fallback_window_confirm_deletes(self):
        calls = self._run({"ctx_modal": "null", "window_confirm": "true"})
        self.assertEqual(
            calls, '[["/n1","DELETE"]]', "fallback confirm did not send DELETE"
        )


if __name__ == "__main__":
    unittest.main()
