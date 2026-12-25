#!/usr/bin/env python3
"""Browser smoke for the backup-manager schedule enable/disable toggle (#240).

The #240 verdict was "the snapshot-plan feature already ships (core schedule
entities with per-plan cron + keep_last/daily/weekly/monthly retention, fired
by the core scheduler); the missing scope item was the enable/disable toggle".
This smoke verifies the toggle through the real UI: an isolated EthOS instance
serves one seeded schedule, the backup-manager window renders it with a
*Disable* button, clicking it flips only ``enabled`` (the plan keeps its path,
cron and retention) and the row shows the disabled state — with no uncaught
JS errors.

Playwright + a sibling ethos-nas checkout are required; the test skips itself
otherwise (QA VM guest has neither — the host-side gate runs it for real,
pattern: tests/test_ethos_backup_vault_ui.py).

Run from the repo root with the ethos-nas venv:
    ~/apps/compose/ethos-nas/.venv/bin/python -m unittest \
        tests.test_backup_manager_schedule_ui -v
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PKG_DIR = REPO / "backup-manager"
MANIFEST = PKG_DIR / "manifest.json"


def _free_port() -> int:
    import socket

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _find_nas_root() -> Path | None:
    candidates = [Path(os.environ.get("ETHOS_NAS_ROOT", "")), REPO.parent / "ethos-nas"]
    for candidate in candidates:
        if candidate and (candidate / "backend" / "main.py").is_file():
            return candidate
    return None


def _browser_available() -> bool:
    try:
        import playwright.sync_api  # noqa: F401
    except Exception:
        return False
    return _find_nas_root() is not None


@unittest.skipUnless(_browser_available(), "playwright/ethos-nas unavailable — browser smoke skipped")
class BackupManagerScheduleToggleBrowserSmoke(unittest.TestCase):
    """Live UI check of the #240 toggle against an isolated EthOS instance."""

    def test_toggle_disables_and_reenables_a_plan(self) -> None:
        from playwright.sync_api import sync_playwright

        nas_root = _find_nas_root()
        assert nas_root is not None
        data = Path(tempfile.mkdtemp(prefix="ethos-bm-toggle-smoke-"))
        source_dir = data / "source"
        dest_dir = data / "dest"
        source_dir.mkdir()
        dest_dir.mkdir()
        (source_dir / "file.txt").write_text("payload", encoding="utf-8")
        service_port = _free_port()
        app_port = _free_port()

        os.environ.update({
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "bm-toggle-smoke",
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

        # Serve the real package loopback service (the window's replication /
        # browse panels proxy through it; the schedules view only needs core).
        service_env = {**os.environ, "ETHOS_PACKAGE_DATA_DIR": str(data),
                       "ETHOS_PACKAGE_PORT": str(service_port)}
        service = subprocess.Popen(
            [sys.executable, str(PKG_DIR / "server" / "main.py")],
            env=service_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )

        token = _create_token("bm-toggle-smoke", "bm-toggle-smoke", "admin")
        results: list[tuple[str, bool, str]] = []

        def check(name: str, ok: bool, detail: str = "") -> None:
            results.append((name, bool(ok), detail))

        def api_call(method: str, path: str, body: dict | None = None) -> dict:
            request = urllib.request.Request(
                f"http://127.0.0.1:{app_port}{path}",
                method=method,
                data=json.dumps(body).encode() if body is not None else None,
                headers={"Content-Type": "application/json",
                         "Authorization": f"Bearer {token}"},
            )
            with urllib.request.urlopen(request, timeout=10) as resp:
                return json.loads(resp.read().decode())

        eth_process = None
        try:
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

            # Seed one snapshot plan through the real core API (the same path
            # the package form uses): path + cron + per-plan retention.
            created = api_call("POST", "/api/backup/schedules", {
                "name": "smoke-plan",
                "source": str(source_dir),
                "destination": str(dest_dir),
                "cron": "0 2 * * *",
                "retention": {"keep_last": 0, "keep_daily": 3, "keep_weekly": 1, "keep_monthly": 1},
            })
            schedule_id = str(created.get("schedule", {}).get("id") or "")
            check("schedule seeded via core API", bool(schedule_id), schedule_id)

            with sync_playwright() as p:
                browser = p.chromium.launch()
                context = browser.new_context(viewport={"width": 1400, "height": 900})
                context.add_init_script(f"localStorage.setItem('token', {json.dumps(token)});")
                context.add_cookies([{"name": AUTH_COOKIE, "value": token, "url": base}])
                page = context.new_page()
                page_errors: list[str] = []

                def _on_pageerror(exc) -> None:
                    # str(Error) can be "[object Object]" — keep message + stack.
                    page_errors.append(
                        f"{getattr(exc, 'message', '')!r} @ {getattr(exc, 'stack', '')!r}")

                page.on("pageerror", _on_pageerror)
                bad_responses: list[str] = []

                def _on_response(resp) -> None:
                    if resp.status >= 400:
                        bad_responses.append(f"{resp.status} {resp.url}")

                page.on("response", _on_response)

                page.goto(base)
                # CSP-safe wait (TP001): no string wait_for_function — poll via
                # page.evaluate (CDP bypasses the CSP eval check).
                deadline = time.time() + 20
                while time.time() < deadline:
                    if page.evaluate("() => typeof window.openApp === 'function'"):
                        break
                    time.sleep(0.3)
                page.evaluate(f"window.openApp('pkg-{pkg_id}')")
                win = page.locator(f'[data-testid="window-pkg-{pkg_id}"]')
                win.wait_for(timeout=15000)
                check("package window opens", True)

                # Schedules view: the seeded plan renders with a Disable button.
                page.locator('.bm-nav-item[data-view="schedules"]').click()
                toggle = page.locator(f'[data-testid="bm-toggle-{schedule_id}"]')
                toggle.wait_for(timeout=15000)
                check("schedule row renders with Disable button",
                      toggle.inner_text().strip() == "Disable", toggle.inner_text())

                # Click Disable → the core flips only `enabled`; the row shows
                # the disabled state and the button becomes Enable.
                toggle.click()
                page.locator('[data-testid="bm-schedule-disabled"]').wait_for(timeout=15000)
                check("disabled tag appears after toggle", True)
                check("button flips to Enable",
                      toggle.inner_text().strip() == "Enable", toggle.inner_text())

                # The plan itself is untouched: same path, cron and retention.
                stored = api_call("GET", "/api/backup/schedules")
                row = next((item for item in stored.get("schedules", [])
                            if item.get("id") == schedule_id), None)
                check("plan survives the toggle (enabled=false)",
                      bool(row) and row.get("enabled") is False, json.dumps(row or {}))
                check("path + cron + retention preserved",
                      bool(row) and row.get("cron") == "0 2 * * *"
                      and row.get("source") == str(source_dir)
                      and (row.get("retention") or {}).get("keep_daily") == 3,
                      json.dumps(row or {}))

                # Re-enable through the UI again.
                toggle.click()
                page.locator('[data-testid="bm-schedule-disabled"]').wait_for(
                    state="detached", timeout=15000)
                check("re-enable clears the disabled tag", True)

                check("no uncaught JS errors", not page_errors,
                      "; ".join(page_errors[:3]) + " || bad: " + ", ".join(bad_responses[:8]))
                # Known non-fatal core-shell 404s on a bare isolated instance
                # (desktop layout / wallpaper) — same tolerance as the host
                # browser-smoke gate; everything else must be clean.
                unexpected = [item for item in bad_responses
                              if "/api/packages/desktop/layout" not in item
                              and "/api/appearance/wallpaper" not in item]
                check("no unexpected failed responses", not unexpected,
                      ", ".join(unexpected[:8]))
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