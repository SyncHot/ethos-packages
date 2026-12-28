"""Guard: AGENTS.md keeps its mandatory worker-facing sections (#439).

Every session that works in this repo is steered by the mandatory sections of
``AGENTS.md`` — the ticket workflow, host-dependency policy, logging, the
Notification Center and the native package UI shell. A docs edit that drops or
renames one of those headings silently removes rules the whole worker queue
relies on (QA #438 confirmed no such test existed).

This test asserts each required ``##`` heading is still present. Matching is
done on normalised heading text (lowercase, collapsed whitespace, leading
``#`` stripped) with substring tolerance, so formatting noise — extra spaces,
case, an appended em-dash note — does not break it, while removing or renaming
a section does (acceptance criterion 2).

Run: python3 -m unittest discover -s tests   (from the repo root, as CI does)
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AGENTS_MD = ROOT / "AGENTS.md"

# The mandatory sections every worker session is steered by. Kept as the exact
# current heading text; normalisation below tolerates formatting noise only.
REQUIRED_SECTIONS = [
    "Ticket workflow & QA (mandatory)",
    "Host dependencies (mandatory)",
    "Logging (mandatory)",
    "Notifications (mandatory)",
    "Native package UI shell (mandatory)",
]


def _normalise(heading: str) -> str:
    """Lowercase, strip leading '#' and collapse whitespace."""
    text = heading.lstrip("#").strip().lower()
    return re.sub(r"\s+", " ", text)


class AgentsMdSectionsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = AGENTS_MD.read_text(encoding="utf-8")
        # Every level-2 heading, normalised.
        cls.headings = [
            _normalise(m.group(0))
            for m in re.finditer(r"^## .*$", cls.text, flags=re.MULTILINE)
        ]

    def test_agents_md_exists(self):
        self.assertTrue(AGENTS_MD.is_file(), f"missing {AGENTS_MD}")

    def test_required_sections_present(self):
        missing = []
        for required in REQUIRED_SECTIONS:
            needle = _normalise(required)
            if not any(needle in heading for heading in self.headings):
                missing.append(required)
        self.assertEqual(
            missing, [],
            "AGENTS.md is missing mandatory section(s): " + ", ".join(missing),
        )

    def test_no_duplicate_required_heading(self):
        # Two headings with the same normalised name would make the guard
        # ambiguous — flag it instead of silently passing on the first match.
        seen: dict[str, int] = {}
        for required in REQUIRED_SECTIONS:
            needle = _normalise(required)
            hits = sum(1 for heading in self.headings if needle in heading)
            seen[required] = hits
        duplicates = [name for name, hits in seen.items() if hits > 1]
        self.assertEqual(duplicates, [], f"duplicate mandatory heading(s): {duplicates}")


if __name__ == "__main__":
    unittest.main()
