#!/usr/bin/env python3
"""Regression guard for ethos-packages#189 (typed :focus-visible focus rings).

The UI audit (#162, F3/P3) found six native packages without a typed focus
ring — ethos-docker, ethos-editor, ethos-git-diff, ethos-kanban,
ethos-surveillance and vmm had zero ``:focus-visible`` rules, so keyboard
focus fell back to the unstyled UA outline (low contrast on dark surfaces).
The package-ui/package-theme checklists require "focus rings visible on both
surfaces"; fixes #184/#185 established the pattern this ticket spreads.

The fix adds one scoped catch-all per shell, keyed on the package's own
accent token (defined in both theme blocks, so the ring renders in light and
dark alike)::

    .<prefix>-root :focus-visible { outline: 2px solid var(--<prefix>-accent);
                                    outline-offset: 2px; }

ethos-editor is the one exception to a bare ``outline:none``-free tree: its
inputs suppress the UA outline (pre-existing), and the catch-all above
replaces it — ``.ed-shell :focus-visible`` (0,2,0) outranks the single-class
suppression rules, so keyboard focus always shows the ring.

The skeleton in ``.github/skills/package-ui/SKILL.md`` carries the same rule
so new packages inherit the pattern (AC2).

Static pins only — runs everywhere, no browser needed.

    python3 -m unittest tests.test_packages_focus_visible -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SKILL = REPO / ".github" / "skills" / "package-ui" / "SKILL.md"

# package → (css source, focus-rule regex, accent-token regex, min token defs).
# The accent token must exist in every theme block or the ring silently
# disappears in one of them; --kb-accent is theme-independent by design
# (#130), so kanban needs a single definition.
PACKAGES = {
    "ethos-docker": (
        "ethos-docker/frontend/app.js",
        r"\.dk-root :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--dk-accent\)[^}]*outline-offset:\s*2px",
        r"--dk-accent\s*:", 2,
    ),
    "ethos-editor": (
        "ethos-editor/frontend/app.js",
        r"\.ed-shell :focus-visible[^{]*\{[^}]*outline:\s*2px solid var\(--ed-focus\)[^}]*outline-offset:\s*2px",
        r"--ed-focus\s*:", 2,
    ),
    "ethos-git-diff": (
        "ethos-git-diff/frontend/app.js",
        r"#gdApp :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--gd-accent\)[^}]*outline-offset:\s*2px",
        r"--gd-accent\s*:", 2,
    ),
    "ethos-kanban": (
        "ethos-kanban/frontend/styles.css",
        r"\.kb-root :focus-visible,\s*\.kb-modal :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--kb-accent\)[^}]*outline-offset:\s*2px",
        r"--kb-accent\s*:", 1,
    ),
    "ethos-surveillance": (
        "ethos-surveillance/frontend/app.js",
        r"\.sv-root :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--sv-accent\)[^}]*outline-offset:\s*2px",
        r"--sv-accent\s*:", 2,
    ),
    "vmm": (
        "vmm/frontend/app.js",
        r"\.vmm-root :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--vmm-accent\)[^}]*outline-offset:\s*2px",
        r"--vmm-accent\s*:", 2,
    ),
}

# Packages whose stylesheet must stay free of bare `outline:none` (the audit
# baseline). ethos-editor legitimately suppresses the UA outline on its inputs
# and replaces it with the ring above — documented exception, not a regression.
NO_OUTLINE_NONE = ("ethos-docker", "ethos-git-diff", "ethos-kanban",
                   "ethos-surveillance", "vmm")


class TestPackagesFocusVisible(unittest.TestCase):
    def _source(self, pkg: str) -> str:
        rel, _, _, _ = PACKAGES[pkg]
        return (REPO / rel).read_text(encoding="utf-8")

    def test_focus_visible_ring_in_every_package(self) -> None:
        for pkg, (_, rule_re, _, _) in PACKAGES.items():
            with self.subTest(pkg=pkg):
                self.assertRegex(
                    self._source(pkg), rule_re,
                    f"{pkg} needs a typed :focus-visible ring on its accent token (#189)",
                )

    def test_accent_token_defined_in_both_themes(self) -> None:
        for pkg, (_, _, token_re, min_defs) in PACKAGES.items():
            with self.subTest(pkg=pkg):
                defs = len(re.findall(token_re, self._source(pkg)))
                self.assertGreaterEqual(
                    defs, min_defs,
                    f"{pkg}: accent token must be defined >= {min_defs}× (#189)",
                )

    def test_no_bare_outline_none_regression(self) -> None:
        for pkg in NO_OUTLINE_NONE:
            with self.subTest(pkg=pkg):
                self.assertNotRegex(
                    self._source(pkg), r"outline:\s*none",
                    f"{pkg} must not suppress the outline without a ring (#189)",
                )

    def test_skill_skeleton_carries_focus_rule(self) -> None:
        # AC2: new packages inherit the pattern from the skeleton.
        text = SKILL.read_text(encoding="utf-8")
        self.assertRegex(
            text,
            r"\.<prefix>-root :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--pkg-accent\)[^}]*outline-offset:\s*2px",
            "package-ui skeleton must carry the :focus-visible rule (#189)",
        )


if __name__ == "__main__":
    unittest.main()
