# UX Audit — Music (`ethos-music` 1.20.1)

| | |
|---|---|
| **Ticket** | ethos-packages#21 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-music` 1.20.1 · runtime: files (native UI) · `ui.mode: native`, entry `frontend/app.js`, no `ui.ribbon`, requires `ethos-music-engine` 1.2.0 (venv) |
| **Environment** | QA VM `vm-0fe778` health-checked (HTTP 401, 0 s) but **not** used for a live install — the package drags in the `ethos-music-engine` venv (PyPI deps), which did not fit the audit timebox; the walkthrough therefore ran on the documented headless harness (`ethos-nas tests/qa_package_music.py`: the real `app.js` in Chromium with a `ctx` shim and every `/api/music/*` call mocked). Same evidence class as audits #23/#24 used for non-installed surfaces. |
| **Method** | Code review of `frontend/app.js` (4 459 ln) + manifest/README · manifest `files[]` sha256 + `index.json` integrity verification · `ethos-pack lint` · headless Playwright walkthrough (16 screenshots, views × light+dark, plus error and empty states) · luminance statistics for theme verification (no vision capability in the audit session — same method as #23/#24) · full harness run for behavioural evidence |

## Scope & files audited
- `ethos-music/manifest.json` — schema 2, version **1.20.1**. **Integrity verified:** both `files[]` sha256 hashes match the shipped bytes; `index.json` entry is `1.20.1` / `stable` — consistent. ✅
- `ethos-music/frontend/app.js` — single-module native UI (entry `render(container, ctx)`, 4 459 ln): scoped `--em-*` palette, six tabs (Start / Search / Podcasts / Radio / Library / Settings), mini bar + full player, swipe gestures, dialogs, settings incl. NAS-library shrink. Full structural review; hard-rule spot checks (escaping, CSP delegation, notifications, progress).
- `ethos-music/README.md`, `icon.svg` — icon present with emoji fallback 🎵 and absolute `icon_url`; README documents flows accurately **except** stale Polish UI copy (finding F-02).
- `index.json` / `index.json.sig` — entry consistent; no rebuild needed (no package file changed by this audit).
- `ethos-pack lint --repo ~/apps/compose/ethos-packages` → **41 packages linted, zero warnings for `ethos-music`** (the four warnings belong to jellyfin / mail-server / plex / vmm — out of scope).

## Results per audit area
### 1. Flows (install → open → main actions → uninstall)
| Step | Result | Evidence |
|---|---|---|
| Install | ⚠️ Not executed live — `ethos-music` requires the `ethos-music-engine` venv package; install is core-managed job machinery identical across packages (documented decision, same as #23/#24 for uninstall). The package-side dependency surface **is** covered: a missing/down engine no longer fails silently — playback probes the stream and shows the engine's 503 `ENGINE_MISSING` install instruction in a toast + error state (#123, verified in code at `_reportFailure()`). | code review |
| Open | ✅ `render(container, ctx)` boots headless in ~tens of ms with a 2 000-track library (harness: collection paints in 21 ms); first paint renders the shell without unstyled flash; **zero pageerrors** across every walkthrough scenario. | harness + `01`–`10`, `d01`–`d06` |
| Main actions | ✅ All six tabs navigate and render (home stats/shelves, search with results, podcast catalog, radio stations, NAS library + playlists, settings); play-all starts playback → mini bar; mini bar opens the full player; Escape closes it. | `01`–`08`, `d01`–`d06` |
| Uninstall | ⚠️ Not re-executed — deliberate (keep QA VM usable; core-managed job machinery shared by all packages, same decision as #23/#24). | documented decision |
| Edge flows | ⚠️ Policy-restart / malformed-manifest edges not exercised — core installer paths, identical across packages. The package-side error surfaces are covered in area 2. | documented gap |

### 2. Loading / error states
- **Install progress** is core-owned (`core/progress.js` + package jobs). ✅
- **In-app long actions**: NAS downloads report through `ctx.progress.startTask` with an optional-chaining fallback (`app.js:2606`, `2633`) — matches the Progress hard rule. ✅
- **Initial load failure**: the start page replaces content with a "No connection to the NAS…" card and a **Try again** button (`em-retry-load`, `app.js:1741–1756`) instead of an endless spinner — captured live as `09-error-light`. ✅ (ethos-photos F-01 pattern, already fixed here.)
- **NAS library failure**: error card + retry (`em-nas-retry`, `app.js:3345–3348`). ✅
- **Playback failure**: after one silent retry, `_reportFailure()` toasts and paints `.em-playerror` / mini-bar error; a 503 from the stream proxy surfaces the engine's own install instruction (#123). ✅
- **Empty states**: every list has one — empty library ("Your library is empty…"), no search results, no podcasts/stations for filters, empty playlist with a "Search for tracks" shortcut (`em-empty-search`). Captured: `10-empty-light`. ✅
- **Search failure**: "Search failed — try again." (`app.js:2053`). ✅

### 3. Window handling
- Open/close/resize/maximize are core-managed window chrome; the module rendered and re-rendered (tab switches, detail views, dialogs) without artifacts and **without a single pageerror** in any scenario. ✅
- **No `ui.ribbon` declared** — no ribbon expectations apply. ✅
- **Notifications**: all feedback goes through the single `_toast()` helper → `ctx.notifications.toast` (`app.js:1543–1546`); **zero** legacy `window.addNotification` call sites; no bespoke toast/panel/badge built by the package. ✅ Notification Center rule clean.
- **CSP-safe**: no inline `on*=` handlers anywhere; icons are parsed with `DOMParser … 'image/svg+xml'` (`svgNode()`, `app.js:335–343`) — no HTML parsing; rows become real buttons via `activate()` (role/tabIndex/Enter-Space). ✅
- **Focus/z-order**: full player is `role="dialog" aria-modal` with focus moved to the collapse button and restored on close (harness a11y cases); queue panel closes before the player on Escape. ✅ (harness copy assertions on the labels are stale — finding F-01, behaviour itself passes.)

### 4. Component & style consistency
- The package owns its `--em-*` palette with light base on `.em-root` and dark on `:root.dark .em-root` (≥18 variables each) — **theme response verified programmatically**: light views mean luminance 237–247 (0 % dark pixels) vs dark views 25–39 (92–97 % dark pixels). ✅
- **Full player is intentionally always-dark** (`.em-full` hardcodes `background:#121212;color:#fff` over a blurred, brightness-reduced artwork backdrop and re-maps the `--em-*` tokens locally) — recorded as **F-04 (Info)**: immersive Now-Playing surface consistent with the phone app; identical pixels in both themes (`07` vs `d05`, mean 23.2). No ticket.
- **Hardcoded colours**: brand/decorative values sit outside the tokens — Spotify green `#1DB954`/`#169C46`, eight radio-tile accents (`#E13300`…), liked-card gradient `#450af5→#c4efd9`, `.em-swipe-action.danger{color:#f87171}`, white overlays on artwork. Recorded as **F-05 (Info)**: deliberate decorative palette (same category as ethos-photos F-04); no ticket.
- **Runtime `<style>` injection**: `ensureStyles()` injects one idempotent `#em-music-styles` element (`app.js:100–106`). Works under the current core CSP (`style-src 'self' 'unsafe-inline'`, `backend/main.py:701`); ethos-photos already moved to a `<link>` stylesheet (#253) and ethos-books/domains/backup-manager still inject too. Recorded as **F-06 (Info)**: repo-wide tech debt to burn when the core tightens CSP (TODO P3-10) — no music-specific ticket.
- Escaping: **zero `innerHTML`** sites in the module; user data (track/playlist/podcast titles) reaches the DOM through `el()` text nodes and `textContent`; the one export URL encodes its params (`encodeURIComponent`). ✅

## Findings
### F-01 · Low · core harness asserts stale Polish copy after the 1.20.0 translation → fix ticket filed (ethos-nas#382, bug+testing)
`ethos-nas tests/qa_package_music.py` still expects the pre-1.20.0 Polish strings: `/polub/i` menu lookup (**crashes the whole run**, line ~412), `"Resumed"` resume announcement (~981), aria-label `"Odtwarzacz"` (~1283), live region `startswith("Odtwarzam")` (~1288), shortcut text `"wycisz"` (~1312). Shipped copy is English (`Like`, `Resuming … from 0:33`, `Player`, `Playing: …`, `mute or unmute`). With those five expectations patched in a throwaway /tmp copy the harness reaches **123/127 PASS, 0 pageerrors** — the package behaves correctly; the test lost its regression signal. **Ticket ethos-nas#382 filed.**
### F-02 · Low · README describes the old Polish UI → fix ticket filed (ethos-packages#124, task)
README lines 20/124/128/144/153/180 still quote „Polubione / Playlisty / Na NAS", „♥ Tylko polubione", `Polub / Do kolejki`, „Spróbuj ponownie"; the shipped UI says "Liked tracks", "♥ Liked only", "Like / Add to queue", "Try again" since 1.20.0. **Ticket ethos-packages#124 filed** (together with F-03).
### F-03 · Low · one untranslated user-facing string: ⋮ tooltip „Opcje" → fix ticket filed (ethos-packages#124, task)
`app.js:2223` — `title: 'Opcje'` on the row options button; the only Polish user-facing string left in the module (search queries stay Polish on purpose for NAS re-ranking). **Ticket ethos-packages#124 filed.**
### F-04 · Info · full player ignores the theme → no ticket
See area 4. Deliberate immersive surface (blurred artwork needs a dark base), token overrides are local and clean, parity with the phone Now-Playing screen. Documented decision.
### F-05 · Info · decorative/brand colours outside `--em-*` tokens → no ticket
See area 4 — same category as ethos-photos F-04 (brand gradient / tile accents / overlays). Tokenise only if strict "no hardcoded colours" is ever desired.
### F-06 · Info · runtime `<style>` injection → no ticket
See area 4 — works under the current CSP, idempotent, and a repo-wide pattern (books/domains/backup-manager); photos already migrated (#253). Fold into the CSP-tightening effort (TODO P3-10) rather than a music-only churn.
### Non-findings (checked, clean)
- Manifest/index/hash integrity — consistent (see Scope). ✅
- Icon rules (absolute `icon_url`, emoji fallback) — ✅.
- `ethos-pack lint` — zero warnings for this package. ✅
- Progress rule (`ctx.progress.startTask` + fallback) — ✅.
- Notification Center rule (single toast path, no bespoke UI, zero legacy calls) — ✅.
- XSS/escaping (no `innerHTML`, SVG via DOMParser, encoded URLs) — ✅.
- CSP inline-handler rule (no `on*=` attributes; delegated/attached listeners only) — ✅.
- A11y structure (dialog roles, focus management, live region, keyboard rows) — ✅ behaviourally; only its harness *assertions* are stale (F-01).
- README ↔ code: `ctx.pickFolder` with typed-path fallback (`app.js:3687–3691`) matches the README claim; engine-dependency copy matches the manifest `requires`. ✅

## Environment notes (not package findings)
1. **No live QA VM install**: `ethos-music` requires `ethos-music-engine` (venv runtime, PyPI deps); installing it did not fit the 75-minute audit timebox and the VM currently has no packages installed. The QA VM was health-checked (OK). Install/uninstall remain core-managed job machinery — documented gap, identical for every package.
2. **Harness as evidence**: all behavioural claims come from `tests/qa_package_music.py` (real module, mocked API) — 123/127 with the five stale-copy expectations patched in /tmp; the four residual FAILs are copy assertions, not behaviour (F-01).
3. **Theme verification without vision**: luminance statistics per screenshot (light mean 237–247 / 0 % dark px vs dark mean 25–39 / 92–97 % dark px), same method as #23/#24.

## Verdict
**No blocking findings.** The package is in good shape: integrity, lint, escaping, CSP delegation, notification/progress rules and theme response all verified clean; error/empty/retry states are thorough (including the #123 engine-missing surface). Two Low tickets filed for translation leftovers (**ethos-packages#124**: README + „Opcje" tooltip) and one for the stale core harness (**ethos-nas#382**). Three Info observations documented without tickets (always-dark player, decorative palette, repo-wide `<style>` injection debt).

## Screenshots
`docs/audits/assets/ethos-music/` — light: `01-start`, `02-search`, `03-podcasts`, `04-radio`, `05-library`, `06-minibar`, `07-player`, `08-settings`, `09-error`, `10-empty`; dark: `d01-start`, `d02-search`, `d03-radio`, `d04-library`, `d05-player`, `d06-settings`.
