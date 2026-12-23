# UX Audit — Photos (`ethos-photos` 1.4.10)

| | |
|---|---|
| **Ticket** | ethos-packages#23 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-photos` 1.4.10 · runtime: files (native UI) · `ui.mode: native`, entry `frontend/app.js`, no `ui.ribbon`, no compose/port surface |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4), guest API `localhost:18190`, user `qa` (admin). Package installed from the pinned community source during this session; library seeded with 6 test images in `/home/qa/Photos-test`. |
| **Method** | Code review of all 15 frontend files · manifest/index sha256 integrity verification · `ethos-pack lint` · live Playwright walkthrough (15 screenshots, light+dark) · luminance statistics for theme verification (no vision capability in the audit session — same method as the ethos-rss audit #24) |

## Scope & files audited

- `ethos-photos/manifest.json` — schema 2, version **1.4.10**. **Integrity verified:** all 16 `files[]` sha256 hashes match the shipped bytes; `index.json` entry is version `1.4.10`, channel `stable` — consistent with the manifest.
- `ethos-photos/frontend/` — app.js (entry, 610 ln) + 13 submodules (data/shell/sidebar/albums/shared/picker/calendar/moments/grid/grid-actions/lightbox/map/faces) + styles.css (412 ln). Full structural review; hard-rule spot checks (CSP delegation, escaping, notifications, progress).
- `ethos-photos/README.md`, `icon.svg` — icon present, listed in `files[]`, absolute `icon_url` under `raw.githubusercontent.com/SyncHot/…/main`, emoji fallback 📷 kept. ✅
- `index.json` / `index.json.sig` — entry consistent; no rebuild needed (no package file changed).
- `ethos-pack lint --repo ~/apps/compose/ethos-packages` → **41 packages linted, zero warnings for `ethos-photos`** (the four warnings belong to jellyfin / mail-server / plex / vmm and are out of scope here).

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Registry refresh from the pinned source (`EthOS Community Packages`, trust: pinned) → catalog entry 1.4.10 → install job `job_a8b14fe81c34` completed with status `success`; package listed as installed | API transcript in ticket comment |
| Open | ✅ `openApp('pkg-ethos-photos')` opens the native window; first paint renders the shell (sidebar + toolbar + grid) without unstyled flash — styles.css loads via one idempotent `<link>` (#253, no runtime `<style>` injection) | `01`, `02`, `d01` |
| Main actions | ✅ Grid → lightbox open/close, view-mode toggle (grid ↔ timeline), settings panel, calendar home, moments home, theme toggle — all navigate and render correctly in both themes | `02–05`, `07–10`, `d01–d06` |
| Add folder | ✅ "Add folder" uses the core folder picker (`ctx.pickFolder`, picker.js:19) when available, with the package's own `#ps-picker` as fallback — matches the README claim. The custom picker did not appear during the walkthrough because the core picker took precedence; not a defect. | code + walkthrough |
| Uninstall | ⚠️ Not re-executed in this session — deliberate decision to keep the QA VM usable for follow-up work (same decision as audit #24). Install/open paths above were exercised live; uninstall is core-managed job machinery shared by all packages. | documented decision |
| Edge flows | ⚠️ Policy-restart / missing-resources / malformed-manifest edges not exercised — they are core installer paths, identical across packages; the package-side error surface is covered in area 2 below. | documented gap |

### 2. Loading / error states

- **Install progress** is core-owned (`core/progress.js` + package jobs) and completed normally (install job above). ✅
- **In-app long actions**: trash moves report through `ctx.progress.startTask` with a graceful no-progress fallback (`grid-actions.js:107` — `H._ctx.progress?.startTask ? … : null`). ✅ matches the Progress hard rule.
- **Initial load failure**: ⚠️ **finding F-01** — `_reloadView()` paints a `.ps-loading` spinner, then a failed `/api/gallery/items` fetch is caught in `_loadPage()` with only a `console.error` + toast (`data.js:158–165`); nothing clears or replaces the loading div, so the grid is left with a **stuck "Loading photos…" spinner and no retry affordance**. ethos-shares fixed exactly this pattern in 1.3.2 (error pill/card with Retry). Fix ticket filed.
- **Empty state**: `_renderWelcome()` renders for users with no folders and no shared albums (`albums.js`); recipients of shared albums still get the sidebar. Code-reviewed ✅; not screenshotted live because the library was seeded before first open (documented gap).
- **Private session expiry** mid-browse re-prompts for the PIN once (`data.js:140–144`) — sensible recovery path, code-reviewed ✅.
- **Blurry-filter version guard**: one-shot notification when the core ignores `?blurry=1` (pre-2.56.70) instead of silently showing the whole library (`data.js:148–153`). ✅ good honest-state behaviour.

### 3. Window handling

- Open/close/resize/maximize are core-managed window chrome; the window opened, rendered and re-rendered (reload path `renderGallery()` resets all state, bumps `_gen` to drop stale fetches, removes old lightbox/picker DOM) without artifacts. ✅
- **No `ui.ribbon` declared** in the manifest — no ribbon expectations apply. ✅
- **Notifications**: the package must not build its own toast/panel/badge — it doesn't (no bespoke toast host); however it mixes the legacy `window.addNotification` path with the modern `ctx.notifications.toast` — see **finding F-03**.
- **CSP-safe event delegation**: markup uses `data-action` + a single delegated listener with an allowlist (`_PS_ACTIONS`, app.js) replacing inline `on*=` handlers (ethos-nas #30). Three inline handlers survived the #250–#254 extraction — see **finding F-02**.
- Focus/z-order behaved normally per the walkthrough artifacts.

### 4. Component & style consistency

- The package owns its `--ps-*` palette with light base on `:root` and dark on `:root.dark` (≥8 variables, #65) — **theme response verified programmatically**: light grid mean luminance 216 (11 % dark pixels) vs dark grid 35–56 (82–92 % dark pixels). The stylesheet follows the EthOS theme toggle correctly. ✅
- No runtime `<style>` injection anywhere under `frontend/` (#253 sweep verified by grep). ✅
- **Hardcoded colours**: decorative brand/badge colours sit outside the `--ps-*` tokens — `.ps-brand-mark` gradient (`#6366f1`→`#0ea5e9`, `#fff`), `.ps-badge.moments`/`.ps-badge.private` accents, photo-shade overlays `rgba(0,0,0,…)`. Recorded as **F-04 (Info)**: the package deliberately owns a decorative palette (#65) and these are brand/overlay colours, not theme surfaces; no ticket filed (documented decision — tokenise only if strict "no hardcoded colours" is desired).
- Escaping: user data goes through `_escHtml`/`_escAttr` (shared.js) in attribute interpolation and DOM `.textContent`/`.alt` assignment in the lightbox; 39 `innerHTML` sites spot-checked, no unescaped user-data path found. ✅

## Findings

### F-01 · Medium · stuck loading state on initial fetch failure → fix ticket filed (bug)

`_reloadView()` renders `.ps-loading`; if `/api/gallery/items` fails (core down, 5xx, network), `_loadPage()`'s catch fires a toast and leaves the spinner up forever — no error card, no retry. Users see an endless "Loading photos…". Fix: on catch, replace the grid content with an error state + Retry button (ethos-shares 1.3.2 pattern). **Ticket filed with this report.**

### F-02 · Medium · inline `on*=` handlers survived the CSP refactor → fix ticket filed (bug)

`onerror="_psThumbError(this)"` (grid.js:27, moments.js:38) and `onkeydown="_gridKeyNav(event)"` (shell.js:84) are CSP-unsafe inline attributes — the exact pattern app.js documents as removed ("Replaces the former inline on*=… handlers (CSP-unsafe, ethos-nas #30)"). Under a strict CSP without `unsafe-inline` these silently no-op (thumbnail-error fallback and grid keyboard navigation break); at minimum they are inconsistent with the package's own documented delegation pattern. **Ticket filed** (verify core CSP for package windows first, then convert to `data-action` delegation or an attached listener).

### F-03 · Low · mixed notification paths → fix ticket filed (task)

30 legacy `window.addNotification(...)` call sites across data.js / grid-actions.js / grid.js / lightbox.js / picker.js / shell.js, versus the modern `ctx.notifications.toast` used only through `_psToast` (albums.js). The legacy global still works (ethos-nas rule) and every call site is existence-guarded, but the package should converge on `ctx.notifications` — the `_psToast` helper already exists. **Ticket filed.**

### F-04 · Info · decorative colours outside `--ps-*` tokens → no ticket

See area 4. Brand gradient / badge accents / photo-shade overlays are deliberate decorative choices (#65 palette ownership); recorded for completeness, not filed as a defect.

### Non-findings (checked, clean)

- Manifest/index/hash integrity — all consistent (see Scope).
- Icon rules (absolute `icon_url`, `files[]` entry, emoji fallback) — ✅.
- `ethos-pack lint` — zero warnings for this package.
- Progress rule (`ctx.progress.startTask` + fallback) — ✅.
- Notification Center rule — no bespoke toast/panel/badge built by the package — ✅ (path consistency is F-03).
- XSS/escaping spot checks — ✅.
- README ↔ code: `ctx.pickFolder` claim matches picker.js; gallery API ownership claim matches data.js endpoints. ✅

## Environment notes (not package findings)

1. **QA VM network at audit time:** the qwen4 host WiFi was flapping (DHCP/ARP up, no IP forwarding) around 12:23–12:33; the VM initially could not reach `raw.githubusercontent.com` (DNS returned AAAA-only while the VM had no IPv6 route). By walkthrough time connectivity had recovered and the registry refresh + install succeeded normally. No package-side involvement.
2. **Playwright console noise:** 5 × `401 Unauthorized` resource errors and one "Refused to apply style … MIME type" for `styles.css` appeared during the pre-login page boot (before the JWT was injected via localStorage). Direct check: `GET /api/packages/ethos-photos/ui/frontend/styles.css` → **200, `text/css; charset=utf-8`**. Harness artifact, not a defect.
3. **Views not captured live:** map (needs geo-tagged photos), faces (needs the `ethos-photos-ml` engine + clusters), Private PIN modal (script timebox), uninstall flow (deliberate — keep VM usable). Their code paths were reviewed statically; a follow-up sweep can capture them whenever the QA VM has suitable fixture data.

## Verdict

**No blocking findings.** Two Medium UX/correctness tickets filed (F-01 stuck loading state, F-02 CSP-inline leftovers), one Low consistency task (F-03 notification paths). Integrity, lint, theme response, progress/notification rules and escaping all verified clean; the live walkthrough exercised install → open → main actions in both themes with 15 preserved screenshots.

## Screenshots

`docs/audits/assets/ethos-photos/` — light: `01-app`, `02-grid`, `03-lightbox`, `07-settings`, `08-timeline`, `09-calendar`, `10-moments`; dark: `04-grid`, `05-lightbox`, `d01-grid`, `d02-settings`, `d03-timeline`, `d04-calendar`, `d05-moments`, `d06-lightbox`.
