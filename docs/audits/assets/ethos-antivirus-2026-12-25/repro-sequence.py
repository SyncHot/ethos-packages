#!/usr/bin/env python3
"""Sequence repro: custom scan first, then Quick scan in the same session.

The audit walkthrough's Quick scan silently no-oped (480 s of "Ready.", no
server-side entry) — but only after a custom scan had run first. This script
reproduces that ordering and reports whether the Quick click starts a scan.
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

        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=25000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1000)
        page.evaluate("window.openApp('pkg-ethos-antivirus')")

        win = page.locator(WIN_SEL)
        win.wait_for(state="visible", timeout=20000)
        end = time.time() + 120
        pill = ""
        while time.time() < end:
            pill = (win.locator(".av-pill").first.text_content() or "").strip()
            if pill == "Scanner ready":
                break
            page.wait_for_timeout(2000)
        facts["clamav_ready"] = pill == "Scanner ready"

        # ── step 1: custom scan of /home/qa (same as the audit walkthrough) ──
        page.fill("#av-path", "/home/qa")
        page.click("[data-scan-custom]")
        custom_done = False
        end = time.time() + 60
        while time.time() < end:
            if win.locator("[data-results]:not([hidden])").count():
                custom_done = True
                break
            page.wait_for_timeout(1000)
        facts["custom_done"] = custom_done
        facts["custom_status"] = (win.locator("[data-status]").first.text_content() or "").strip()
        # Give any post-scan refreshes a moment to land (the walkthrough waited ~0).
        page.wait_for_timeout(3000)

        # ── step 2: Quick scan immediately after ─────────────────────────────
        facts["status_before_quick"] = (win.locator("[data-status]").first.text_content() or "").strip()
        page.click("[data-scan=\"quick\"]")
        seen: list[str] = []
        end = time.time() + 45
        while time.time() < end:
            txt = (win.locator("[data-status]").first.text_content() or "").strip()
            if not seen or seen[-1] != txt:
                seen.append(txt)
            if "Quick scan finished" in txt or "Quick scan failed" in txt:
                break
            page.wait_for_timeout(1500)
        facts["quick_timeline"] = seen
        facts["quick_started"] = any("scanning /home" in s for s in seen)
        facts["quick_finished"] = any(
            "Quick scan finished" in s or "Quick scan failed" in s for s in seen
        )
        page.screenshot(path=os.path.join(OUT, "repro-sequence.png"))
        browser.close()

    try:
        with open(os.path.join(OUT, "repro-sequence.json"), "w") as fh:
            json.dump(facts, fh, indent=2)
    except OSError as exc:
        print(f"could not write facts file: {exc}")
    print(json.dumps(facts, indent=2))
    return 0 if facts.get("quick_finished") else 2


if __name__ == "__main__":
    sys.exit(main())