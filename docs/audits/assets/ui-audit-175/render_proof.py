#!/usr/bin/env python3
"""Render proof for ethos-packages#175 — container-queries rollout, slice D.

Harness in the style of ``docs/audits/assets/ui-audit-170/`` (#170) and
``ui-audit-176/`` (slice B): ``ethos-surveillance/frontend/app.js`` is imported
as a real ES module into headless Chromium and mounted with
``render(container, ctx)`` into a plain div — the same way ethos-nas mounts
native packages inside a resizable window. The div plays the *window*:

* 400/600/900 px wide inside a 1280 px viewport — the case the old viewport
  ``@media (max-width: 900px)`` could never catch (threshold is 900 here, and
  ``max-width`` includes the boundary, so 900 px must already be compact),
* 1000 px as the wide-desktop control (rail must stay a column),
* full-bleed at a 360 px mobile viewport (no regression).

For every case we record the computed flex direction of the shell root and of
the rail plus the rail's rendered width, and screenshot the result. Expected
after the migration:

* 400/600/900 px window @ vw1280 → root ``column``, rail ``row`` (compact strip),
* 1000 px window @ vw1280        → root ``row``, rail ``column`` (desktop rail),
* 360 px mobile viewport         → compact, same as the narrow-window case.

Run twice — once before and once after the migration:

    ~/apps/compose/ethos-nas/.venv/bin/python render_proof.py --tag before
    ~/apps/compose/ethos-nas/.venv/bin/python render_proof.py --tag after

(needs that venv's playwright + chromium; repo root derived from here).
Out:  results-<tag>.json + ethos-surveillance-<label>-<tag>.png next to this
script. Exit 0 only if all cases pass (the *after* run is the gate).
"""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]  # docs/audits/assets/ui-audit-175 → repo root

PKG = "ethos-surveillance"
PREFIX = "sv"

# A generous ctx stub: explicit surface for everything the shell touches during
# mount, Proxy fallback for anything else (async no-op returning a failed
# response). The shell HTML is painted synchronously before any API call
# resolves, so layout measurements are valid even with no backend.
STUB_CTX_JS = """
((pkgId) => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const badResponse = () => ({
    ok: false, status: 502,
    json: async () => ({ detail: 'no backend (render proof)' }),
    text: async () => '', headers: { get: () => null },
  });
  const base = {
    apiFetch: async () => badResponse(),
    escape: { html: esc, attr: esc },
    log: () => {},
    notifications: { toast: () => {}, emit: () => {}, open: () => {} },
    progress: { startTask: () => 1, update: () => {}, finish: () => {} },
    modal: Object.assign(() => {}, {
      confirm: async () => false, alert: async () => {}, prompt: async () => null,
      open: () => {}, close: () => {},
    }),
    pickFolder: async () => null,
    pkg: { id: pkgId, name: pkgId, version: '0.0.0' },
  };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return async () => badResponse();
    },
  });
})
"""

CASES = [
    # (label suffix, viewport, window width or None=full-bleed, expect compact?)
    ("400px-window-vw1280", (1280, 800), 400, True),
    ("600px-window-vw1280", (1280, 800), 600, True),
    ("900px-window-vw1280", (1280, 800), 900, True),   # boundary: max-width includes 900
    ("1000px-window-vw1280", (1280, 800), 1000, False),  # wide-desktop control
    ("mobile-360", (360, 740), None, True),
]


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Static file server without per-request log noise."""

    def log_message(self, format, *args):  # noqa: A002 — silence request logs
        pass


def serve_repo():
    handler = functools.partial(_QuietHandler, directory=str(REPO))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, httpd.server_address[1]


def measure(page):
    return page.evaluate("""([prefix]) => {
        const root = document.querySelector('.' + prefix + '-root');
        const side = document.querySelector('.' + prefix + '-side');
        if (!root || !side) return { error: 'shell not mounted' };
        return {
            rootDir: getComputedStyle(root).flexDirection,
            sideDir: getComputedStyle(side).flexDirection,
            sideWidth: Math.round(side.getBoundingClientRect().width),
        };
    }""", [PREFIX])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", default="after", choices=["before", "after"])
    tag = parser.parse_args().tag

    httpd, port = serve_repo()
    results = []
    failures = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            module_url = f"http://127.0.0.1:{port}/{PKG}/frontend/app.js"
            for label, (vw, vh), window_w, expect_compact in CASES:
                name = f"{PREFIX}-{label}-{tag}"
                page = browser.new_page(viewport={"width": vw, "height": vh})
                page.goto(f"http://127.0.0.1:{port}/")
                # The div plays the ethos-nas window: a fixed width inside a
                # wide viewport (or full-bleed for the mobile case).
                page.evaluate("""([windowW, vh]) => {
                    // Clear the directory listing first — #pkg-window must be
                    // the only content, or the viewport screenshot shows the
                    // repo index instead of the shell (it lands below the fold).
                    document.body.replaceChildren();
                    document.body.style.margin = '0';
                    document.body.style.background = '#0f172a';
                    const win = document.createElement('div');
                    win.id = 'pkg-window';
                    win.style.cssText = windowW
                      ? `width:${windowW}px;height:${Math.round(vh * 0.92)}px;`
                      : 'width:100%;height:100%;';
                    document.body.appendChild(win);
                }""", [window_w, vh])
                try:
                    page.evaluate("""async ([url, ctxSrc, pkgId]) => {
                        const ctx = eval(ctxSrc)(pkgId);
                        const mod = await import(url);
                        const win = document.getElementById('pkg-window');
                        await mod.render(win, ctx);
                    }""", [module_url, STUB_CTX_JS, PKG])
                    page.wait_for_timeout(400)
                    m = measure(page)
                except Exception as exc:  # noqa: BLE001 — record, keep going
                    m = {"error": str(exc).splitlines()[0][:200]}
                shot = HERE / f"{PKG}-{label}-{tag}.png"
                page.screenshot(path=str(shot), full_page=False)
                page.close()

                ok = "error" not in m
                if ok:
                    if expect_compact:
                        ok = m["rootDir"] == "column" and m["sideDir"] == "row"
                    else:
                        ok = m["rootDir"] == "row" and m["sideDir"] == "column"
                entry = {
                    "name": name,
                    "package": PKG,
                    "viewport": f"{vw}x{vh}",
                    "window": window_w if window_w else "full",
                    **m,
                    "expect": "compact" if expect_compact else "desktop-rail",
                    "pass": ok,
                }
                results.append(entry)
                if not ok:
                    failures.append(name)
                print(f"{'PASS' if ok else 'FAIL'} {name}: {m}")
            browser.close()
    finally:
        httpd.shutdown()

    (HERE / f"results-{tag}.json").write_text(json.dumps(results, indent=1) + "\n")
    print(f"\n{len(results) - len(failures)}/{len(results)} cases passed ({tag})")
    if failures and tag == "after":
        print("failed:", ", ".join(failures))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
