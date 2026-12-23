# UX Audit — Code Editor (`ethos-editor` 1.8.10)

| | |
|---|---|
| **Ticket** | ethos-packages#15 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-editor` 1.8.10 · runtime: **native venv** (`ui.mode: native`, entry `frontend/app.js`, port 8107, python entry `server/main.py`, no pip requirements/wheels) · healthcheck `/health` :8107 · 13 frontend modules (~7.8k lines) + loopback server (792 lines) |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`). Package installed fresh through the real EthOS UI (Playwright/Chromium from host against `:18190`) and left installed. Test fixture: git repo `/home/qa/audit-project` created on the VM for workbench/SCM shots. |
| **Method** | Code review of manifest + all frontend modules against `.github/skills/package-theme/SKILL.md`, `package-ui/SKILL.md` and repo hard rules · sha256 + `index.json` integrity verification · live install → open → welcome → folder-picker → project workbench → theme toggle probes (computed styles per surface, both themes) · uninstall-dialog capture · **DOM-state checks** (no vision capability in the audit session — same method as #16). |

## Scope & files audited

- `ethos-editor/manifest.json` — version **1.8.10** (ticket body says 1.0.2 — stale metadata, noted; the audit ran against the shipped 1.8.10, same situation as #16). **Integrity verified:** all 15 `files[].sha256` match the shipped bytes and `manifest_sha256` matches the `index.json` entry (1.8.10 / stable / venv). ✅ `ui`: native + entry + port 8107; `healthcheck` `/health`; `python.entry server/main.py`, empty requirements/wheels; `min_ethos_version` 2.0.0.
- Frontend — `app.js` (entry, 718 lines) + extracted submodules (`project-shell`, `side-views`, `tabs`, `find`, `terminal`, `scm`, `scm-git`, `editor-status`, `shell-menus`, `shell-palette`, `chat`, `chat-settings`) from the #218–#224 refactor lineage. **118 unique `data-testid`s**; README.md present (77 lines). ✅
- `server/main.py` — loopback file/chat service; not re-audited here (backend security audit is a separate track).

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Available → `pkg-card-ethos-editor` → install dialog → job steps *requires/verify/download* with sha256 verification of all 15 files → "package service started" → `installed_at` set. **First attempt failed at download** with a transient SSL handshake timeout fetching `side-views.js` from raw.githubusercontent.com (environmental — the VM's own curl to the same URL returned 200 in 0.23 s right after); retry succeeded. The failed job surfaced the precise URL + error in the job log (actionable). | `02`, `03`, `install-progress-*`, `04` |
| Open | ✅ `openApp('pkg-ethos-editor')` → welcome screen (`ed-welcome`: recent projects list + `ed-recent-empty` empty state). Zero pageerrors across all five browser sessions. | `06`, `19-probe-light/dark` |
| Main actions | ✅ **Open Folder…** via the EthOS picker (`file-picker` overlay, `fp-*` testids, crumbs `/›home`) → dbl-click into `qa/audit-project` → workbench renders: file tree (`src/`, `README.md`), activity bar (Explorer / Search / Outline / Source Control / Chat), bottom panel TERMINAL / PROBLEMS / OUTPUT with a connected terminal pane (`ed-term-splits` = 1). Single-file handoff surface (`window.__ethosEditorOpen` / `__fmEditorCtx`, File Station integration) present and wired. | `21`–`25` |
| Uninstall | ✅ Installed tab row → `pkg-uninstall-ethos-editor` → confirm dialog captured; **Cancel** keeps the package installed (verified after: `installed_at` unchanged, no uninstall job). Core-owned flow, identical for every package. | `16`, `20` |
| Edge: restart policy / bad manifest | venv runtime service is core-managed with a declared healthcheck; pre-install manifest/port validation is core-owned — not re-exercised (same as #16). | — |

### 2. Loading / error states

- Install progress surfaces through the core job/progress UI (steps + log); the failed first attempt showed the exact failing URL and SSL error — actionable, no dead ends. ✅
- Welcome/empty state: recent list with an explicit empty state (`ed-recent-empty`). ✅
- Terminal connection state via `ed-panel-tab-dot[data-kind]`. ✅

### 3. Window handling

- Standard core window chrome (Close / Minimize / Maximize present in DOM); the shell fills the body. ✅
- `ui.ribbon` not declared → ribbon N/A per ticket. Notifications go through `_ctx.notifications.toast` throughout `app.js`/`chat.js` — no bespoke toast/panel/badge. ✅
- Path selection uses `ctx.pickFolder` / `ctx.pickFile` per the repo rule. ✅

### 4. Component & style consistency

- **Both themes render legibly** (computed-style probes, runtime toggle without reload): light — shell `#fff` / text `rgb(30,41,59)`, menubar `#ececec`; dark — shell `#1e1e1e` / text `rgb(226,232,240)`, menubar `#3c3c3c`; terminal viewport follows the theme (light: white bg/dark text; dark: `#1e1e1e`/light text). No white-on-white, no dark panel on a light window. ✅
- **Contract drift → F-01:** 256 hard-coded hex literals in `app.js` with **zero package token block** (`--ed-*`/`--pkg-*`), palette order inverted (dark base + `:root.light` overrides instead of the skill's light base + `:root.dark`), `color-scheme` never set, `terminal.js` carries 40 hex and does not react to runtime toggles, chat error colour `#F48771` identical in both themes. Renders correctly today — drift prevention, not a breakage fix.
- Layout observation: the VS Code-style workbench is not one of the documented `package-ui` legacy exceptions (`ethos-welcome`, `tic-tac-toe`, `ethos-video`, `ethos-music`). The workbench layout is inherent to an editor product; the actionable drift is the theme-token layer, tracked as F-01 (the QA sweep S16 pattern).

## Findings

- **F-01 · Low (task)** → ethos-packages#140: theme token block + theme-reactive terminal — migrate the 256 literals to an `--ed-*` token block scoped to `.ed-root` (light base + `:root.dark` overrides), set `color-scheme` in both palettes, make `terminal.js` follow the `<html>` class at runtime (MutationObserver per the skill), chat error colour via token.

## Non-findings (verified, clean)

- Manifest/index integrity ✅; install → verify → start flow with per-file sha256 ✅; uninstall confirm + cancel ✅.
- Notifications via `ctx.notifications` ✅; picker-based path selection ✅; 118 `data-testid`s ✅; README present ✅.
- Zero pageerrors across five browser sessions (install, welcome, workbench ×2 themes, picker, Package Center). ✅
- Both themes legible on every probed surface (shell, menubar, panel, tabs, terminal, status). ✅
- Stale ticket metadata (body 1.0.2 vs shipped 1.8.10) — not a package defect; noted like #16.
- Transient SSL timeout on the first install attempt — environmental (GitHub raw from the VM), retry succeeded; not a package defect.

## Limitations (honest gaps)

- **Vision:** DOM-state checks only (computed styles, class/text inventories) + saved screenshots; no pixel-level review in this session — same method as #16.
- SCM dirty-state (inline git gutter after an edit) was not captured live — the automation's editor focus did not land in CodeMirror; SCM behaviour is covered by the repo's four `test_scm_*.py` suites instead. Find widget and chat dock were captured in light only.
- The workbench screenshots `07`–`15` (stage 2) show the welcome screen because `__ethosEditorOpen(path)` intentionally opens the core single-file editor app, not the package workbench; the true project-workbench shots are `21`–`27`.

## Environment note

QA VM package state was empty at audit start (package records lost in an earlier service restart — same condition as #16's environment note). `ethos-editor` 1.8.10 was installed fresh during this audit and **left installed**; the `/home/qa/audit-project` git fixture remains on the VM (harmless, useful for follow-up tickets).

## Screenshot index (`docs/audits/assets/ethos-editor/`)

| File | View × theme |
|---|---|
| `01-desktop-light.png` | EthOS desktop, light |
| `02-package-center-light.png` | Package Center → Available (editor card), light |
| `03-install-dialog.png` | Install dialog, light |
| `install-progress-{000,045,090,135,180}s.png` | Install job progress polling shots (representative subset of 37 captured frames) |
| `04-after-install.png`, `05-package-center-installed-light.png` | Post-install / Installed tab, light |
| `06-editor-open-light.png`, `06-editor-initial-light.png` | Welcome screen on open, light |
| `07`–`12-*-light.png` | Welcome-screen stage shots (see Limitations), light |
| `13-workbench-dark.png`, `14-scm-dark.png`, `15-terminal-dark.png` | Stage-2 dark shots (welcome-level), dark |
| `16-uninstall-dialog.png` | Uninstall confirm dialog, light |
| `17-probe-light.png`, `18-probe-dark.png`, `19-probe-light/dark.png` | Theme computed-style probes |
| `20-installed-tab.png` | Installed tab (row + uninstall control), light |
| `21-after-picker.png`, `22-workbench-light/dark.png` | Folder picker → workbench (/home/qa), both themes |
| `23-project-light/dark.png` | Project workbench (`/home/qa/audit-project`: tree, activity bar, terminal panel), both themes |
| `24-file-open-light.png`, `25-scm-light.png`, `26-scm-dirty-light.png`, `27-scm-dark.png` | File open / SCM view attempts, light + dark |
