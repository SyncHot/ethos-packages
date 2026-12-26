#!/usr/bin/env python3
"""Browser smoke for the download-manager per-category name pattern (#254).

Covers the acceptance criteria of ethos-packages#254 through the real UI
(pattern: tests/test_download_manager_seeding_ui.py):

1. The categories editor exposes a name-pattern input per category row and the
   value round-trips through the real config API: save through the UI, then
   ``GET /api/downloads/config`` must echo ``name_pattern`` back (the core
   normalization of ethos-nas#502 keeps exactly these keys; an empty pattern
   is dropped by the core and renders back blank).
2. The saved pattern renders back into the editor row and shows up in the add
   form's category ``<option>`` label as a third segment.

Playwright + a sibling ethos-nas checkout are required; the test skips itself
otherwise (QA VM guest has neither — the host-side gate runs it for real).

Run from the repo root with the ethos-nas venv:
    ~/apps/compose/ethos-nas/.venv/bin/python -m unittest \\
        tests.test_download_manager_name_pattern_ui -v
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
PKG_DIR = REPO / "download-manager"
MANIFEST = PKG_DIR / "manifest.json"

CAT_NAME = "iso"
CAT_PATTERN = "{name}_[{category}]"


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
class DownloadManagerNamePatternBrowserSmoke(unittest.TestCase):
    """Live UI check of the #254 name-pattern field against an isolated EthOS instance."""

    def test_name_pattern_field_round_trips(self) -> None:
        from playwright.sync_api import sync_playwright

        nas_root = _find_nas_root()
        assert nas_root is not None
        data = Path(tempfile.mkdtemp(prefix="ethos-dm-pattern-smoke-"))

        os.environ.update({
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "dm-pattern-smoke",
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
            "ui": dict(manifest["ui"]),
            "files": manifest.get("files", []),
        })

        token = _create_token("dm-pattern-smoke", "dm-pattern-smoke", "admin")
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

        app_port = _free_port()
        eth_process = None
        try:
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

                # ── AC1: categories editor exposes the field and round-trips ──
                page.locator('[data-testid="dm-nav-settings"]').click()
                # The categories tbody is empty on a fresh config (zero height —
                # not "visible"), so wait for the panel's Add button instead.
                page.locator('[data-action="add-cat"]').wait_for(timeout=15000)
                page.locator('[data-action="add-cat"]').click()
                new_row = page.locator('[data-cat-row]').last
                check("categories editor exposes the name-pattern field",
                      new_row.locator('[data-testid="dm-cat-pattern"]').count() == 1, "")
                new_row.locator('[data-cat-name]').fill(CAT_NAME)
                new_row.locator('[data-cat-path]').fill(str(data / "downloads" / CAT_NAME))
                new_row.locator('[data-testid="dm-cat-pattern"]').fill(CAT_PATTERN)
                page.locator('[data-testid="dm-save-cats"]').click()

                # The save posts the whole list; poll the real config API until
                # the normalized category (ethos-nas#502 norm_categories) echoes
                # the pattern back.
                stored: dict = {}
                deadline = time.time() + 15
                while time.time() < deadline:
                    cfg = api_call("GET", "/api/downloads/config")
                    stored = next((c for c in (cfg.get("categories") or [])
                                   if c.get("name") == CAT_NAME), {})
                    if stored:
                        break
                    time.sleep(0.3)
                check("category name_pattern round-trips through the config API",
                      stored.get("name_pattern") == CAT_PATTERN,
                      json.dumps(stored))
                # …and the editor re-renders it into the row input.
                saved_row = page.locator('[data-cat-row]').last
                check("saved pattern renders back into the category editor",
                      saved_row.locator('[data-testid="dm-cat-pattern"]').input_value() == CAT_PATTERN,
                      "")

                # ── AC2 (display): the add-form category option shows it ──
                page.locator('[data-testid="dm-nav-add"]').click()
                select = page.locator('[data-testid="dm-add-category"]')
                select.wait_for(timeout=15000)
                option_text = page.evaluate(
                    """(name) => {
                        const sel = document.querySelector('[data-testid="dm-add-category"]');
                        if (!sel) return '';
                        const opt = [...sel.options].find((o) => o.value === name);
                        return opt ? opt.textContent : '';
                    }""",
                    CAT_NAME,
                )
                check("add-form category option shows the pattern segment",
                      CAT_PATTERN in option_text and "·" in option_text, option_text)

                # ── blank pattern stays blank (core drops the empty key) ──
                page.locator('[data-testid="dm-nav-settings"]').click()
                page.locator('[data-action="add-cat"]').wait_for(timeout=15000)
                page.locator('[data-action="add-cat"]').click()
                blank_row = page.locator('[data-cat-row]').last
                blank_row.locator('[data-cat-name]').fill("blankcat")
                page.locator('[data-testid="dm-save-cats"]').click()

                deadline = time.time() + 15
                stored_blank: dict = {}
                while time.time() < deadline:
                    cfg = api_call("GET", "/api/downloads/config")
                    stored_blank = next((c for c in (cfg.get("categories") or [])
                                         if c.get("name") == "blankcat"), {})
                    if stored_blank:
                        break
                    time.sleep(0.3)
                check("blank name_pattern is dropped by the core normalization",
                      "name_pattern" not in stored_blank, json.dumps(stored_blank))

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
            shutil.rmtree(data, ignore_errors=True)

        failed = [item for item in results if not item[1]]
        for name, ok, detail in results:
            print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))
        self.assertFalse(failed, f"{len(failed)} browser check(s) failed")


if __name__ == "__main__":
    unittest.main()