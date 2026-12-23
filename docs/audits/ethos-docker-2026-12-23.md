# UX Audit — Docker Manager (`ethos-docker` 1.0.8)

| | |
|---|---|
| **Ticket** | ethos-packages#14 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-docker` 1.0.8 · runtime: **files (native window)** · UI `frontend/app.js` (1647 lines, single module) · backend: EthOS core `/api/docker/*`, `/api/containers`, `/api/images`, `/api/volumes`, `/api/compose/*` (all admin-gated except one jobs route — see F-04) · no service, no venv, no state of its own |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`). Docker Engine 29.10 + Compose 5.8.0 present on the guest with a live Forgejo stack (`ethos-git`) and 6 compose projects. Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`); a scratch container (`audit-scratch`, `sleep 900` on the local Forgejo image) was used for action tests and removed afterwards. |
| **Method** | Code review of all package files + core integration points (`package-windows.js` ctx contract, `routers/docker.py`, `apps/logs.js` container filter) · sha256 + `index.json` integrity verification · live install → open → containers/images/volumes × light+dark → group expand → error card (route-intercepted 503) → engine panel (intercepted `daemon:false`) → container stop via confirm dialog → logs viewer → uninstall (18 screenshots) · DOM-state checks (no vision capability in the audit session — same method as #17–#24). |

## Scope & files audited

- `ethos-docker/manifest.json` — schema 2, version **1.0.8** (matches the ticket body), runtime `files`, `ui.entry frontend/app.js`. **Integrity verified:** both `files[].sha256` (`frontend/app.js` `7679a1c4…`, `icon.svg` `9f93083c…`) match the shipped bytes; `index.json` entry is `1.0.8` / `stable`. ✅
- `ethos-docker/frontend/app.js` — full review (1647 lines): shared package shell (218 px text-only rail, summary tiles, one table per section), engine status/provisioning panel, containers tab with collapsible compose groups + System/User sections + stopped-projects table, images tab (pull / per-image update / update-latest with compose reconciliation / prune), volumes tab (orphan/held detection, prune), window-scoped action dispatch with admin gating, load-token race guard. Findings F-01/F-02/F-03 below.
- `ethos-docker/README.md` — accurate: engine detection via `/api/docker/engine`, privileged install helper, progress through the shared panel, logs in the unified viewer, shell/theme description. ✅
- `ethos-docker/icon.svg` — present, listed in `files[]`, absolute `icon_url`, emoji fallback 🐳. ✅
- Core integration — every endpoint the app calls exists and is JWT+admin gated (`backend/routers/docker.py`: engine, containers, images, volumes, compose; `apps/logs.js` `openLogs({container})` filter supported; `package-windows.js` provides `ctx.apiFetch/notifications/progress/logs/modal/windows`). One exception: `GET /api/docker/engine/jobs/{job_id}` lacks `require_admin` → F-04 (core-side).
- `index.json` / `index.json.sig` — entry consistent; no package file changed by this audit.

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Available card → Install → job completed, `installed_at` set; card + dialog rendered correctly. | `01`–`03` |
| Open | ✅ `openApp('pkg-ethos-docker')` → engine pill **ready** (Docker 29.10 · Compose 5.8.0), summary tiles 9 containers / 5 running / 6 projects / 3 need-attention, 17 rows, attention banner present; zero pageerrors on boot. | `04` |
| Main actions | ✅ Verified live: compose group expand/collapse (children toggle), images tab (19 rows, 19 Update buttons, pull input toggle), volumes tab (23 rows, orphan/held tags), **stop container** via unified confirm ("Stop container \"audit-scratch\"?" Cancel/OK) → container `exited` confirmed via API, **Logs** opens the unified log viewer filtered to the container. | `05`–`08`, `14`–`16` |
| Uninstall | ✅ Package Center → Installed → row → Uninstall → inventory form modal → confirm → gone from the installed list immediately; clean state restored on the VM (scratch container removed). | `17`, `18` |
| Edge: daemon down | ⚠️ Engine panel renders with diagnostics and install/restart actions, but has **no Refresh** and disables the nav — after the daemon recovers the user must close/reopen the window → F-01. | `13` |
| Edge: API failure | ✅ `/api/containers` 503 (route-intercepted) → error card with message + **Try again** button; Refresh stays in the toolbar. | `12` |

### 2. Loading / error states

- Skeleton rows on every tab load (`skeletonRows`) with `role="status"` — ✅.
- Engine pill states: `Checking engine…` → `ready` / `unknown`; status line reports version or "Engine status unavailable" — ✅ (`04`, `13`).
- Error card per view with retry (`_errorCard`, `data-testid="docker-error"`) — ✅ (`12`).
- Long operations (engine install, pull, update-latest, prune) run through the shared progress row (`core/progress.js` via `ctx.progress.startTask`) with per-step updates — ✅ code-reviewed; engine-install job polling has a lost-job error path.
- Compose metadata failure is surfaced as a callout instead of silently disabling Up (`containers-compose-error`) — ✅.
- 409 handling: running-container Remove is pre-disabled with an explanatory title; delete image/volume 409s toast a clear reason — ✅.

### 3. Window handling

- Native window via `package-windows.js`; `render(container, ctx)` contract respected; all core interaction through `ctx` (apiFetch, notifications, progress, logs, modal, windows) — no bespoke toast/panel/badge — ✅.
- Confirm dialogs use the shared unified confirm (the 1.0.5 callback-vs-Promise fix is intact: `confirmAction` wraps `ctx.modal.confirm` once) — ✅ (`14`).
- Logs handoff goes through the unified viewer (`openLogs({container})`) — no handoff globals — ✅ (`16`).
- Restart overlay via `ctx.windows.showRestartOverlay` for the engine-restart path — ✅ code-reviewed.
- ⚠️ Engine panel dead-end after daemon recovery → F-01 (`13`).
- Module-scope state (`_activeTab`, `_expandedProjects`, `_windowBody`) is shared across windows of the same package — with two Docker Manager windows open simultaneously, actions re-render the last-opened body. Edge case (the window is normally opened once); noted, not filed.

### 4. Component & style consistency

- Full `--dk-*` token block with light base + `:root.dark` overrides; `color-scheme` set in both palettes — ✅ (`09`–`11`, dark class verified live).
- Shell metrics match the package-window contract (218 px text-only rail, 24/28/32 main padding, 15 px panels, 11 px tables, tags, status pill) — ✅.
- Responsive collapse below 780 px (rail becomes a horizontal bar) — ✅ code-reviewed.
- ⚠️ Dead `STATUS_META.dot`/`.badge` fields carry hard-coded hex literals (`#22c55e`, `#ef4444`, …) — unused by the renderer, but they violate the no-raw-colors rule and invite misuse → F-03.
- All dynamic values escaped (`escapeHtml`/`escapeAttr`); the only `innerHTML` writes are static templates or escaped content — **no XSS surface found**. ✅

### API probe battery (live on QA VM)

| Probe | Result |
|---|---|
| sha256: `frontend/app.js`, `icon.svg` vs manifest vs `index.json` | ✅ all match, entry 1.0.8/stable/files |
| `GET /api/docker/engine` as admin | ✅ 200 — cli/daemon/socket/compose/group/os diagnostics |
| `GET /api/containers`, `/api/images`, `/api/volumes`, `/api/compose/projects` | ✅ 200 with data (9 containers, 6 projects, 19 images, 23 volumes) |
| `POST /api/containers/{name}/action` (stop scratch) | ✅ container reached `exited`; UI toast + table refresh (grammar issue → F-02) |
| `GET /ws/logs` container source / `openLogs({container})` | ✅ log viewer opened filtered to the container |
| Install / uninstall via Package Center UI | ✅ jobs completed; installed list updated immediately |
| AuthZ cross-check of every route the app calls | ⚠️ all `require_admin` **except** `GET /api/docker/engine/jobs/{job_id}` → F-04 (ethos-nas#398) |

## Findings

### F-01 · Low · engine panel has no Refresh — user stuck after the daemon recovers → fix ticket filed (ethos-packages#143, bug)

`_renderEnginePanel()` disables every `.dk-nav-item` and renders with `actions: ''`. When the daemon was down (intercepted `daemon:false`) the panel showed correctly, but once the endpoint recovered the window stayed on the panel — no refresh control anywhere; only close/reopen recovers. Reproduced live (`13-engine-panel-light.png`, DOM fact `engine_panel_has_refresh: false`).

### F-02 · Trivial · container action toast grammar — "stoped" → fix ticket filed (ethos-packages#144, bug)

`dockerAction()` builds the success toast with `` `${action}ed` `` — `stop` renders **"Container \"x\" stoped"** (`start`/`restart` happen to be correct). Code-verified; cosmetic.

### F-03 · Low · dead STATUS_META dot/badge with hard-coded colors → fix ticket filed (ethos-packages#145, task)

`STATUS_META` carries `dot: '#22c55e'`-style literals and `badge-*` class names that no renderer consumes (status chips go through `_statusTone()` → `--dk-*` tokens). Dead code violating the package-theme no-raw-colors rule; remove to prevent future misuse.

### F-04 · Low · core: `GET /api/docker/engine/jobs/{job_id}` lacks `require_admin` → fix ticket filed (ethos-nas#398, bug)

Every other `/api/docker/*` route is admin-gated; the engine-install job poll is not — any authenticated user holding a job UUID can read the install job's log lines. Job ids are unguessable UUIDs and the payload is low-sensitivity (Low severity), but it contradicts the AuthZ hard rule. The package's own polling runs from an admin session, so gating changes no UX.

### Non-findings (checked, clean)

- **XSS/escaping** — all dynamic content escaped; no `innerHTML` with user data.
- **Notification contract** — single toast surface via `ctx.notifications.toast`; legacy `(kind, message)` argument order auto-swapped.
- **Progress contract** — engine install + tracked actions use `core/progress.js` rows; no bespoke progress UI.
- **Logs contract** — container logs open in the unified viewer; no second log surface.
- **Race safety** — `_loadToken` cancels stale tab loads; sequential containers→compose fetch documented and intentional.
- **Admin gating in UI** — `_adminCheck()` + `ADMIN_REQUIRED_ACTIONS` block non-admin actions with a clear toast.
- **A11y/testids** — `role="status"`, `aria-live`, `aria-label` on nav, comprehensive `data-testid` coverage (made the DOM-state audit method reliable).
- **Integrity** — manifest sha256s and `index.json` entry match shipped bytes.

## Environment notes (not package findings)

- Mid-audit (19:22 local) an orchestrator QA-VM suite run (`ticket-loop-auto`) restarted the VM's `ethos-nas` service and reset the package store, removing the freshly installed `ethos-docker`. The package was reinstalled via the API and the remaining steps (container actions, uninstall) completed normally. No package defect involved; noted for reproducibility of the screenshot set.
- Screenshots `12`/`13` were re-taken in light theme after a first pass captured them under the dark toggle; `09`–`11` are the dark-theme set.
- The QA VM guest user `qa` has no passwordless docker access; the scratch container was created through `sudo -S` over the dedicated SSH key channel (no secrets in argv).

## Verdict

**Solid package — no Medium or higher findings.** The 1.0.x series clearly absorbed past audits (confirm-dialog fix, window scoping, compose reconciliation, diagnostics warnings). Four Low/Trivial findings were filed as tickets: ethos-packages#143 (engine-panel refresh), #144 (toast grammar), #145 (dead color literals) and core-side ethos-nas#398 (jobs route admin gate). All audit areas from the ticket checklist are covered; 18 screenshots across both themes are in `docs/audits/assets/ethos-docker/`.
