#!/usr/bin/env python3
"""SCM merge-conflict actions for the Code Editor (ethos-packages#58).

Two layers:
  1. Static wiring checks — the CONFLICTS section, the three action buttons
     and the resolve flow exist in frontend/scm.js (#223 moved them out of
     frontend/app.js).
  2. Resolver unit tests — ``edResolveConflictText`` is extracted verbatim
     from scm.js and executed through node against fixtures (Accept Ours /
     Theirs / Both, diff3 base, multi-block, no-marker, CRLF). Skipped when
     node is unavailable; CI installs node before this suite runs.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# #223 (P3-04d-4) moved the SCM view + conflict resolution into scm.js.
SCM = os.path.join(ROOT, "frontend", "scm.js")


def _read_scm():
    with open(SCM, encoding="utf-8") as handle:
        return handle.read()


def _body(source, name):
    """Function body — indented inside the createScmModule factory (#223)."""
    match = re.search(
        rf"^([ \t]*)(?:async )?function {name}\(.*?^\1\}}",
        source, re.MULTILINE | re.DOTALL,
    )
    if match is None:
        raise AssertionError(f"{name} not found")
    return match.group(0)


class ScmConflictWiringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = _read_scm()

    def test_conflicts_section_is_in_the_scm_template(self):
        self.assertIn('data-testid="ed-scm-conflicts"', self.source)

    def test_resolver_and_actions_exist(self):
        for needle in (
            "function edResolveConflictText(text, mode)",
            "function _isConflictStatus(status)",
            "function _scmConflictRow(proj, f)",
            "async function _scmResolveConflict(proj, relPath, mode)",
            "_isConflictStatus(f.status)",
            "_scmResolveConflict(proj, f.path, mode)",
        ):
            self.assertIn(needle, self.source, f"missing {needle}")

    def test_every_mode_has_a_tested_button(self):
        for mode in ("ours", "theirs", "both"):
            self.assertIn(f"ed-conflict-${{mode}}", self.source)
            self.assertIn(f"'{mode}'", self.source)

    def test_resolve_flow_uses_existing_file_and_stage_apis_without_mtime(self):
        body = _body(self.source, "_scmResolveConflict")
        self.assertIn("/api/files/raw", body)
        self.assertIn("/api/files/content", body)
        self.assertIn("/api/editor/git/stage", body)
        # The write must not carry an mtime baseline — overwriting the
        # conflicted worktree copy is the intent, a 409 would block resolve.
        self.assertNotIn("mtime:", body)

    def test_resolver_is_pure_and_marker_free_on_success(self):
        body = _body(self.source, "edResolveConflictText")
        # No DOM / network in the pure resolver.
        for forbidden in ("apiFetch", "document.", "window."):
            self.assertNotIn(forbidden, body)


def _extract_resolver(source):
    match = re.search(
        r"^([ \t]*)function edResolveConflictText\(.*?^\1\}", source, re.MULTILINE | re.DOTALL
    )
    if not match:
        raise AssertionError("edResolveConflictText not found in scm.js")
    return match.group(0)


# (name, text, mode, expected output or None)
_FIXTURES = [
    (
        "ours keeps our side only",
        "line1\n<<<<<<< HEAD\nours line\nsecond ours\n=======\ntheirs line\n>>>>>>> feature\nline-last\n",
        "ours",
        "line1\nours line\nsecond ours\nline-last\n",
    ),
    (
        "theirs keeps their side only",
        "line1\n<<<<<<< HEAD\nours line\nsecond ours\n=======\ntheirs line\n>>>>>>> feature\nline-last\n",
        "theirs",
        "line1\ntheirs line\nline-last\n",
    ),
    (
        "both concatenates ours then theirs per block",
        "line1\n<<<<<<< HEAD\nours line\nsecond ours\n=======\ntheirs line\n>>>>>>> feature\nline-last\n",
        "both",
        "line1\nours line\nsecond ours\ntheirs line\nline-last\n",
    ),
    (
        "diff3 base section is dropped in every mode",
        "keep\n<<<<<<< HEAD\nours\n|||||||\nbase text\n=======\ntheirs\n>>>>>>> feature\n",
        "ours",
        "keep\nours\n",
    ),
    (
        "diff3 base dropped for theirs too",
        "keep\n<<<<<<< HEAD\nours\n|||||||\nbase text\n=======\ntheirs\n>>>>>>> feature\n",
        "theirs",
        "keep\ntheirs\n",
    ),
    (
        "no markers returns null",
        "hello\nworld\n",
        "ours",
        None,
    ),
    (
        "CRLF endings survive resolution",
        "a\r\n<<<<<<< HEAD\r\nx\r\n=======\r\ny\r\n>>>>>>> f\r\nb\r\n",
        "ours",
        "a\r\nx\r\nb\r\n",
    ),
]


@unittest.skipUnless(shutil.which("node"), "node not available")
class ResolverNodeTests(unittest.TestCase):
    def test_resolver_fixtures(self):
        source = _read_scm()
        resolver = _extract_resolver(source)
        cases = [{"text": t, "mode": m, "expect": e} for _, t, m, e in _FIXTURES]
        script = (
            resolver
            + "\nconst cases = "
            + json.dumps(cases)
            + ";\n"
            + """
for (const [i, c] of cases.entries()) {
    const r = edResolveConflictText(c.text, c.mode);
    const got = r === null ? null : r.text;
    if (got !== c.expect) {
        console.error(`fixture ${i} failed:\\n--- got ---\\n${got}\\n--- want ---\\n${c.expect}`);
        process.exit(1);
    }
    if (r !== null) {
        for (const marker of ['<<<<<<<', '=======', '>>>>>>>']) {
            if (r.text.split('\\n').some(l => l.startsWith(marker))) {
                console.error(`fixture ${i}: leftover marker ${marker}`);
                process.exit(1);
            }
        }
    }
}
console.log('OK');
"""
        )
        with tempfile.NamedTemporaryFile(
            "w", suffix=".mjs", delete=False, encoding="utf-8"
        ) as handle:
            handle.write(script)
            path = handle.name
        try:
            proc = subprocess.run(
                ["node", path], capture_output=True, text=True, timeout=30
            )
        finally:
            os.unlink(path)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("OK", proc.stdout)

    def test_multi_block_counts_every_block(self):
        source = _read_scm()
        resolver = _extract_resolver(source)
        text = (
            "a\n<<<<<<< HEAD\no1\n=======\nt1\n>>>>>>> f\n"
            "mid\n"
            "<<<<<<< HEAD\no2\nsecond\n=======\nt2\n>>>>>>> f\nend\n"
        )
        script = (
            resolver
            + "\nconst r = edResolveConflictText("
            + json.dumps(text)
            + ", 'ours');\n"
            + "if (!r || r.blocks !== 2) { console.error('blocks=' + (r && r.blocks)); process.exit(1); }\n"
            + "if (r.text !== 'a\\no1\\nmid\\no2\\nsecond\\nend\\n') { console.error(JSON.stringify(r.text)); process.exit(1); }\n"
            + "console.log('OK');\n"
        )
        with tempfile.NamedTemporaryFile(
            "w", suffix=".mjs", delete=False, encoding="utf-8"
        ) as handle:
            handle.write(script)
            path = handle.name
        try:
            proc = subprocess.run(
                ["node", path], capture_output=True, text=True, timeout=30
            )
        finally:
            os.unlink(path)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)


if __name__ == "__main__":
    unittest.main()
