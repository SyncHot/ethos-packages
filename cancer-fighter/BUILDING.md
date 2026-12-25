# Building cancer-fighter

`frontend/app.js` is a **generated** self-contained ES module bundle. Edit the sources in
`src/`, never the bundle. EthOS loads `frontend/app.js` directly as the native package entry
(`ui.entry` in `manifest.json`) — there is no server, no container and no runtime fetch.

## Layout

```text
src/                  editable game sources (ported from marcin/fighting-cancer @ 3d98402)
  entry.js            EthOS window wrapper — render(container, ctx); the bundle entry point
  game.js             core loop, physics, levels wiring, combat, rendering orchestration
  franek.js           player state machine (run/jump/attack/damage/death animations)
  input.js            keyboard + touch controls
  levels.js           three organ levels, leukocytes, checkpoints, score/combo
  enemies.js          tumour enemy types, stomp/attack combat, health
  powerups.js         szczepionka / tarcza / super leukocyt
  render.js           atlas renderer + organ parallax (loadAtlas is replaced at build time)
  audio.js            procedural WebAudio SFX + theme, mute (M)
  story.js            story data (not part of the game bundle; covered by node --test)
assets/sprites/       atlas.json + atlas.png — embedded into the bundle at build time
vendor/               three.module.min.js + three.core.min.js (three@0.182.0, MIT —
                      THREE-LICENSE.txt): the local 3D engine (#264), bundled verbatim
                      by esbuild; zero runtime fetch/CDN
tools/build.mjs       esbuild bundler with the embed-atlas plugin
tests/                node --test sources tests + Playwright smoke for the built bundle
```

## Build

```bash
cd cancer-fighter
npm install          # once — pins esbuild (package.json / package-lock.json)
npm run build        # writes frontend/app.js (+ prints its sha256)
```

`tools/build.mjs` bundles `src/entry.js` with esbuild (`format=esm`, `charset=ascii`, no
minify) and embeds the sprite atlas: a plugin replaces the fetch-based `loadAtlas()` in
`src/render.js` with `EMBEDDED_ATLAS` (atlas.json as an object literal) +
`EMBEDDED_ATLAS_IMAGE` (atlas.png as a base64 data URL). The 3D engine (#264) is vendored
in `vendor/` (three@0.182.0 minified module build — `three.module.min.js` imports
`three.core.min.js`; both are committed, so the build stays deterministic and offline).
Post-build guards fail the build if the output contains a runtime network primitive
(`fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`)
or no `render` export. The old blanket "no http(s):// URL" ban was replaced by that
primitive list because the vendored three.js embeds two inert *string* URLs (the w3.org
XML namespace required by `createElementNS`, and a citation inside a shader comment) —
neither is a request. The build is deterministic: same sources + same esbuild version ⇒
byte-identical bundle.

## Verify

```bash
npm test             # node --test — 72 source tests (game logic, atlas integrity, story)
~/apps/compose/ethos-nas/.venv/bin/python tests/ui_smoke.py   # Playwright smoke of the BUILT bundle:
                                         # move, jump, leukocyte collect, 0 JS errors
```

The smoke serves `cancer-fighter/` locally and mounts the bundle through
`tests/smoke.html`, which calls `render(container, ctx)` exactly like an EthOS native window.

## After changing frontend/app.js — repo release ritual

`frontend/app.js` bytes are hashed into `manifest.json` (`files[].sha256`) and the signed
`index.json`. If a rebuild changes the bundle, re-run the full ritual from the ethos-nas repo
(see `../AGENTS.md` → “Rebuild, sign and verify”) before pushing:

```bash
cd ~/apps/compose/ethos-nas
.venv/bin/python scripts/ethos-pack build  --repo ~/apps/compose/ethos-packages \
  --base-url https://raw.githubusercontent.com/SyncHot/ethos-packages/main
.venv/bin/python scripts/ethos-pack readme --repo ~/apps/compose/ethos-packages
.venv/bin/python scripts/ethos-pack lint   --repo ~/apps/compose/ethos-packages
.venv/bin/python scripts/ethos-pack sign   --repo ~/apps/compose/ethos-packages \
  --key ~/.ethos-pack/ethos-packages/repo.key
.venv/bin/python scripts/ethos-pack verify --repo ~/apps/compose/ethos-packages \
  --pub ~/apps/compose/ethos-packages/repo.pub
```

Bump `version` + prepend `changelog` in `manifest.json` only when the change is user-visible
(this directory's sources alone never ship — only the built bundle does).

## Notes / decisions

- The sources are a faithful port of `marcin/fighting-cancer@3d98402` with **one** documented
  adaptation: `createGame(canvas, opts)` accepts an optional `viewport()` callback so the EthOS
  wrapper can size the board to its window container (standalone browser use falls back to
  `window.innerWidth/innerHeight`). The shipped v1.1.0 bundle already contained this adaptation.
- `src/game.js` keeps its guarded DOM bootstrap (`#game` canvas) for standalone dev; inside an
  EthOS window it is inert — the wrapper's canvas has no `id="game"`.
- `src/story.js` is intentionally **not** imported by the bundle (the game does not use it yet);
  it stays in `src/` and is covered by `node --test`.
- The archived v1.1.0 bundle was built from a throwaway `/tmp/cf-bundle` tree, so its esbuild
  path comments reference that tree; rebuilds from this directory produce different (cleaner)
  comment paths — functionally identical output.
- **3D renderer (#264):** `src/render3d.js` renders the existing game state with placeholder
  geometry (platform boxes, Franek capsule, tumour spheres, leukocyte spheres, checkpoint
  poles, goal torus) — all physics/collision logic stays in `game.js` untouched. The board
  wrapper stacks two canvases: the WebGL canvas behind draws the world, the 2D canvas stays
  transparent on top for HUD/joystick/input. No WebGL (or a lost context) shows a readable
  notice and falls back to the original 2D rendering — never a white screen. three.js is
  pinned at **0.182.0** because it is the latest release that still ships a minified module
  build (`three.module.min.js` was dropped in later versions); upgrade by re-vendoring both
  files + the LICENSE and re-running the guards. The bundle grows to ~770 KB (three.js is
  barely tree-shakeable from the min build) — accepted for #264 as the 3D foundation.