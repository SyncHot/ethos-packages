#!/usr/bin/env python3
"""Focused repro: does the Quick scan button actually start a scan?

Reinstalls nothing (package already installed by the audit run). Logs in,
opens the AntiVirus window, waits for ClamAV ready, clicks Quick scan and
watches (a) the status line, (b) whether a server-side scan log entry appears.
Writes facts to repro-quickscan.json.
"""
import json
import os
import sys
import time

try:
    from playwright.sync_api import sync_playwright  # type: ignore[import-not-found]
except ImportError:  # run with the ethos-nas venv python (has playwright)
    print("playwright not available — run with ~/apps/compose/ethos-nas/.venv/bin/python")
    sys.exit(3)

BASE = "http://192.168.50.119:18190"
WIN_SEL = "[data-testid=\"window-pkg-ethos-antivirus\"]"
OUT = os.path.dirname(os.path.abspath(__file__))
PASSWORD = os.environ.get("ETHOS_TEST_PASSWORD", "")


def main() -> int:
    facts: dict = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.goto(f"{BASE}/", wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid=\"login-form\"]", timeout=15000)
        page.fill("[data-testid=\"login-username\"]", "qa")
        page.fill("[data-testid=\"login-password\"]", PASSWORD)
        page.click("[data-testid=\"login-submit\"]")
        page.wait_for_selector("[data-testid=\"topbar-user-menu-btn\"]", state="visible", timeout=20000)
        page.wait_for_timeout(2500)

        # Open the AntiVirus window directly (proven flow from walkthrough.py).
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=25000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1000)
        page.evaluate("window.openApp('pkg-ethos-antivirus')")

        win = page.locator(WIN_SEL)
        win.wait_for(state="visible", timeout=20000)
        # Wait for ClamAV ready (pill text "Scanner ready").
        ready = False
        end = time.time() + 120
        while time.time() < end:
            pill = win.locator(".av-pill").first.text_content() or ""
            if "ready" in pill.lower():
                ready = True
                break
            page.wait_for_timeout(2000)
        facts["clamav_ready"] = ready

        status_before = win.locator("[data-status]").first.text_content() or ""
        facts["status_before_click"] = status_before.strip()

        # Click Quick scan and watch the status line for 60s.
        page.click("[data-scan=\"quick\"]")
        seen: list[str] = []
        end = time.time() + 60
        while time.time() < end:
            txt = (win.locator("[data-status]").first.text_content() or "").strip()
            if not seen or seen[-1] != txt:
                seen.append(txt)
            if "Quick scan finished" in txt or "Quick scan failed" in txt:
                break
            page.wait_for_timeout(1500)
        facts["status_timeline"] = seen
        facts["quick_started"] = any("scanning /home" in s for s in seen)
        facts["quick_finished"] = any(
            "Quick scan finished" in s or "Quick scan failed" in s for s in seen
        )

        # Did a server-side scan entry appear? (via the core proxy API)
        try:
            import urllib.request

            req = urllib.request.Request(f"{BASE}/api/auth/login", method="POST")
            req.add_header("Content-Type", "application/json")
            body = json.dumps({"username": "qa", "password": PASSWORD}).encode()
            with urllib.request.urlopen(req, body, timeout=10) as resp:
                token = json.loads(resp.read())["token"]

            def api(path: str):
                r = urllib.request.Request(f"{BASE}{path}")
                r.add_header("Authorization", f"Bearer {token}")
                with urllib.request.urlopen(r, timeout=15) as resp:
                    return json.loads(resp.read())

            logs = api("/api/packages/ethos-antivirus/proxy/api/logs?limit=3")
            facts["server_scan_entries"] = [
                {"at": it["started_at"], "paths": it["paths"], "clean": it["clean"], "errors": it["errors"]}
                for it in logs.get("items", [])
            ]
        except Exception as exc:  # evidence collection must not crash the run
            facts["server_scan_error"] = str(exc)
        page.screenshot(path=os.path.join(OUT, "repro-quickscan.png"))
        browser.close()

    try:
        with open(os.path.join(OUT, "repro-quickscan.json"), "w") as fh:
            json.dump(facts, fh, indent=2)
    except OSError as exc:
        print(f"could not write facts file: {exc}")
    print(json.dumps(facts, indent=2))
    return 0 if facts.get("quick_finished") else 2


if __name__ == "__main__":
    sys.exit(main())