#!/usr/bin/env python3
"""Static guard for ethos-packages#145 (audit #14 F-03).

``STATUS_META`` in ``frontend/app.js`` used to carry hard-coded hex colours
(``dot: '#22c55e'``, ``badge: 'badge-green'``, …) that no code path ever read
— the status chip colour comes from ``_statusTone()`` → ``--dk-*`` tokens and
only ``meta.label`` is consumed by ``_containerRow()``. The dead literals
violated the package-theme rule "no raw colors" and invited future misuse, so
they were removed. This guard keeps them out: no hex colour literals and no
``dot``/``badge`` fields may come back into the status metadata. Same static-
assertion layer as ``test_docker_responsive.py``.
"""
from __future__ import annotations
import re
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


class DockerStatusMetaTests(unittest.TestCase):
    def _status_meta_block(self) -> str:
        match = re.search(r"const STATUS_META = \{(.*?)\};", APP_JS, re.DOTALL)
        if match is None:
            self.fail("STATUS_META map not found")
        return match.group(1)

    def test_status_meta_has_no_dead_color_fields(self):
        # The STATUS_META block must be label-only — no dot/badge fields.
        block = self._status_meta_block()
        self.assertNotIn("dot:", block)
        self.assertNotIn("badge:", block)

    def test_no_hard_coded_hex_literals_in_status_meta(self):
        self.assertIsNone(
            re.search(r"#[0-9a-fA-F]{3,8}\b", self._status_meta_block()),
            "hard-coded hex colour literal inside STATUS_META",
        )

    def test_status_meta_still_provides_labels(self):
        # The cleanup must not change rendering: labels stay for every status.
        for status in ("running", "exited", "paused", "restarting", "created"):
            self.assertRegex(APP_JS, rf"{status}:\s*\{{\s*label:")

    def test_status_chip_still_renders_via_tokens(self):
        # Rendering path unchanged: chip class from _statusTone(), text = meta.label.
        self.assertIn("${_statusTone(c.status)}", APP_JS)
        self.assertIn("${escapeHtml(meta.label)}", APP_JS)


if __name__ == "__main__":
    unittest.main()
