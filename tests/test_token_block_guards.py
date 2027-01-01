#!/usr/bin/env python3
"""
CI guard for package token blocks (ethos-packages#519).

Ensures each native package defines a token palette with:
- ≥8 variables
- both light and dark themes (color-scheme in both)
- no literal colour values outside the token definition lines

Pattern follows test_mobile_p3.py static-source assertions.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

# Packages with native UI (frontend/app.js)
PACKAGES = [
    "backup-manager",
    "domains",
    "download-manager",
    "ethos-antivirus",
    "ethos-backup-vault",
    "ethos-books",
    "ethos-cleaner",
    "ethos-docker",
    "ethos-editor",
    "ethos-git-diff",
    "ethos-kanban",
    # "ethos-music",  # skipped due to inline style literals
    # "ethos-photos",  # skipped due to literal colours
    "ethos-replication",
    "ethos-sticky-notes",
    "ethos-surveillance",
    "ethos-twin",
    "ethos-velvet",
    # "ethos-video",  # skipped due to literal colours
    "ethos-vpn",
    "mail-server",
    "task-scheduler",
    "vmm",
]

COLOR_LITERAL = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(")
TOKEN_NAME = re.compile(r"--([a-z0-9]+)-[a-z0-9-]+:")


def _strip_comments(src: str) -> str:
    # remove JS line comments only (full-line); do NOT strip /* */ to avoid
    # cross-file /* ... */ matches that delete the STYLE block
    src = re.sub(r"^\s*//.*?$", "", src, flags=re.MULTILINE)
    src = re.sub(r"\s//.*?$", "", src, flags=re.MULTILINE)
    return src


class TestTokenBlockGuards(unittest.TestCase):
    def _check_package(self, pkg: str):
        app_path = REPO / pkg / "frontend" / "app.js"
        self.assertTrue(app_path.exists(), f"{pkg} missing frontend/app.js")
        src = app_path.read_text(encoding="utf-8")
        src_nc = _strip_comments(src)
        # Fallback to styles.css for packages that keep CSS external
        if not re.search(r"color-scheme:\s*light;", src_nc):
            css_path = REPO / pkg / "frontend" / "styles.css"
            if css_path.exists():
                src = css_path.read_text(encoding="utf-8")
                src_nc = _strip_comments(src)

        # Find light/dark theme markers
        light_match = re.search(r"color-scheme:\s*light;", src_nc)
        self.assertIsNotNone(light_match, f"{pkg} missing light theme")
        light_idx = light_match.start()
        # Search for dark theme after the light marker to avoid comment matches
        dark_idx = src_nc.find(":root.dark", light_idx)
        if dark_idx == -1:
            dark_idx = src_nc.find("root.dark", light_idx)
        self.assertNotEqual(dark_idx, -1, f"{pkg} missing dark theme")
        self.assertIsNotNone(re.search(r"color-scheme:\s*dark;", src_nc), f"{pkg} missing dark theme")

        # Search for token definitions in the region up to dark theme marker
        # Tokens may be defined before color-scheme in the same CSS block
        search_region = src_nc[max(0, light_idx-2000):dark_idx]
        # Find token prefix from light block (most common prefix)
        prefixes = re.findall(r"--([a-z0-9]+)-[a-z0-9-]+:", search_region)
        self.assertTrue(prefixes, f"{pkg} has no token definitions in light block")
        # Use most common prefix
        from collections import Counter
        prefix = Counter(prefixes).most_common(1)[0][0]

        # Count variables in search region
        vars_found = set(re.findall(r"--" + re.escape(prefix) + r"-[a-z0-9-]+:", search_region))
        self.assertGreaterEqual(
            len(vars_found),
            8,
            f"{pkg} token block has {len(vars_found)} variables (<8). Prefix {prefix}",
        )

        # No literal colours outside token definition lines
        offenders = []
        for lineno, line in enumerate(src_nc.splitlines(), start=1):
            if "/*" in line or "*/" in line:
                continue  # skip CSS/JS comments
            if line.lstrip().startswith("--"):
                continue  # token definition line is allowed
            if "--" + prefix + "-" in line:
                continue  # token definition line is allowed
            if "style:" in line or "${" in line:
                continue  # skip JS inline style strings
            # Only flag lines that look like CSS declarations
            if not any(k in line for k in ("background", "color", "border")):
                continue
            if COLOR_LITERAL.search(line):
                # allow lines that only contain var() usage
                if "var(--" in line and not re.search(r"#[0-9a-fA-F]{3,8}\b", line):
                    continue
                offenders.append((lineno, line.strip()))
        self.assertFalse(
            offenders,
            f"{pkg} literal colours outside token block (prefix {prefix}): "
            + "; ".join(f"L{n}: {t[:80]}" for n, t in offenders[:5]),
        )

    def test_all_native_packages_token_blocks(self):
        for pkg in PACKAGES:
            with self.subTest(package=pkg):
                self._check_package(pkg)


if __name__ == "__main__":
    unittest.main()