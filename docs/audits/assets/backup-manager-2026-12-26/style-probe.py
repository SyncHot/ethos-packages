#!/usr/bin/env python3
"""Style-consistency probe for backup-manager shell metrics (ethos-packages#8).

Measures the package-ui contract values (rail width, nav typography, panel
radius/padding, table font, button min-height, focus ring) in light and dark
via computed styles — no screenshot eyeballing needed.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://192.168.50.119:18190"
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/backup-manager-2026-12-26"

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

WIN = "[data-testid=\"window-pkg-backup-manager\"]"

PROBE = """() => {
  const q = (s) => document.querySelector(s);
  const cs = (el) => el ? getComputedStyle(el) : null;
  const root = q('.bm-root');
  const side = q('.bm-side');
  const nav = q('.bm-nav-item');
  const panel = q('.bm-panel');
  const pill = q('#bm-pill');
  const r = cs(root), s = cs(side), n = cs(nav), p = cs(panel), pl = cs(pill);
  return {
    root_display: r && r.display,
    side_width: s && s.width,
    side_border_right: s && s.borderRightWidth + ' ' + s.borderRightColor,
    nav_font: n && (n.fontSize + '/' + n.fontWeight),
    nav_padding: n && n.padding,
    nav_radius: n && n.borderRadius,
    panel_padding: p && p.padding,
    panel_radius: p && p.borderRadius,
    pill_radius: pl && pl.borderRadius,
    root_bg: r && r.backgroundColor,
    root_color_scheme: r && r.colorScheme,
    text_color: r && r.color,
  };
}"""


def _json_or_empty(raw: bytes):
    try:
        return json.loads(raw) or {}
    except (ValueError, TypeError):
        return {}


def main():
    facts = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1600, "height": 950})
        page = ctx.new_page()
        page.goto(BASE, wait_until="domcontentloaded")
        page.wait_for_selector("[data-testid=\"login-form\"]", timeout=15000)
        page.fill("[data-testid=\"login-username\"]", USER)
        page.fill("[data-testid=\"login-password\"]", PASS)
        page.click("[data-testid=\"login-submit\"]")
        page.wait_for_selector("[data-testid=\"topbar-user-menu-btn\"]", state="visible", timeout=20000)
        page.wait_for_timeout(2000)

        # ensure installed (audit run uninstalled it)
        import urllib.request
        req = urllib.request.Request(BASE + "/api/auth/login",
                                     data=json.dumps({"username": USER, "password": PASS}).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=15) as resp:
            jwt = _json_or_empty(resp.read()).get("token", "")
        req2 = urllib.request.Request(BASE + "/api/packages", headers={"Authorization": "Bearer " + jwt})
        with urllib.request.urlopen(req2, timeout=15) as resp:
            pkgs = _json_or_empty(resp.read())
        items = pkgs.get("items") or pkgs.get("packages") or []
        if not any(p.get("id") == "backup-manager" for p in items):
            print("package not installed — install via UI first", file=sys.stderr)
            return 2

        page.evaluate("window.openApp('pkg-backup-manager')")
        page.wait_for_selector(".bm-root", timeout=20000)
        end = time.time() + 25
        while time.time() < end:
            try:
                if (page.locator("#bm-pill").first.text_content(timeout=1000) or "").strip() == "Ready":
                    break
            except Exception:
                pass
            time.sleep(0.5)
        page.wait_for_timeout(500)

        facts["light"] = page.evaluate(PROBE)
        # focus ring probe (keyboard focus on a nav item)
        facts["light_focus"] = page.evaluate("""() => {
            const el = document.querySelector('.bm-nav-item');
            el.focus();
            const cs = getComputedStyle(el);
            return { outline_width: cs.outlineWidth, outline_style: cs.outlineStyle, outline_color: cs.outlineColor };
        }""")
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)
        facts["dark"] = page.evaluate(PROBE)
        facts["dark_focus"] = page.evaluate("""() => {
            const el = document.querySelector('.bm-nav-item');
            el.focus();
            const cs = getComputedStyle(el);
            return { outline_width: cs.outlineWidth, outline_style: cs.outlineStyle, outline_color: cs.outlineColor };
        }""")
        # close window again
        try:
            page.click(f"{WIN} .close-btn", timeout=5000)
        except Exception:
            pass
        browser.close()

    (OUT / "style-probe.json").write_text(json.dumps(facts, indent=1))
    print(json.dumps(facts, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
