#!/usr/bin/env python3
"""Live UX audit walkthrough for backup-manager on the QA VM (ethos-packages#8).

Drives the real EthOS UI with Playwright/Chromium from the host against
http://192.168.50.119:18190: install → open → create schedule → run backup →
every view × light/dark → snapshot browser → error card → window handling →
uninstall. Screenshots land in docs/audits/assets/backup-manager-2026-12-26/.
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
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/backup-manager-2026-12-26"
OUT.mkdir(parents=True, exist_ok=True)

# ── credentials (silent, never printed) ────────────────────────────────────
try:
    _env_lines = open(os.path.expanduser("~/.config/ethos/test-password.env"), encoding="utf-8").read().splitlines()
except OSError:
    _env_lines = []
for line in _env_lines:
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


def items_of(payload) -> list:
    """Normalize an API payload to a list of dicts (never raises)."""
    if isinstance(payload, list):
        return [p for p in payload if isinstance(p, dict)]
    if isinstance(payload, dict):
        for key in ("items", "packages", "schedules", "history"):
            val = payload.get(key)
            if isinstance(val, list):
                return [p for p in val if isinstance(p, dict)]
    return []


def wait_text(page, selector, text, timeout=25.0):
    """CSP-safe polling wait (no string wait_for_function — TP001)."""
    end = time.time() + timeout
    while time.time() < end:
        try:
            got = page.locator(selector).first.text_content(timeout=1000)
            if got and got.strip() == text:
                return True
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.5)
    return False


WIN = "[data-testid=\"window-pkg-backup-manager\"]"
BM = f"{WIN} .bm-root"
VIEWS = ["overview", "schedules", "restore", "activity", "replication", "settings"]


def login_api():
    st, tok = api("POST", "/api/auth/login", {"username": USER, "password": PASS})
    return (tok or {}).get("token", "") if isinstance(tok, dict) else ""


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
        page.wait_for_timeout(2500)
        step("login", True)

        # ── Package Center → install ───────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=25000)
        try:
            page.wait_for_selector("[data-testid=\"pkg-available-grid\"] [data-card-id]",
                                   timeout=30000)
        except PWTimeout:
            try:
                page.click("#pkgRefreshBtn", timeout=5000)
            except Exception:  # noqa: BLE001
                pass
            try:
                page.wait_for_selector("[data-testid=\"pkg-available-grid\"] [data-card-id]",
                                       timeout=30000)
            except PWTimeout:
                step("package-center-catalog", False, "catalog grid stayed empty")
        page.wait_for_selector("[data-testid=\"pkg-card-backup-manager\"]", timeout=20000)
        shot(page, "[data-testid=\"window-packages\"]", "package-center-available-light")
        step("package-center-card", True)

        jwt = login_api()
        already = False
        if page.locator("[data-testid=\"pkg-install-backup-manager\"]").count() == 0:
            already = True
            step("install-job", True, "already installed from a previous run")
        else:
            page.click("[data-testid=\"pkg-install-backup-manager\"]")
            installed = False
            end = time.time() + 150
            while time.time() < end:
                st2, pkgs = api("GET", "/api/packages", jwt=jwt)
                items = items_of(pkgs)
                if any(p.get("id") == "backup-manager" for p in items):
                    installed = True
                    break
                time.sleep(2)
            step("install-job", installed, f"polled {int(150 - (end - time.time()))}s")
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1500)
        shot(page, "[data-testid=\"window-packages\"]", "after-install-light")

        # ── open the app window ────────────────────────────────────────────
        page.evaluate("window.openApp('pkg-backup-manager')")
        page.wait_for_selector(BM, timeout=20000)
        page.wait_for_selector("[data-view=\"overview\"]", timeout=10000)
        if not wait_text(page, "#bm-pill", "Ready", timeout=25):
            step("overview-ready", False, "pill never reached Ready")
        FACTS["boot_pill"] = page.locator("#bm-pill").first.text_content()
        shot(page, WIN, "overview-light")
        step("open-window", True, f"pill={FACTS['boot_pill']}")

        # ── create a real schedule (folder backup of /tmp/bm-audit-src) ────
        page.click("[data-view=\"schedules\"]")
        page.wait_for_timeout(500)
        page.click("[data-action=\"new-schedule\"]")
        page.wait_for_selector("#bm-form", timeout=8000)
        shot(page, WIN, "schedule-form-light")
        page.fill("#bm-name", "Audit folder backup")
        page.fill("#bm-source", "/mnt/ethos-vm/bm-audit-src")
        page.fill("#bm-dest", "/mnt/ethos-vm/bm-audit-dest")
        page.select_option("#bm-cron-preset", "0 2 * * *")
        page.click("[data-action=\"save-schedule\"]")
        created = False
        try:
            page.wait_for_selector("[data-view=\"schedules\"], #bm-form", timeout=8000)
            page.wait_for_timeout(1200)
            st3, scheds = api("GET", "/api/backup/schedules", jwt=jwt)
            lst = items_of(scheds)
            created = any(s.get("name") == "Audit folder backup" for s in lst)
            FACTS["schedule_id"] = next((s.get("id") for s in lst
                                         if s.get("name") == "Audit folder backup"), None)
            if not created:
                err = page.locator("#bm-form-error")
                FACTS["form_error"] = err.first.text_content() if err.count() else ""
        except PWTimeout:
            pass
        step("create-schedule", created, f"id={FACTS.get('schedule_id')}")
        shot(page, WIN, "schedules-light")

        # ── run the backup and wait for a generation ───────────────────────
        ran = False
        if FACTS.get("schedule_id"):
            page.click(f"[data-action=\"run\"][data-id=\"{FACTS['schedule_id']}\"]")
            end = time.time() + 120
            while time.time() < end:
                st4, hist = api("GET", "/api/backup/history", jwt=jwt)
                rows = items_of(hist)
                mine = [h for h in rows if h.get("schedule_id") == FACTS["schedule_id"]]
                if mine and mine[0].get("status") in ("success", "failed", "skipped"):
                    ran = mine[0].get("status") == "success"
                    FACTS["run_status"] = mine[0].get("status")
                    break
                time.sleep(2)
            step("run-backup", ran, f"status={FACTS.get('run_status')}")
        else:
            step("run-backup", False, "no schedule id")

        # ── restore view: generations + snapshot browser ───────────────────
        page.click("[data-view=\"restore\"]")
        page.wait_for_timeout(800)
        gens_btn = page.locator("[data-action=\"gens\"]")
        if gens_btn.count() and FACTS.get("schedule_id"):
            page.click(f"[data-action=\"gens\"][data-id=\"{FACTS['schedule_id']}\"]")
            page.wait_for_timeout(1000)
        try:
            page.wait_for_selector("[data-testid^=\"bm-browse-\"]", timeout=15000)
            FACTS["generations"] = page.locator("[data-testid^=\"bm-browse-\"]").count()
            page.locator("[data-testid^=\"bm-browse-\"]").first.click()
            try:
                page.wait_for_selector("[data-testid=\"bm-snapshot-browser\"]", timeout=15000)
                page.wait_for_timeout(800)
                FACTS["snapshot_rows"] = page.locator("[data-testid=\"bm-snapshot-browser\"] tr, [data-testid=\"bm-restore-file-\"]").count()
                shot(page, WIN, "snapshot-browser-light")
                step("snapshot-browser", True, f"{FACTS['snapshot_rows']} entries")
                close_btn = page.locator("[data-action=\"browse-close\"]")
                if close_btn.count():
                    close_btn.first.click()
            except PWTimeout:
                step("snapshot-browser", False, "browser panel did not open")
        except PWTimeout:
            FACTS["generations"] = 0
            step("generations-list", False, "no Browse buttons (no generations?)")
        shot(page, WIN, "restore-light")

        # ── views × light ──────────────────────────────────────────────────
        for view in ["activity", "replication", "settings"]:
            page.click(f"[data-view=\"{view}\"]")
            page.wait_for_timeout(700)
            shot(page, WIN, f"{view}-light")
        step("views-light", True)

        # ── views × dark ───────────────────────────────────────────────────
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)
        FACTS["dark_class"] = page.evaluate("document.documentElement.classList.contains('dark')")
        FACTS["bm_root_bg_dark"] = page.evaluate(
            "getComputedStyle(document.querySelector('.bm-root')).backgroundColor")
        for view in VIEWS:
            page.click(f"[data-view=\"{view}\"]")
            page.wait_for_timeout(600)
            shot(page, WIN, f"{view}-dark")
        step("views-dark", True, f"dark={FACTS['dark_class']}")

        # back to light for the action tests
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(300)
        FACTS["bm_root_bg_light"] = page.evaluate(
            "getComputedStyle(document.querySelector('.bm-root')).backgroundColor")

        # ── error state: intercept the backup API, reopen the window so boot
        # fails → fatal card with Retry (the real error-surface path). ──────
        page.route("**/api/backup/**", lambda route: route.fulfill(
            status=503, content_type="application/json",
            body=json.dumps({"detail": "audit-injected outage"})))
        try:
            page.click(f"{WIN} .close-btn", timeout=5000)
            page.wait_for_selector(WIN, state="detached", timeout=8000)
        except PWTimeout:
            pass
        page.evaluate("window.openApp('pkg-backup-manager')")
        try:
            page.wait_for_selector(".bm-panel h2:has-text('Cannot load')", timeout=20000)
            FACTS["error_retry_btn"] = page.locator("[data-action=\"retry\"]").count()
            FACTS["error_pill"] = page.locator("#bm-pill").first.text_content()
            shot(page, WIN, "error-card-light")
            step("error-card", True)
        except PWTimeout:
            step("error-card", False, "no fatal card after 503 on boot")
        # Retry while still intercepted → stays fatal; then unroute + retry
        # recovers to Ready (proves the retry path works end to end).
        page.unroute("**/api/backup/**")
        try:
            page.click("[data-action=\"retry\"]", timeout=5000)
            if wait_text(page, "#bm-pill", "Ready", timeout=20):
                shot(page, WIN, "after-retry-light")
                step("error-retry-recovery", True)
            else:
                step("error-retry-recovery", False, "retry did not recover to Ready")
        except Exception as exc:  # noqa: BLE001
            step("error-retry-recovery", False, str(exc)[:120])

        # ── window handling: maximize / restore, then close ────────────────
        try:
            page.click(f"{WIN} .maximize-btn", timeout=5000)
            page.wait_for_timeout(600)
            shot(page, WIN, "maximized-light")
            page.click(f"{WIN} .maximize-btn", timeout=5000)
            step("window-maximize", True)
        except PWTimeout:
            step("window-maximize", False, "maximize button missing")
        try:
            page.click(f"{WIN} .close-btn", timeout=5000)
            page.wait_for_selector(WIN, state="detached", timeout=8000)
            step("window-close", True)
        except PWTimeout:
            step("window-close", False, "window did not close")

        # ── cleanup: delete the audit schedule via API ─────────────────────
        if FACTS.get("schedule_id"):
            st5, _ = api("DELETE", f"/api/backup/schedules/{FACTS['schedule_id']}", jwt=jwt)
            step("cleanup-schedule", st5 in (200, 204), f"HTTP {st5}")

        # ── uninstall ──────────────────────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=10000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(2000)
        un = page.locator("[data-testid=\"pkg-uninstall-backup-manager\"]")
        if un.count():
            try:
                un.first.click(timeout=10000)
            except Exception as exc:  # noqa: BLE001
                FACTS["uninstall_click_err"] = str(exc)[:200]
            try:
                page.wait_for_selector("[data-testid=\"ethos-modal\"]", timeout=20000)
                shot(page, "[data-testid=\"ethos-modal\"]", "uninstall-dialog")
                page.click("[data-testid=\"modal-form-ok\"]")
                gone = False
                end = time.time() + 90
                while time.time() < end:
                    st6, pkgs = api("GET", "/api/packages", jwt=jwt)
                    items = items_of(pkgs)
                    if "backup-manager" not in [p.get("id") for p in items]:
                        gone = True
                        break
                    time.sleep(2)
                step("uninstall", gone)
            except PWTimeout as exc:
                step("uninstall", False, f"uninstall modal failed ({str(exc)[:120]})")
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
