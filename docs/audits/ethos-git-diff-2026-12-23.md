# UX Audit — Git Diff (`ethos-git-diff` 1.0.2)

| | |
|---|---|
| **Ticket** | ethos-packages#17 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-git-diff` 1.0.2 · runtime: **files (native window)** · UI `frontend/app.js` (700 lines, single module) · backend: EthOS core `/api/editor/git/*` (path-scoped, admin-gated like the editor) · no service, no venv, no state of its own (repo path in `localStorage`) |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`). Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`); test repo `/home/qa/audit-git-diff-repo` created over SSH (staged + unstaged changes + untracked file). |
| **Method** | Code review of all package files + core integration points (`app.js` bridges, `package-windows.js` aliases, `git_service.py`) · sha256 + `index.json` integrity verification · live install → open → load → hunk select → stage → staged side → untracked → error state → theme switch → editor-handoff probes → uninstall (15 screenshots) · DOM-state checks (no vision capability in the audit session — same method as #18–#24). |

## Scope & files audited

- `ethos-git-diff/manifest.json` — schema 2, version **1.0.2** (ticket body says 1.0.1 — stale metadata, noted; the audit ran against the shipped 1.0.2). **Integrity verified:** both `files[].sha256` (`frontend/app.js` `b6982e0b…`, `icon.svg` `4da09bd7…`) match the shipped bytes; `index.json` entry is `1.0.2` / `stable`, runtime `files`. ✅
- `ethos-git-diff/frontend/app.js` — full review (700 lines): three-pane side-by-side diff (Staged/Changes | OLD | NEW), unified-diff → aligned-rows parser, hunk selection via delegated clicks, stage/unstage (hunk + whole file), scroll sync, recents datalist, `localStorage` repo persistence, editor handoff bridge. All DOM built with `createElement`/`textContent` — **no XSS surface** (the only `innerHTML` is the static template). Toasts through `ctx.notifications.toast`, logging through `ctx.log('info', …)` — contract-correct. Findings F-01/F-03/F-04 below.
- `ethos-git-diff/README.md` — accurate: API surface, themes, dev loop (bump + `ethos-pack`). ✅
- `ethos-git-diff/icon.svg` — present, listed in `files[]`, absolute `icon_url`, emoji fallback ⎇. ✅
- Core integration — `frontend/static/app.js` bridges (`openGitDiffFor`, `openEditorForPath`), `package-windows.js` `APP_ID_ALIASES['git-diff'] = 'pkg-ethos-git-diff'` ✅, `core/globals.js` documents all three globals ✅, `backend/routers/editor.py` + `services/git_service.py` expose every endpoint the app calls (`status`, `diff-view`, `stage`, `unstage`, `stage-hunks`, `unstage-hunks`) ✅. Two bridge bugs found: F-01 (package side) and F-02 (core side).
- `index.json` / `index.json.sig` — entry consistent; no package file changed by this audit.

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Install → files runtime, job completed in seconds (no venv). Card + Installed tab rendered correctly. | `02`, `03` |
| Open | ✅ `openApp('pkg-ethos-git-diff')` → window with toolbar, empty panes ("No repository loaded" / "Load a repository to compare"), zero pageerrors on boot. | `04` |
| Main actions | ✅ Verified live: load repo (file list with Staged/Changes groups + status letters), diff view with aligned rows, hunk click-select (both panes highlight), **Stage selected** (toast + list refresh), staged side (HEAD → index heads), untracked file (whole-file selectable), ✎ Editor button wiring present. | `05`–`09` |
| Uninstall | ✅ Package Center → Installed → Uninstall → confirmed → gone from the installed list; clean state restored on the VM. | `14` |
| Edge: bad path | ⚠️ Non-repo path renders an error message, but as bare sidebar text with **no retry affordance** and no loading state around the async load → F-04. | `10` |

### 2. Loading / error states

- No busy/loading indicator while `_loadRepo`/`_refresh` run; Load/Refresh stay enabled (double-click races, last-write-wins). Error paths (`Repo path is not a directory`, `not a git repository`, diff failure) surface as text/toast only — no error card with Retry (contrast: ethos-photos #121). → **F-04**.
- `state.busy` correctly guards hunk/file actions during stage/unstage; buttons disable. ✅
- Binary file and >200 KB file get explicit "diff not shown" messages with guidance to use the file-level action. ✅ Empty states present everywhere (no repo, no changes 🎉, group "none"). ✅

### 3. Window handling

- Open/close/resize/maximize: standard core window chrome; app fills the body (`height: 100%`), panes scroll independently with guarded two-way sync. No `ui.ribbon` declared — N/A per ticket. Notifications exclusively through `ctx.notifications.toast`. ✅
- **Handoff bridge broken in both common paths:**
  - *First use (fresh session):* core `window.openGitDiffFor` fallback calls `_openAppWrapper('git-diff')`, but `'git-diff'` has no renderer since the app moved to the package and `_openAppWrapper` does not apply `APP_ID_ALIASES` → **nothing opens, silently**. Probe: fresh page + `openGitDiffFor(repo, path)` → 0 windows after 3 s. → **F-02 (ethos-nas#383)**.
  - *After close:* the package keeps `liveApi` pointing at the unmounted DOM; a later `openGitDiffFor` takes the fast path and writes to detached nodes → **window never reopens, silently**. Probe: open → close → `openGitDiffFor` → `[data-testid=git-diff-app]` absent after 2.5 s (`15`). → **F-01 (ethos-packages#132)**.
  - The fast path *while the window is open* works (repo + file reload in place). ✅

### 4. Component & style consistency

- `--gd-*` palette tokens exist with light base + `:root.dark` override and `color-scheme` in both — matches the package-ui theme vocabulary (#63/#64). Both themes render correctly live (`11`, `12`). ✅
- But literal colors remain **outside** the token block (hover/active rows, status letters, diff/selection/gap backgrounds, hunk dashes, `#fff` on primary) → **F-03** (same class as kanban #130).
- Metrics are package-owned (no rail declared; toolbar 10/12 px, 12 px mono rows) — consistent with other native file-runtime packages; no hardcoded theme colors in markup. ✅

### API probe battery (live on QA VM)

| Probe | Result |
|---|---|
| `GET /api/editor/git/status?repo=<repo>` as admin | ✅ 200, `is_repo`, branch, ahead/behind, file list with XY status |
| Non-repo path (`/tmp` under PrivateTmp → not a directory) | ✅ clean 400 `{"detail":"Repo path is not a directory"}` — surfaced by the app as an error message (see F-04 for the missing retry) |
| `GET /api/editor/git/diff-view` (changes + staged sides, untracked) | ✅ 200 with unified diff; app parses hunks/rows correctly |
| `POST /api/editor/git/stage-hunks` (1 selected hunk) | ✅ 204/200, toast, list refresh; unstage path code-reviewed symmetric |
| AuthZ | endpoints sit behind the editor's JWT + admin gating in core; package adds no surface of its own ✅ |

## Findings

### F-01 · Medium · handoff silently dead after the window is closed — stale `liveApi` targets detached DOM → fix ticket filed (ethos-packages#132, bug)

`openGitDiffFor`/`liveApi.open` never check that the window is still mounted; after close, editor handoffs write to hidden nodes with zero feedback. Reproduced live (`15-reopen-after-close.png`). Breaks the package's headline feature in the open → close → handoff path.

### F-02 · Medium · first-use handoff opens nothing — core fallback `_openAppWrapper('git-diff')` is dead code → fix ticket filed (ethos-nas#383, bug)

Since 1.0.0 moved the app to a package, `RENDERERS['git-diff']` no longer exists and `_openAppWrapper` does not apply `APP_ID_ALIASES`; the fallback must go through `window.openApp('git-diff')`. Reproduced live on a fresh page (0 windows after the bridge call). The sibling bridge `openEditorForPath` uses the same pattern — flagged for the same check in #383.

### F-03 · Low · literal colors outside the `--gd-*` token block → fix ticket filed (ethos-packages#131, task)

Hover/active row backgrounds, status letters (`#eab308` etc.), diff add/del/gap and selection backgrounds, hunk dashes and `#fff` on primary bypass the token palette; move them into `--gd-*` (light + dark), 1:1 visual parity. Same class as kanban #130.

### F-04 · Low · no loading state and error-without-retry on repo load → fix ticket filed (ethos-packages#133, feature)

Load/Refresh stay enabled during async loads (double-click race); failures render as bare sidebar text with no Retry action. Add a busy state + error card with Retry (contrast: photos #121).

### Non-findings (checked, clean)

- XSS: all dynamic DOM via `createElement`/`textContent`; only static template uses `innerHTML`. ✅
- Notification/logging contract: `ctx.notifications.toast` + `ctx.log` only; no bespoke toast/panel. ✅
- Manifest/index integrity: sha256 of both shipped files match; index entry consistent, signed. ✅
- All six `/api/editor/git/*` endpoints used by the app exist and answer; errors are JSON with `detail`. ✅
- `APP_ID_ALIASES['git-diff'] → pkg-ethos-git-diff` present, so the desktop/drawer open path works. ✅
- Busy guard on stage/unstage actions; scroll sync delta-guarded; binary/too-large/untracked/empty states handled. ✅
- README accurate; icon present with fallback; uninstall leaves no residue (files runtime). ✅

## Environment notes (not package findings)

- The QA VM's `ethos-nas` unit sets `PrivateTmp=yes`, so host `/tmp` is invisible to the backend — the test repo had to live under `/home/qa`. First walkthrough attempt failed on this and was re-run; not a package issue.
- `ethos-editor` is not installed on the QA VM, so the full editor-UI → diff click path could not be exercised end-to-end; the bridge globals were probed directly instead (which is where both handoff bugs live).

## Verdict

The package is functionally solid for its core loop (load → select hunks → stage/unstage → hand to editor while open) and contract-clean (notifications, logging, XSS, integrity), but **both editor-handoff paths are silently broken** (F-01, F-02 — Medium), which undercuts its advertised integration with the Code Editor. Style/token hygiene (F-03) and load/error UX (F-04) are Low. Four fix tickets filed: ethos-packages#131, #132, #133 and ethos-nas#383. No package code was changed by this audit.
