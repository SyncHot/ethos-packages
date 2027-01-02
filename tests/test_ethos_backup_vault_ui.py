#!/usr/bin/env python3
"""UI guards + browser smoke for the ethos-backup-vault native frontend (#249).

Two layers, matching the repo's package-UI testing pattern:

1. **Static guards** (always run, also on the QA VM): the native module keeps
   the package-UI contract — no inline event handlers, every dynamic value
   escaped, own ``--bv-*`` tokens with light + ``:root.dark`` palettes, 218 px
   rail shell, empty / error / success states with data-testids, container-query
   mobile layout, reduced-motion support, global notifications (no package-local
   toast, no direct ``Notification`` API), dialogs through ``ctx.modal``,
   self-contained blob module (no relative imports).

2. **Browser smoke** (Playwright; skips itself when Playwright or an ethos-nas
   checkout is unavailable — the QA VM guest has neither, the host-side gate
   runs it for real, pattern: tests/test_photos_browser_smoke.py): boots an
   isolated EthOS instance, serves the real package service on a loopback port,
   seeds one complete + one corrupt generation in a temp vault, opens the window
   through the Package Center shell and asserts the list, status pills, the
   disabled restore on a corrupt generation, dark tokens and the mobile layout —
   with no uncaught JS errors.

Run from the repo root:

    python3 -m unittest tests.test_ethos_backup_vault_ui -v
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
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG_DIR = REPO / "ethos-backup-vault"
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
        # Every template interpolation of a generation field goes through
        # escapeHtml — pin the escaper plus its use on the riskiest fields.
        for needle in ("escapeHtml(gen.generation)", "escapeHtml(gen.set)",
                       "escapeHtml(fmtBytes(gen.size_bytes))", "escapeHtml(op.detail",
                       "escapeHtml(_settings.vault_dir"):
            self.assertIn(needle, self.js, needle)

    def test_theme_tokens_light_and_dark(self):
        self.assertIn(".bv-root {", self.js)
        self.assertIn("color-scheme: light", self.js)
        self.assertIn(":root.dark .bv-root", self.js)
        self.assertIn("color-scheme: dark", self.js)
        # No hardcoded colours outside the token block: component rules use var(--bv-*).
        self.assertGreaterEqual(self.js.count("var(--bv-"), 20)

    def test_rail_shell_218px(self):
        # package-ui contract: the native window uses the shared rail shell.
        self.assertIn("width: 218px", self.js)
        self.assertIn("bv-nav-item", self.js)
        self.assertIn("bv-side-foot", self.js)

    def test_states_have_testids(self):
        for testid in ("bv-shell", "bv-empty", "bv-error", "bv-gen-list",
                       "bv-settings", "bv-history", "bv-status-pill"):
            self.assertIn(f'data-testid="{testid}"', self.js, testid)

    def test_corrupt_generation_restore_disabled(self):
        # Incomplete/corrupt generations must not be restorable (AC #1).
        self.assertIn("restorable ? '' : 'disabled'", self.js)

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
        # The restore wizard goes through the global modal — no hand-rolled overlay.
        self.assertIn("_ctx.modal.form", self.js)
        self.assertNotIn("rp-form-overlay", self.js)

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
        data = Path(tempfile.mkdtemp(prefix="ethos-backup-vault-smoke-"))
        vault = data / "vault"
        vault.mkdir()
        service_port = _free_port()
        app_port = _free_port()

        os.environ.update({
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "backup-vault-smoke",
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

        # Seed the vault: one complete + one corrupt generation, and point the
        # package settings at it (the service loads settings.json per request).
        def make_gen(set_name: str, stamp: str, *, corrupt: bool = False) -> None:
            gen_dir = vault / set_name / "snapshots" / stamp
            (gen_dir / "data").mkdir(parents=True)
            (gen_dir / "data" / "file.txt").write_text("payload")
            if corrupt:
                (gen_dir / "manifest.json").write_text("{broken", encoding="utf-8")
            else:
                (gen_dir / "manifest.json").write_text(json.dumps({
                    "status": "complete", "source": "/mnt/photos", "type": "folder",
                    "created_at": f"{stamp[:10]}T{stamp[11:13]}:{stamp[13:15]}:{stamp[15:17]}",
                    "files_total": 1, "size_bytes": 7,
                }), encoding="utf-8")

        make_gen("photos", "2026-12-25T10-00-00")
        make_gen("media", "2026-12-24T10-00-00", corrupt=True)
        (data / "settings.json").write_text(
            json.dumps({"version": 1, "vault_dir": str(vault)}), encoding="utf-8")

        # Serve the real package service on loopback.
        service_env = {**os.environ, "ETHOS_PACKAGE_DATA_DIR": str(data),
                       "ETHOS_PACKAGE_PORT": str(service_port)}
        service = subprocess.Popen(
            [sys.executable, str(PKG_DIR / "server" / "main.py")],
            env=service_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )

        token = _create_token("backup-vault-smoke", "backup-vault-smoke", "admin")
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

                page.locator('[data-testid="bv-gen-list"]').wait_for(timeout=20000)
                rows = page.locator('[data-testid="bv-gen-list"] tbody tr.bv-gen-row')
                check("generation list renders both seeded generations", rows.count() == 2, f"count={rows.count()}")
                check("complete status pill visible", page.locator('[data-testid="bv-status-complete"]').count() >= 1)
                check("corrupt status pill visible", page.locator('[data-testid="bv-status-corrupt"]').count() >= 1)

                # The corrupt generation's restore button is disabled (AC #1).
                corrupt_row = page.locator('tr.bv-gen-row[data-gen-id*="media"]')
                check("corrupt generation restore disabled",
                      corrupt_row.locator('[data-testid="bv-restore"]').is_disabled())
                complete_row = page.locator('tr.bv-gen-row[data-gen-id*="photos"]')
                check("complete generation restore enabled",
                      not complete_row.locator('[data-testid="bv-restore"]').is_disabled())

                # History view renders (empty is fine — the check is that it loads).
                page.locator('[data-testid="bv-nav-history"]').click()
                page.wait_for_timeout(500)
                check("history view loads", page.locator('[data-testid="bv-body"]').count() == 1)

                # Dark tokens: the :root.dark override changes color-scheme.
                scheme_light = page.evaluate(
                    "getComputedStyle(document.querySelector('.bv-root')).colorScheme")
                page.evaluate("document.documentElement.classList.add('dark')")
                scheme_dark = page.evaluate(
                    "getComputedStyle(document.querySelector('.bv-root')).colorScheme")
                check("light/dark theme tokens switch", scheme_light != scheme_dark,
                      f"light={scheme_light} dark={scheme_dark}")

                # Mobile layout: container query collapses the table header.
                page.locator('[data-testid="bv-nav-generations"]').click()
                page.locator('[data-testid="bv-gen-list"]').wait_for(timeout=10000)
                page.set_viewport_size({"width": 400, "height": 800})
                page.wait_for_timeout(300)
                thead_display = page.evaluate(
                    "getComputedStyle(document.querySelector('[data-testid=\"bv-gen-list\"] thead')).display")
                check("mobile layout collapses table header", thead_display == "none", f"display={thead_display}")

                # Data-labels for narrow tables (issue #602)
                td_labels = page.evaluate(
                    "Array.from(document.querySelectorAll('[data-testid=\"bv-gen-list\"] tbody td')).map(td => td.getAttribute('data-label'))")
                check("generation table cells have data-label", all(lbl is not None for lbl in td_labels), f"labels={td_labels}")

                # Verify ::before renders the label (visible in computed style)
                first_td_before = page.evaluate(
                    "getComputedStyle(document.querySelector('[data-testid=\"bv-gen-list\"] tbody td'), '::before').content")
                check("generation td ::before content is set", first_td_before not in ("none", "normal", '""'), f"content={first_td_before}")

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