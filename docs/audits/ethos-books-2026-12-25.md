# UX Audit — Books (`ethos-books` 2.0.3)

| | |
|---|---|
| **Ticket** | ethos-packages#12 |
| **Date** | 2026-12-25 |
| **Package** | `ethos-books` **2.0.3** (manifest = index.json = 2.0.3; ticket body cited 2.0.2 — the package moved on since filing via #173 window-width responsiveness) · runtime: **venv** (stdlib HTTP server, no third-party deps) · UI `frontend/app.js` (3182 lines, single module, blob-mounted in a native window) · backend `server/main.py` (1481 lines) + `naming.py` + `providers.py` · core proxies `/api/packages/ethos-books/proxy/…` and stamps `X-Ethos-User`; file bytes stream through the core file API with the caller's JWT |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`). Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`, admin account `qa`); fixtures created in `~/Books-audit` (2 minimal valid EPUBs + 1 one-page PDF), package state dir wiped between runs for a clean pass. Clean state restored at the end (package uninstalled, state dir removed). |
| **Method** | Code review of all package files + core integration points (`core/file-picker.js`, package proxy/health) · manifest sha256 vs `index.json` integrity verification · live install → open → empty state → add scan folder via the real file picker → browser-driven scan (3 titles) → library/EPUB reader/TOC/Continue/Audiobooks/Folders/Settings × light+dark → PDF reader → maximize/restore → uninstall (18 screenshots, `facts.json` DOM/state record — no vision capability in the audit session, same method as #10/#13/#14/#17–#24). Harness: `assets/books-2026-12-25/walkthrough.py`. Static guard `ethos-books/tests/test_books_responsive.py` re-run locally: 3/3 OK. |

## Scope & files audited

- `ethos-books/manifest.json`, `README.md`, `icon.svg`
- `ethos-books/frontend/app.js` (shell, 5 views, EPUB/PDF readers, audio player, scan engine, metadata providers)
- `ethos-books/server/main.py`, `naming.py`, `providers.py`
- Core touchpoints: `/api/packages/<id>/proxy`, `/api/files*`, `core/file-picker.js` (`pickFolder`), package window shell
- Out of scope: vendor bundles (`epub.min.js`, `pdf.min.js`, `jszip.min.js`) beyond load/error behaviour; provider network behaviour (Open Library / Google Books reachability from the VM).

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result |
|---|---|
| Install from Package Center (Available card → Install) | ✅ registered within seconds; `GET /api/packages` lists `ethos-books` 2.0.3 |
| Open window (`openApp('pkg-ethos-books')`) | ✅ window appears, status pill settles from "Loading…" to "Ready" |
| Startup empty state | ✅ "No scan folder yet. Open **Folders & Scan**…" hint + empty library |
| Add scan folder (real `pickFolder` overlay: `/home` → `qa/` → `Books-audit`) | ✅ picker navigates, highlights and confirms; folder accepted |
| Browser-driven scan | ✅ 3 titles landed (`Audit Manual`, `Sample Tales`, `The Audit Novel`) — EPUB metadata (title/author) extracted client-side from the OPF |
| Main actions | ✅ open EPUB (epub.js renders), open PDF (pdf.js canvas), TOC popover, search/filter/sort controls present, Rescan all, Fetch metadata, download actions wired to `/api/files/download` with the caller's token |
| Reading progress | ✅ `relocated` hook queues progress; close flushes it (`PUT /books/<id>/progress`); Continue view lists unfinished titles (verified with a seeded 40 % position — a one-chapter fixture opened at 0 % stays out of Continue by design) |
| Uninstall (Installed card → Uninstall → confirm) | ✅ removed from the registry; user data dir survives uninstall by design (reinstall restores the library — observed while re-running the harness) |
| Edge: restart policy / missing resources | code-reviewed: vendor scripts load through `ctx.apiFetch` with a dedicated error path ("The EPUB reader failed to load. Reinstall the package."); health probe + package health service cover service restarts |

### 2. Loading / error states

- Status pill (`#bk-status-pill`) + status line for every async action; scans report through `ctx.progress.startTask` (core progress UI, no bespoke cards) with a completion toast ("Library updated — …").
- Empty states: startup hint, "No title matches this filter.", audiobooks empty state, folders empty state — all render (screenshots `03`, `04`, `07`/`08`).
- Error paths: `detailOf()` surfaces backend `detail`; reader failures show a toast + inline error panel; folder-add failures set the status line to `error` tone. No bare `except Exception: pass` in the server (grep-verified).
- Console during the run: 2 errors — one pre-login 401 resource poll (environmental) and `Permissions policy violation: unload` emitted by the **vendor** `epub.min.js` bundle (not package code; benign, noted below).

### 3. Window handling

- Open/close/maximize/restore all work through the shared window shell (`15-maximized-light.png`).
- No `ui.ribbon` declared by this package — ribbon area N/A.
- Notifications go exclusively through `ctx.notifications.toast` (grep-verified: no bespoke toast/panel/badge code).
- Focus/z-order: window mounts above the desktop, reader overlay lives inside the window body (no full-screen takeover).

### 4. Component & style consistency

- Full `--pkg-*` token block with light base + `:root.dark` overrides; `color-scheme` set in both palettes. **Verified live:** `.bk-root` background switches `rgb(238, 242, 247)` ↔ `rgb(8, 17, 29)` with the theme class (`facts.json`). ✅
- Hardcoded colours exist only inside the token definition block, in the reader's book-content themes (intentional light/sepia/dark *reading* palettes for EPUB content) and a few fixed values (primary-button text, canvas shadows) — same accepted pattern as download-manager (#10). No stray hardcoded UI colours in markup/logic.
- Window-width responsiveness: both compact breakpoints are `@container bk-window` queries (760/780 px), declared container on the mount element — guarded by `tests/test_books_responsive.py` (3/3 OK, re-run for this audit).
- Reader themes (light/sepia/dark) are a per-book reading preference, independent of the shell theme — consistent with the settings view.

## API probe battery (live on QA VM)

| Probe | Result |
|---|---|
| `GET /api/packages` (installed list) | ✅ 200 — `ethos-books` 2.0.3 present after install, absent after uninstall |
| `GET /api/packages/ethos-books/proxy/library` | ✅ 200 — folders + books + progress + settings + stats, per-account |
| `PUT …/proxy/folders` (via UI picker) | ✅ 200 — folder list replaced, scan triggered |
| `POST …/proxy/scan` (browser-driven batch) | ✅ 200 — 3 titles upserted with client-extracted metadata |
| `PUT …/proxy/books/<id>/progress` | ✅ 200 — progress persisted (reader flush + seeded Continue capture) |
| `GET …/proxy/covers/<id>` | exercised implicitly by the library grid (cover slot / generated poster) |
| Package `/health` (`TOOL_VERSION`) | ⚠️ reports **2.0.2** while manifest/index say **2.0.3** — see F-02 |
| Manifest integrity | ✅ `sha256(manifest.json)` = `index.json` `manifest_sha256` (`924324fa…`) |

## Findings

### F-01 · Low · Escape closes the whole reader while the TOC popover is open → fix ticket filed (ethos-packages, bug)

The reader overlay binds `Escape → closeReader()` unconditionally (`frontend/app.js:2133-2135`). The TOC panel (`.bk-toc`) is a child of that overlay, so pressing Escape with the TOC open discards the entire reading session instead of closing just the popover. Live evidence: `facts.json` → `escape_with_toc_open: {toc_still_open: false, reader_still_open: false}` (screenshot `07-reader-epub-toc-light.png`). Expected: first Escape removes the TOC panel, second Escape closes the reader.

### F-02 · Low · `TOOL_VERSION` drifts behind the package version — `/health` reports 2.0.2 for package 2.0.3 → fix ticket filed (ethos-packages, task)

`server/main.py:54` pins `TOOL_VERSION = "2.0.2"` while `manifest.json` and `index.json` are at **2.0.3** (the 2.0.3 bump shipped frontend-only via #173). The core does not consume the string (package health service stores probe state only), so impact is diagnostic-only — but the package README's own rule is "after any change bump `version`", and a stale `/health` version misleads support probes. Fix: keep `TOOL_VERSION` in sync with the manifest at release time (or read it from the manifest/env at startup).

### Non-findings (checked, clean)

- **Token/style system** — complete light+dark `--pkg-*` block, live-verified background switch; no stray hardcoded UI colours (see area 4).
- **ctx contract** — `apiFetch`/`proxy`, `notifications.toast`, `progress.startTask`, `ctx.logger` used throughout; no bespoke toasts/panels/badges, no direct `Notification` API.
- **Security posture** — server binds `127.0.0.1` only; identity comes from the core proxy's `X-Ethos-User` stamp; the service never opens book files (browser streams via `/api/files/raw` with the caller's JWT, so `path_scope` stays the only filesystem gate); metadata fields length-capped; no `shell=True`, no bare exception swallowing.
- **Container queries** — window-width breakpoints guarded by a static test (re-run green).
- **Install/uninstall lifecycle** — clean both ways; user data persists across reinstall by design.
- **Vendor `unload` permissions-policy console warning** — emitted by the vendored `epub.min.js` bundle, not package code; benign (no functional impact observed). Not filed: upstream vendor artefact.

## Environment notes (not package findings)

- Pre-login 401 console error: an unauthenticated resource poll fires once before the session token exists — core-level noise, seen in other audits too.
- The audit harness runs from the host `ethos-nas` venv (Playwright lives there; `ethos-packages` has no venv of its own) — same arrangement as the #10 harness.
