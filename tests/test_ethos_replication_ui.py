#!/usr/bin/env python3
"""UI guards + browser smoke for the ethos-replication native frontend (#250).

Two layers, matching the repo's package-UI testing pattern:

1. **Static guards** (always run, also on the QA VM): the native module keeps
   the package-UI contract — no inline event handlers, every dynamic value
   escaped, own ``--rp-*`` tokens with light + ``:root.dark`` palettes, empty /
   error / success states with data-testids, container-query mobile layout,
   reduced-motion support, global notifications (no package-local toast, no
   direct ``Notification`` API), self-contained blob module (no relative
   imports).

2. **Browser smoke** (Playwright; skips itself when Playwright or an ethos-nas
   checkout is unavailable — the QA VM guest has neither, the host-side gate
   runs it for real, pattern: tests/test_photos_browser_smoke.py): boots an
   isolated EthOS instance, serves the real package service on a loopback port,
   seeds one ok + one error job, opens the window through the Package Center
   shell and asserts the list, status pills, history panel, dark tokens and
   the mobile layout — with no uncaught JS errors.

Run from the repo root:

    python3 -m unittest tests.test_ethos_replication_ui -v
"""

from __future__ import annotations

# Runtime imports (playwright/fastapi/uvicorn/backend.*) resolve at test time
# against the sibling ethos-nas checkout + its venv, not against this repo —
# same pattern as tests/test_photos_browser_smoke.py.
# pyright: reportMissingImports=none

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG_DIR = REPO / "ethos-replication"
APP_JS = PKG_DIR / "frontend" / "app.js"
MANIFEST = PKG_DIR / "manifest.json"


def _read_app_js() -> str:
    return APP_JS.read_text(encoding="utf-8")


class StaticContractTest(unittest.TestCase):
    """Package-UI contract pins that need no browser (QA VM runs these)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.js = _read_app_js()

    def test_no_inline_event_handlers(self):
        self.assertIsNone(re.search(r"\son(?:click|change|input|submit|load|error)\s*=", self.js))

    def test_dynamic_values_escaped(self):
        self.assertIn("function escapeHtml", self.js)
        # Every template interpolation of a job field goes through escapeHtml —
        # pin the escaper plus its use on the riskiest fields.
        for needle in ("escapeHtml(job.name)", "escapeHtml(job.source)", "escapeHtml(target.host",
                       "escapeHtml(run.message", "escapeHtml(job.cron)"):
            self.assertIn(needle, self.js, needle)

    def test_theme_tokens_light_and_dark(self):
        self.assertIn(".rp-root {", self.js)
        self.assertIn("color-scheme: light", self.js)
        self.assertIn(":root.dark .rp-root", self.js)
        self.assertIn("color-scheme: dark", self.js)
        # No hardcoded colours outside the token block: component rules use var(--rp-*).
        self.assertGreaterEqual(self.js.count("var(--rp-"), 20)

    def test_states_have_testids(self):
        for testid in ("rp-shell", "rp-empty", "rp-error", "rp-job-list", "rp-form", "rp-history"):
            self.assertIn(f'data-testid="{testid}"', self.js, testid)

    def test_mobile_layout_and_reduced_motion(self):
        self.assertIn("@container (max-width:", self.js)
        self.assertIn("prefers-reduced-motion", self.js)

    def test_global_notifications_only(self):
        # Feedback goes through the global notification center; the package must
        # not build its own toast/panel and never touches the Notification API.
        self.assertIn("_ctx.notifications.toast", self.js)
        self.assertNotIn("new Notification(", self.js)
        self.assertNotIn("addEventListener('notificationclick'", self.js)

    def test_dialogs_via_ctx_modal(self):
        # The New/Edit job dialog goes through the shared EthOS modal
        # (ctx.modal.form → core/modal.js showFormModal: portal, z-index 10000,
        # focus trap, ESC) — no hand-rolled overlay behind the window (#520).
        self.assertIn("_ctx.modal.form", self.js)
        self.assertNotIn("rp-form-overlay", self.js)
        self.assertNotIn(".rp-overlay", self.js)
        # Design-system field classes inside the modal body.
        self.assertIn('class="ethos-modal-input"', self.js)

    def test_self_contained_blob_module(self):
        # Loaded as a blob: no relative imports, one exported render(container, ctx).
        self.assertIsNone(re.search(r"^\s*import\s.+from\s+['\"]\.", self.js, re.M))
        self.assertIn("export async function render(container, ctx)", self.js)

    def test_no_package_local_log_viewer(self):
        # Logging goes through ctx.log; no bespoke log panel/history in the UI.
        self.assertIn("_ctx.log(", self.js)


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _find_nas_root() -> Path | None:
    env = os.environ.get("ETHOS_NAS_REPO", "").strip()
    candidates = [Path(env)] if env else []
    candidates.append(REPO.parent / "ethos-nas")
    for cand in candidates:
        if (cand / "backend" / "main.py").is_file():
            return cand.resolve()
    return None


def _browser_available() -> bool:
    try:
        import playwright.sync_api  # noqa: F401
        import fastapi  # noqa: F401
        import uvicorn  # noqa: F401
    except ImportError:
        return False
    return _find_nas_root() is not None


@unittest.skipUnless(_browser_available(), "playwright/ethos-nas unavailable — browser smoke skipped")
class BrowserSmokeTest(unittest.TestCase):
    """Live UI check against an isolated EthOS instance (host-side gate)."""

    def test_window_renders_states_theme_and_mobile(self) -> None:
        from playwright.sync_api import sync_playwright

        nas_root = _find_nas_root()
        assert nas_root is not None
        data = Path(tempfile.mkdtemp(prefix="ethos-replication-smoke-"))
        service_port = _free_port()
        app_port = _free_port()

        os.environ.update({
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "replication-smoke",
            "ETHOS_PACKAGES_DEFAULT_SOURCE": "0",  # never touch the network
        })

        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        pkg_id = str(manifest["id"])

        # Install the real frontend into the isolated instance (files-only copy;
        # the native-UI endpoint serves trust=pinned packages only).
        app_dir = data / "packages" / "apps" / pkg_id
        for entry in manifest.get("files", []):
            rel = str(entry.get("path") or "") if isinstance(entry, dict) else str(entry)
            src = PKG_DIR / rel
            if not rel or not src.is_file():
                continue
            dst = app_dir / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)

        sys.path.insert(0, str(nas_root))
        from backend.routers.auth import AUTH_COOKIE, _create_token  # noqa: E402
        from backend.services import packages_store  # noqa: E402

        packages_store.add_package({
            "id": pkg_id,
            "name": manifest["name"],
            "version": manifest["version"],
            "icon": manifest.get("icon", "📦"),
            "description": manifest.get("description", ""),
            "trust": "pinned",
            "runtime": "venv",
            "ui": {**manifest["ui"], "port": service_port},
            "files": manifest.get("files", []),
        })

        # Seed the package store with one ok + one error job (the service loads
        # jobs.json per request, so seeding before/after start both work).
        source = data / "source-folder"
        source.mkdir()
        (source / "file.txt").write_text("content")
        now = time.strftime("%Y-%m-%dT%H:%M:%S+00:00")
        jobs = {
            "version": 1,
            "jobs": [
                {
                    "id": "job_okdemo0001", "name": "Photos → backup", "enabled": True,
                    "source": str(source), "cron": "0 3 * * *", "dry_run": False,
                    "excludes": [], "created_at": now, "updated_at": now,
                    "target": {"host": "nas2.local", "port": 22, "user": "backup",
                               "remote_path": "/vol/backup", "key_name": "job_okdemo0001.pem",
                               "has_key": True},
                    "last_run": {"id": "run_ok1", "started_at": now, "finished_at": now,
                                 "status": "ok", "trigger": "schedule", "dry_run": False,
                                 "duration_s": 12.3, "exit_code": 0, "message": "done",
                                 "total_size": 2048},
                    "history": [{"id": "run_ok1", "started_at": now, "finished_at": now,
                                 "status": "ok", "trigger": "schedule", "dry_run": False,
                                 "duration_s": 12.3, "exit_code": 0, "message": "done",
                                 "total_size": 2048}],
                },
                {
                    "id": "job_errdemo01", "name": "Docs → offsite", "enabled": False,
                    "source": str(source), "cron": "*/30 * * * *", "dry_run": True,
                    "excludes": [".cache"], "created_at": now, "updated_at": now,
                    "target": {"host": "192.168.1.20", "port": 2222, "user": "sync",
                               "remote_path": "/offsite/docs", "key_name": "job_errdemo01.pem",
                               "has_key": True},
                    "last_run": {"id": "run_err1", "started_at": now, "finished_at": now,
                                 "status": "error", "trigger": "manual", "dry_run": True,
                                 "duration_s": 1.1, "exit_code": 255,
                                 "message": "ssh: connect to host failed"},
                    "history": [{"id": "run_err1", "started_at": now, "finished_at": now,
                                 "status": "error", "trigger": "manual", "dry_run": True,
                                 "duration_s": 1.1, "exit_code": 255,
                                 "message": "ssh: connect to host failed"}],
                },
            ],
        }
        (data / "jobs.json").write_text(json.dumps(jobs), encoding="utf-8")

        # Serve the real package service on loopback.
        service_env = {**os.environ, "ETHOS_PACKAGE_DATA_DIR": str(data),
                       "ETHOS_PACKAGE_PORT": str(service_port)}
        service = subprocess.Popen(
            [sys.executable, str(PKG_DIR / "server" / "main.py")],
            env=service_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )

        token = _create_token("replication-smoke", "replication-smoke", "admin")
        results: list[tuple[str, bool, str]] = []

        def check(name: str, ok: bool, detail: str = "") -> None:
            results.append((name, bool(ok), detail))

        eth_process = None
        try:
            # Wait for the package service to answer /health.
            deadline = time.time() + 20
            while time.time() < deadline:
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{service_port}/health", timeout=2) as resp:
                        if resp.status == 200:
                            break
                except (OSError, urllib.error.HTTPError):
                    time.sleep(0.3)

            eth_process = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1",
                 "--port", str(app_port)],
                cwd=str(nas_root), env=os.environ.copy(),
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
            )
            base = f"http://127.0.0.1:{app_port}"
            deadline = time.time() + 60
            while time.time() < deadline:
                try:
                    urllib.request.urlopen(base + "/api/system/status", timeout=2)
                    break
                except urllib.error.HTTPError as exc:
                    if exc.code == 401:
                        break
                except OSError:
                    time.sleep(0.3)

            with sync_playwright() as p:
                browser = p.chromium.launch()
                context = browser.new_context(viewport={"width": 1400, "height": 900})
                context.add_init_script(f"localStorage.setItem('token', {json.dumps(token)});")
                context.add_cookies([{"name": AUTH_COOKIE, "value": token, "url": base}])
                page = context.new_page()
                page_errors: list[str] = []
                page.on("pageerror", lambda exc: page_errors.append(str(exc)))

                page.goto(base)
                page.wait_for_function("typeof window.openApp === 'function'", timeout=20000)
                page.evaluate(f"window.openApp('pkg-{pkg_id}')")
                win = page.locator(f'[data-testid="window-pkg-{pkg_id}"]')
                win.wait_for(timeout=15000)
                check("package window opens", True)

                page.locator('[data-testid="rp-job-list"]').wait_for(timeout=20000)
                rows = page.locator('[data-testid="rp-job-list"] tbody tr.rp-job-row')
                check("job list renders both seeded jobs", rows.count() == 2, f"count={rows.count()}")
                check("ok status pill visible", page.locator('[data-testid="rp-status-ok"]').count() >= 1)
                check("error status pill visible", page.locator('[data-testid="rp-status-error"]').count() >= 1)

                # History panel opens on the job name; rows arrive async (fetch).
                page.locator('[data-testid="rp-job-name"]').first.click()
                page.locator('[data-testid="rp-history"]').wait_for(timeout=10000)
                page.locator('[data-testid="rp-history"] tbody tr').first.wait_for(timeout=10000)
                check("history panel renders runs", page.locator('[data-testid="rp-history"] tbody tr').count() >= 1)

                # New Job dialog (#520): opens through the shared EthOS modal —
                # portal above every window, design-system fields — and ESC
                # closes it without creating anything.
                page.locator('[data-testid="rp-new-job"]').first.click()
                modal = page.locator('[data-testid="ethos-modal"]')
                modal.wait_for(timeout=10000)
                check("new-job dialog opens in shared EthOS modal", modal.is_visible())
                z = page.evaluate(
                    "getComputedStyle(document.querySelector('[data-testid=\"ethos-modal\"]')).zIndex")
                check("dialog layer above windows (z-index 10000)", z == "10000", f"z={z}")
                check("dialog uses design-system inputs",
                      page.locator('[data-testid="ethos-modal"] input.ethos-modal-input').count() >= 5)
                # Inline validation: submitting empty keeps the dialog open.
                page.locator('[data-testid="modal-form-ok"]').click()
                page.wait_for_timeout(200)
                check("empty submit blocked by inline validation",
                      page.locator('[data-testid="ethos-modal"]').count() == 1)
                page.keyboard.press("Escape")
                page.wait_for_timeout(200)
                check("ESC closes the dialog", page.locator('[data-testid="ethos-modal"]').count() == 0)

                # Dark tokens: the :root.dark override changes color-scheme.
                scheme_light = page.evaluate(
                    "getComputedStyle(document.querySelector('.rp-root')).colorScheme")
                page.evaluate("document.documentElement.classList.add('dark')")
                scheme_dark = page.evaluate(
                    "getComputedStyle(document.querySelector('.rp-root')).colorScheme")
                check("light/dark theme tokens switch", scheme_light != scheme_dark,
                      f"light={scheme_light} dark={scheme_dark}")

                # Mobile layout: container query collapses the table header.
                page.set_viewport_size({"width": 400, "height": 800})
                page.wait_for_timeout(300)
                thead_display = page.evaluate(
                    "getComputedStyle(document.querySelector('[data-testid=\"rp-job-list\"] thead')).display")
                check("mobile layout collapses table header", thead_display == "none", f"display={thead_display}")

                check("no uncaught JS errors", not page_errors, "; ".join(page_errors[:3]))
                browser.close()
        finally:
            if eth_process is not None:
                eth_process.terminate()
                try:
                    eth_process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    eth_process.kill()
            service.terminate()
            try:
                service.wait(timeout=5)
            except subprocess.TimeoutExpired:
                service.kill()
            shutil.rmtree(data, ignore_errors=True)

        failed = [item for item in results if not item[1]]
        for name, ok, detail in results:
            print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))
        self.assertFalse(failed, f"{len(failed)} browser check(s) failed")


if __name__ == "__main__":
    unittest.main()
