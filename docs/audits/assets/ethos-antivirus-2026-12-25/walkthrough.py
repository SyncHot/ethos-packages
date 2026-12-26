#!/usr/bin/env python3
"""Live UX audit walkthrough for ethos-antivirus on the QA VM (ethos-packages#11).

Drives the real EthOS UI with Playwright/Chromium from the host against
http://192.168.50.119:18190: install → open → ClamAV ready → EICAR custom scan
→ quick scan → every view × light/dark → settings/schedule/quarantine/logs/
update actions → native-confirm capture → error injection → window handling →
uninstall. Screenshots land in docs/audits/assets/ethos-antivirus-2026-12-25/.

Prerequisite (planted separately over SSH): /home/qa/eicar-test.com — the
standard EICAR test file, harmless, detected by ClamAV as Eicar-Signature.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout  # type: ignore[import-not-found]

BASE = "http://192.168.50.119:18190"
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/ethos-antivirus-2026-12-25"
OUT.mkdir(parents=True, exist_ok=True)

# ── credentials (silent, never printed) ────────────────────────────────────
try:
    _env_lines = Path(os.path.expanduser("~/.config/ethos/test-password.env")).read_text().splitlines()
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

FACTS: dict = {"steps": [], "console_errors": [], "page_errors": [], "dialogs": []}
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


def pill_text(page):
    try:
        return page.locator(".av-pill").first.text_content().strip()
    except Exception:  # noqa: BLE001
        return "?"


def status_text(page):
    try:
        return page.locator("[data-status]").first.text_content().strip()
    except Exception:  # noqa: BLE001
        return "?"


WIN = "[data-testid=\"window-pkg-ethos-antivirus\"]"
AV = f"{WIN} .av-root"
PROXY_HEALTH = "**/api/packages/ethos-antivirus/proxy/api/health*"


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1600, "height": 950})
        page = ctx.new_page()
        page.on("console", lambda m: FACTS["console_errors"].append(m.text)
                if m.type == "error" else None)
        page.on("pageerror", lambda e: FACTS["page_errors"].append(str(e)))

        def on_dialog(dialog):
            FACTS["dialogs"].append({"type": dialog.type, "message": dialog.message})
            dialog.dismiss()  # never confirm destructive actions in the audit

        page.on("dialog", on_dialog)

        # ── login ──────────────────────────────────────────────────────────
        page.goto(BASE, wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid=\"login-form\"]", timeout=15000)
        page.fill("[data-testid=\"login-username\"]", USER)
        page.fill("[data-testid=\"login-password\"]", PASS)
        page.click("[data-testid=\"login-submit\"]")
        page.wait_for_selector("[data-testid=\"topbar-user-menu-btn\"]", state="visible", timeout=20000)
        page.wait_for_timeout(2500)
        step("login", True)

        # ── Package Center → install (compose runtime) ─────────────────────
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
        page.wait_for_selector("[data-testid=\"pkg-card-ethos-antivirus\"]", timeout=20000)
        shot(page, "[data-testid=\"window-packages\"]", "package-center-available-light")
        step("package-center-card", True)

        st, tok = api("POST", "/api/auth/login", {"username": USER, "password": PASS})
        jwt = (tok or {}).get("token", "") if isinstance(tok, dict) else ""

        already = page.locator("[data-testid=\"pkg-install-ethos-antivirus\"]").count() == 0
        if already:
            step("install-job", True, "already installed from a previous run")
        else:
            page.click("[data-testid=\"pkg-install-ethos-antivirus\"]")
            page.wait_for_timeout(4000)
            try:
                shot(page, "[data-testid=\"window-packages\"]", "install-progress-light")
            except Exception:  # noqa: BLE001
                pass
            installed = False
            end = time.time() + 600  # compose pull can be slow on a cold VM
            while time.time() < end:
                st2, pkgs = api("GET", "/api/packages", jwt=jwt)
                if isinstance(pkgs, dict):
                    items = pkgs.get("items") or pkgs.get("packages") or []
                else:
                    items = pkgs if isinstance(pkgs, list) else []
                if any(p.get("id") == "ethos-antivirus" for p in items):
                    installed = True
                    break
                time.sleep(3)
            step("install-job", installed, f"polled {int(600 - (end - time.time()))}s")
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1500)
        shot(page, "[data-testid=\"window-packages\"]", "after-install-light")

        # ── open the app window; capture the starting state ────────────────
        page.evaluate("window.openApp('pkg-ethos-antivirus')")
        page.wait_for_selector(AV, timeout=20000)
        page.wait_for_timeout(1200)
        FACTS["boot_pill"] = pill_text(page)
        shot(page, WIN, "overview-starting-light")
        step("open-window", True, f"pill={FACTS['boot_pill']}")

        # wait for ClamAV ready (freshclam DB download on first run)
        ready = False
        end = time.time() + 720
        while time.time() < end:
            if pill_text(page) == "Scanner ready":
                ready = True
                break
            page.wait_for_timeout(5000)
        FACTS["ready_pill"] = pill_text(page)
        FACTS["ready_status"] = status_text(page)
        step("clamav-ready", ready, f"pill={FACTS['ready_pill']} after {int(720 - (end - time.time()))}s")
        if not ready:
            shot(page, WIN, "overview-not-ready-light")

        # ── custom scan of /home/qa (EICAR file planted there) ─────────────
        page.fill("#av-path", "/home/qa")
        page.click("[data-scan-custom]")
        scan_done = False
        end = time.time() + 300
        while time.time() < end:
            if page.locator("[data-results]:not([hidden])").count():
                scan_done = True
                break
            page.wait_for_timeout(2000)
        FACTS["custom_scan"] = {
            "results_visible": scan_done,
            "clean": page.locator("[data-clean]").first.text_content() if scan_done else "?",
            "threats": page.locator("[data-threats]").first.text_content() if scan_done else "?",
            "threat_rows": page.locator("[data-threat-rows] tr").count() if scan_done else 0,
            "status": status_text(page),
            "toast_count": page.locator("#toastContainer > *").count(),
        }
        shot(page, WIN, "overview-custom-scan-results-light")
        step("custom-scan-eicar", scan_done and FACTS["custom_scan"]["threats"] not in ("0", "?"),
             json.dumps(FACTS["custom_scan"]))

        # ── quick scan /home (main action) ─────────────────────────────────
        page.click("[data-scan=\"quick\"]")
        quick_done = False
        end = time.time() + 480
        while time.time() < end:
            txt = status_text(page)
            if "Quick scan finished" in txt or "Quick scan failed" in txt:
                quick_done = True
                break
            page.wait_for_timeout(3000)
        FACTS["quick_scan"] = {"done": quick_done, "status": status_text(page),
                               "clean": page.locator("[data-clean]").first.text_content(),
                               "threats": page.locator("[data-threats]").first.text_content()}
        shot(page, WIN, "overview-quick-scan-light")
        step("quick-scan", quick_done, json.dumps(FACTS["quick_scan"]))

        # ── views × light ──────────────────────────────────────────────────
        for view in ["quarantine", "logs", "settings", "schedule", "update"]:
            page.click(f"[data-tab=\"{view}\"]")
            page.wait_for_timeout(700)
            shot(page, WIN, f"{view}-light")
        step("views-light", True)

        # ── settings: whitelist tag + Apply ────────────────────────────────
        page.click("[data-tab=\"settings\"]")
        page.wait_for_timeout(500)
        page.fill("[data-whitelist-input]", "/home/qa/audit-whitelist")
        page.click("[data-whitelist-add]")
        page.wait_for_timeout(300)
        FACTS["whitelist_tags_before_apply"] = page.locator(".av-tag").count()
        page.click("[data-settings-save]")
        page.wait_for_timeout(1200)
        FACTS["settings_status"] = status_text(page)
        FACTS["settings_toast"] = page.locator("#toastContainer > *").count()
        shot(page, WIN, "settings-applied-light")
        step("settings-apply", "applied" in FACTS["settings_status"].lower(),
             json.dumps({k: FACTS[k] for k in ("whitelist_tags_before_apply", "settings_status")}))

        # ── schedule: add → toggle → delete ────────────────────────────────
        page.click("[data-tab=\"schedule\"]")
        page.wait_for_timeout(500)
        page.fill("[data-sched-path]", "/home/qa")
        page.select_option("[data-sched-frequency]", "daily")
        page.fill("[data-sched-time]", "03:00")
        page.click("[data-sched-add]")
        page.wait_for_timeout(1200)
        rows = page.locator("[data-schedule-rows] tr").count()
        shot(page, WIN, "schedule-added-light")
        step("schedule-add", rows >= 1, f"{rows} row(s)")
        if rows:
            page.locator("[data-schedule-rows] tr").first.locator("button", has_text="Disable").click()
            page.wait_for_timeout(800)
            FACTS["schedule_toggle_status"] = status_text(page)
            page.locator("[data-schedule-rows] tr").first.locator("button", has_text="Delete").click()
            page.wait_for_timeout(800)
            FACTS["schedule_rows_after_delete"] = page.locator("[data-schedule-rows] tr").count()
        step("schedule-toggle-delete", True, json.dumps({k: FACTS.get(k) for k in
             ("schedule_toggle_status", "schedule_rows_after_delete")}))

        # ── quarantine: single delete + Delete-all native confirm ──────────
        page.click("[data-tab=\"quarantine\"]")
        page.wait_for_timeout(800)
        FACTS["quarantine_rows"] = page.locator("[data-quarantine-rows] tr").count()
        shot(page, WIN, "quarantine-populated-light")
        if FACTS["quarantine_rows"]:
            page.locator("[data-quarantine-rows] tr").first.locator("button", has_text="Delete").click()
            page.wait_for_timeout(1000)
            FACTS["quarantine_rows_after_delete"] = page.locator("[data-quarantine-rows] tr").count()
            step("quarantine-single-delete", True,
                 f"{FACTS['quarantine_rows']} → {FACTS['quarantine_rows_after_delete']}")
        # Delete all → native window.confirm (finding F-01 evidence)
        clear_btn = page.locator("[data-quarantine-clear]")
        if clear_btn.count() and not clear_btn.first.is_disabled():
            before = len(FACTS["dialogs"])
            clear_btn.first.click()
            page.wait_for_timeout(800)
            FACTS["quarantine_clear_native_confirm"] = len(FACTS["dialogs"]) > before
        else:
            FACTS["quarantine_clear_native_confirm"] = "no items (already deleted)"

        # ── logs: Clear log native confirm ─────────────────────────────────
        page.click("[data-tab=\"logs\"]")
        page.wait_for_timeout(700)
        FACTS["log_rows"] = page.locator("[data-log-rows] tr").count()
        clear_logs = page.locator("[data-logs-clear]")
        if clear_logs.count() and not clear_logs.first.is_disabled():
            before = len(FACTS["dialogs"])
            clear_logs.first.click()
            page.wait_for_timeout(800)
            FACTS["logs_clear_native_confirm"] = len(FACTS["dialogs"]) > before
        else:
            FACTS["logs_clear_native_confirm"] = "no logs"
        step("native-confirms", True, json.dumps({k: FACTS.get(k) for k in
             ("quarantine_clear_native_confirm", "logs_clear_native_confirm")}))

        # ── update: reload definitions ─────────────────────────────────────
        page.click("[data-tab=\"update\"]")
        page.wait_for_timeout(500)
        FACTS["defs_engine"] = page.locator("[data-def-engine]").first.text_content()
        FACTS["defs_signature"] = page.locator("[data-def-signature]").first.text_content()
        page.click("[data-defs-reload]")
        page.wait_for_timeout(2500)
        FACTS["reload_status"] = status_text(page)
        shot(page, WIN, "update-reloaded-light")
        step("definitions-reload", True, json.dumps({k: FACTS.get(k) for k in
             ("defs_engine", "defs_signature", "reload_status")}))

        # ── views × dark ───────────────────────────────────────────────────
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)
        FACTS["dark_class"] = page.evaluate("document.documentElement.classList.contains('dark')")
        FACTS["av_root_bg_dark"] = page.evaluate(
            "getComputedStyle(document.querySelector('.av-root')).backgroundColor")
        for view in ["overview", "quarantine", "logs", "settings", "schedule", "update"]:
            page.click(f"[data-tab=\"{view}\"]")
            page.wait_for_timeout(600)
            shot(page, WIN, f"{view}-dark")
        step("views-dark", True, f"dark={FACTS['dark_class']} bg={FACTS['av_root_bg_dark']}")

        # back to light
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(300)
        FACTS["av_root_bg_light"] = page.evaluate(
            "getComputedStyle(document.querySelector('.av-root')).backgroundColor")

        # ── error state: intercept health proxy → 500 ──────────────────────
        page.route(PROXY_HEALTH, lambda route: route.fulfill(
            status=500, content_type="application/json",
            body=json.dumps({"detail": "audit-injected outage"})))
        # force a health poll failure (poll runs every 5 s)
        end = time.time() + 20
        while time.time() < end:
            if "offline" in pill_text(page).lower():
                break
            page.wait_for_timeout(1000)
        FACTS["error_pill"] = pill_text(page)
        FACTS["error_status"] = status_text(page)
        shot(page, WIN, "error-state-light")
        step("error-state", "offline" in FACTS["error_pill"].lower(),
             json.dumps({"pill": FACTS["error_pill"], "status": FACTS["error_status"][:120]}))
        page.unroute(PROXY_HEALTH)
        # recovery: polling should bring the pill back
        recovered = False
        end = time.time() + 30
        while time.time() < end:
            if pill_text(page) == "Scanner ready":
                recovered = True
                break
            page.wait_for_timeout(2000)
        step("error-recovery", recovered, f"pill={pill_text(page)}")

        # ── window handling: maximize / restore, close ─────────────────────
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

        # ── uninstall ──────────────────────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=10000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(2000)
        un = page.locator("[data-testid=\"pkg-uninstall-ethos-antivirus\"]")
        if un.count():
            try:
                un.first.click(timeout=10000)
            except Exception as exc:  # noqa: BLE001
                FACTS["uninstall_click_err"] = str(exc)[:200]
            try:
                page.wait_for_selector("[data-testid=\"ethos-modal\"]", timeout=20000)
                shot(page, "[data-testid=\"ethos-modal\"]", "uninstall-dialog")
                # prefer deleting the data volume so the VM returns to a clean state
                for cb in page.locator("[data-testid=\"ethos-modal\"] input[type=\"checkbox\"]:checked").all():
                    pass
                boxes = page.locator("[data-testid=\"ethos-modal\"] input[type=\"checkbox\"]")
                FACTS["uninstall_checkboxes"] = boxes.count()
                if boxes.count():
                    boxes.first.check()
                page.click("[data-testid=\"modal-form-ok\"]")
                gone = False
                end = time.time() + 120
                while time.time() < end:
                    st3, pkgs = api("GET", "/api/packages", jwt=jwt)
                    if isinstance(pkgs, dict):
                        items = pkgs.get("items") or pkgs.get("packages") or []
                    else:
                        items = pkgs if isinstance(pkgs, list) else []
                    if "ethos-antivirus" not in [p.get("id") for p in items]:
                        gone = True
                        break
                    time.sleep(2)
                step("uninstall", gone)
            except PWTimeout as exc:
                step("uninstall", False, f"uninstall modal failed: {str(exc)[:150]}")
        else:
            step("uninstall", False, "uninstall button not found")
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
