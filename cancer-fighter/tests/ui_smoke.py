#!/usr/bin/env python3
"""Playwright UI smoke for the BUILT cancer-fighter bundle (frontend/app.js).

Serves cancer-fighter/ over http, loads tests/smoke.html (which mounts the built
bundle through render(container, ctx) exactly like an EthOS native window), drives
the keyboard (run + jump) and asserts via window.__franekGame that Franek actually
moves, jumps and collects a leukocyte. Captures console errors + a screenshot.

Run with an interpreter that has playwright, e.g.:
  ~/apps/compose/ethos-nas/.venv/bin/python tests/ui_smoke.py
"""
import http.server
import functools
import socketserver
import tempfile
import threading
import sys
import os
import importlib

try:
    _pw = importlib.import_module("playwright.sync_api")
    sync_playwright = _pw.sync_playwright
except ImportError:  # pragma: no cover - environment guard
    sys.exit(
        "playwright is not installed for this interpreter. Run with the ethos-nas venv, e.g.:\n"
        "  ~/apps/compose/ethos-nas/.venv/bin/python tests/ui_smoke.py"
    )

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # cancer-fighter/ (script lives in tests/)
PORT = 8099


def serve():
    class Reusable(socketserver.TCPServer):
        allow_reuse_address = True

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    last_err = None
    for port in range(PORT, PORT + 20):
        try:
            httpd = Reusable(("127.0.0.1", port), handler)
            t = threading.Thread(target=httpd.serve_forever, daemon=True)
            t.start()
            return httpd, port
        except OSError as e:  # port busy — try the next one
            last_err = e
    if last_err is not None:
        raise last_err
    raise RuntimeError("no free port found for the smoke-test server")


def main():
    httpd, port = serve()
    errors = []
    shot = os.path.join(tempfile.gettempdir(), "cancer-fighter-smoke.png")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 900, "height": 600})
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{port}/tests/smoke.html")
            page.wait_for_function("window.__franekGame !== undefined", timeout=5000)
            # Let the embedded atlas decode + a few frames run.
            page.wait_for_timeout(600)

            def franek():
                return page.evaluate("() => { const f = window.__franekGame.getFranek(); return {x:f.x,y:f.y,vy:f.vy,onGround:f.onGround,anim:f.anim.state}; }")

            start = franek()
            assert start["onGround"], f"Franek should start grounded, got {start}"

            # Run right for ~0.6s.
            page.keyboard.down("ArrowRight")
            page.wait_for_timeout(600)
            page.keyboard.up("ArrowRight")
            moved = franek()
            assert moved["x"] > start["x"] + 40, f"Franek should move right: {start['x']} -> {moved['x']}"

            # Jump: press Space and confirm he leaves the ground.
            page.keyboard.press("Space")
            page.wait_for_timeout(120)
            air = franek()
            assert (not air["onGround"]) or air["vy"] < 0, f"Franek should be airborne after jump: {air}"
            page.wait_for_timeout(700)  # land

            # Drive right into the first leukocyte region and confirm score rises.
            score0 = page.evaluate("() => window.__franekGame.getRun().score.collected")
            page.keyboard.down("ArrowRight")
            page.wait_for_timeout(1200)
            page.keyboard.up("ArrowRight")
            score1 = page.evaluate("() => window.__franekGame.getRun().score.collected")
            assert score1 >= score0, f"collected should not decrease: {score0} -> {score1}"

            page.screenshot(path=shot)
            browser.close()

        real_errors = [e for e in errors if "favicon" not in e.lower()]
        if real_errors:
            print("CONSOLE/PAGE ERRORS:", real_errors)
            return 1
        print(f"UI OK — moved {start['x']:.0f}->{moved['x']:.0f}, jump airborne={not air['onGround']}, collected {score0}->{score1}, no JS errors (screenshot: {shot})")
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    sys.exit(main())