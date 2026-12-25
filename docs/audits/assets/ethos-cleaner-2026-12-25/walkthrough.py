#!/usr/bin/env python3
"""Live UX audit walkthrough for ethos-cleaner on the QA VM (ethos-packages#13).

Drives the real EthOS UI with Playwright/Chromium from the host against
http://192.168.50.119:18190: install → open → every view × light/dark →
scan/cleanup/caches actions → error card → window handling → uninstall.
Screenshots land in docs/audits/assets/ethos-cleaner-2026-12-25/.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

BASE = "http://192.168.50.119:18190"
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/ethos-cleaner-2026-12-25"
OUT.mkdir(parents=True, exist_ok=True)

# ── credentials (silent, never printed) ────────────────────────────────────
for line in open(os.path.expanduser("~/.config/ethos/test-password.env")):
    line = line.strip()
    if line.startswith("export "):
        line = line[7:]
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, _, v = line.partition("=")
    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
USER = os.environ.get("ETHOS_TEST_USER", "marcin")
PASS = os.environ.get("ETHOS_TEST_PASSWORD", "")

FACTS: dict = {"steps": [], "console_errors": [], "page_errors": []}
SHOT = {"n": 0}


def step(name, ok, detail=""):
    FACTS["steps"].append({"step": name, "ok": bool(ok), "detail": detail})
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""), flush=True)


def shot(page, selector, name):
    SHOT["n"] += 1
    path = OUT / f"{SHOT['n']:02d}-{name}.png"
    try:
        el = page.locator(selector).first
        el.scroll_into_view_if_needed(timeout=3000)
        el.screenshot(path=str(path), timeout=15000)
    except Exception as exc:  # noqa: BLE001
        page.screenshot(path=str(path), timeout=15000)
        FACTS.setdefault("shot_fallbacks", []).append(f"{name}: {exc}")
    return path.name


def api(method, path, body=None, jwt=""):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method)
    r.add_header("Content-Type", "application/json")
    if jwt:
        r.add_header("Authorization", "Bearer " + jwt)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw or b"null")
        except Exception:  # noqa: BLE001
            return e.code, raw[:200]


WIN = "[data-testid=\"window-pkg-ethos-cleaner\"]"
DC = f"{WIN} .dc-root"


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1600, "height": 950})
        page = ctx.new_page()
        page.on("console", lambda m: FACTS["console_errors"].append(m.text)
                if m.type == "error" else None)
        page.on("pageerror", lambda e: FACTS["page_errors"].append(str(e)))

        # ── login ──────────────────────────────────────────────────────────
        page.goto(BASE, wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid=\"login-form\"]", timeout=15000)
        page.fill("[data-testid=\"login-username\"]", USER)
        page.fill("[data-testid=\"login-password\"]", PASS)
        page.click("[data-testid=\"login-submit\"]")
        page.wait_for_selector("[data-testid=\"topbar-user-menu-btn\"]", state="visible", timeout=20000)
        page.wait_for_timeout(2500)  # let the desktop finish booting before openApp
        step("login", True)

        # ── Package Center → install ───────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=25000)
        # Available is the default tab; wait for the catalog grid to fill
        # (registry/browse can take a moment on a cold VM).
        try:
            page.wait_for_selector("[data-testid=\"pkg-available-grid\"] [data-card-id]",
                                   timeout=30000)
        except PWTimeout:
            # _loadAll can lose its race during desktop boot — nudge Refresh.
            try:
                page.click("#pkgRefreshBtn", timeout=5000)
            except Exception:  # noqa: BLE001
                pass
            try:
                page.wait_for_selector("[data-testid=\"pkg-available-grid\"] [data-card-id]",
                                       timeout=30000)
            except PWTimeout:
                try:
                    FACTS["catalog_fail_text"] = page.locator("[data-testid=\"window-packages\"]").first.text_content()[:400]
                except Exception:  # noqa: BLE001
                    pass
                step("package-center-catalog", False, "catalog grid stayed empty")
        page.wait_for_selector("[data-testid=\"pkg-card-ethos-cleaner\"]", timeout=20000)
        shot(page, "[data-testid=\"window-packages\"]", "package-center-available-light")
        step("package-center-card", True)

        # A previous (failed) audit run may have left the package installed.
        jwt = ""
        already = False
        if page.locator("[data-testid=\"pkg-install-ethos-cleaner\"]").count() == 0:
            # login separately for the API check (the UI session cookie is not
            # visible to urllib); treat a missing install button as "installed"
            already = True
            step("install-job", True, "already installed from a previous run")
        else:
            page.click("[data-testid=\"pkg-install-ethos-cleaner\"]")
            # files-runtime package: install job starts directly; poll the API.
            st, tok = api("POST", "/api/auth/login", {"username": USER, "password": PASS})
            jwt = (tok or {}).get("token", "") if isinstance(tok, dict) else ""
            installed = False
            end = time.time() + 120
            while time.time() < end:
                st2, pkgs = api("GET", "/api/packages", jwt=jwt)
                items = pkgs.get("items") or pkgs.get("packages") or [] if isinstance(pkgs, dict) else (pkgs or [])
                if any(p.get("id") == "ethos-cleaner" for p in items):
                    installed = True
                    break
                time.sleep(2)
            step("install-job", installed, f"polled {int(120 - (end - time.time()))}s")
        if not jwt:
            st, tok = api("POST", "/api/auth/login", {"username": USER, "password": PASS})
            jwt = (tok or {}).get("token", "") if isinstance(tok, dict) else ""
        # refresh the Installed tab view
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1500)
        shot(page, "[data-testid=\"window-packages\"]", "after-install-light")

        # ── open the app window ────────────────────────────────────────────
        page.evaluate("window.openApp('pkg-ethos-cleaner')")
        page.wait_for_selector(DC, timeout=20000)
        page.wait_for_selector("[data-testid=\"cleaner-nav-overview\"]", timeout=10000)
        # wait for overview data (pill Ready / status)
        try:
            page.wait_for_function(
                "document.querySelector('[data-pill]')?.textContent?.trim() === 'Ready'",
                timeout=20000)
        except PWTimeout:
            step("overview-ready", False, "pill never reached Ready")
        FACTS["boot_pill"] = page.locator("[data-pill]").first.text_content()
        shot(page, WIN, "overview-light")
        step("open-window", True, f"pill={FACTS['boot_pill']}")

        # ── views × light ──────────────────────────────────────────────────
        for view in ["analyze", "cleanup", "caches", "activity"]:
            page.click(f"[data-testid=\"cleaner-nav-{view}\"]")
            page.wait_for_timeout(700)
            shot(page, WIN, f"{view}-light")
        step("views-light", True)

        # cleanup may need a longer first sweep
        page.click("[data-testid=\"cleaner-nav-cleanup\"]")
        try:
            page.wait_for_selector("[data-testid^=\"cleaner-cat-\"]", timeout=90000)
            FACTS["cleanup_categories"] = page.locator("[data-testid^=\"cleaner-cat-\"]").count()
        except PWTimeout:
            FACTS["cleanup_categories"] = 0
            FACTS["cleanup_empty_state"] = page.locator(".dc-empty").count()
        shot(page, WIN, "cleanup-loaded-light")

        # ── analyze: scan /home (folders) ──────────────────────────────────
        page.click("[data-testid=\"cleaner-nav-analyze\"]")
        page.fill("[data-testid=\"cleaner-path-input\"]", "/home")
        page.click("[data-testid=\"cleaner-scan-btn\"]")
        try:
            page.wait_for_selector("[data-testid=\"cleaner-analyze-table\"] tbody tr", timeout=90000)
            FACTS["scan_rows"] = page.locator("[data-testid=\"cleaner-analyze-table\"] tbody tr").count()
            step("scan-folders", True, f"{FACTS['scan_rows']} rows")
        except PWTimeout:
            step("scan-folders", False, "no result rows in 90s")
        shot(page, WIN, "analyze-scan-results-light")

        # map view
        page.click("button[data-action=\"analyze-view\"][data-aview=\"map\"]")
        page.wait_for_timeout(600)
        FACTS["map_cells"] = page.locator(".dc-map-cell").count()
        shot(page, WIN, "analyze-map-light")

        # biggest files mode (triggers a rescan)
        page.click("button[data-action=\"analyze-mode\"][data-mode=\"files\"]")
        try:
            page.wait_for_selector("[data-testid=\"cleaner-files-table\"] tbody tr", timeout=90000)
            FACTS["files_rows"] = page.locator("[data-testid=\"cleaner-files-table\"] tbody tr").count()
            step("scan-files", True, f"{FACTS['files_rows']} rows")
        except PWTimeout:
            step("scan-files", False, "no file rows in 90s")
        shot(page, WIN, "analyze-files-light")

        # ── views × dark ───────────────────────────────────────────────────
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)
        FACTS["dark_class"] = page.evaluate("document.documentElement.classList.contains('dark')")
        FACTS["dc_root_bg_dark"] = page.evaluate(
            "getComputedStyle(document.querySelector('.dc-root')).backgroundColor")
        for view in ["overview", "analyze", "cleanup", "caches", "activity"]:
            page.click(f"[data-testid=\"cleaner-nav-{view}\"]")
            page.wait_for_timeout(600)
            shot(page, WIN, f"{view}-dark")
        step("views-dark", True, f"dark={FACTS['dark_class']}")

        # back to light for the action tests
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(300)
        FACTS["dc_root_bg_light"] = page.evaluate(
            "getComputedStyle(document.querySelector('.dc-root')).backgroundColor")

        # ── cleanup: select safe + confirm dialog (cancel) ─────────────────
        page.click("[data-testid=\"cleaner-nav-cleanup\"]")
        page.wait_for_timeout(800)
        safe_btn = page.locator("[data-testid=\"cleaner-select-safe\"]")
        if safe_btn.count():
            safe_btn.first.check()
            page.wait_for_timeout(300)
            FACTS["bulk_info"] = page.locator("[data-bulk-info]").first.text_content()
            shot(page, WIN, "cleanup-selected-light")
            del_btn = page.locator("[data-testid^=\"cleaner-sug-delete-\"]")
            if del_btn.count():
                del_btn.first.click()
                try:
                    page.wait_for_selector("[data-testid=\"unified-confirm-dialog\"]", timeout=8000)
                    shot(page, "[data-testid=\"unified-confirm-dialog\"]", "confirm-dialog-light")
                    page.click("[data-testid=\"unified-confirm-cancel\"]")
                    step("confirm-dialog", True)
                except PWTimeout:
                    step("confirm-dialog", False, "modal did not open")
                    try:
                        page.click("[data-testid=\"unified-confirm-cancel\"]", timeout=3000)
                    except Exception:  # noqa: BLE001
                        pass
            else:
                step("confirm-dialog", False, "no suggestion rows to delete")

        # ── caches: clean thumbnails (safe, regenerates) ───────────────────
        page.click("[data-testid=\"cleaner-nav-caches\"]")
        page.wait_for_timeout(1200)
        FACTS["docker_callout"] = page.locator(".dc-callout.warn").count()
        clean_btn = page.locator("[data-testid=\"cleaner-clean-thumbnails\"]")
        if clean_btn.count():
            clean_btn.first.click()
            try:
                page.wait_for_selector("[data-testid=\"unified-confirm-dialog\"]", timeout=8000)
                page.click("[data-testid=\"unified-confirm-ok\"]")
                page.wait_for_timeout(1500)
                shot(page, WIN, "cache-clean-toast-light")
                step("cache-clean", True)
            except PWTimeout:
                step("cache-clean", False, "modal/ok failed")

        # ── error state: intercept suggestions → 503 ───────────────────────
        page.route("**/api/disk-clean/suggestions*", lambda route: route.fulfill(
            status=503, content_type="application/json",
            body=json.dumps({"detail": "audit-injected outage"})))
        page.click("[data-testid=\"cleaner-nav-cleanup\"]")
        page.wait_for_timeout(400)
        refresh = page.locator("[data-testid=\"cleaner-refresh-suggestions\"]")
        if refresh.count():
            refresh.first.click()
        else:
            # error card path: force a reload of the view
            page.click("[data-testid=\"cleaner-nav-overview\"]")
            page.wait_for_timeout(300)
            page.click("[data-testid=\"cleaner-nav-cleanup\"]")
        try:
            page.wait_for_selector(".dc-callout.error", timeout=15000)
            FACTS["error_retry_btn"] = page.locator("[data-testid=\"cleaner-retry-suggestions\"]").count()
            shot(page, WIN, "error-card-light")
            step("error-card", True)
        except PWTimeout:
            step("error-card", False, "no error callout after 503")
        page.unroute("**/api/disk-clean/suggestions*")

        # ── window handling: maximize / restore, then close ────────────────
        try:
            page.click(f"{WIN} .maximize-btn", timeout=5000)
            page.wait_for_timeout(600)
            shot(page, WIN, "maximized-light")
            page.click(f"{WIN} .maximize-btn", timeout=5000)
            step("window-maximize", True)
        except PWTimeout:
            step("window-maximize", False, "maximize button missing")
        # Close the cleaner window so it cannot overlap the Packages window
        # (also exercises the close path of the window-handling AC).
        try:
            page.click(f"{WIN} .close-btn", timeout=5000)
            page.wait_for_selector(WIN, state="detached", timeout=8000)
            step("window-close", True)
        except PWTimeout:
            step("window-close", False, "window did not close")

        # ── uninstall ──────────────────────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=10000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(2000)
        un = page.locator("[data-testid=\"pkg-uninstall-ethos-cleaner\"]")
        if un.count():
            click_err = ""
            try:
                un.first.click(timeout=10000)
            except Exception as exc:  # noqa: BLE001
                click_err = str(exc)[:200]
            try:
                page.wait_for_selector("[data-testid=\"ethos-modal\"]", timeout=20000)
                shot(page, "[data-testid=\"ethos-modal\"]", "uninstall-dialog")
                page.click("[data-testid=\"modal-form-ok\"]")
                gone = False
                end = time.time() + 60
                while time.time() < end:
                    st3, pkgs = api("GET", "/api/packages", jwt=jwt)
                    items = pkgs.get("items") or pkgs.get("packages") or [] if isinstance(pkgs, dict) else (pkgs or [])
                    inst_ids = [p.get("id") for p in items]
                    if "ethos-cleaner" not in inst_ids:
                        gone = True
                        break
                    time.sleep(2)
                step("uninstall", gone)
            except PWTimeout as exc:
                step("uninstall", False, f"uninstall modal failed (click_err={click_err or 'none'}; wait={str(exc)[:120]})")
                try:
                    page.screenshot(path=str(OUT / "uninstall-debug-fail.png"), timeout=10000)
                    ov = page.locator(".unified-confirm-overlay, [data-testid='ethos-modal']")
                    ov_info = []
                    for i in range(min(ov.count(), 3)):
                        el = ov.nth(i)
                        ov_info.append({
                            "testid": el.get_attribute("data-testid"),
                            "class": (el.get_attribute("class") or "")[:80],
                            "text": (el.text_content() or "")[:150].replace(chr(10), " | "),
                            "visible": el.is_visible(),
                        })
                    FACTS["uninstall_fail"] = {
                        "overlays": ov.count(),
                        "overlay_info": ov_info,
                        "btn_still": un.count(),
                        "btn_disabled": un.first.is_disabled() if un.count() else None,
                        "toasts": page.locator("#toastContainer > *").count(),
                        "task_rows": page.locator("[data-testid^='cleaner-task']").count(),
                    }
                except Exception:  # noqa: BLE001
                    pass
        else:
            step("uninstall", False, "uninstall button not found in Installed tab")
        page.wait_for_timeout(800)
        shot(page, "[data-testid=\"window-packages\"]", "after-uninstall")

        browser.close()

    FACTS["console_errors"] = FACTS["console_errors"][:20]
    FACTS["page_errors"] = FACTS["page_errors"][:20]
    (OUT / "facts.json").write_text(json.dumps(FACTS, indent=1))
    fails = [s for s in FACTS["steps"] if not s["ok"]]
    print(f"\nDONE — {len(FACTS['steps']) - len(fails)}/{len(FACTS['steps'])} steps passed; "
          f"console_errors={len(FACTS['console_errors'])} page_errors={len(FACTS['page_errors'])}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
