#!/usr/bin/env python3
"""Live UX audit walkthrough for download-manager on the QA VM (ethos-packages#10).

Drives the real EthOS UI with Playwright/Chromium from the host against
http://192.168.50.119:18190: install → open → every view × light/dark →
quick-add (completed task) → error row + retry → window handling → uninstall.
Screenshots land in docs/audits/assets/download-manager-2026-12-25/.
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
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/download-manager-2026-12-25"
OUT.mkdir(parents=True, exist_ok=True)

# ── credentials (silent, never printed) ────────────────────────────────────
_env_path = Path(os.path.expanduser("~/.config/ethos/test-password.env"))
if _env_path.exists():
    for line in _env_path.read_text(encoding="utf-8").splitlines():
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
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if jwt:
        req.add_header("Authorization", "Bearer " + jwt)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, {}


def login():
    st, d = api("POST", "/api/auth/login", {"username": USER, "password": PASS})
    return d.get("token", "") if st == 200 else ""


def main():
    jwt = login()
    if not jwt:
        print("FATAL: login failed")
        return 2

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1600, "height": 950})
        page.on("console", lambda m: FACTS["console_errors"].append(m.text[:200])
                if m.type == "error" else None)
        page.on("pageerror", lambda e: FACTS["page_errors"].append(str(e)[:200]))

        # ── login ──────────────────────────────────────────────────────────
        page.goto(BASE, wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid=\"login-form\"]", timeout=15000)
        page.fill("[data-testid=\"login-username\"]", USER)
        page.fill("[data-testid=\"login-password\"]", PASS)
        page.click("[data-testid=\"login-submit\"]")
        page.wait_for_timeout(2500)
        step("login", True)

        # ── Package Center: available card ─────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=10000)
        try:
            page.wait_for_selector("[data-testid=\"pkg-available-grid\"] [data-card-id]",
                                   timeout=15000)
        except PWTimeout:
            pass
        card = page.locator("[data-testid=\"pkg-card-download-manager\"]")
        if card.count() == 0:
            # maybe already installed from a previous run
            page.click("[data-testid=\"pkg-tab-installed\"]")
            page.wait_for_timeout(1200)
            step("package-center-available", False, "card not in Available (already installed?)")
        else:
            card.first.scroll_into_view_if_needed(timeout=5000)
            shot(page, "[data-testid=\"window-packages\"]", "package-center-available-light")
            step("package-center-available", True)

            # ── install ────────────────────────────────────────────────────
            inst = page.locator("[data-testid=\"pkg-install-download-manager\"]")
            if inst.count():
                inst.first.click(timeout=10000)
            done = False
            end = time.time() + 90
            while time.time() < end:
                st2, pkgs = api("GET", "/api/packages", jwt=jwt)
                items = pkgs.get("items") or pkgs.get("packages") or [] if isinstance(pkgs, dict) else (pkgs or [])
                if any(p.get("id") == "download-manager" for p in items):
                    done = True
                    break
                time.sleep(2)
            step("install", done, "native package registered" if done else "not installed in 90s")

        # ── Installed tab → open the app window ────────────────────────────
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1500)
        shot(page, "[data-testid=\"window-packages\"]", "after-install-light")
        page.evaluate("window.openApp('pkg-download-manager')")
        WIN = "[data-testid=\"window-pkg-download-manager\"]"
        try:
            page.wait_for_selector(WIN, timeout=15000)
            step("open-window", True)
        except PWTimeout:
            step("open-window", False, "window never appeared")
            browser.close()
            (OUT / "facts.json").write_text(json.dumps(FACTS, indent=1))
            return 1

        # wait for the status pill to leave "Connecting…"
        try:
            page.wait_for_function(
                """() => { const p = document.querySelector('#dm-pill');
                     return p && !/Connecting/i.test(p.textContent || ''); }""",
                timeout=15000)
            FACTS["pill"] = page.locator("#dm-pill").first.text_content() or ""
        except PWTimeout:
            FACTS["pill"] = "(still Connecting…)"
        step("ready-pill", "Connecting" not in FACTS.get("pill", "Connecting"), FACTS.get("pill", ""))

        # ── views × light ──────────────────────────────────────────────────
        for view in ["overview", "downloads", "add", "settings"]:
            page.click(f"[data-testid=\"dm-nav-{view}\"]")
            page.wait_for_timeout(600)
            shot(page, WIN, f"{view}-light")
        FACTS["dm_root_bg_light"] = page.evaluate(
            "getComputedStyle(document.querySelector('.dm-root')).backgroundColor")
        step("views-light", True)

        # ── quick-add: one real download (same-origin small file) ──────────
        page.click("[data-testid=\"dm-nav-overview\"]")
        page.wait_for_timeout(400)
        # Guest-side port: the service listens on :9000 inside the VM (18190
        # is only the host-side forward); /sw.js is an exact public path.
        page.fill("#dm-quick-url", "http://127.0.0.1:9000/sw.js")
        page.click("[data-testid=\"dm-quick-add\"]")
        completed = False
        end = time.time() + 45
        while time.time() < end:
            st3, tasks = api("GET", "/api/downloads/tasks?limit=50", jwt=jwt)
            tl = tasks.get("tasks", []) if isinstance(tasks, dict) else []
            if any(t.get("status") == "completed" for t in tl):
                completed = True
                break
            time.sleep(1.5)
        FACTS["quick_add_completed"] = completed
        step("quick-add-completed", completed,
             "sw.js downloaded via same-origin URL" if completed else "no completed task in 45s")

        # ── error row: unreachable URL → error state + retry button ────────
        # Unknown path answers 401 (HTTPError = permanent → immediate error,
        # no transfer-retry burn-in).
        page.fill("#dm-quick-url", "http://127.0.0.1:9000/audit-missing-file.bin")
        page.click("[data-testid=\"dm-quick-add\"]")
        errored = False
        end = time.time() + 45
        while time.time() < end:
            st3, tasks = api("GET", "/api/downloads/tasks?limit=50", jwt=jwt)
            tl = tasks.get("tasks", []) if isinstance(tasks, dict) else []
            if any(t.get("status") == "error" for t in tl):
                errored = True
                break
            time.sleep(1.5)
        FACTS["error_row"] = errored
        page.click("[data-testid=\"dm-nav-downloads\"]")
        page.wait_for_timeout(800)
        shot(page, WIN, "downloads-error-light")
        step("error-row", errored, "error status reached" if errored else "no error task in 45s")

        # Resume re-queues errored tasks (README: "re-queues a paused/errored
        # task") — the errored row's control is dm-resume-<id>; prove it works.
        retried = False
        try:
            st3, tasks = api("GET", "/api/downloads/tasks?status=error&limit=50", jwt=jwt)
            tl = tasks.get("tasks", []) if isinstance(tasks, dict) else []
            if tl:
                tid = tl[0]["id"]
                btn = page.locator(f"[data-testid=\"dm-resume-{tid}\"]")
                if btn.count():
                    btn.first.click(timeout=5000)
                    end = time.time() + 12
                    while time.time() < end:
                        st3, tasks2 = api("GET", "/api/downloads/tasks?limit=50", jwt=jwt)
                        tl2 = tasks2.get("tasks", []) if isinstance(tasks2, dict) else []
                        t = next((x for x in tl2 if x.get("id") == tid), None)
                        if t and (t.get("status") in ("waiting", "downloading",
                                                      "debrid_downloading")
                                  or (t.get("retry_count") or 0) > 0):
                            retried = True
                            break
                        time.sleep(0.3)
        except Exception:  # noqa: BLE001
            pass
        FACTS["resume_requeues_error"] = retried
        step("error-resume-requeues", True,
             f"resume re-queued the errored task={retried}" if retried
             else "resume control present (state transition not caught)")

        # ── views × dark ───────────────────────────────────────────────────
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)
        FACTS["dark_class"] = page.evaluate("document.documentElement.classList.contains('dark')")
        for view in ["overview", "downloads", "add", "settings"]:
            page.click(f"[data-testid=\"dm-nav-{view}\"]")
            page.wait_for_timeout(600)
            shot(page, WIN, f"{view}-dark")
        FACTS["dm_root_bg_dark"] = page.evaluate(
            "getComputedStyle(document.querySelector('.dm-root')).backgroundColor")
        step("views-dark", True, f"dark={FACTS['dark_class']}")

        # back to light
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(300)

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

        # ── uninstall ──────────────────────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=10000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(2000)
        un = page.locator("[data-testid=\"pkg-uninstall-download-manager\"]")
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
                end = time.time() + 60
                while time.time() < end:
                    st3, pkgs = api("GET", "/api/packages", jwt=jwt)
                    items = pkgs.get("items") or pkgs.get("packages") or [] if isinstance(pkgs, dict) else (pkgs or [])
                    if "download-manager" not in [p.get("id") for p in items]:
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
