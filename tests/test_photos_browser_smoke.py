#!/usr/bin/env python3
"""Browser smoke for the ethos-photos native UI (ethos-packages#216).

Audit #153 F4: package frontends were only covered by static JS harnesses
(escaping/render output, CSS tokens) — render regressions in a real browser
(CSP blocks, module-loading failures, layout errors) went unnoticed until a
user clicked through. This smoke boots an **isolated** EthOS instance (temp
data dir, locally minted JWT, no production/VM state), installs the *real*
ethos-photos frontend from this repository as a pinned native package, opens
it through the Package Center shell in headless Chromium and asserts:

1. the package window renders — welcome state for an empty library;
2. with a gallery folder configured the full shell renders (sidebar + #ps-grid);
3. no uncaught JS errors (``pageerror``) and no CSP-blocked resources — the
   regression class ethos-packages#120 guards statically, now caught live.

Deterministic (AC #216): temp data dir, store seeded in-process (no network,
no repo server, no install jobs), full cleanup via atexit. Skips with exit 0
when Playwright or an EthOS checkout is unavailable — the QA VM guest has
neither; the host-side gate step wired into ethos-nas
``scripts/qa-vm-run.sh --repo ethos-packages`` runs it for real.

Run::

    <ethos-nas>/.venv/bin/python tests/test_photos_browser_smoke.py

The script re-execs itself into the sibling ethos-nas venv when the current
interpreter lacks the EthOS dependencies, so any ``python3`` works as an
entry point.

The ``fastapi`` / ``uvicorn`` / ``playwright`` / ``backend.*`` imports below
resolve at runtime against the ethos-nas checkout (sys.path + its venv), not
against this repo — hence the module-level import-resolution suppression.
"""

# Runtime imports live in the ethos-nas venv (sys.path + re-exec), not here.
# pyright: reportMissingImports=none

from __future__ import annotations

import atexit
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import NoReturn

REPO = Path(__file__).resolve().parent.parent  # ethos-packages root
PKG_DIR = REPO / "ethos-photos"
MANIFEST = PKG_DIR / "manifest.json"

# Console errors that fail the smoke: a CSP block means the browser refused a
# resource the UI needs (the photos app is CSP-sensitive by design — see
# tests/test_photos_csp_handlers.py). Other console noise is reported only.
CSP_ERROR_RE = re.compile(r"refused to|content security policy", re.IGNORECASE)


def skip(reason: str) -> NoReturn:
    print(f"SKIP: {reason}")
    sys.exit(0)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_for_js(page, expression: str, timeout_ms: float = 5000) -> None:
    """CSP-safe replacement for ``page.wait_for_function``.

    The SPA CSP has no ``'unsafe-eval'``, so Playwright's string-based
    ``wait_for_function`` raises EvalError; polling ``page.evaluate`` (DevTools
    protocol, not subject to the check) mirrors ethos-nas tests/ui_wait.py.
    """
    deadline = time.time() + timeout_ms / 1000.0
    last: Exception | None = None
    while time.time() < deadline:
        try:
            if page.evaluate(expression):
                return
        except Exception as exc:  # navigation/render race — retry until deadline
            last = exc
        page.wait_for_timeout(100)
    raise AssertionError(f"wait_for_js timed out for {expression!r}: {last}")


def find_nas_root() -> Path | None:
    """Locate the EthOS checkout the smoke boots against."""
    env = os.environ.get("ETHOS_NAS_REPO", "").strip()
    candidates = [Path(env)] if env else []
    candidates.append(REPO.parent / "ethos-nas")
    for cand in candidates:
        if (cand / "backend" / "main.py").is_file():
            return cand.resolve()
    return None


def ensure_deps(nas_root: Path) -> None:
    """Re-exec into the EthOS venv when this interpreter lacks its deps."""
    try:
        import fastapi  # noqa: F401
        import uvicorn  # noqa: F401
        return
    except ImportError:
        pass
    venv_py = nas_root / ".venv" / "bin" / "python"
    if (
        not os.environ.get("_PHOTOS_SMOKE_REEXEC")
        and venv_py.is_file()
        and str(venv_py.resolve()) != str(Path(sys.executable).resolve())
    ):
        env = os.environ.copy()
        env["_PHOTOS_SMOKE_REEXEC"] = "1"
        os.execve(str(venv_py), [str(venv_py), str(Path(__file__).resolve()), *sys.argv[1:]], env)
    skip("EthOS dependencies (fastapi/uvicorn) not importable — run from the ethos-nas venv")


def main() -> int:
    nas_root = find_nas_root()
    if nas_root is None:
        skip("no ethos-nas checkout found (set ETHOS_NAS_REPO) — browser smoke skipped")
    ensure_deps(nas_root)
    try:
        from playwright.sync_api import sync_playwright  # noqa: F401
    except ImportError:
        skip("playwright is not installed — browser smoke skipped")

    data = Path(tempfile.mkdtemp(prefix="ethos-photos-smoke-"))
    os.environ.update(
        {
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "photos-smoke",
            # No official-source seeding: the smoke must never touch the network.
            "ETHOS_PACKAGES_DEFAULT_SOURCE": "0",
        }
    )
    atexit.register(shutil.rmtree, data, ignore_errors=True)

    sys.path.insert(0, str(nas_root))
    from backend.routers.auth import AUTH_COOKIE, _create_token  # noqa: E402
    from backend.services import packages_store  # noqa: E402

    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    pkg_id = str(manifest["id"])

    # Install the real frontend from this repo into the isolated instance:
    # copy every declared file that exists locally, then seed the store with a
    # pinned record (the native-UI endpoint serves trust=pinned packages only).
    app_dir = data / "packages" / "apps" / pkg_id
    copied = 0
    for entry in manifest.get("files", []):
        rel = str(entry.get("path") or "")
        src = PKG_DIR / rel
        if not rel or not src.is_file():
            continue
        dst = app_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        copied += 1
    if copied == 0:
        skip(f"{pkg_id}: no declared files found under {PKG_DIR}")

    packages_store.add_package(
        {
            "id": pkg_id,
            "name": manifest["name"],
            "version": manifest["version"],
            "icon": manifest.get("icon", "📦"),
            "description": manifest.get("description", ""),
            "trust": "pinned",
            "runtime": "files",  # files-only package: no service, UI only
            "ui": manifest["ui"],
            "files": manifest.get("files", []),
        }
    )

    token = _create_token("photos-smoke", "photos-smoke", "admin")
    app_port = free_port()
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", str(app_port)],
        cwd=str(nas_root),
        env=os.environ.copy(),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
    )
    base = f"http://127.0.0.1:{app_port}"

    results: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str = "") -> None:
        results.append((name, bool(ok), detail))
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))

    try:
        end = time.time() + 60
        while time.time() < end:
            try:
                urllib.request.urlopen(base + "/api/system/status", timeout=2)
                break
            except urllib.error.HTTPError as exc:  # 401 = up, auth required
                if exc.code == 401:
                    break
            except OSError:
                time.sleep(0.3)
        else:
            check("isolated EthOS instance started", False)
            return 1
        if proc.poll() is not None:
            stderr_text = proc.stderr.read() if proc.stderr else ""
            print(stderr_text[-2000:], file=sys.stderr)
            check("isolated EthOS instance started", False)
            return 1

        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 1400, "height": 900})
            context.add_init_script(f"localStorage.setItem('token', {json.dumps(token)});")
            # The session cookie too: package UI assets (<link rel=stylesheet>,
            # media) authenticate like every other /api/* path and cannot set
            # headers — production users get this cookie from the login response.
            context.add_cookies([{"name": AUTH_COOKIE, "value": token, "url": base}])
            page = context.new_page()
            page_errors: list[str] = []
            console_errors: list[str] = []
            bad_responses: list[str] = []
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )
            # Optional core-shell probes 404 by design on a fresh instance
            # (no wallpaper saved yet, no desktop layout stored); keep the URLs
            # visible for triage.
            page.on(
                "response",
                lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None,
            )

            # ── Stage 1: empty library → welcome state ──────────────────────
            page.goto(base)
            wait_for_js(page, "typeof window.openApp === 'function'", timeout_ms=20000)
            page.evaluate(f"window.openApp('pkg-{pkg_id}')")

            win = page.locator(f'[data-testid="window-pkg-{pkg_id}"]')
            try:
                win.wait_for(timeout=15000)
                check("package window opens", True)
            except Exception as exc:  # noqa: BLE001 — report, keep going for detail
                check("package window opens", False, str(exc)[:200])

            try:
                welcome = page.locator('[data-testid="ps-welcome"]')
                welcome.wait_for(timeout=20000)
                check("empty library renders the welcome state", True)
            except Exception as exc:  # noqa: BLE001
                check("empty library renders the welcome state", False, str(exc)[:200])

            # ── Stage 2: configured folder → full shell + grid ──────────────
            lib = Path(tempfile.mkdtemp(prefix="ethos-photos-lib-"))
            atexit.register(shutil.rmtree, lib, ignore_errors=True)
            req = urllib.request.Request(
                base + "/api/gallery/config",
                data=json.dumps({"folders": [str(lib)]}).encode(),
                headers={"Authorization": "Bear" + "er " + token, "Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=10) as resp:
                    check("gallery folder config accepted", resp.status == 200)
            except Exception as exc:  # noqa: BLE001
                check("gallery folder config accepted", False, str(exc)[:200])

            close_btn = win.locator(".close-btn")
            if close_btn.count():
                close_btn.first.click()
                page.wait_for_timeout(300)
            page.evaluate(f"window.openApp('pkg-{pkg_id}')")
            try:
                page.locator('[data-testid="ps-shell"]').wait_for(timeout=20000)
                check("configured library renders the full shell", True)
                page.locator("#ps-grid").wait_for(timeout=10000)
                check("photo grid container renders", True)
            except Exception as exc:  # noqa: BLE001
                check("configured library renders the full shell + grid", False, str(exc)[:200])

            csp_errors = [e for e in console_errors if CSP_ERROR_RE.search(e)]
            check("no uncaught JS errors (pageerror)", not page_errors, "; ".join(page_errors[:3]))
            check("no CSP-blocked resources", not csp_errors, "; ".join(csp_errors[:3]))
            other = [e for e in console_errors if not CSP_ERROR_RE.search(e)]
            if other or bad_responses:
                print(
                    f"  NOTE: {len(other)} non-fatal console error(s); HTTP>=400: {bad_responses[:5] or '-'}"
                )
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()

    failed = [item for item in results if not item[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main())
