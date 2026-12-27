#!/usr/bin/env python3
"""Static guard for download-manager NZB queue integration (ethos-packages#420).

Validates that the native UI contains the required data-testid hooks and that
the uploadNzb() implementation follows the contract described in #260 / #419:

* add form exposes dm-add-nzb input, dm-upload-nzb button and dm-nzb-errors box
* queue rows render dm-task-kind-nzb-{id} with a tooltip containing file/segment counts
* uploadNzb() calls ctx.apiFetch('/api/downloads/tasks/nzb'), stores per-file errors
  in state.nzbErrors and refreshes the view.

Pattern: package static tests like test_download_manager_responsive.py.
"""
from __future__ import annotations
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DownloadManagerNzbUiTests(unittest.TestCase):
    def test_add_form_has_nzb_file_input(self):
        self.assertIn('data-testid="dm-add-nzb"', APP_JS)

    def test_add_form_has_upload_nzb_button(self):
        self.assertIn('data-testid="dm-upload-nzb"', APP_JS)

    def test_add_form_has_errors_box(self):
        self.assertIn('data-testid="dm-nzb-errors"', APP_JS)

    def test_queue_row_has_nzb_kind_tag(self):
        # The tag is rendered with a dynamic id, check the template fragment
        self.assertIn('data-testid="dm-task-kind-nzb-${escAttr(task.id)}"', APP_JS)

    def test_nzb_tooltip_contains_file_and_segment_counts(self):
        # Tooltip title includes file_count / segment_count metadata
        self.assertIn('Usenet (NZB) — ${Number(nzbInfo.file_count || 0)} files · ${Number(nzbInfo.segment_count || 0)} segments', APP_JS)

    def test_upload_nzb_function_exists(self):
        self.assertIn('async function uploadNzb()', APP_JS)

    def test_upload_nzb_uses_api_fetch_endpoint(self):
        self.assertIn("ctx.apiFetch(`/api/downloads/tasks/nzb", APP_JS)

    def test_upload_nzb_handles_errors_array(self):
        self.assertIn('const errors = Array.isArray(body.errors) ? body.errors : []', APP_JS)

    def test_upload_nzb_updates_state_nzb_errors(self):
        self.assertIn('state.nzbErrors = errors.map((e) => `${e?.file || \'unknown\'}: ${e?.error || \'parse failed\'}`)', APP_JS)

    def test_upload_nzb_refreshes_view_after_success(self):
        self.assertIn('await refresh();', APP_JS)

    def test_upload_nzb_is_wired_to_button_action(self):
        # The action dispatcher should call uploadNzb()
        self.assertIn("if (name === 'upload-nzb') { uploadNzb(); return; }", APP_JS)


if __name__ == "__main__":
    unittest.main()