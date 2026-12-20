#!/usr/bin/env python3
"""SCM auto-refresh for the Code Editor (ethos-packages#56).

Two layers:
  1. Static wiring checks — the poll constant, the start/stop helpers and the
     `_setSideView` hooks exist in frontend/app.js.
  2. Poll-loop unit tests — `_scmViewVisible`, `_scmPollStop` and
     `_scmPollStart` are extracted verbatim from app.js and executed through
     node against stubbed timers/DOM: the loop refreshes while the SCM view is
     visible, stops when the window closes or the view hides/collapses, and
     skips the fetch while the document is hidden. Skipped when node is
     unavailable; CI installs node before this suite runs.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "frontend", "app.js")


def _read_app():
    with open(APP, encoding="utf-8") as handle:
        return handle.read()


_POLL_FUNCS = ("_scmViewVisible", "_scmPollStop", "_scmPollStart")


class ScmAutoRefreshWiringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = _read_app()

    def test_poll_interval_constant_is_fifteen_seconds(self):
        self.assertIn("const SCM_POLL_MS = 15000;", self.source)

    def test_poll_helpers_exist(self):
        for name in _POLL_FUNCS:
            self.assertIsNotNone(
                re.search(rf"^function {name}\(", self.source, re.MULTILINE),
                f"missing function {name}",
            )

    def test_view_switch_starts_and_stops_the_poll(self):
        match = re.search(
            r"^function _setSideView\(.*?^\}", self.source, re.MULTILINE | re.DOTALL
        )
        if match is None:
            self.fail("_setSideView not found")
        body = match.group(0)
        # Any view switch stops the poll; entering SCM restarts it after the
        # initial refresh.
        self.assertIn("_scmPollStop(proj);", body)
        self.assertIn("if (view === 'scm') { _refreshGit(proj); _scmPollStart(proj); }", body)
        # Collapsing/expanding the sidebar on the SCM view stops/resumes it.
        self.assertIn(
            "if (sidebar.classList.contains('collapsed')) _scmPollStop(proj);", body
        )
        self.assertIn("else _scmPollStart(proj);", body)

    def test_poll_loop_guards_on_window_and_view_visibility(self):
        match = re.search(
            r"^function _scmPollStart\(.*?^\}", self.source, re.MULTILINE | re.DOTALL
        )
        if match is None:
            self.fail("_scmPollStart not found")
        body = match.group(0)
        for needle in (
            "!proj.isConnected",  # window closed — element left the DOM
            "!_scmViewVisible(proj)",  # view hidden or sidebar collapsed
            "document.hidden",  # background tab — skip the fetch
            "_refreshGit(proj)",  # the refresh path hits /api/editor/git/status
            "SCM_POLL_MS",
        ):
            self.assertIn(needle, body, f"missing {needle}")

    def test_visibility_check_reads_sidebar_and_scm_state(self):
        match = re.search(
            r"^function _scmViewVisible\(.*?^\}", self.source, re.MULTILINE | re.DOTALL
        )
        if match is None:
            self.fail("_scmViewVisible not found")
        body = match.group(0)
        for needle in (
            "proj.__sideView === 'scm'",
            'data-testid="ed-sidebar"',
            'data-testid="ed-side-scm"',
            "!scm.hidden",
            "collapsed",
        ):
            self.assertIn(needle, body, f"missing {needle}")

    def test_refresh_path_uses_the_git_status_api(self):
        match = re.search(
            r"^async function _refreshGit\(.*?^\}", self.source, re.MULTILINE | re.DOTALL
        )
        if match is None:
            self.fail("_refreshGit not found")
        self.assertIn("/api/editor/git/status", match.group(0))


def _extract_poll(source):
    """The SCM_POLL_MS constant plus the three poll helpers, verbatim."""
    const = re.search(r"^const SCM_POLL_MS = \d+;$", source, re.MULTILINE)
    if not const:
        raise AssertionError("SCM_POLL_MS not found in app.js")
    parts = [const.group(0)]
    for name in _POLL_FUNCS:
        match = re.search(
            rf"^function {name}\(.*?^\}}", source, re.MULTILINE | re.DOTALL
        )
        if not match:
            raise AssertionError(f"{name} not found in app.js")
        parts.append(match.group(0))
    return "\n".join(parts)


@unittest.skipUnless(shutil.which("node"), "node not available")
class PollLoopNodeTests(unittest.TestCase):
    def test_poll_loop_lifecycle(self):
        source = _read_app()
        poll = _extract_poll(source)
        script = (
            # Stubs installed before the extracted code runs.
            """
let refreshCalls = 0;
const _refreshGit = () => { refreshCalls += 1; };
let timers = [];
const setInterval = (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; };
const clearInterval = (t) => { if (t) t.cleared = true; };
const document = { hidden: false };
function makeProj(opts = {}) {
    const scm = { hidden: opts.scmHidden === true };
    const classes = new Set(opts.collapsed ? ['collapsed'] : []);
    const sidebar = { classList: { contains: (c) => classes.has(c) } };
    return {
        isConnected: opts.connected !== false,
        __sideView: opts.sideView || 'scm',
        querySelector: (sel) => (sel.includes('ed-sidebar') ? sidebar : scm),
        _scm: scm, _sidebar: sidebar, _classes: classes,
    };
}
function assert(cond, msg) { if (!cond) { console.error(msg); process.exit(1); } }
"""
            + poll
            + "\n"
            + """
// 1. Start creates one 15 s timer; a tick while visible refreshes and keeps it.
const proj = makeProj();
_scmPollStart(proj);
assert(timers.length === 1, 'expected exactly one timer');
const t = timers[0];
assert(t.ms === SCM_POLL_MS && SCM_POLL_MS === 15000, 'poll interval must be 15 s');
t.fn();
assert(refreshCalls === 1, 'visible SCM view must refresh on tick');
assert(!t.cleared, 'timer must survive a visible tick');

// 2. A background tab skips the fetch but keeps the timer alive.
document.hidden = true;
t.fn();
assert(refreshCalls === 1, 'hidden document must skip the fetch');
assert(!t.cleared, 'hidden document must not kill the timer');
document.hidden = false;
t.fn();
assert(refreshCalls === 2, 'refresh resumes when the tab is visible again');

// 3. Window closed (element left the DOM) stops the timer without fetching.
proj.isConnected = false;
t.fn();
assert(t.cleared, 'window close must stop the poll');
assert(refreshCalls === 2, 'window close must not fetch');
assert(proj.__scmTimer === null, '__scmTimer must be cleared');

// 4. Restart, then hide the SCM view — the next tick stops the poll.
const proj2 = makeProj();
_scmPollStart(proj2);
const t2 = timers[timers.length - 1];
proj2._scm.hidden = true;
t2.fn();
assert(t2.cleared, 'hidden SCM view must stop the poll');

// 5. Restart, then collapse the sidebar — the next tick stops the poll.
const proj3 = makeProj();
_scmPollStart(proj3);
const t3 = timers[timers.length - 1];
proj3._classes.add('collapsed');
t3.fn();
assert(t3.cleared, 'collapsed sidebar must stop the poll');

// 6. Restart, then switch to another view — the next tick stops the poll.
const proj4 = makeProj({ sideView: 'explorer' });
_scmPollStart(proj4);
const t4 = timers[timers.length - 1];
t4.fn();
assert(t4.cleared, 'leaving the SCM view must stop the poll');

// 7. Re-start replaces the timer — the old one is cleared, one stays live.
const proj5 = makeProj();
_scmPollStart(proj5);
const t5 = timers[timers.length - 1];
_scmPollStart(proj5);
assert(t5.cleared, 're-start must clear the previous timer');
assert(proj5.__scmTimer && !proj5.__scmTimer.cleared, 're-start must keep exactly one live timer');

console.log('OK');
"""
        )
        with tempfile.NamedTemporaryFile(
            "w", suffix=".mjs", delete=False, encoding="utf-8"
        ) as handle:
            handle.write(script)
            path = handle.name
        try:
            result = subprocess.run(
                ["node", path], capture_output=True, text=True, timeout=30
            )
        finally:
            os.unlink(path)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("OK", result.stdout)


if __name__ == "__main__":
    unittest.main()
