#!/usr/bin/env python3
"""Browser smoke for the download-manager NZB support (ethos-packages#260).

Covers the three acceptance criteria of ethos-packages#260 through the real UI
(pattern: tests/test_download_manager_seeding_ui.py):

1. A ``kind="nzb"`` task renders in the queue with its NZB kind tag and the
   category tag — seeded into ``downloads_tasks.json`` (the same store the core
   loads at startup) exactly like the core's ``_make_nzb_task`` shapes it.
2. The add form's *NZB files* step uploads through ``POST /api/downloads/tasks/nzb``
   and shows readable per-file errors instead of failing silently: a batch with
   one broken file queues the good one and lists ``broken.nzb: …`` under the
   upload button; an all-broken batch (400) surfaces the folded ``detail``.
3. This test itself passes (AC3).

The NNTP segment downloader is intentionally NOT implemented yet (ethos-nas#506
scope note): the core flips a queued ``waiting`` NZB task to ``error`` with a
readable message, and the queue row renders it through the existing error path —
this test asserts the row survives that transition with its NZB tag intact.

Playwright + a sibling ethos-nas checkout are required; the test skips itself
otherwise (QA VM guest has neither — the host-side gate runs it for real).

Run from the repo root with the ethos-nas venv:
    ~/apps/compose/ethos-nas/.venv/bin/python -m unittest \\
        tests.test_download_manager_nzb_ui -v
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

SEEDED_ID = "nzb-seed-1"
SEEDED_CATEGORY = "usenet"

# nzb 1.0, namespaced like the common generators; two segments ≈ 837 KiB.
VALID_NZB = b"""<?xml version="1.0" encoding="UTF-8"?>
<nzb version="1.0" xmlns="http://www.newzbin.com/DTD/2.03/nzb/">
  <meta><post><subject>ethos-sample</subject></post></meta>
  <file subject="ethos-sample.bin" groups="comp.sys.ibm.pc.games.misc">
    <segments>
      <segment bytes="735248" number="1">&lt;abc@example.com&gt;</segment>
      <segment bytes="123456" number="2">&lt;def@example.com&gt;</segment>
    </segments>
  </file>
</nzb>
"""
BROKEN_NZB = b"this is definitely not an nzb <<<"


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
class DownloadManagerNzbBrowserSmoke(unittest.TestCase):
    """Live UI check of the #260 NZB queue rendering and upload flow."""

    def test_nzb_render_and_upload_flow(self) -> None:
        from playwright.sync_api import sync_playwright

        nas_root = _find_nas_root()
        assert nas_root is not None
        data = Path(tempfile.mkdtemp(prefix="ethos-dm-nzb-smoke-"))

        os.environ.update({
            "ETHOS_DATA_DIR": str(data),
            "ETHOS_JWT_SECRET": "dm-nzb-smoke",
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

        # Seed one NZB task in a terminal state so the startup pump never
        # re-arms it; the shape mirrors the core's `_make_nzb_task` + `_public`.
        now = int(time.time())
        total_bytes = 735248 + 123456
        task = {
            "id": SEEDED_ID,
            "url": "nzb://ethos-sample",
            "name": "ethos-sample",
            "path": str(data / "downloads" / "ethos-sample.bin"),
            "owner": "",
            "status": "error",
            "size": total_bytes,
            "downloaded": 0,
            "speed": 0,
            "error": "NNTP transfer is not implemented yet",
            "created_at": now - 600,
            "started_at": 0,
            "finished_at": 0,
            "kind": "nzb",
            "source": "auto",
            "priority": 0,
            "category": SEEDED_CATEGORY,
            "retry_count": 0,
            "retry_at": 0,
            "_nzb": {
                "file_count": 1,
                "segment_count": 2,
                "total_bytes": total_bytes,
                "files": [{
                    "name": "ethos-sample.bin",
                    "groups": ["comp.sys.ibm.pc.games.misc"],
                    "size": total_bytes,
                    "segments": [
                        {"bytes": 735248, "number": 1, "message_id": "<abc@example.com>"},
                        {"bytes": 123456, "number": 2, "message_id": "<def@example.com>"},
                    ],
                }],
            },
        }
        (data / "downloads_tasks.json").write_text(json.dumps([task]), encoding="utf-8")

        sys.path.insert(0, str(nas_root))
        from backend.routers.auth import AUTH_COOKIE, _create_token  # noqa: E402
        from backend.services import packages_store  # noqa: E402

        packages_store.add_package({
            "id": pkg_id,
            "name": manifest["name"],
            "version": manifest["version"],
            "icon": manifest.get("icon", "\U0001f4e6"),
            "description": manifest.get("description", ""),
            "trust": "pinned",
            "runtime": "venv",
            "ui": dict(manifest["ui"]),
            "files": manifest.get("files", []),
        })

        token = _create_token("dm-nzb-smoke", "dm-nzb-smoke", "admin")
        results: list[tuple[str, bool, str]] = []

        def check(name: str, ok: bool, detail: str = "") -> None:
            results.append((name, bool(ok), detail))

        def api_call(method: str, path: str) -> dict:
            request = urllib.request.Request(
                f"http://127.0.0.1:{app_port}{path}",
                method=method,
                headers={"Authorization": f"Bearer {token}"},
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

                # ── AC1: seeded NZB task renders with kind + category tags ──
                page.locator('[data-testid="dm-nav-downloads"]').click()
                row = page.locator(f'[data-testid="dm-task-{SEEDED_ID}"]')
                row.wait_for(timeout=15000)
                kind_tag = page.locator(f'[data-testid="dm-task-kind-nzb-{SEEDED_ID}"]')
                kind_tag.wait_for(timeout=15000)
                check("queue row shows the NZB kind tag",
                      kind_tag.inner_text().strip() == "NZB", kind_tag.inner_text())
                title = kind_tag.get_attribute("title") or ""
                check("NZB tooltip carries the parsed file/segment counts",
                      "1 files" in title and "2 segments" in title, title)
                row_text = row.inner_text()
                check("queue row shows the NZB task category tag",
                      SEEDED_CATEGORY in row_text, row_text[:200])

                # ── AC2a: all-broken batch → 400, per-file detail visible ──
                page.locator('[data-testid="dm-nav-add"]').click()
                nzb_input = page.locator('[data-testid="dm-add-nzb"]')
                nzb_input.wait_for(timeout=15000)
                check("add form exposes the NZB upload step", True)
                broken_file = data / "broken.nzb"
                broken_file.write_bytes(BROKEN_NZB)
                nzb_input.set_input_files(str(broken_file))
                page.locator('[data-testid="dm-upload-nzb"]').click()
                errors_box = page.locator('[data-testid="dm-nzb-errors"]')
                errors_box.wait_for(timeout=15000)
                errors_text = errors_box.inner_text()
                check("all-broken batch shows the per-file parse error (no silent fail)",
                      "broken.nzb" in errors_text and "not valid XML" in errors_text,
                      errors_text[:200])

                # ── AC2b: mixed batch → good file queued, bad one listed ──
                valid_file = data / "ethos-sample.nzb"
                valid_file.write_bytes(VALID_NZB)
                nzb_input.set_input_files([str(valid_file), str(broken_file)])
                page.locator('[data-testid="dm-upload-nzb"]').click()

                # The core queues the good file; poll the real task API for it.
                queued_id = ""
                deadline = time.time() + 20
                while time.time() < deadline:
                    listing = api_call("GET", "/api/downloads/tasks")
                    match = next((t for t in (listing.get("tasks") or [])
                                  if t.get("kind") == "nzb" and t.get("name") == "ethos-sample"), None)
                    if match:
                        queued_id = str(match.get("id") or "")
                        break
                    time.sleep(0.3)
                check("valid .nzb is queued through POST /api/downloads/tasks/nzb",
                      bool(queued_id), queued_id)

                errors_box.wait_for(timeout=15000)
                errors_text = errors_box.inner_text()
                check("mixed batch lists only the broken file",
                      "broken.nzb" in errors_text and "ethos-sample.nzb" not in errors_text,
                      errors_text[:200])

                # ── AC1 (real flow): the freshly queued task renders too ──
                if queued_id:
                    page.locator('[data-testid="dm-nav-downloads"]').click()
                    fresh_row = page.locator(f'[data-testid="dm-task-{queued_id}"]')
                    fresh_row.wait_for(timeout=15000)
                    fresh_tag = page.locator(f'[data-testid="dm-task-kind-nzb-{queued_id}"]')
                    fresh_tag.wait_for(timeout=15000)
                    check("uploaded NZB task renders with the NZB kind tag", True)

                check("no uncaught JS errors", not page_errors,
                      "; ".join(page_errors[:3]) + " || bad: " + ", ".join(bad_responses[:8]))
                # Known non-fatal core-shell 404s on a bare isolated instance
                # (desktop layout / wallpaper) — same tolerance as the host
                # browser-smoke gate. The 400 from the intentional all-broken
                # upload above is expected and asserted separately; everything
                # else must be clean.
                unexpected = [item for item in bad_responses
                              if "/api/packages/desktop/layout" not in item
                              and "/api/appearance/wallpaper" not in item
                              and not (item.startswith("400") and "/api/downloads/tasks/nzb" in item)]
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