#!/usr/bin/env python3
"""VM Manager window checks — the native module EthOS loads into the page.

The 1.0.8 window called ``_ctx.apiFetch`` while ``render(container, ctx)`` only
ever exposed ``ctx``. The ReferenceError was swallowed by a try/catch, so the
console quietly kept the container port (8094) as its "host port" and every
console link pointed at whatever the NAS happened to run on 8094. Nothing
failed loudly, nothing was logged, and the console simply never opened.

These checks are deliberately dumb: they catch an undefined alias and a broken
module before the package ships, without needing a browser.
"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
APP = ROOT / "frontend" / "app.js"
MANIFEST = ROOT / "manifest.json"

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    suffix = f" — {detail}" if detail and not ok else ""
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}{suffix}")


def _run_checks():
    print("Module scope")
    source = APP.read_text(encoding="utf-8")

    # The module is imported as a blob module: nothing is shared, so every
    # identifier must be declared locally. `ctx` is the render() parameter.
    stray = sorted({match for match in re.findall(r"\b_[a-z]+(?=\.)", source)})
    check("no stray module-level aliases", not stray, f"uses {', '.join(stray)}")
    check("render exposes the sanctioned ctx", "export function render(container, ctx)" in source)
    check("console port comes from ctx", "ctx.apiFetch('/api/containers')" in source)
    # A wrong host port is worse than no console: 8094 only exists in the container.
    check("container port is rejected as a host port", "!== 8094" in source)

    print("Shared UI helpers (audit #40 F1-F3)")
    # Destructive delete must go through the core's unified modal; window.confirm
    # is only an older-core fallback inside confirmAction.
    check("delete confirms via ctx.modal.confirm", "ctx.modal.confirm" in source)
    check("no bare window.confirm gate", "if (!window.confirm(" not in source)
    check("confirm fallback exists for old cores", "window.confirm(`${title}" in source)
    # The delete dialog must say the disk file goes away too.
    check("delete warning mentions the disk file", "disk file will be permanently removed" in source)
    # notify() must never silently drop a message: ctx.notifications.toast is the
    # only allowed notification surface (docs/packages.md).
    check("notify falls back to notifications.toast", "ctx.notifications.toast(message, kind)" in source)
    # Failure paths report through the unified Logs app instead of vanishing.
    check("failures log via ctx.log/ctx.logger", "ctx.log('error', what, detail)" in source)
    check("all named failure paths log", all(
        marker in source for marker in (
            "logFailure('VM Manager refresh failed'",
            "logFailure('Storage listing failed'",
            "logFailure(`VM action '",
            "logFailure('VM delete failed'",
            "logFailure('Console open failed'",
            "logFailure('VM save failed'",
            "logFailure('VM create failed'",
        )))

    print("Force stop confirmation (#90)")
    # Force stop cuts power to a running guest, so it must go through the same
    # danger dialog as Delete; start/shutdown stay one-click.
    check("force stop goes through confirmAction", "async function forceStop" in source)
    check("force stop warns about corruption", "filesystem can be corrupted" in source)
    check("stop button wired to forceStop", "forceStop(vmId, vm ? vm.name : vmId)" in source)
    handler = source.split("action === 'start'", 1)[1].split("} else if", 2)
    check("start/shutdown stay unconfirmed", handler and "act(vmId, action);" in handler[0])
    check("act('stop') only reachable via forceStop", source.count("act(vmId, 'stop')") == 1
          and "forceStop(vmId, vm ? vm.name : vmId)" in source)

    print("Progress reporting (#93)")
    # A slow disk creation must reach the shared progress panel when the core
    # exposes ctx.progress, and finish on both success and failure; older cores
    # keep the inline status line untouched.
    check("create reports through ctx.progress", "ctx.progress.startTask" in source)
    check("create task carries appId pkg-vmm", "appId: 'pkg-vmm'" in source)
    check("create finishes the task on success", "task?.finish('done'" in source)
    check("create finishes the task on failure", "task?.finish('failed'" in source)
    check("status line only when ctx.progress is absent", "if (!task) say('Creating the disk…')" in source)

    print("Form error a11y (#91)")
    # The create/edit form error is populated dynamically; without an alert role
    # screen readers never announce "A name is required." or server failures.
    check("form error element carries role=alert", 'data-form-error role="alert"' in source)

    print("Console expiry guidance (#92)")
    # The signed console ticket lives two minutes; once it expires the iframe can
    # no longer (re)connect and dies with a black frame. The window cannot see
    # inside the cross-origin frame, so it watches the ticket lifetime plus the
    # iframe load/error events and must surface an actionable note instead.
    check("console session tracks the ticket expiry", "watchConsoleTicket(vmId, name, ticket.exp)" in source)
    check("expiry shows an actionable note", "press Console again to reconnect" in source)
    check("iframe network error is surfaced", "consoleFrame.addEventListener('error'" in source)
    check("load after expiry is surfaced", "Date.now() >= consoleSession.exp * 1000" in source)
    close_body = source.split("function closeConsole()", 1)[1].split("}", 1)[0]
    check("close clears the watchers", "clearConsoleWatchers()" in close_body
          and "consoleNote('')" in close_body)

    print("Syntax")
    node = shutil.which("node")
    if node:
        proc = subprocess.run([node, "--check", str(APP)], capture_output=True, text=True)
        check("frontend/app.js parses", proc.returncode == 0, proc.stderr.strip()[:200])
    else:
        print("  [SKIP] node not installed — syntax check skipped")

    print("Manifest")
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    check("version is semantic", bool(re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"])))
    check("changelog starts with the version", manifest["changelog"].startswith(f"{manifest['version']}: "))
    entry = next((item for item in manifest["files"] if item["path"] == "frontend/app.js"), None)
    check("frontend/app.js is published in files[]", entry is not None)

    failed = [name for name, ok, _ in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    return failed


class TestFrontend(unittest.TestCase):
    """#215 — script-style checks wrapped for ``unittest discover``.

    The body runs in a subprocess: each file sets its own data-dir env
    and imports the server modules once at import time, so discovery
    (one process, alphabetical imports) must not share that state
    between files. Direct execution keeps the old rc=0/rc=1 behavior.
    """

    def test_script(self):
        proc = subprocess.run(
            [sys.executable, str(Path(__file__).resolve())],
            capture_output=True, text=True, timeout=300,
        )
        self.assertEqual(
            proc.returncode, 0,
            f"script-style checks failed (rc={proc.returncode}):\n"
            f"{proc.stdout}\n{proc.stderr}",
        )


if __name__ == "__main__":
    sys.exit(1 if _run_checks() else 0)
