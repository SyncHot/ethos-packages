#!/usr/bin/env python3
"""Browser smoke for the download-manager seeding controls (#252).

Covers the three acceptance criteria of ethos-packages#252 through the real UI
(pattern: tests/test_backup_manager_schedule_ui.py):

1. The queue row shows the live seeding ratio from the task payload — a local
   torrent task is seeded into ``downloads_tasks.json`` (the same store the
   core loads at startup; a torrent task cannot be created through the API in
   an isolated instance without a torrent engine/provider) and the window
   renders its ``ratio``/``uploaded`` fields as the seeding tag.
2. The categories editor exposes max ratio / max seeding time / on-limit
   action and the values round-trip through the real config API: save through
   the UI, then ``GET /api/downloads/config`` must echo them back (the core
   normalization of ethos-nas#500 keeps exactly these keys).
3. The add form exposes the same per-task fields and serializes them into the
   ``POST /api/downloads/tasks`` body (intercepted at the browser level — the
   core-side acceptance of the fields is covered by ethos-nas
   ``tests/test_download_seeding.py``).

Playwright + a sibling ethos-nas checkout are required; the test skips itself
otherwise (QA VM guest has neither — the host-side gate runs it for real).

Run from the repo root with the ethos-nas venv:
    ~/apps/compose/ethos-nas/.venv/bin/python -m unittest \\
        tests.test_download_manager_seeding_ui -v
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

TASK_ID = "seed-task-1"
DOWNLOADED = 1048576      # 1 MiB downloaded …
UPLOADED = 1572864        # … 1.5 MiB uploaded → ratio 1.5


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
class DownloadManagerSeedingBrowserSmoke(unittest.TestCase):
    """Live UI check of the #252 seeding controls against an isolated EthOS instance."""

    def test_seeding_controls_render_and_round_trip(self) -> None:
        from playwright.sync_api import sync_playwright

        nas_root = _find_nas_root()
        assert nas_root is not None
        data = Path(tempfile.mkdtemp(prefix="ethos-dm-seed-smoke-"))

        os.environ.update({
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "dm-seed-smoke",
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

        # Seed one local-torrent task in the seeding phase (#500 state: the
        # transfer completed, limits are set, the worker tracks the upload).
        # The core loads downloads_tasks.json at import time; a non-waiting
        # status is never re-armed by the startup pump.
        now = int(time.time())
        task = {
            "id": TASK_ID,
            "url": "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
            "name": "ubuntu-seed.iso",
            "path": str(data / "downloads" / "ubuntu-seed.iso"),
            "owner": "",
            "status": "debrid_downloading",
            "size": DOWNLOADED,
            "downloaded": DOWNLOADED,
            "speed": 0,
            "error": "",
            "created_at": now - 600,
            "started_at": now - 540,
            "finished_at": 0,
            "kind": "debrid",
            "source": "auto",
            "priority": 0,
            "category": "",
            "retry_count": 0,
            "retry_at": 0,
            "provider": "local",
            "_torrent_gid": "seed-gid-1",
            "_debrid_status": "complete",
            "_debrid_progress": 100,
            "_uploaded": UPLOADED,
            "max_ratio": 2.0,
            "max_seed_minutes": 120,
            "seed_action": "pause",
            "_files": [],
        }
        (data / "downloads_tasks.json").write_text(json.dumps([task]), encoding="utf-8")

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

        token = _create_token("dm-seed-smoke", "dm-seed-smoke", "admin")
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

                # ── AC2: queue row shows the live ratio from the payload ──
                page.locator('[data-testid="dm-nav-downloads"]').click()
                row = page.locator(f'[data-testid="dm-task-{TASK_ID}"]')
                row.wait_for(timeout=15000)
                seed_tag = page.locator(f'[data-testid="dm-task-seed-{TASK_ID}"]')
                seed_tag.wait_for(timeout=15000)
                tag_text = seed_tag.inner_text()
                check("queue row shows the seeding ratio (1.50)",
                      "1.50" in tag_text and "Seeding" in tag_text, tag_text)
                title = seed_tag.get_attribute("title") or ""
                check("seeding tooltip carries the configured limit",
                      "ratio 2" in title and "120 min" in title, title)

                # ── AC1a: categories editor round-trips through /config ──
                page.locator('[data-testid="dm-nav-settings"]').click()
                # The categories tbody is empty on a fresh config (zero height —
                # not "visible"), so wait for the panel's Add button instead.
                page.locator('[data-action="add-cat"]').wait_for(timeout=15000)
                page.locator('[data-action="add-cat"]').click()
                new_row = page.locator('[data-cat-row]').last
                new_row.locator('[data-cat-name]').fill("iso")
                new_row.locator('[data-testid="dm-cat-max-ratio"]').fill("3.5")
                new_row.locator('[data-testid="dm-cat-max-seed"]').fill("90")
                new_row.locator('[data-testid="dm-cat-seed-action"]').select_option("remove")
                page.locator('[data-testid="dm-save-cats"]').click()

                # The save posts the whole list; poll the real config API until
                # the normalized category (ethos-nas#500 _norm_seeding) echoes back.
                stored: dict = {}
                deadline = time.time() + 15
                while time.time() < deadline:
                    cfg = api_call("GET", "/api/downloads/config")
                    stored = next((c for c in (cfg.get("categories") or [])
                                   if c.get("name") == "iso"), {})
                    if stored:
                        break
                    time.sleep(0.3)
                check("category seeding limits round-trip through the config API",
                      stored.get("max_ratio") == 3.5
                      and stored.get("max_seed_minutes") == 90
                      and stored.get("seed_action") == "remove",
                      json.dumps(stored))
                # …and the editor re-renders them into the row inputs.
                saved_row = page.locator('[data-cat-row]').last
                check("saved limits render back into the category editor",
                      saved_row.locator('[data-testid="dm-cat-max-ratio"]').input_value() == "3.5"
                      and saved_row.locator('[data-testid="dm-cat-seed-action"]').input_value() == "remove",
                      "")

                # ── AC1b: add form serializes the per-task fields ──
                posted: dict = {}

                def _handle(route, request) -> None:
                    nonlocal posted
                    if request.method == "POST" and request.url.endswith("/api/downloads/tasks"):
                        try:
                            posted = json.loads(request.post_data or "{}")
                        except ValueError:
                            posted = {}
                        route.fulfill(status=200, content_type="application/json",
                                      body=json.dumps({"id": "fake-1", "name": "x", "status": "waiting"}))
                    else:
                        route.continue_()

                page.route("**/api/downloads/tasks", _handle)
                page.locator('[data-testid="dm-nav-add"]').click()
                for testid in ("dm-add-max-ratio", "dm-add-max-seed-minutes", "dm-add-seed-action"):
                    page.locator(f'[data-testid="{testid}"]').wait_for(timeout=15000)
                check("add form exposes the seeding-limit fields", True)
                page.locator('[data-testid="dm-add-url"]').fill("http://example.invalid/file.bin")
                page.locator('[data-testid="dm-add-max-ratio"]').fill("2.5")
                page.locator('[data-testid="dm-add-max-seed-minutes"]').fill("30")
                page.locator('[data-testid="dm-add-seed-action"]').select_option("remove")
                page.locator('[data-testid="dm-add-submit"]').click()

                deadline = time.time() + 15
                while time.time() < deadline and not posted:
                    time.sleep(0.2)
                check("add form sends the seeding fields to POST /tasks",
                      posted.get("max_ratio") == 2.5
                      and posted.get("max_seed_minutes") == 30
                      and posted.get("seed_action") == "remove",
                      json.dumps(posted))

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