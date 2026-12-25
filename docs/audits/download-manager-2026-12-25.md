# UX Audit — Download Manager (`download-manager` 1.4.0)

| | |
|---|---|
| **Ticket** | ethos-packages#10 |
| **Date** | 2026-12-25 |
| **Package** | `download-manager` **1.4.0** (ticket body cited 1.1.4 — the package moved on since filing: #254 name-pattern, #252 seeding limits, #173 container queries; this audit covers 1.4.0) · runtime: **files (native window)** · UI `frontend/app.js` (1674 lines, single module) · backend: EthOS core Download Station `/api/downloads/*` (JWT, per-user task visibility) · no container, no exposed port, no venv of its own |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`, ethos-nas `APP_VERSION 2.64.0` = host HEAD). Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`, admin account `qa`); clean state restored (package uninstalled, test tasks deleted, download config untouched at the end). |
| **Method** | Code review of all package files + core integration points (`routers/downloads.py`, `services/download_transfer.py`, `services/download_retry.py`, `services/download_config.py`, `core/package-windows.js` ctx contract) · sha256 + `index.json` integrity verification · live install → open → 4 views × light+dark → quick-add real download (completed) → error states (retrying + terminal, dedicated capture with `retry_delay=10`) → maximize/restore/close → uninstall (17 screenshots, two `facts*.json` DOM/state records — no vision capability in the audit session, same method as #13/#14/#17–#24). Harnesses: `assets/download-manager-2026-12-25/walkthrough.py` + `error-state-capture.py`. |

## Scope & files audited

- `download-manager/manifest.json` — schema 2, version **1.4.0** (matches `index.json`), runtime `files`, `ui.entry frontend/app.js`, `min_ethos_version 2.63.0` (consistent with the #254 name-pattern requirement), `system_requires: archive-tools`. **Integrity verified:** both `files[].sha256` (`frontend/app.js` `596b4219…`, `icon.svg` `3f49acce…`) match the shipped bytes; `index.json` entry is `1.4.0` / `stable` with `manifest_sha256 ab6104a8…` == the manifest's own sha256 and `size_bytes 111739` == sum of the listed file sizes. ✅
- `download-manager/frontend/app.js` — full review (1674 lines): shared package shell (218 px text-only rail, `--dm-*` token palette with `:root.dark` override), Overview (status card + summary tiles + quick-add + recent activity + "How it works"), Downloads (queue table with drag-and-drop ordering, ↑/↓ buttons, per-row pause/resume/reset/delete/details/skip/unskip/extract, package rows with Show parts, bulk Pause/Resume all · Clear completed/failed · Retry failed), Add download (numbered 1·Source / 2·Destination / 3·Seeding limits / 4·Torrent files, mirrors, Auto/Direct/link-provider source choice, landing-page warning), Settings (General, Providers — torrent debrid + hoster multihoster slots with Verify, qBittorrent key copy/rotate admin-only, Categories incl. per-category name pattern + seeding defaults, RSS rules, Watch folders, Package panel). Findings F-01…F-02 below.
- `download-manager/README.md` — accurate: queue control API documented (list/control/bulk/error format), seeding fields, name-pattern, two provider slots; "no container shipped, no port exposed" matches the manifest. ✅
- `download-manager/icon.svg` — present, listed in `files[]`, absolute `icon_url`, emoji fallback ⬇️. ✅
- Core integration — every endpoint the app calls exists and is JWT-gated (`routers/downloads.py`: tasks list/get/create, pause/resume/reset/cancel/delete, bulk pause-all/resume-all/clear-completed/clear-failed/retry-failed, config, torrent upload, providers verify, qb key). `package-windows.js` provides the whole ctx surface the module uses (`apiFetch`, `escape`, `notifications.toast`, `progress.startTask`, `modal.confirm`, `pickFolder`, `pkg`). ✅
- `index.json` — entry consistent; no package file changed by this audit.

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Available card (`pkg-card-download-manager`) → Install → files-runtime job completed; card moved to Installed. | `01`–`02` |
| Open | ✅ `openApp('pkg-download-manager')` → window renders, pill **Ready** (leaves "Connecting…"), Overview shows status card/summary/quick-add/recent activity; zero pageerrors on boot. | `03`, `08` |
| Main actions | ✅ Verified live: quick-add of a real URL (`http://127.0.0.1:9000/sw.js`, guest-side port) → task created, downloaded to completion (23 119 bytes, status `completed`) and visible in Recent activity + Downloads; error path exercised via a 401-answering URL (see §2); toolbar bulk actions present (`dm-pause-all`, `dm-resume-all`, `dm-clear-completed`, `dm-clear-failed`, `dm-retry-failed`); add form renders all four numbered steps with mirrors/source/seeding fields. | `04`, `07`, `15`–`17` |
| Uninstall | ✅ Package Center → Installed → Uninstall → confirm modal → gone from the installed list; clean state restored on the VM (test tasks deleted, `retry_delay` back to 60). | `13`–`14` |
| Edge: API failure | ✅ code-reviewed: a failed task/config load sets `state.fatal` → error panel with message + **Retry** button (`dm-retry`) re-runs the load; the pill reflects the failure. Not triggered live (no safe outage injection against the shared QA VM service). | code |
| Edge: empty states | ✅ Downloads pre-task empty state ("No downloads yet — Start one above…") and Overview recent-activity empty state rendered before the first quick-add. | `04` |

### 2. Loading / error states

- Install runs as a core Package Center job with its own progress surface (`core/progress.js`); the package itself uses `ctx.progress.startTask` for delete/reset/torrent-upload operations. ✅ code-reviewed + install lifecycle exercised live.
- Status pill: "Connecting…" → **Ready** (verified live, `facts.json`); startup hints for missing torrent provider and failed downloads render as amber callouts. ✅ (`03`)
- **Error surfacing — two layers, both verified:**
  - *Transfer layer* (`download_transfer.py`): connection-level failures retry up to 10× with 2–30 s backoff ("stalled at N bytes — retry n/10" in the service log). **Not surfaced anywhere in the task record or UI** while it burns → F-02.
  - *Task layer* (`download_retry.py`): after a failure the task is re-queued `waiting` with `retry n/max in Xs` shown on the row (error message kept visible) — verified live: `{"status": "waiting", "retry_count": 1, "error": "HTTP Error 401: Unauthorized"}` (`15`). Terminal `error` row after the budget is exhausted (`16` light, `17` dark). **However**, a plain HTTP 401 is retried although 403/forbidden is permanent → F-01.
- Fatal load failure → error panel + Retry (code-reviewed, above). ✅
- Per-task errors render inline in the row sub-line in danger colour with the server message escaped. ✅

### 3. Window handling

- Native window via `package-windows.js`; `render(container, ctx)` contract respected; all core interaction through `ctx` — no bespoke toast/panel/badge/progress. ✅
- Confirms use the shared **unified confirm** (`ctx.modal.confirm` → unified dialog) for deletes/resets. ✅ code-reviewed.
- Notifications go through `ctx.notifications.toast(message, kind)` with a `ctx.notify` fallback — single toast surface, no bespoke history. ✅
- Maximize / restore / close all work on the package window (`.maximize-btn`, `.close-btn`). ✅ (`12`)
- `render()` declares the mount element as the `dlm-window` inline-size container; the compact layout keys on **window width** via `@container dlm-window (max-width: 780px)` — the #173 fix is intact and guarded by `tests/test_download_manager_responsive.py`. ✅
- No `ui.ribbon` declared in the manifest — ribbon N/A. All mutable state lives in the `render()` closure; the 2 s poll re-renders only overview/downloads and skips while typing or dragging (`state.typing`/`state.dragId` guards), so the quick-add field is not clobbered (the 1.0.2 fix holds). ✅

### 4. Component & style consistency

- Full `--dm-*` token block with light base + `:root.dark` overrides; `color-scheme` set in both palettes. **Verified live:** `.dm-root` background switches `rgb(238,242,247)` ↔ `rgb(8,17,29)` with the theme class (`facts.json`). ✅ (`03`–`06` vs `08`–`11`)
- Shell metrics match the package-window contract (218 px text-only rail, 24/28/32 main padding, 15 px panels, tables, tags, status pill). ✅
- **No hard-coded colours outside the token definitions** — every rule consumes `var(--dm-*)` (grep-verified across all 1674 lines). ✅
- All dynamic values escaped through local `escHtml`/`escAttr` (65 call sites; 6 controlled `innerHTML` assignments, all template-built with escaping) — **no XSS surface found**. ✅
- A11y: `aria-label` on nav + quick-add, `role="status"`/`aria-live="polite"` on the pill, `focus-visible` outlines on buttons/inputs/nav, aria-labels on ↑/↓ reorder buttons, comprehensive `data-testid` coverage (made the DOM-state audit method reliable). ✅
- `prefers-reduced-motion` honoured (extracting-bar animation + global transition kill). ✅

## API probe battery (live on QA VM)

| Probe | Result |
|---|---|
| sha256: `frontend/app.js`, `icon.svg` vs manifest vs `index.json` | ✅ all match; entry 1.4.0/stable/files; `manifest_sha256` + `size_bytes` consistent |
| `GET /api/downloads/tasks` as admin | ✅ 200 — task list with status/progress/retry/seeding fields |
| `POST /api/downloads/tasks` (quick-add) | ✅ 200 — real download completed (23 119 B) |
| Error path: 401-answering URL | ✅ transfer layer raises immediately (HTTPError permanent); task layer retried it (see F-01); terminal `error` reached with the server message on the row |
| `POST /api/downloads/config` (`retry_delay`) | ✅ 200 — set to 10 for the capture, restored to 60 afterwards |
| Install / uninstall via Package Center UI + API | ✅ jobs completed; installed list updated immediately |
| AuthZ cross-check of every route the app calls | ✅ all JWT-gated; admin-only saves (providers, qb key) answer a human-readable "Only an admin can …" toast on 403 (code-reviewed + `notifyAdminOnly` path) |

## Findings

### F-01 · Low · HTTP 401 is treated as retryable although 403/forbidden is permanent → fix ticket filed (ethos-nas, bug)

`services/download_retry.py::PERMANENT_ERROR_RE` matches `403|forbidden|bad_token|expired|…` but **not** `401|unauthorized`. A plain HTTP download whose server answers 401 ("HTTP Error 401: Unauthorized" — expired/protected link, the exact class the module docstring calls permanent: "a permanent failure … must not be retried") is re-queued by the task-level policy with 60/120/240 s backoff (defaults `retry_max=3`, `retry_delay=60`) before the terminal error — ~7 min of pointless retries per task, and a package of expired links hammers the origin. Live evidence: QA VM task `dl_20261225194000_9154c9` sat `waiting · retry 2 · HTTP Error 401: Unauthorized`; `tests/test_download_retry.py` covers 502/429-retryable and dead-hoster/bad-key-permanent but has no 401 case. Fix: add `401|unauthorized` to the regex + a test case (the debrid verify path already treats 401/403 alike as "key problem", `routers/downloads.py`).

### F-02 · Low · Transfer-level retries are invisible — unreachable URLs look like active downloads for minutes → fix ticket filed (ethos-nas, task)

While the transfer layer burns its 10 connection retries (2–30 s backoff, ≈3.5 min per worker attempt) nothing is written to the task record: the row shows "Downloading · 0% · 0 B/s" with no retry indicator (`retryInfo` in `app.js` only renders *task-level* retries — `status === 'waiting' && retry_at > now`). Combined with the task layer (up to 3 re-queues × 60/120/240 s, each restarting the transfer burn-in), a dead host can take **~15–20 min** to reach a terminal error while looking like a stalled active download. Live evidence: journal `Transfer of http://127.0.0.1:9/nope.bin stalled at 0 bytes (Connection refused) — retry N/10` while the task record stayed `downloading · retry_count=0 · downloaded=0`. Fix direction: record the transfer attempt/error in the task dict (e.g. `_transfer_retry`, `_transfer_error`) so rows/API can show "retrying connection n/10" like task-level retries, and/or fail fast when a 0-byte transfer meets connection-refused/DNS-NXDOMAIN repeatedly. Package-side rendering of the new fields is an optional follow-up.

### Non-findings (checked, clean)

- **XSS/escaping** — all dynamic content escaped (`escHtml`/`escAttr`); no `innerHTML` with raw user data.
- **Notification contract** — single toast surface via `ctx.notifications.toast`; no bespoke toasts/panels/badges/history.
- **Progress contract** — delete/reset/torrent-upload run through `core/progress.js`; install progress is core Package Center's.
- **Theme tokens** — light/dark verified live via computed styles; both palettes set `color-scheme`; zero hard-coded colours outside token defs.
- **Responsive shell** — #173 container-query fix intact (`dlm-window`), guarded by `tests/test_download_manager_responsive.py`.
- **Reduced motion** — honoured for the extracting animation and all transitions.
- **Admin gating UX** — 403 on admin-only saves/verify explains itself ("Only an admin can …") instead of a raw status.
- **Poll hygiene** — the 2 s poll skips re-render while typing/dragging; quick-add value survives (1.0.2 fix holds).
- **Integrity** — manifest sha256s, `index.json` `manifest_sha256`/`size_bytes` and version/channel all match shipped bytes.
- **Version fallback mismatch** (`ctx.pkg?.version || '1.0.0'` in the rail vs `|| '1.1.0'` in Settings→Package) — never exercised (the host always provides `ctx.pkg`); cosmetic only, not filed (same precedent as #13).

## Environment notes (not package findings)

- One boot-time 401 console error appears on every fresh EthOS session (pre-auth background request); unrelated to this package.
- The ethos-nas service listens on **:9000 inside the QA VM guest**; `:18190` is only the host-side forward. Download URLs typed during the audit must use the guest port (`http://127.0.0.1:9000/…`) — the first walkthrough run used 18190 and correctly burned transfer retries on connection-refused (which incidentally produced the F-02 evidence).
- The terminal-error capture temporarily set `retry_delay=10` (API minimum) because the default 60 s base makes a terminal error take ~7 min; restored to 60 afterwards (`facts-error-state.json`: `config-restored PASS`).
- QA VM restored to its pre-audit state: `download-manager` uninstalled, all test tasks deleted, download config back to defaults.
