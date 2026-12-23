#!/usr/bin/env python3
"""Regression guard for ethos-packages#120 (audit #23 F-02).

The Photos app documents CSP-safe ``data-action`` delegation as its event
pattern (ethos-nas#30), but three inline ``on*=`` handlers survived the
#250–#254 module extraction:

* ``onerror="_psThumbError(this)"``  — frontend/grid.js, frontend/moments.js
* ``onkeydown="_gridKeyNav(event)"`` — frontend/shell.js (#ps-grid)

Under a strict CSP without ``'unsafe-inline'`` these silently no-op (the
thumbnail-error fallback and grid keyboard navigation break). They were
converted to the delegation pattern:

* failing thumbnails carry a ``data-thumb-error`` marker and are picked up by
  a document-level ``error`` listener in the CAPTURE phase (``error`` does not
  bubble) wired in ``_psInstallDelegation()``;
* grid keyboard navigation is a document-level ``keydown`` listener filtered
  to ``closest('#ps-grid')`` — the grid re-renders through innerHTML, so a
  per-element listener would be lost on every shell paint;
* ``_gridKeyNav`` and ``_psThumbError`` are registered in the ``_PS_ACTIONS``
  allowlist.

Static pins on the source — the same layer as the other package guards.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FRONTEND = REPO / "ethos-photos" / "frontend"
APP_JS = FRONTEND / "app.js"

# Inline event-handler attributes in markup/template strings. Matches the
# attribute form only (`` on*=`` followed by a quote), not identifiers such as
# ``data-action=`` or JS like ``addEventListener``.
INLINE_HANDLER_RE = re.compile(r"""\son[a-z]+\s*=\s*["']""", re.IGNORECASE)


class TestPhotosCspHandlers(unittest.TestCase):
    """No inline on*= handlers under frontend/; delegation wiring pinned."""

    def test_no_inline_on_handlers(self) -> None:
        offenders = []
        for path in sorted(FRONTEND.rglob("*.js")):
            text = path.read_text(encoding="utf-8")
            for lineno, line in enumerate(text.splitlines(), 1):
                # Skip pure comments — the guard is about shipped markup.
                if line.lstrip().startswith(("//", "*", "/*")):
                    continue
                if INLINE_HANDLER_RE.search(line):
                    offenders.append(f"{path.relative_to(REPO)}:{lineno}")
        self.assertEqual(
            offenders,
            [],
            "inline on*= handlers are CSP-unsafe (ethos-packages#120); "
            "use data-action delegation or an attached listener",
        )

    def test_thumb_error_marker_and_capture_delegation(self) -> None:
        grid = (FRONTEND / "grid.js").read_text(encoding="utf-8")
        moments = (FRONTEND / "moments.js").read_text(encoding="utf-8")
        app = APP_JS.read_text(encoding="utf-8")
        self.assertIn("data-thumb-error", grid)
        self.assertIn("data-thumb-error", moments)
        # The delegated error listener must run in the capture phase.
        self.assertRegex(
            app,
            r"addEventListener\(\s*'error'[\s\S]{0,400}?,\s*true\s*\)",
            "thumbnail-error delegation needs a capture-phase listener "
            "('error' does not bubble)",
        )

    def test_grid_keynav_delegated_to_document(self) -> None:
        shell = (FRONTEND / "shell.js").read_text(encoding="utf-8")
        app = APP_JS.read_text(encoding="utf-8")
        self.assertNotIn("onkeydown", shell)
        self.assertRegex(
            app,
            r"addEventListener\(\s*'keydown'[\s\S]{0,400}?closest\('#ps-grid'\)",
            "grid keyboard nav must stay delegated to the document and "
            "filtered to #ps-grid (the grid re-renders via innerHTML)",
        )

    def test_actions_registered_in_allowlist(self) -> None:
        app = APP_JS.read_text(encoding="utf-8")
        self.assertIn("_PS_ACTIONS._psThumbError", app)
        self.assertIn("_PS_ACTIONS._gridKeyNav", app)
        # Both handlers must be registered from the host after the grid module
        # is created (the allowlist is populated in _initSubmodules).
        self.assertRegex(
            app,
            r"'_gridKeyNav'[\s\S]{0,300}?_PS_ACTIONS\[k\]\s*=\s*_host\[k\]",
        )


if __name__ == "__main__":
    unittest.main()
