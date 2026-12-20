#!/usr/bin/env python3
"""SCM auto-refresh for the Code Editor (ethos-packages#56).

Two layers:
  1. Static wiring checks — the poll constant and the `_setSideView` hooks
     exist in frontend/app.js; the start/stop helpers live in frontend/scm.js
     (#223).
  2. Poll-loop unit tests — `_scmViewVisible`, `_scmPollStop` and
     `_scmPollStart` are extracted verbatim from scm.js and executed through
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
# #223 (P3-04d-4) moved the SCM view + auto-refresh poll into scm.js.
SCM = os.path.join(ROOT, "frontend", "scm.js")
# #224 (P3-04d-5) moved _setSideView (and the other side views) to side-views.js.
SIDE_VIEWS = os.path.join(ROOT, "frontend", "side-views.js")


def _read_app():
    # app.js + side-views.js: the poll constant stays in app.js while the
    # _setSideView hook moved to side-views.js (#224) — anchors are asserted
    # against both.
    parts = []
    for path in (APP, SIDE_VIEWS):
        with open(path, encoding="utf-8") as handle:
            parts.append(handle.read())
    return "\n".join(parts)


def _read_scm():
    with open(SCM, encoding="utf-8") as handle:
        return handle.read()


def _body(source, name):
    """Function body — at column 0 (app.js) or indented inside a factory (#223)."""
    match = re.search(
        rf"^([ \t]*)(?:async )?function {name}\(.*?^\1\}}",
        source, re.MULTILINE | re.DOTALL,
    )
    if match is None:
        raise AssertionError(f"{name} not found")
    return match.group(0)


_POLL_FUNCS = ("_scmViewVisible", "_scmPollStop", "_scmPollStart")


class ScmAutoRefreshWiringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = _read_app()
        cls.scm_source = _read_scm()

    def test_poll_interval_constant_is_fifteen_seconds(self):
        self.assertIn("const SCM_POLL_MS = 15000;", self.source)

    def test_poll_helpers_exist(self):
        for name in _POLL_FUNCS:
            self.assertIsNotNone(
                re.search(rf"^[ \t]*function {name}\(", self.scm_source, re.MULTILINE),
                f"missing function {name}",
            )

    def test_view_switch_starts_and_stops_the_poll(self):
        # #224: _setSideView lives in side-views.js now — the helper handles
        # the factory indentation.
        body = _body(self.source, "_setSideView")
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
        body = _body(self.scm_source, "_scmPollStart")
        for needle in (
            "!proj.isConnected",  # window closed — element left the DOM
            "!_scmViewVisible(proj)",  # view hidden or sidebar collapsed
            "document.hidden",  # background tab — skip the fetch
            "_refreshGit(proj)",  # the refresh path hits /api/editor/git/status
            "SCM_POLL_MS",
        ):
            self.assertIn(needle, body, f"missing {needle}")

    def test_visibility_check_reads_sidebar_and_scm_state(self):
        body = _body(self.scm_source, "_scmViewVisible")
        for needle in (
            "proj.__sideView === 'scm'",
            'data-testid="ed-sidebar"',
            'data-testid="ed-side-scm"',
            "!scm.hidden",
            "collapsed",
        ):
            self.assertIn(needle, body, f"missing {needle}")

    def test_refresh_path_uses_the_git_status_api(self):
        body = _body(self.scm_source, "_refreshGit")
        self.assertIn("/api/editor/git/status", body)


def _extract_poll(app_source, scm_source):
    """The SCM_POLL_MS constant (app.js) plus the three poll helpers (scm.js)."""
    const = re.search(r"^const SCM_POLL_MS = \d+;$", app_source, re.MULTILINE)
    if not const:
        raise AssertionError("SCM_POLL_MS not found in app.js")
    parts = [const.group(0)]
    for name in _POLL_FUNCS:
        match = re.search(
            rf"^([ \t]*)function {name}\(.*?^\1\}}", scm_source, re.MULTILINE | re.DOTALL
        )
        if not match:
            raise AssertionError(f"{name} not found in scm.js")
        parts.append(match.group(0))
    return "\n".join(parts)


@unittest.skipUnless(shutil.which("node"), "node not available")
class PollLoopNodeTests(unittest.TestCase):
    def test_poll_loop_lifecycle(self):
        poll = _extract_poll(_read_app(), _read_scm())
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
