#!/usr/bin/env python3
"""Live UX audit walkthrough for domains on the QA VM (ethos-packages#9).

Drives the real EthOS UI with Playwright/Chromium from the host against
http://192.168.50.119:18190: open pkg-domains → every view × light/dark →
add/toggle/edit/delete route (native-confirm capture) → settings save →
DNS check → proxy reload → maximize/close → uninstall via API.
Screenshots land in docs/audits/assets/domains-2026-12-26/.
"""
from __future__ import annotations

import json
import os
import time
import urllib.request
import urllib.error
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout  # type: ignore

BASE = "http://192.168.50.119:18190"
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/domains-2026-12-26"
OUT.mkdir(parents=True, exist_ok=True)

env = {}
for line in Path(os.path.expanduser("~/.config/ethos/test-password.env")).read_text().splitlines():
    line = line.strip()
    if line.startswith("export "):
        line = line[7:]
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, _, v = line.partition("=")
    env[k.strip()] = v.strip().strip('"').strip("'")
USER = env.get("ETHOS_TEST_USER", "marcin")
PASS = env["ETHOS_TEST_PASSWORD"]

FACTS: dict = {"steps": [], "dialogs": [], "console_errors": [], "page_errors": []}
SHOT = {"n": 0}


def step(name, ok, detail=""):
    FACTS["steps"].append({"step": name, "ok": bool(ok), "detail": detail})
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""), flush=True)


def api(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method)
    r.add_header("Content-Type", "application/json")
    if TOKEN:
        r.add_header("Authorization", "Bearer " + TOKEN)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            parsed = json.loads(raw or b"null")
            return e.code, parsed if isinstance(parsed, dict) else {"body": str(parsed)[:300]}
        except Exception:  # noqa: BLE001
            return e.code, {"body": raw[:300].decode("utf-8", "replace")}


TOKEN = ""

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.on("console", lambda m: FACTS["console_errors"].append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: FACTS["page_errors"].append(str(e)))

    def dialog_handler(dialog):
        FACTS["dialogs"].append({"type": dialog.type, "message": dialog.message})
        dialog.accept()

    page.on("dialog", dialog_handler)

    # login via API, inject token, reload into the desktop shell
    st, d = api("POST", "/api/auth/login", {"username": USER, "password": PASS})
    TOKEN = d.get("token", "")
    step("api-login", bool(TOKEN), f"status={st}")

    page.goto(BASE, wait_until="domcontentloaded")
    page.evaluate(f"localStorage.setItem('token', {json.dumps(TOKEN)})")
    page.reload(wait_until="networkidle")
    time.sleep(2)

    # open the package window
    page.evaluate("openApp('pkg-domains')")
    try:
        page.wait_for_selector(".dm-root", timeout=20000)
        step("window-open", True)
    except PWTimeout:
        step("window-open", False, ".dm-root never appeared")
        browser.close()
        raise SystemExit(1)

    # wait for proxy health (containers just started)
    health_ok = False
    for _ in range(18):
        txt = page.locator(".dm-root [data-health]").inner_text()
        if "running" in txt.lower():
            health_ok = True
            break
        time.sleep(5)
    step("proxy-health", health_ok, page.locator(".dm-root [data-health]").inner_text())

    def shot(name):
        SHOT["n"] += 1
        path = OUT / f"{SHOT['n']:02d}-{name}.png"
        try:
            page.locator(".window.maximized, .ethos-window, .window").first.screenshot(path=str(path), timeout=15000)
        except Exception:  # noqa: BLE001
            page.screenshot(path=str(path), timeout=15000)
        return path.name

    def set_theme(dark):
        cur = page.evaluate("document.documentElement.classList.contains('dark')")
        if cur != dark:
            page.evaluate("window.toggleTheme ? window.toggleTheme() : document.querySelector('[data-action=\"toggle-theme\"]')?.click()")
            time.sleep(0.6)
        return page.evaluate("document.documentElement.classList.contains('dark')")

    def tab(name):
        page.locator(f".dm-root [data-tab='{name}']").click()
        time.sleep(0.8)

    # clean any routes left by a previous run (idempotent re-runs)
    st, state = api("GET", "/api/packages/domains/proxy/api/state")
    if st == 200 and isinstance(state, dict):
        for r in state.get("routes") or []:
            if isinstance(r, dict) and r.get("id"):
                api("POST", "/api/packages/domains/proxy/api/routes/delete", {"id": r["id"]})

    # 1. overview — initial (empty routes) state, light
    shot("overview-initial-light")
    set_theme(True)
    shot("overview-dark")
    set_theme(False)

    # 2. routes — empty state, then add a route
    tab("routes")
    shot("routes-empty-light")
    page.locator("[data-testid='dm-add-route']").click()
    time.sleep(0.5)
    page.fill("#dm-f-domains", "audit.example.com")
    page.fill("#dm-f-upstream", "192.168.50.1:9999")
    page.fill("#dm-f-note", "Audit probe route")
    page.locator("[data-testid='dm-save-route']").click()
    time.sleep(2.5)
    rows = page.locator("[data-testid='dm-routes-table'] tbody tr").count()
    step("route-add", rows >= 1, f"rows={rows}")
    shot("routes-populated-light")

    # second route kept for the delete-dialog evidence on the first one
    page.locator("[data-testid='dm-add-route']").click()
    time.sleep(0.4)
    page.fill("#dm-f-domains", "audit2.example.com")
    page.fill("#dm-f-upstream", "192.168.50.2:8080")
    page.locator("[data-testid='dm-save-route']").click()
    time.sleep(2.0)

    # toggle enabled on first route
    before = FACTS["steps"][-1]
    toggles = page.locator("[data-testid='dm-routes-table'] [data-toggle]")
    if toggles.count():
        toggles.first.click()
        time.sleep(2.0)
        step("route-toggle", True, "toggled first route")

    # edit form on first route
    edits = page.locator("[data-testid='dm-routes-table'] [data-edit]")
    if edits.count():
        edits.first.click()
        time.sleep(0.6)
        shot("route-form-edit-light")
        page.locator("[data-action='cancel-form']").click()
        time.sleep(0.3)

    # delete first route — capture whether it is a native confirm or ctx.modal
    n_dialogs_before = len(FACTS["dialogs"])
    dels = page.locator("[data-testid='dm-routes-table'] [data-delete]")
    if dels.count():
        dels.first.click()
        time.sleep(1.2)
        native = len(FACTS["dialogs"]) > n_dialogs_before
        modal_in_page = page.locator(".modal, [class*='confirm'], [role='dialog']").count()
        step("route-delete-dialog", True,
             f"native_confirm={native} in_page_modal={modal_in_page}")
        time.sleep(1.5)
    shot("routes-after-delete-light")

    # 3. certificates (expected empty — no real ACME certs for fake domains)
    tab("certificates")
    shot("certificates-light")
    set_theme(True)
    shot("certificates-dark")
    set_theme(False)

    # 4. settings — save email
    tab("settings")
    page.fill("#dm-email", "audit@example.com")
    page.locator("[data-testid='dm-save-settings']").click()
    time.sleep(2.0)
    shot("settings-light")
    set_theme(True)
    shot("settings-dark")
    set_theme(False)

    # 5. diagnostics — DNS check + log + reload proxy
    tab("diagnostics")
    page.fill("#dm-dns-input", "nas.myserver.pl")
    page.locator("[data-action='dns']").click()
    time.sleep(3.0)
    dns_out = page.locator("[data-testid='dm-dns-out']").inner_text()
    step("dns-check", bool(dns_out.strip()), dns_out.replace("\n", " | ")[:120])
    shot("diagnostics-light")
    page.locator("[data-panel='diagnostics'] [data-action='reload-proxy']").first.click()
    time.sleep(2.5)
    set_theme(True)
    shot("diagnostics-dark")
    set_theme(False)

    # 6. window handling — maximize / restore / close
    win = page.locator(".window").last
    max_btn = page.locator(".maximize-btn").last
    if max_btn.count():
        max_btn.click()
        time.sleep(1.0)
        shot("maximized-light")
        max_btn.click()
        time.sleep(0.8)
    close_btn = page.locator(".win-btn-close").last
    if close_btn.count():
        close_btn.click()
        time.sleep(1.0)
        gone = page.locator(".dm-root").count() == 0
        step("window-close", gone)

    browser.close()

# uninstall via API (restore clean VM state)
st, d = api("POST", "/api/packages/domains/uninstall", {})
if st == 404:
    st, d = api("DELETE", "/api/packages/domains")
step("uninstall-api", st in (200, 202), f"status={st} {str(d)[:120]}")

FACTS["console_errors"] = FACTS["console_errors"][:10]
FACTS["page_errors"] = FACTS["page_errors"][:10]
(OUT / "facts.json").write_text(json.dumps(FACTS, indent=2))
print("DONE — facts:", json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in FACTS.items()}))