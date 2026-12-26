#!/usr/bin/env python3
"""Focused error-state capture for the download-manager audit (ethos-packages#10).

The default task-level retry backoff (retry_delay=60 → 60/120/240 s) makes a
terminal error take ~7 min, too slow for the live walkthrough. This run sets
retry_delay=10 (the API minimum), adds a URL whose server answers 401
(HTTPError = permanent at the transfer layer, but NOT matched by
PERMANENT_ERROR_RE → task-level retries burn 10/20/40 s), captures the visible
"waiting · retry n/max" state and the terminal error row, then restores the
config and uninstalls the package.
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

FACTS: dict = {"steps": [], "page_errors": []}


def step(name, ok, detail=""):
    FACTS["steps"].append({"step": name, "ok": bool(ok), "detail": detail})
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""), flush=True)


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

    # 1 · fast retry backoff for this capture only (restored at the end)
    st, _ = api("POST", "/api/downloads/config", {"retry_delay": 10}, jwt=jwt)
    step("config-retry-delay-10", st == 200, f"HTTP {st}")

    # 2 · install via API (the main walkthrough already proved the UI path)
    st, _ = api("POST", "/api/packages/install", {"package_id": "download-manager"}, jwt=jwt)
    done = False
    end = time.time() + 90
    while time.time() < end:
        st2, pkgs = api("GET", "/api/packages", jwt=jwt)
        items = pkgs.get("items") or pkgs.get("packages") or [] if isinstance(pkgs, dict) else (pkgs or [])
        if any(p.get("id") == "download-manager" for p in items):
            done = True
            break
        time.sleep(2)
    step("install", done)
    if not done:
        return 1

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1600, "height": 950})
        page.on("pageerror", lambda e: FACTS["page_errors"].append(str(e)[:200]))
        page.goto(BASE, wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid=\"login-form\"]", timeout=15000)
        page.fill("[data-testid=\"login-username\"]", USER)
        page.fill("[data-testid=\"login-password\"]", PASS)
        page.click("[data-testid=\"login-submit\"]")
        page.wait_for_timeout(2500)

        page.evaluate("window.openApp('pkg-download-manager')")
        WIN = "[data-testid=\"window-pkg-download-manager\"]"
        page.wait_for_selector(WIN, timeout=15000)
        page.wait_for_function(
            """() => { const p = document.querySelector('#dm-pill');
                 return p && !/Connecting/i.test(p.textContent || ''); }""", timeout=15000)

        # 3 · add the 401 URL (permanent at transfer layer, retried by policy)
        page.click("[data-testid=\"dm-nav-overview\"]")
        page.wait_for_timeout(400)
        page.fill("#dm-quick-url", "http://127.0.0.1:9000/audit-missing-file.bin")
        page.click("[data-testid=\"dm-quick-add\"]")

        # 4 · capture the visible retrying state (waiting · retry n/max)
        retrying_shot = False
        end = time.time() + 60
        while time.time() < end:
            st3, tasks = api("GET", "/api/downloads/tasks?limit=50", jwt=jwt)
            tl = tasks.get("tasks", []) if isinstance(tasks, dict) else []
            t = next((x for x in tl if "audit-missing" in (x.get("name") or "")), None)
            if t and t.get("status") == "waiting" and (t.get("retry_count") or 0) >= 1:
                page.click("[data-testid=\"dm-nav-downloads\"]")
                page.wait_for_timeout(600)
                page.locator(WIN).first.screenshot(
                    path=str(OUT / "15-error-retrying-light.png"), timeout=15000)
                FACTS["retrying_state"] = {"status": t["status"],
                                           "retry_count": t.get("retry_count"),
                                           "error": (t.get("error") or "")[:80]}
                retrying_shot = True
                break
            time.sleep(1)
        step("retrying-state-captured", retrying_shot,
             json.dumps(FACTS.get("retrying_state", {})) if retrying_shot else "not seen in 60s")

        # 5 · wait for the terminal error (retry budget exhausted)
        terminal = False
        tid = None
        end = time.time() + 180
        while time.time() < end:
            st3, tasks = api("GET", "/api/downloads/tasks?limit=50", jwt=jwt)
            tl = tasks.get("tasks", []) if isinstance(tasks, dict) else []
            t = next((x for x in tl if "audit-missing" in (x.get("name") or "")), None)
            if t:
                tid = t["id"]
                if t.get("status") == "error":
                    terminal = True
                    break
            time.sleep(2)
        page.click("[data-testid=\"dm-nav-downloads\"]")
        page.wait_for_timeout(800)
        page.locator(WIN).first.screenshot(path=str(OUT / "16-error-terminal-light.png"), timeout=15000)
        FACTS["terminal_error"] = terminal
        step("terminal-error", terminal, f"task {tid}" if tid else "task never seen")

        # 6 · dark variant of the terminal error row
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)
        page.locator(WIN).first.screenshot(path=str(OUT / "17-error-terminal-dark.png"), timeout=15000)
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(300)

        # 7 · cleanup: delete the task, close the window, uninstall, restore config
        if tid:
            r = urllib.request.Request(BASE + f"/api/downloads/tasks/{tid}?delete_file=true", method="DELETE")
            r.add_header("Authorization", "Bearer " + jwt)
            try:
                urllib.request.urlopen(r, timeout=15)
                step("task-deleted", True)
            except Exception as e:  # noqa: BLE001
                step("task-deleted", False, str(e)[:120])
        page.click(f"{WIN} .close-btn", timeout=5000)
        page.wait_for_selector(WIN, state="detached", timeout=8000)
        # uninstall through the API route used by Package Center
        req = urllib.request.Request(BASE + "/api/packages/download-manager", method="DELETE")
        req.add_header("Authorization", "Bearer " + jwt)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                step("uninstall", resp.status == 200, f"HTTP {resp.status}")
        except Exception as e:  # noqa: BLE001
            step("uninstall", False, str(e)[:120])
        end = time.time() + 60
        while time.time() < end:
            st5, pkgs = api("GET", "/api/packages", jwt=jwt)
            items = pkgs.get("items") or pkgs.get("packages") or [] if isinstance(pkgs, dict) else (pkgs or [])
            if "download-manager" not in [x.get("id") for x in items]:
                break
            time.sleep(2)
        st6, _ = api("POST", "/api/downloads/config", {"retry_delay": 60}, jwt=jwt)
        step("config-restored", st6 == 200, f"HTTP {st6}")
        browser.close()

    (OUT / "facts-error-state.json").write_text(json.dumps(FACTS, indent=1))
    fails = [s for s in FACTS["steps"] if not s["ok"]]
    print(f"\nDONE — {len(FACTS['steps']) - len(fails)}/{len(FACTS['steps'])} steps passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
