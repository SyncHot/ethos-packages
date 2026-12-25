# UX Audit — Disk Cleaner (`ethos-cleaner` 2.0.1)

| | |
|---|---|
| **Ticket** | ethos-packages#13 |
| **Date** | 2026-12-25 |
| **Package** | `ethos-cleaner` 2.0.1 · runtime: **files (native window)** · UI `frontend/app.js` (1675 lines, single module) · backend: EthOS core `/api/disk-clean/*` (all `require_admin` + `path_scope`), plus `/api/storage/partitions`, `/api/system/storage-usage`, `/api/packages/orphans`, `/api/images`, `/api/volumes`, `/api/images/prune`, `/api/volumes/prune`, `/api/files/ops/*` · no service, no venv, no state of its own |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`). Docker Engine present with a live stack. Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`, admin account `qa`); clean state restored (package uninstalled at the end). |
| **Method** | Code review of all package files + core integration points (`package-windows.js` ctx contract, `routers/disk_clean.py`, `services/disk_clean_service.py`, `routers/file_ops.py`, `core/progress.js`, `core/unified-confirm.js`, `apps/logs.js`) · sha256 + `index.json` integrity verification · live install → open → 5 views × light+dark → folder scan (22 rows) → space map → biggest-files scan (25 rows) → cleanup selection + confirm dialog → cache clean via confirm → error card (route-intercepted 503) → maximize/restore/close → uninstall (23 screenshots, `facts.json` DOM-state checks — no vision capability in the audit session, same method as #14/#17–#24). Harness: `assets/ethos-cleaner-2026-12-25/walkthrough.py`. |

## Scope & files audited

- `ethos-cleaner/manifest.json` — schema 2, version **2.0.1** (matches the ticket body and `index.json`), runtime `files`, `ui.entry frontend/app.js`, `min_ethos_version 2.31.0`. **Integrity verified:** both `files[].sha256` (`frontend/app.js` `35212aef…`, `icon.svg` `a8ef5581…`) match the shipped bytes; `index.json` entry is `2.0.1` / `stable` / `runtime: files`. ✅
- `ethos-cleaner/frontend/app.js` — full review (1675 lines): shared package shell (218 px text-only rail, `--dc-*` token palette with `:root.dark` override), Overview (volumes + reclaim stats + next-step grid + recent reclaims), Analyze (background scans with progress/cancel, folder tree with drill-down + crumbs, squarified space map, biggest-files view, name filter, sort toggles), Cleanup (categorized junk candidates with SAFE/CAUTION tags, safety filter, select-all-safe, chunked bulk deletes through the shared task panel), Caches & apps (EthOS managed caches, Docker images/volumes prune, journal vacuum, orphan package data), Activity (reclaim history + unified Logs handoff). Findings F-01…F-04 below.
- `ethos-cleaner/README.md` — accurate: trash-safe deletes, protected-tree rejection, progress through the shared panel, diagnostics in the unified viewer (`pkg:ethos-cleaner`), shell description. ✅
- `ethos-cleaner/icon.svg` — present, listed in `files[]`, absolute `icon_url`, emoji fallback 🧹. ✅
- Core integration — every endpoint the app calls exists and is JWT+admin gated (`routers/disk_clean.py`: scans, scans/{id}, cancel, suggestions, delete, caches/clean, vacuum-journal, history — router-level `require_admin` + `path_scope.scope_request`; `packages.py` orphans; `docker.py` images/volumes/prune). `package-windows.js` provides the whole ctx surface the module uses (`apiFetch`, `escape`, `notifications.toast`, `progress.startTask`, `modal.confirm` → unified confirm, `logs.open` → `openLogs({app})`, `pickFolder`, `pkg`). ✅
- `index.json` / `index.json.sig` — entry consistent; no package file changed by this audit.

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Available card (`pkg-card-ethos-cleaner`) → Install → files-runtime job completed in ~4 s; card moved to Installed. | `01`–`02` |
| Open | ✅ `openApp('pkg-ethos-cleaner')` → window renders, pill **Ready**, Overview shows volumes/usage stats/recent reclaims; zero pageerrors on boot. | `03`, `12` |
| Main actions | ✅ Verified live: folder scan of `/home` (22 rows, drill-down crumbs, share bars), space map (squarified treemap cells clickable + keyboard-focusable), biggest-files mode (25 rows + name filter), Cleanup sweep (3 categories on the QA VM) with select-all-safe ("1 selected · 29 MB") and unified confirm dialog (cancelled — no user data deleted), EthOS cache clean via confirm (thumbnails, regenerates), Docker section live (engine present), journal vacuum buttons, Activity history + Open Logs handoff. | `08`–`11`, `17`–`19` |
| Uninstall | ✅ Package Center → Installed → Uninstall → inventory form modal ("Uninstall Disk Cleaner", delete-data checkboxes) → confirm → gone from the installed list; clean state restored on the VM. | `22`–`23` |
| Edge: API failure | ✅ `/api/disk-clean/suggestions` 503 (route-intercepted) → error callout with message + **Try again** (`cleaner-retry-suggestions`); refresh after un-route recovers. | `20` |
| Edge: empty states | ✅ Analyze pre-scan empty state, Cleanup "candidates appear after the first scan", Activity "Nothing reclaimed yet" — all rendered as dashed empty panels. | `04`, `07` |

### 2. Loading / error states

- Scan runs as a background job with live entry count in the shared task panel (`ctx.progress.startTask`, `testIdPrefix: cleaner-task`) and a **Cancel** button wired to `/scans/{id}/cancel`; the `cancelled` job state finishes the task row as cancelled (progress.js supports `done|failed|cancelled`). ✅ code-reviewed + scan lifecycle exercised live.
- Cleanup sweep shows a loading panel on first load, then categories; errors render an error callout with retry. ✅ (`08`, `20`)
- Long deletes are chunked (50 paths/chunk) with real per-chunk percent from the file-op snapshot and byte progress in the shared task panel. ✅ code-reviewed.
- Overview load failure → pill **Offline** + error status line, but **no retry control** on the landing view → F-01.
- Caches view degrades gracefully (per-request `.catch` fallbacks; Docker section shows "unavailable" + warn callout when the engine is absent — not triggered on this VM). ✅

### 3. Window handling

- Native window via `package-windows.js`; `render(container, ctx)` contract respected; all core interaction through `ctx` — no bespoke toast/panel/badge/progress. ✅
- Confirms use the shared **unified confirm** (`unified-confirm-dialog`, ok/cancel/close testids) — verified live for both the cleanup delete and the cache clean. ✅ (`18`)
- Logs handoff goes through `openLogs({app: 'pkg:ethos-cleaner'})` — the unified viewer supports the `pkg:` app filter. ✅ code-reviewed.
- Maximize / restore / close all work on the package window (`.maximize-btn`, `.close-btn`). ✅ (`21`)
- `render()` declares the mount element as the `dc-window` inline-size container; the compact layout keys on **window width** via `@container dc-window (max-width: 780px)` — the #176 fix is intact and guarded by `tests/test_cleaner_responsive.py`. ✅
- All mutable state lives in the `render()` closure (no module-scope leakage between windows — better than the ethos-docker pattern noted in its audit); re-render via `ctx.reload` replaces the root, so listeners do not accumulate. ✅

### 4. Component & style consistency

- Full `--dc-*` token block with light base + `:root.dark` overrides; `color-scheme` set in both palettes. **Verified live:** `.dc-root` background switches `rgb(238,242,247)` ↔ `rgb(8,17,29)` with the theme class (`facts.json`). ✅ (`03`–`07` vs `12`–`16`)
- Shell metrics match the package-window contract (218 px text-only rail, 24/28/32 main padding, 15 px panels, 11 px tables, tags, status pill). ✅
- Two hard-coded `#ffffff` literals remain (`.dc-btn.primary` text color, treemap cell labels) — intentional contrast on saturated accent/tile fills that are theme-stable in both palettes; accepted exception, noted here so future edits do not "tokenize" them blindly.
- All dynamic values escaped through `ctx.escape.html/attr`; the treemap SVG uses `esc`/`attr` for labels and paths — **no XSS surface found**. ✅
- A11y: `aria-current` on nav, `role="status"`/`aria-live` on pill + scan line, `focus-visible` outlines, treemap cells are `role="button" tabindex="0"` with Enter/Space handling, comprehensive `data-testid` coverage (made the DOM-state audit method reliable). ✅

## API probe battery (live on QA VM)

| Probe | Result |
|---|---|
| sha256: `frontend/app.js`, `icon.svg` vs manifest vs `index.json` | ✅ all match, entry 2.0.1/stable/files |
| `GET /api/disk-clean/suggestions` as admin | ✅ 200 — categories + summary + journal |
| `GET /api/disk-clean/history?limit=5` | ✅ 200 |
| `GET /api/system/storage-usage`, `GET /api/packages/orphans` | ✅ 200 |
| `POST /api/disk-clean/scans` + poll + cancel endpoint | ✅ scan completed (22 tree rows / 25 file rows); cancel route present and wired |
| Install / uninstall via Package Center UI | ✅ jobs completed; installed list updated immediately |
| AuthZ cross-check of every route the app calls | ✅ all admin-gated (`require_admin` at router/route level) |

## Findings

### F-01 · Low · Overview error state has no retry — dead-end after a failed load → fix ticket filed (ethos-packages#245, bug)

`loadOverview()` catches failures into `state.overviewError` + pill **Offline**, but `overviewHtml()` renders no retry control. Overview is the landing view; after a transient API failure the only recovery is switching views and back. Analyze and Cleanup both have explicit **Try again** buttons — Overview (and the Caches degradation path) do not. Same pattern as the ethos-docker audit F-01.

### F-02 · Low · Folders↔Biggest-files switch always rescans and orphans a running scan job → fix ticket filed (ethos-packages#246, task)

The `analyze-mode` handler calls `runScan()` unconditionally: toggling modes on an already-scanned path starts a fresh server-side scan every time, and toggling *while a scan runs* drops the poll timer without calling the existing `/scans/{id}/cancel` — the old job keeps walking the tree until it finishes naturally. Required fix: cancel the previous job before starting a replacement; optional: per-(path, mode) result cache.

### F-03 · Trivial · delete toast reports the server estimate instead of actual op bytes → fix ticket filed (ethos-packages#248, task)

`deletePaths()` sums `started.estimated_bytes` (pre-delete du) for the success toast, while the polled file-op snapshot already carries real `bytes_done`/`succeeded`/`failed` (`routers/file_ops.py`). Failure counts are accurate; only the freed-bytes figure is an estimate. The core history also records the estimate (`disk_clean_service._watch_file_op`), so Activity stays estimate-based — package-side toast accuracy is the scoped fix.

### F-04 · Low · cleanup selection survives filter switches — Delete selected can hit hidden rows → fix ticket filed (ethos-packages#247, task)

`state.cleanup.selected` is not adjusted when the safety filter changes: select under **All**, switch to **Safe only** (caution rows hide but stay selected), then **Delete selected** permanently deletes the hidden rows; the confirm dialog shows only the count. Fix: per-filter breakdown in bulk bar + confirm, or auto-clear hidden selections on filter change.

### Non-findings (checked, clean)

- **XSS/escaping** — all dynamic content escaped; treemap SVG labels/paths escaped; no `innerHTML` with raw user data.
- **Notification contract** — single toast surface via `ctx.notifications.toast(message, kind)`; no bespoke toasts/panels/badges/history.
- **Progress contract** — scans, deletes, cache cleans and vacuum all run through `core/progress.js` rows (`cleaner-task` prefix); `cancelled` status supported by the core.
- **Logs contract** — diagnostics via `ctx.log` → unified viewer filtered to `pkg:ethos-cleaner`; no second log surface.
- **Window-state isolation** — all mutable state in the `render()` closure; two windows of the same package cannot cross-render (contrast: ethos-docker module-scope finding).
- **Theme tokens** — light/dark verified live via computed styles; both palettes set `color-scheme`.
- **Responsive shell** — #176 container-query fix intact (`dc-window`), guarded by `tests/test_cleaner_responsive.py`.
- **Admin gating** — package is admin-only (side note + core `require_admin` on every route it calls).
- **Integrity** — manifest sha256s and `index.json` entry match shipped bytes.
- **Stale version fallback** (`ctx.pkg?.version || '2.0.0'`) — never exercised (the host always provides `ctx.pkg`); cosmetic only, not filed.
- **Journal size unknown until Cleanup is opened once** — the Caches view copy explains it and vacuum is safe regardless; not filed.

## Environment notes (not package findings)

- One boot-time 401 console error appears on every fresh EthOS session (pre-auth background request); unrelated to this package.
- The two 503 console errors in `facts.json` are the audit's own route-intercepted outage injection for the error-card test.
- QA VM restored to its pre-audit state: `ethos-cleaner` uninstalled, no scratch data left (the walkthrough deleted nothing user-facing — the only real clean action was the regenerable thumbnail cache).
