#!/usr/bin/env python3
"""Live UX audit walkthrough for ethos-books on the QA VM (ethos-packages#12).

Drives the real EthOS UI with Playwright/Chromium from the host against
http://192.168.50.119:18190: install → open → add scan folder (real fixtures)
→ library/continue/audiobooks/folders/settings × light/dark → EPUB reader →
PDF reader → window handling → uninstall.
Screenshots land in docs/audits/assets/books-2026-12-25/.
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
OUT = Path.home() / "apps/compose/ethos-packages/docs/audits/assets/books-2026-12-25"
OUT.mkdir(parents=True, exist_ok=True)

PKG = "ethos-books"
WIN = "[data-testid=\"window-pkg-ethos-books\"]"
PROXY = f"/api/packages/{PKG}/proxy"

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
USER = os.environ.get("ETHOS_TEST_USER", "qa")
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


def library(jwt):
    st, d = api("GET", f"{PROXY}/library", jwt=jwt)
    return d if st == 200 else {}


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
        card = page.locator("[data-testid=\"pkg-card-ethos-books\"]")
        if card.count() == 0:
            page.click("[data-testid=\"pkg-tab-installed\"]")
            page.wait_for_timeout(1200)
            step("package-center-available", False, "card not in Available (already installed?)")
        else:
            card.first.scroll_into_view_if_needed(timeout=5000)
            shot(page, "[data-testid=\"window-packages\"]", "package-center-available-light")
            step("package-center-available", True)

            # ── install ────────────────────────────────────────────────────
            inst = page.locator("[data-testid=\"pkg-install-ethos-books\"]")
            if inst.count():
                inst.first.click(timeout=10000)
            done = False
            end = time.time() + 120
            while time.time() < end:
                st2, pkgs = api("GET", "/api/packages", jwt=jwt)
                items = pkgs.get("items") or pkgs.get("packages") or []
                if any(pp.get("id") == PKG for pp in items):
                    done = True
                    break
                time.sleep(2)
            step("install", done, "package registered" if done else "not installed in 120s")

        # ── Installed tab → open the app window ────────────────────────────
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1500)
        shot(page, "[data-testid=\"window-packages\"]", "after-install-light")
        page.evaluate("window.openApp('pkg-ethos-books')")
        try:
            page.wait_for_selector(WIN, timeout=15000)
            step("open-window", True)
        except PWTimeout:
            step("open-window", False, "window never appeared")
            browser.close()
            (OUT / "facts.json").write_text(json.dumps(FACTS, indent=1))
            return 1

        # wait for the status pill to settle
        try:
            page.wait_for_function(
                """() => { const p = document.querySelector('#bk-status-pill');
                     return p && !/Connecting|Starting/i.test(p.textContent || ''); }""",
                timeout=20000)
            FACTS["pill"] = page.locator("#bk-status-pill").first.text_content() or ""
        except PWTimeout:
            FACTS["pill"] = "(still connecting)"
        step("ready-pill", "Connecting" not in FACTS.get("pill", "Connecting")
             and "Starting" not in FACTS.get("pill", "Starting"), FACTS.get("pill", ""))

        # ── empty state (no folders yet) ───────────────────────────────────
        page.wait_for_selector("[data-testid=\"books-empty\"]", timeout=10000)
        shot(page, WIN, "library-empty-light")
        step("empty-state", True, "startup empty state captured")

        # ── add scan folder via the real file picker ───────────────────────
        page.click("[data-testid=\"books-nav-folders\"]")
        page.wait_for_timeout(500)
        shot(page, WIN, "folders-empty-light")
        page.click("[data-testid=\"books-add-folder\"]")
        try:
            page.wait_for_selector("[data-testid=\"file-picker\"]", timeout=8000)
            # picker opens at /home (roots[0]); wait for the listing, then enter qa/
            page.wait_for_selector("[data-testid=\"fp-list\"] .fp-row[data-name='qa']",
                                   timeout=10000)
            row_qa = page.locator("[data-testid=\"fp-list\"] .fp-row[data-name='qa']")
            row_qa.first.dblclick(timeout=5000)
            # wait for the listing inside /home/qa to render
            page.wait_for_selector("[data-testid=\"fp-list\"] .fp-row[data-name='Books-audit']",
                                   timeout=10000)
            row_books = page.locator("[data-testid=\"fp-list\"] .fp-row[data-name='Books-audit']")
            row_books.first.click(timeout=5000)  # highlight-select the folder
            page.wait_for_timeout(300)
            page.click("[data-testid=\"fp-ok\"]", timeout=5000)
            step("folder-picker", True, "picked ~/Books-audit")
        except PWTimeout as exc:
            step("folder-picker", False, str(exc)[:120])
        # never leave the overlay open — it would block every later click
        if page.locator("[data-testid=\"file-picker\"]").count():
            try:
                page.click("[data-testid=\"fp-cancel\"]", timeout=3000)
                page.wait_for_timeout(300)
            except PWTimeout:
                pass

        # wait for the browser-driven scan to land 3 titles
        scanned = False
        end = time.time() + 60
        while time.time() < end:
            lib = library(jwt)
            if len(lib.get("books") or []) >= 3:
                scanned = True
                break
            time.sleep(1.5)
        FACTS["library_books"] = [b.get("title") for b in (library(jwt).get("books") or [])]
        step("scan", scanned, f"titles={FACTS['library_books']}")

        # ── library view × light ───────────────────────────────────────────
        page.click("[data-testid=\"books-nav-library\"]")
        page.wait_for_timeout(800)
        shot(page, WIN, "library-light")
        FACTS["bk_root_bg_light"] = page.evaluate(
            "getComputedStyle(document.querySelector('.bk-root')).backgroundColor")

        # ── EPUB reader ────────────────────────────────────────────────────
        opened = False
        try:
            page.select_option("[data-testid=\"books-filter\"]", "epub")
            page.wait_for_timeout(500)
            cover_btn = page.locator("[data-testid=\"books-open\"]").first
            cover_btn.click(timeout=5000)
            page.wait_for_selector("[data-testid=\"books-reader-close\"]", timeout=15000)
            page.wait_for_timeout(2500)  # let epub.js render the first chapter
            opened = True
        except PWTimeout as exc:
            step("epub-reader", False, str(exc)[:120])
        if opened:
            shot(page, WIN, "reader-epub-light")
            FACTS["reader_title"] = page.locator("[data-testid=\"books-reader-title\"]").first.text_content() or ""
            # TOC popover: open it, capture, then probe the Escape behaviour
            try:
                page.click("[data-testid=\"books-reader-toc\"]", timeout=3000)
                page.wait_for_selector("[data-testid=\"books-reader-toc-panel\"]", timeout=3000)
                shot(page, WIN, "reader-epub-toc-light")
                # Escape while the TOC is open: does it close just the TOC or the whole reader?
                page.keyboard.press("Escape")
                page.wait_for_timeout(400)
                toc_open = page.locator("[data-testid=\"books-reader-toc-panel\"]").count()
                reader_open = page.locator("[data-testid=\"books-reader-close\"]").count()
                FACTS["escape_with_toc_open"] = {"toc_still_open": bool(toc_open),
                                                 "reader_still_open": bool(reader_open)}
                step("reader-escape-toc", True,
                     f"toc_open={bool(toc_open)} reader_open={bool(reader_open)}")
            except PWTimeout:
                step("reader-escape-toc", False, "TOC panel never appeared")
            # close the reader if it is still open
            if page.locator("[data-testid=\"books-reader-close\"]").count():
                page.click("[data-testid=\"books-reader-close\"]", timeout=5000)
                page.wait_for_timeout(1200)
            page.select_option("[data-testid=\"books-filter\"]", "all")
            page.wait_for_timeout(400)
        step("epub-reader", opened, f"title={FACTS.get('reader_title','')}")

        # ── continue view ───────────────────────────────────────────────────
        # A one-chapter fixture may be marked finished on open (Continue only
        # lists unfinished titles), so record the real progress state and, when
        # nothing is in progress, seed a synthetic 40% position to audit the
        # view rendering itself.
        lib = library(jwt)
        prog = lib.get("progress") or {}
        FACTS["progress_after_open"] = {k: {"percent": v.get("percent"),
                                            "finished": v.get("finished")} for k, v in prog.items()}
        in_progress = [k for k, v in prog.items()
                       if not v.get("finished") and (v.get("percent") or 0) > 0]
        seeded = False
        if not in_progress and lib.get("books"):
            bid = lib["books"][0]["id"]
            st3, _ = api("PUT", f"{PROXY}/books/{bid}/progress",
                         {"percent": 0.4, "locator": "", "position_s": 0, "finished": False}, jwt=jwt)
            seeded = st3 == 200
            FACTS["continue_seeded"] = {"book": bid, "status": st3}
            if seeded:
                # _state.library is stale — force a reload through the UI (Rescan all)
                page.click("[data-testid=\"books-nav-library\"]")
                page.wait_for_timeout(400)
                page.click("[data-testid=\"books-rescan\"]", timeout=5000)
                page.wait_for_timeout(4000)
        page.click("[data-testid=\"books-nav-continue\"]")
        page.wait_for_timeout(700)
        cont_cards = page.locator("[data-testid=\"books-continue-card\"]").count()
        shot(page, WIN, "continue-light")
        step("continue-view", cont_cards >= 1,
             f"{cont_cards} card(s); seeded={seeded}; progress={FACTS['progress_after_open']}")

        # ── audiobooks view (empty state — no audio fixtures) ──────────────
        page.click("[data-testid=\"books-nav-audiobooks\"]")
        page.wait_for_timeout(700)
        shot(page, WIN, "audiobooks-empty-light")
        step("audiobooks-view", True, "empty state captured (no audio fixtures)")

        # ── folders view with the scanned folder ───────────────────────────
        page.click("[data-testid=\"books-nav-folders\"]")
        page.wait_for_timeout(700)
        shot(page, WIN, "folders-light")

        # ── settings view ──────────────────────────────────────────────────
        page.click("[data-testid=\"books-nav-settings\"]")
        page.wait_for_timeout(700)
        shot(page, WIN, "settings-light")

        # ── PDF reader ─────────────────────────────────────────────────────
        page.click("[data-testid=\"books-nav-library\"]")
        page.wait_for_timeout(600)
        pdf_opened = False
        try:
            # filter to PDF so the fixture is the first card
            page.select_option("[data-testid=\"books-filter\"]", "pdf")
            page.wait_for_timeout(500)
            page.locator("[data-testid=\"books-open\"]").first.click(timeout=5000)
            page.wait_for_selector("[data-testid=\"books-reader-close\"]", timeout=15000)
            page.wait_for_timeout(2500)  # pdf.js render
            pdf_opened = True
        except PWTimeout as exc:
            step("pdf-reader", False, str(exc)[:120])
        if pdf_opened:
            shot(page, WIN, "reader-pdf-light")
            page.click("[data-testid=\"books-reader-close\"]", timeout=5000)
            page.wait_for_timeout(800)
            page.select_option("[data-testid=\"books-filter\"]", "all")
        step("pdf-reader", pdf_opened)

        # ── views × dark ───────────────────────────────────────────────────
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(500)
        FACTS["dark_class"] = page.evaluate("document.documentElement.classList.contains('dark')")
        for view in ["library", "continue", "audiobooks", "folders", "settings"]:
            page.click(f"[data-testid=\"books-nav-{view}\"]")
            page.wait_for_timeout(600)
            shot(page, WIN, f"{view}-dark")
        FACTS["bk_root_bg_dark"] = page.evaluate(
            "getComputedStyle(document.querySelector('.bk-root')).backgroundColor")
        step("views-dark", True, f"dark={FACTS['dark_class']}")

        # back to light
        page.evaluate("window.toggleTheme()")
        page.wait_for_timeout(400)

        # ── window handling: maximize / restore, then close ────────────────
        try:
            page.click(f"{WIN} .maximize-btn", timeout=5000)
            page.wait_for_timeout(700)
            shot(page, WIN, "maximized-light")
            page.click(f"{WIN} .maximize-btn", timeout=5000)
            page.wait_for_timeout(500)
            step("window-maximize", True)
        except PWTimeout as exc:
            step("window-maximize", False, str(exc)[:120])

        # ── uninstall ──────────────────────────────────────────────────────
        page.evaluate("window.openApp('packages')")
        page.wait_for_selector("[data-testid=\"window-packages\"]", timeout=10000)
        page.click("[data-testid=\"pkg-tab-installed\"]")
        page.wait_for_timeout(1200)
        un = page.locator("[data-testid=\"pkg-uninstall-ethos-books\"]")
        uninstalled = False
        if un.count():
            un.first.click(timeout=5000)
            page.wait_for_timeout(800)
            # confirm dialog: click the button whose text confirms the uninstall
            btns = page.locator(".ethos-modal-overlay button")
            for i in range(btns.count()):
                t = (btns.nth(i).text_content() or "").strip().lower()
                if "uninstall" in t or "confirm" in t or "remove" in t:
                    btns.nth(i).click(timeout=3000)
                    break
            end = time.time() + 60
            while time.time() < end:
                st2, pkgs = api("GET", "/api/packages", jwt=jwt)
                items = pkgs.get("items") or pkgs.get("packages") or []
                if not any(pp.get("id") == PKG for pp in items):
                    uninstalled = True
                    break
                time.sleep(2)
        step("uninstall", uninstalled, "package removed" if uninstalled else "still installed after 60s")

        browser.close()

    fails = [s for s in FACTS["steps"] if not s["ok"]]
    (OUT / "facts.json").write_text(json.dumps(FACTS, indent=1))
    print(f"\nDONE — {len(FACTS['steps']) - len(fails)}/{len(FACTS['steps'])} steps passed; "
          f"console_errors={len(FACTS['console_errors'])} page_errors={len(FACTS['page_errors'])}")
    return 1 if fails else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001 — audit harness must always persist facts
        FACTS["fatal"] = str(exc)[:300]
        (OUT / "facts.json").write_text(json.dumps(FACTS, indent=1))
        print(f"FATAL: {exc}")
        sys.exit(1)
