#!/usr/bin/env python3
"""Static guard for ethos-packages#272 (reader Escape two-step behaviour).

The reader overlay binds ``Escape`` to close the whole reading session. The
EPUB TOC popover (``.bk-toc``) is a child of that overlay, so one Escape used
to discard both the popover and the reader at once. Since #272 the keydown
handler removes the TOC panel first and only calls ``closeReader()`` when no
popover is open. Same static-assertion layer as ``test_books_responsive.py``
(#173) and ``test_mobile_p3.py``.
"""
from __future__ import annotations
import re
import unittest
from pathlib import Path

APP_JS = (Path(__file__).resolve().parent.parent / "frontend" / "app.js").read_text(encoding="utf-8")


def _reader_keydown_handler() -> str:
    """Return the body of the reader overlay's keydown listener."""
    for match in re.finditer(
        r"overlay\.addEventListener\('keydown', \(event\) => \{(.*?)\}\);",
        APP_JS,
        re.S,
    ):
        if "closeReader()" in match.group(1):
            return match.group(1)
    raise AssertionError("reader overlay keydown handler not found in app.js")


class BooksEscapeTocTests(unittest.TestCase):
    def test_escape_removes_toc_before_closing_reader(self):
        handler = _reader_keydown_handler()
        self.assertIn(".bk-toc", handler)
        toc_pos = handler.index(".bk-toc")
        close_pos = handler.index("closeReader()")
        # The TOC branch must be checked first and return before closeReader().
        self.assertLess(toc_pos, close_pos)
        self.assertIn("return", handler[toc_pos:close_pos])

    def test_escape_without_toc_still_closes_reader(self):
        handler = _reader_keydown_handler()
        self.assertIn("closeReader()", handler)


if __name__ == "__main__":
    unittest.main()