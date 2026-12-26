#!/usr/bin/env python3
"""Playwright UI smoke for the BUILT cancer-fighter bundle (frontend/app.js).

Serves cancer-fighter/ over http, loads tests/smoke.html (which mounts the built
bundle through render(container, ctx) exactly like an EthOS native window), drives
the keyboard (run + jump + attack) and asserts via window.__franekGame that Franek
actually moves, jumps, collects a leukocyte, defeats a tumour with the action
button (#266) and picks up a power-up (#266). Captures console errors + a
screenshot.

#290 (cancer-fighter 3.0 final release) extends the smoke with:
  - a no-external-requests guard: every request must stay on the local server
    (no CDN/telemetry/fonts),
  - a functional light/dark theme flip (renderer + board survive both themes,
    zero JS errors — not only screenshots),
  - a mobile-viewport pass driving the whole 3D arc through touch: tap-driven
    story overlays, virtual joystick movement, right-half tap jump, the
    bottom-right action button, chapters, boss arena and the ending.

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


def run_mobile(p, port, errors, requests_seen):
    """#290 AC2 — the full 3D arc on a mobile viewport with touch controls.

    A phone-sized context (has_touch) drives the same campaign as the desktop
    pass, but through touch: tap-driven story overlays, the virtual joystick for
    movement, a right-half tap to jump and the bottom-right action button for
    attacks. WebGL must stay active throughout.
    """
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests_seen.append(r.url))
    try:
        page.goto(f"http://127.0.0.1:{port}/tests/smoke.html")
        page.wait_for_function("window.__franekGame !== undefined", timeout=5000)
        page.wait_for_timeout(600)
        assert page.evaluate("() => window.__franekGame.is3D()"), \
            "mobile: the WebGL 3D renderer must be active (no 2D fallback)"

        rect = page.evaluate(
            "() => { const r = document.querySelector('canvas').getBoundingClientRect();"
            " return {w: r.width, h: r.height, left: r.left, top: r.top}; }"
        )
        assert rect["w"] > 300 and rect["h"] > 500, f"mobile: canvas should fill the viewport: {rect}"

        cdp = ctx.new_cdp_session(page)

        def touch(kind, pts):
            cdp.send(
                "Input.dispatchTouchEvent",
                {"type": kind, "touchPoints": [{"x": x, "y": y} for (x, y) in pts]},
            )

        def tap(x, y):
            touch("touchStart", [(x, y)])
            page.wait_for_timeout(50)
            touch("touchEnd", [])

        def story_visible():
            return page.evaluate(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }"
            )

        def tap_center():
            # The story overlay covers the viewport; a center tap advances it
            # (the overlay listens for click, and Chromium synthesizes click
            # from touchstart+touchend).
            tap(rect["left"] + rect["w"] / 2, rect["top"] + rect["h"] * 0.4)

        def tap_through_story(max_rounds=80):
            for _ in range(max_rounds):
                if not story_visible():
                    page.wait_for_timeout(150)
                    if not story_visible():
                        return True
                tap_center()
                page.wait_for_timeout(80)
            return not story_visible()

        def franek():
            return page.evaluate(
                "() => { const f = window.__franekGame.getFranek();"
                " return {x: f.x, y: f.y, vy: f.vy, z: f.z, onGround: f.onGround}; }"
            )

        # --- intro ----------------------------------------------------------------
        page.wait_for_function(
            "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }",
            timeout=8000,
        )
        assert tap_through_story(), "mobile: the intro should dismiss with taps"
        page.wait_for_function("() => window.__franekGame.getFranek().onGround", timeout=5000)

        # --- virtual joystick movement (3D) ----------------------------------------
        start = franek()
        jx = rect["left"] + rect["w"] * 0.25
        jy = rect["top"] + rect["h"] * 0.75
        touch("touchStart", [(jx, jy)])
        for step in range(1, 8):
            touch("touchMove", [(jx + step * 9, jy)])
            page.wait_for_timeout(60)
        page.wait_for_timeout(500)
        touch("touchEnd", [])
        moved = franek()
        assert moved["x"] > start["x"] + 30, \
            f"mobile: the joystick must move Franek through the 3D world: {start['x']} -> {moved['x']}"

        # --- tap-to-jump (right half, outside the action circle) --------------------
        tap(rect["left"] + rect["w"] * 0.72, rect["top"] + rect["h"] * 0.25)
        page.wait_for_timeout(130)
        air = franek()
        assert (not air["onGround"]) or abs(air["vy"]) > 1, f"mobile: a right-half tap should jump: {air}"
        page.wait_for_timeout(600)

        # --- landmark dialogue (#288): teleport into the zone, tap through ----------
        page.evaluate("""() => {
            const g = window.__franekGame;
            const f = g.getFranek();
            const w3 = g.getRun().world3d;
            const z = (w3.zones || []).find(z => z.name === "Kępy krzepów");
            if (!z) throw new Error("naczynia world must expose the Kępy krzepów zone");
            f.x = z.x; f.y = w3.terrainHeight(z.x, z.z); f.z = z.z;
            f.vx = 0; f.vy = 0; f.vz = 0;
        }""")
        page.wait_for_function(
            "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }",
            timeout=5000,
        )
        lm_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
        assert "Kępy krzepów" in lm_title, f"mobile: landmark dialogue expected, got {lm_title!r}"
        assert tap_through_story(), "mobile: the landmark scene should dismiss with taps"
        page.wait_for_function("() => window.__franekGame.getFranek().onGround", timeout=5000)

        # --- combat via the action button -------------------------------------------
        if story_visible():
            assert tap_through_story(), "no story overlay may block the mobile combat step"
        placed = page.evaluate("""() => {
            const g = window.__franekGame;
            const e = g.getRun().enemies.find(en => en.alive);
            if (!e) return null;
            const f = g.getFranek();
            const w3 = g.getRun().world3d;
            const z = e.z || 0;
            f.x = e.x - 34; f.y = w3.terrainHeight(e.x - 34, z); f.z = z;
            f.vx = 0; f.vy = 0; f.vz = 0; f.facing = 0;
            return { x: e.x };
        }""")
        assert placed is not None, "mobile: level 1 should contain a tumour"
        tap(rect["left"] + rect["w"] - 90, rect["top"] + rect["h"] - 110)  # action-button circle
        page.wait_for_timeout(450)
        defeated = page.evaluate(
            "() => window.__franekGame.getRun().enemies.map(e => ({alive: e.alive, lastDefeat: e.lastDefeat}))"
        )
        assert any((not d["alive"]) and d["lastDefeat"] == "attack" for d in defeated), \
            f"mobile: the action button should defeat a tumour: {defeated}"

        # --- chapters 2-3 via goal teleports (tap-driven dialogs) --------------------
        def teleport_to_goal():
            if story_visible():
                assert tap_through_story(), "no story overlay may block the mobile goal teleport"
            before = page.evaluate("() => window.__franekGame.getRun().levelIndex")
            for _ in range(8):
                page.wait_for_function("() => window.__franekGame.getRun().deathTimer <= 0", timeout=5000)
                page.evaluate("""() => {
                    const g = window.__franekGame;
                    const f = g.getFranek();
                    const goal = g.getRun().world3d.goal;
                    f.x = goal.x; f.y = Math.max(0, goal.y - 32); f.z = goal.z || 0;
                    f.vx = 0; f.vy = 0; f.vz = 0;
                }""")
                page.wait_for_timeout(300)
                hit = page.evaluate(
                    "(before) => { const g = window.__franekGame; const o = document.querySelector('.cf-story');"
                    " return !!(o && !o.hidden) || g.getRun().levelIndex !== before; }",
                    before,
                )
                if hit:
                    return
            raise AssertionError("mobile: teleporting onto the goal never triggered a transition")

        for expected_index in (1, 2):
            teleport_to_goal()
            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }",
                timeout=5000,
            )
            assert tap_through_story(), "mobile: after-board + chapter scenes should dismiss with taps"
            idx = page.evaluate("() => window.__franekGame.getRun().levelIndex")
            assert idx == expected_index, f"mobile: goal should advance to level {expected_index}, got {idx}"

        # --- boss arena intro + ending ------------------------------------------------
        teleport_to_goal()
        for _ in range(40):
            if not story_visible():
                break
            t = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            if "Stawka czoła" in t:
                break
            tap_center()
            page.wait_for_timeout(80)
        page.wait_for_function(
            "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }",
            timeout=5000,
        )
        boss_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
        assert "Stawka czoła" in boss_title, f"mobile: boss duel intro expected, got {boss_title!r}"
        assert tap_through_story(), "mobile: the boss intro should dismiss with taps"
        page.wait_for_function("() => window.__franekGame.getBoss() !== null", timeout=5000)
        assert page.evaluate("() => window.__franekGame.is3D()"), \
            "mobile: the WebGL renderer must stay active in the boss arena"
        # The duel resolves through the test hooks (the desktop pass proves the
        # organic fight); the mobile pass pins touch-driven victory → ending.
        page.evaluate("() => window.__franekGame.testHooks.damageBoss(999)")
        page.wait_for_function(
            "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }",
            timeout=5000,
        )
        for _ in range(60):  # victory dialogue → ending
            if not story_visible():
                break
            t = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            if "Powrót do domu" in t:
                break
            tap_center()
            page.wait_for_timeout(80)
        page.wait_for_function(
            "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }",
            timeout=5000,
        )
        ending_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
        assert "Powrót do domu" in ending_title, f"mobile: ending overlay expected, got {ending_title!r}"
        for _ in range(60):  # advance to the action buttons, then tap "Zakończ"
            btn = page.locator("button.cf-story-btn", has_text="Zakończ")
            if btn.count() > 0 and btn.first.is_visible():
                btn.first.tap()
                break
            tap_center()
            page.wait_for_timeout(80)
        else:
            raise AssertionError("mobile: ending 'Zakończ' button never appeared")
        page.wait_for_timeout(250)
        assert page.evaluate("() => window.__franekGame.getRun().finished"), \
            "mobile: reaching the ending should finish the run"
        page.screenshot(path=os.path.join(tempfile.gettempdir(), "cancer-fighter-mobile-ending.png"))
    finally:
        ctx.close()
        browser.close()


def main():
    httpd, port = serve()
    errors = []
    shot = os.path.join(tempfile.gettempdir(), "cancer-fighter-smoke.png")
    # Per-level + theme screenshots (#267 AC1/AC3 evidence). Set CF_SHOTS_DIR to
    # collect before/after art-direction captures; empty = single screenshot only.
    shots_dir = os.environ.get("CF_SHOTS_DIR", "")
    if shots_dir:
        os.makedirs(shots_dir, exist_ok=True)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 900, "height": 600})
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            # No-external-requests guard (#290 AC2): record every request the
            # bundle makes — the assertion below runs after the whole arc.
            requests_seen = []
            page.on("request", lambda r: requests_seen.append(r.url))
            page.goto(f"http://127.0.0.1:{port}/tests/smoke.html")
            page.wait_for_function("window.__franekGame !== undefined", timeout=5000)
            # Let the embedded atlas decode + a few frames run.
            page.wait_for_timeout(600)

            # --- Story overlay (#270 AC1/AC3): the intro appears before the first
            # board and the game loop is paused while it is visible. -------------
            def story_overlay():
                return page.evaluate(
                    "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }"
                )

            def clear_story(max_rounds=60):
                """Press Enter through every visible scene until the board is playable."""
                for _ in range(max_rounds):
                    if not story_overlay():
                        page.wait_for_timeout(150)  # a next scene may appear a tick later
                        if not story_overlay():
                            return True
                    page.keyboard.press("Enter")
                    page.wait_for_timeout(60)
                return not story_overlay()

            def dismiss_story_if_any():
                """Dismiss any story overlay that appeared mid-play (#288): running
                through a landmark zone pauses the game for its discovery dialogue."""
                for _ in range(30):
                    if not story_overlay():
                        page.wait_for_timeout(150)  # a scene may appear a tick later
                        if not story_overlay():
                            return True
                    page.keyboard.press("Enter")
                    page.wait_for_timeout(60)
                return not story_overlay()

            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=8000
            )
            assert page.evaluate("() => window.__franekGame.isStoryActive()"), "story overlay should report active"

            def franek():
                return page.evaluate("() => { const f = window.__franekGame.getFranek(); return {x:f.x,y:f.y,vy:f.vy,onGround:f.onGround,anim:f.anim.state}; }")

            start = franek()

            # 3D renderer must be driving the board (#266): the procedural models
            # only exist on the WebGL path — a 2D fallback would fail this gate.
            is3d = page.evaluate("() => window.__franekGame.is3D()")
            assert is3d, "expected the WebGL 3D renderer to be active (no 2D fallback)"

            # AC2: during the dialogue the game is paused — Franek ignores input.
            page.keyboard.down("ArrowRight")
            page.wait_for_timeout(350)
            page.keyboard.up("ArrowRight")
            frozen = franek()
            assert abs(frozen["x"] - start["x"]) < 1, f"Franek must not move during the story overlay: {start['x']} -> {frozen['x']}"

            # Dismiss intro + chapter-1 card/dialogue; the board becomes playable.
            assert clear_story(), "story scenes should dismiss with Enter"
            assert not page.evaluate("() => window.__franekGame.isStoryActive()"), "overlay must close before play"
            # Physics only runs once resumed — wait for Franek to settle on the ground.
            page.wait_for_function("() => window.__franekGame.getFranek().onGround", timeout=5000)
            start = franek()
            assert start["onGround"], f"Franek should start grounded after the intro, got {start}"
            page.wait_for_timeout(250)

            # Exploration goal (#288 AC1): the HUD carries the active chapter's
            # goal with live progress — fresh at the start of world 1.
            expl = page.evaluate("() => window.__franekGame.getExploration()")
            assert expl and expl["target"] > 0 and expl["have"] == 0, (
                f"chapter 1 should expose a fresh exploration goal: {expl}"
            )

            # Landmark dialogue (#288 AC1): entering a named zone of the 3D world
            # triggers its discovery scene; dismissing it resumes play.
            page.evaluate("""() => {
                const g = window.__franekGame;
                const f = g.getFranek();
                const w3 = g.getRun().world3d;
                const z = (w3.zones || []).find(z => z.name === "Kępy krzepów");
                if (!z) throw new Error("naczynia world must expose the Kępy krzepów zone");
                f.x = z.x; f.y = w3.terrainHeight(z.x, z.z); f.z = z.z;
                f.vx = 0; f.vy = 0; f.vz = 0;
            }""")
            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=5000
            )
            lm_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            assert "Kępy krzepów" in lm_title, f"landmark dialogue expected at Kępy krzepów, got {lm_title!r}"
            assert clear_story(), "landmark scene should dismiss with Enter"
            page.wait_for_function("() => window.__franekGame.getFranek().onGround", timeout=5000)
            start = franek()  # re-capture after the landmark teleport round-trip

            # #294 + #285: the rendered level geometry must sit exactly at the
            # simulation positions — every rendered obstacle box top equals its
            # collision obstacle's maxY, and explorable worlds (#285) render a
            # terrain mesh Franek stands on (grounded y == terrainHeight there).
            geom = page.evaluate("""() => {
                const g = window.__franekGame;
                const plats = g.getRenderedPlatforms();
                const w3 = g.getRun().world3d;
                const f = g.getFranek();
                return { plats, tops: w3.obstacles.map(o => o.maxY), f,
                         hasTerrain: !!(w3.terrain && typeof w3.terrainHeight === "function"),
                         ground: w3.terrainHeight ? w3.terrainHeight(f.x, f.z) : 0 };
            }""")
            assert geom["plats"], "renderer must expose platform geometry in 3D mode (#294)"
            assert len(geom["plats"]) == len(geom["tops"]), (
                f"platform count mismatch: rendered {len(geom['plats'])} vs sim {len(geom['tops'])}"
            )
            worst = max(abs((p["y"] + p["h"] / 2) - t) for p, t in zip(geom["plats"], geom["tops"]))
            assert worst < 0.5, (
                f"rendered platform tops must match collision obstacles (#294), worst off by {worst}"
            )
            # #285: level 1 is an explorable 3D world — terrain-driven, and the
            # grounded Franek stands exactly on the rendered terrain surface.
            assert geom["hasTerrain"], "level 1 must build an explorable terrain world (#285)"
            assert abs(geom["f"]["y"] - geom["ground"]) < 1.5, (
                f"grounded Franek stands on the terrain (#285): y={geom['f']['y']}, ground={geom['ground']}"
            )
            # Screenshot evidence: Franek standing on the visible terrain.
            page.screenshot(
                path=os.path.join(shots_dir or tempfile.gettempdir(), "cancer-fighter-3d-ground.png")
            )

            # Run right for ~0.6s.
            page.keyboard.down("ArrowRight")
            page.wait_for_timeout(600)
            page.keyboard.up("ArrowRight")
            dismiss_story_if_any()  # a landmark zone may have paused the run (#288)
            moved = franek()
            assert moved["x"] > start["x"] + 40, f"Franek should move right: {start['x']} -> {moved['x']}"

            # Jump: press Space and confirm he leaves the ground. (3D mode is
            # y-up, so the airborne check uses |vy| instead of the 2D sign.)
            page.keyboard.press("Space")
            page.wait_for_timeout(120)
            air = franek()
            assert (not air["onGround"]) or abs(air["vy"]) > 1, f"Franek should be airborne after jump: {air}"
            page.wait_for_timeout(700)  # land

            # Drive right into the first leukocyte region and confirm score rises.
            score0 = page.evaluate("() => window.__franekGame.getRun().score.collected")
            page.keyboard.down("ArrowRight")
            page.wait_for_timeout(1200)
            page.keyboard.up("ArrowRight")
            dismiss_story_if_any()  # the fork zone carries a landmark dialogue (#288)
            score1 = page.evaluate("() => window.__franekGame.getRun().score.collected")
            assert score1 >= score0, f"collected should not decrease: {score0} -> {score1}"

            # Combat (#266/#293): park Franek beside the first tumour (facing it,
            # standing clear so contact cannot hurt us) and defeat it with the
            # action button — the 2D attack box or the 3D attack cone, per mode.
            assert dismiss_story_if_any(), "no story overlay may block the combat step"
            placed = page.evaluate("""() => {
                const g = window.__franekGame;
                const e = g.getRun().enemies.find(en => en.alive);
                if (!e) return null;
                const f = g.getFranek();
                if (g.is3D()) {
                    // 3D (#293/#285): stand on the terrain west of the tumour at
                    // its z, facing +X.
                    const w3 = g.getRun().world3d;
                    const z = e.z || 0;
                    f.x = e.x - 34; f.y = w3.terrainHeight(e.x - 34, z); f.z = z;
                    f.vx = 0; f.vy = 0; f.vz = 0; f.facing = 0;
                } else {
                    f.x = e.x - 34; f.y = e.y; f.vx = 0; f.vy = 0; f.facing = 1;
                    e.dir = 1; // walk away from Franek — the attack must land, not contact
                }
                return { x: e.x };
            }""")
            assert placed is not None, "level 1 should contain a tumour"
            page.keyboard.press("KeyX")
            page.wait_for_timeout(450)
            defeated = page.evaluate(
                "() => window.__franekGame.getRun().enemies.map(e => ({alive: e.alive, lastDefeat: e.lastDefeat}))"
            )
            assert any(
                (not d["alive"]) and d["lastDefeat"] == "attack" for d in defeated
            ), f"attack should defeat a tumour with 3D feedback hook: {defeated}"

            # Power-up (#266/#293): teleport onto the level's first power-up and confirm
            # its effect lands (tarcza → shield timer rises). In 3D the pickup points
            # come from the adapted world (heights above the ground plane).
            has_powerup = page.evaluate("""() => {
                const g = window.__franekGame;
                const f = g.getFranek();
                if (g.is3D()) {
                    const w3 = g.getRun().world3d;
                    const it = (w3.powerups || [])[0];
                    if (!it) return false;
                    f.x = it.x; f.y = Math.max(0, it.y - 32); f.z = it.z || 0; f.vx = 0; f.vy = 0; f.vz = 0;
                    return true;
                }
                const p = (g.getRun().level.powerups || [])[0];
                if (!p) return false;
                f.x = p.x; f.y = p.y; f.vx = 0; f.vy = 0;
                return true;
            }""")
            assert has_powerup, "level 1 should contain a power-up"
            page.wait_for_timeout(300)
            shield = page.evaluate("() => window.__franekGame.getRun().powerups.shield")
            assert shield > 0, f"tarcza pickup should raise the shield timer, got {shield}"

            # Exploration progress (#288 AC1): collecting a leukocyte advances the
            # HUD goal — teleport onto the next uncollected one and wait for it.
            page.evaluate("""() => {
                const g = window.__franekGame;
                const f = g.getFranek();
                const run = g.getRun();
                const w3 = run.world3d;
                const i = w3.leukocytes.findIndex((l, idx) => !run.collected.has(idx));
                if (i < 0) throw new Error("no uncollected leukocyte left");
                const l = w3.leukocytes[i];
                f.x = l.x; f.y = Math.max(0, l.y - 32); f.z = l.z || 0;
                f.vx = 0; f.vy = 0; f.vz = 0;
            }""")
            page.wait_for_function("() => (window.__franekGame.getExploration() || {}).have >= 1", timeout=5000)
            dismiss_story_if_any()  # the pickup may sit inside a landmark zone (#288)

            # Level traversal (#265 + #270 + #269): teleport Franek onto each level's
            # goal — the after-board dialogue and the next chapter card appear (story
            # arc), dismissing them resumes play on the next board; the last goal leads
            # into the Cień/Nokturn duel (#269) and its victory opens the ending.
            def teleport_to_goal():
                # Retry until the transition actually fires: a tumour hit can kill
                # Franek right before the teleport, and the death sequence respawns
                # him at the checkpoint (step() skips the goal check while dying).
                assert dismiss_story_if_any(), "no story overlay may block the goal teleport"
                before = page.evaluate("() => window.__franekGame.getRun().levelIndex")
                for _ in range(8):
                    page.wait_for_function("() => window.__franekGame.getRun().deathTimer <= 0", timeout=5000)
                    page.evaluate("""() => {
                        const g = window.__franekGame;
                        const f = g.getFranek();
                        if (g.is3D()) {
                            // 3D (#293): the goal is a radius sphere in the adapted world.
                            const goal = g.getRun().world3d.goal;
                            f.x = goal.x; f.y = Math.max(0, goal.y - 32); f.z = goal.z || 0;
                            f.vx = 0; f.vy = 0; f.vz = 0;
                        } else {
                            const goal = g.getRun().level.goal;
                            f.x = goal.x + goal.w / 2; f.y = goal.y + goal.h / 2; f.vx = 0; f.vy = 0;
                        }
                    }""")
                    page.wait_for_timeout(300)
                    hit = page.evaluate(
                        "(before) => { const g = window.__franekGame; const o = document.querySelector('.cf-story');" 
                        " return !!(o && !o.hidden) || g.getRun().levelIndex !== before; }",
                        before,
                    )
                    if hit:
                        return
                raise AssertionError("teleporting onto the goal never triggered a transition")

            # Art-direction evidence (#267 AC1): capture each organ board after
            # its transition settles (dolly + cross-fade are ~0.7 s).
            def capture(level_tag):
                if not shots_dir:
                    return
                page.wait_for_timeout(900)
                page.screenshot(path=os.path.join(shots_dir, f"level-{level_tag}.png"))

            capture("naczynia")  # level 0 is already loaded at this point
            for expected_index in (1, 2):
                teleport_to_goal()
                # AC1: the after-board dialogue shows before the next chapter card.
                page.wait_for_function(
                    "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=5000
                )
                title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
                assert "pokonany" in title, f"after-board dialogue should name the defeated boss, got {title!r}"
                assert clear_story(), "after-board + chapter scenes should dismiss with Enter"
                idx = page.evaluate("() => window.__franekGame.getRun().levelIndex")
                assert idx == expected_index, f"goal should advance to level {expected_index}, got {idx}"
                capture(page.evaluate("() => window.__franekGame.getRun().level.id"))
            teleport_to_goal()
            # AC1 (#269): the final chapter's after-board dialogue comes first…
            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=5000
            )
            last_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            assert "pokonany" in last_title, f"final after-board dialogue expected, got {last_title!r}"
            # …then the boss duel intro appears before the arena.
            for _ in range(40):
                if not story_overlay():
                    break
                t = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
                if "Stawka czoła" in t:
                    break
                page.keyboard.press("Enter")
                page.wait_for_timeout(60)
            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=5000
            )
            boss_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            assert "Stawka czoła" in boss_title, f"boss duel intro expected after board 3, got {boss_title!r}"
            # Dismiss the intro — the lungs arena loads and the duel begins (#269 AC1).
            assert clear_story(), "boss intro should dismiss with Enter"
            page.wait_for_function("() => window.__franekGame.getBoss() !== null", timeout=5000)
            boss0 = page.evaluate(
                "() => { const b = window.__franekGame.getBoss(); return {hp: b.hp, maxHp: b.maxHp, phase: b.phase, name: b.name, z: b.z}; }"
            )
            assert boss0["hp"] == boss0["maxHp"] and boss0["phase"] == 1, f"boss starts fresh in phase 1: {boss0}"
            # AC1 (#289): the duel is 3D — the boss spawns off the centre line
            # (read immediately: it starts roaming his depth right away).
            z_spawn = boss0["z"]
            assert abs(z_spawn) > 50, f"the 3D boss should spawn off the centre line, got z={z_spawn}"
            arena_name = page.evaluate("() => window.__franekGame.getRun().level.name")
            assert "Arena" in arena_name, f"expected the boss arena board, got {arena_name!r}"
            # The boss acts on its own: within a few seconds it telegraphs/strikes.
            page.wait_for_function(
                "() => ['telegraph','attack','vulnerable'].includes(window.__franekGame.getBoss().state)",
                timeout=8000,
            )
            # AC1/AC3: damage drains the HP bar and walks the boss into phase 2+.
            hp_mid = page.evaluate("() => window.__franekGame.testHooks.damageBoss(40)")
            assert hp_mid is not None and hp_mid < boss0["maxHp"], f"damage should drain the boss HP: {hp_mid}"
            phase_mid = page.evaluate("() => window.__franekGame.getBoss().phase")
            assert phase_mid >= 2, f"40 damage should push the boss into phase 2+, got {phase_mid}"
            # AC1 (#289): the boss roams the depth axis, closing on Franek's z.
            page.wait_for_function(
                "() => Math.abs(window.__franekGame.getBoss().z - window.__franekGame.getFranek().z) < 60",
                timeout=10000,
            )
            # AC2 (#289): defeat in the arena — Franek respawns at the arena
            # checkpoint with full hearts, the boss keeps its HP, the duel goes on.
            hp_before_defeat = page.evaluate("() => window.__franekGame.getBoss().hp")
            assert page.evaluate("() => window.__franekGame.testHooks.killFranek()"), \
                "killFranek hook should start the death sequence"
            page.wait_for_function("() => window.__franekGame.getRun().deathTimer <= 0", timeout=8000)
            page.wait_for_timeout(300)  # let the respawn frame settle
            after_defeat = page.evaluate(
                """() => {
                    const r = window.__franekGame.getRun();
                    const b = window.__franekGame.getBoss();
                    const f = window.__franekGame.getFranek();
                    return {hp: r.health.hp, bossHp: b ? b.hp : null, bossAlive: b ? b.alive : false,
                            x: f.x, z: f.z};
                }"""
            )
            assert after_defeat["hp"] == 3, f"respawn restores full hearts: {after_defeat}"
            assert after_defeat["bossAlive"] and after_defeat["bossHp"] == hp_before_defeat, \
                f"the boss keeps its HP across a defeat — no progress is lost: {after_defeat}"
            assert after_defeat["x"] < 900, f"respawn lands at the arena checkpoint side: {after_defeat}"
            # AC2 (#289): the fight continues — the boss acts again after the breather.
            page.wait_for_function(
                "() => ['telegraph','attack','vulnerable'].includes(window.__franekGame.getBoss().state)",
                timeout=10000,
            )
            # AC2: the killing blow triggers the victory dialogue…
            page.evaluate("() => window.__franekGame.testHooks.damageBoss(999)")
            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=5000
            )
            victory_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            assert "Ciemność ustępuje" in victory_title, f"victory dialogue expected, got {victory_title!r}"
            # …and then the story ending (#269 AC2: victory → ending).
            for _ in range(40):
                if not story_overlay():
                    break
                t = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
                if "Powrót do domu" in t:
                    break
                page.keyboard.press("Enter")
                page.wait_for_timeout(60)
            page.wait_for_function(
                "() => { const o = document.querySelector('.cf-story'); return !!(o && !o.hidden); }", timeout=5000
            )
            ending_title = page.evaluate("() => document.querySelector('.cf-story-title')?.textContent || ''")
            assert "Powrót do domu" in ending_title, f"ending overlay expected, got {ending_title!r}"
            # Close via the explicit button (not Enter) — both dismissal paths work.
            # The action buttons render on the ending's last step, so advance until
            # they appear, then click "Zakończ".
            for _ in range(40):
                btn = page.locator("button.cf-story-btn", has_text="Zakończ")
                if btn.count() > 0 and btn.first.is_visible():
                    btn.first.click()
                    break
                page.keyboard.press("Enter")
                page.wait_for_timeout(60)
            else:
                raise AssertionError("ending 'Zakończ' button never appeared")
            page.wait_for_timeout(200)
            finished = page.evaluate("() => window.__franekGame.getRun().finished")
            assert finished, "reaching the last goal should finish the run"
            # AC2: progress persisted through the store (all chapters complete).
            prog = page.evaluate("() => { const p = window.__franekGame.getProgress(); return {finished: p.isFinished(), state: p.getState()}; }")
            assert prog["finished"], "progress store should record the finished run"
            assert page.evaluate("() => window.__franekGame.is3D()"), \
                "the WebGL renderer must stay active across level transitions"

            # Resize (#265 AC3): the scene keeps its geometry at a new viewport
            # size — the board follows the resize and nothing throws.
            page.set_viewport_size({"width": 1280, "height": 720})
            page.wait_for_timeout(400)
            board = page.evaluate("() => window.__franekGame.getBoard()")
            assert board["w"] >= 1000 and board["h"] >= 500, f"board should follow the resize: {board}"

            # Theme reactivity (#267 AC3 + #290 AC2): flipping the EthOS light/dark
            # theme must keep the HUD readable and the renderer alive in BOTH
            # themes — a functional check (no JS errors, WebGL still driving),
            # not only screenshots.
            errs_before_theme = len(errors)
            if shots_dir:
                page.screenshot(path=os.path.join(shots_dir, "hud-light.png"))
            page.evaluate("() => document.documentElement.classList.add('dark')")
            page.wait_for_timeout(300)
            assert page.evaluate("() => window.__franekGame.is3D()"), \
                "the WebGL renderer must stay active in the dark theme"
            board_dark = page.evaluate("() => window.__franekGame.getBoard()")
            assert board_dark["w"] > 0 and board_dark["h"] > 0, \
                f"board must keep its geometry in dark theme: {board_dark}"
            if shots_dir:
                page.screenshot(path=os.path.join(shots_dir, "hud-dark.png"))
            page.evaluate("() => document.documentElement.classList.remove('dark')")
            page.wait_for_timeout(200)
            theme_errors = [e for e in errors[errs_before_theme:] if "favicon" not in e.lower()]
            assert not theme_errors, f"light/dark flip must not raise JS errors: {theme_errors}"

            # Mobile viewport + touch controls (#290 AC2): the whole 3D arc is
            # also playable on a phone — joystick, tap jump, action button and
            # tap-driven story overlays, WebGL active at a mobile viewport.
            run_mobile(p, port, errors, requests_seen)

            # No-external-requests guard (#290 AC2): everything the bundle fetched
            # (desktop + mobile passes) came from the local server or is an inline
            # data:/blob: resource — no CDN, no telemetry, no external fonts.
            external = [
                u for u in requests_seen
                if not (u.startswith(f"http://127.0.0.1:{port}/")
                        or u.startswith(("data:", "blob:", "about:")))
            ]
            assert not external, \
                f"the bundle must make no external requests/CDN calls (#290 AC2): {external[:5]}"

            page.screenshot(path=shot)
            browser.close()

        real_errors = [e for e in errors if "favicon" not in e.lower()]
        if real_errors:
            print("CONSOLE/PAGE ERRORS:", real_errors)
            return 1
        print(
            f"UI OK — story intro/dialogues/ending driven via Enter + button, exploration goal + landmark dialogue (#288), "
            f"3D active, moved {start['x']:.0f}->{moved['x']:.0f}, "
            f"jump airborne={not air['onGround']}, collected {score0}->{score1}, tumour defeated by attack, shield={shield:.1f}s, "
            f"all 3 levels traversed, boss duel entered after board 3 (hp {boss0['maxHp']}→{hp_mid}, phase {phase_mid}), "
            f"3D boss roams depth (spawn z {z_spawn:.0f} → closes on Franek), defeat→respawn at checkpoint with boss HP kept ({hp_before_defeat}), "
            f"victory dialogue → ending, progress persisted, resize board={board['w']}x{board['h']}, "
            f"light/dark flip clean in both themes, mobile touch arc (joystick/tap-jump/action button) "
            f"through boss + ending, {len(requests_seen)} requests all local — no CDN/external calls, "
            f"no JS errors (screenshot: {shot})"
        )
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    sys.exit(main())