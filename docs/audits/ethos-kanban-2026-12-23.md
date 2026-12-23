# UX Audit — Kanban Board (`ethos-kanban` 1.0.4)

| | |
|---|---|
| **Ticket** | ethos-packages#18 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-kanban` 1.0.4 · runtime: **venv (native window)** · service `server/main.py` on `127.0.0.1:8098` (stdlib-only, no third-party deps) · state `<DATA_DIR>/packages/data/ethos-kanban/boards.json` · UI `frontend/app.js` + `frontend/styles.css` (`--kb-*` tokens) through the core package proxy `/api/packages/ethos-kanban/proxy/…` |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`, SSH open). Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`); API probes run over SSH on the guest against the loopback service. |
| **Method** | Code review of all package files + core integration points (`package-windows.js` ctx, `modal.js`, `unified-confirm.js`) · sha256 + `index.json` integrity verification · `ethos-pack lint` · live install → board/column/card/WIP/board-CRUD/empty-state battery → theme switch → uninstall (screenshots) · loopback/external bind probes · DOM-state checks (no vision capability in the audit session — same method as #19/#20/#21/#23/#24). |

## Scope & files audited

- `ethos-kanban/manifest.json` — schema 2, version **1.0.4** (the ticket body says 1.0.3 and its file list omits `frontend/styles.css` — stale metadata, noted; the audit ran against the shipped 1.0.4). **Integrity verified:** all four `files[].sha256` (`server/main.py`, `frontend/app.js`, `frontend/styles.css`, `icon.svg`) match the shipped bytes; `index.json` entry is `1.0.4` / `stable` with `manifest_sha256` = `ccc28482…bff4` matching the manifest bytes. ✅
- `ethos-kanban/server/main.py` — full review (492 lines): boards/columns/cards CRUD + `move-card` + WIP limits, atomic JSON store (`_save` → tmp + fsync + `os.replace`), legacy import of the built-in app's `kanban_boards.json` on first start, `ThreadingHTTPServer` bound to **127.0.0.1 only**, 512 KiB body cap with Content-Length pre-check, every failure path answers JSON and logs to stderr, `X-Ethos-User` stamped by the core proxy and logged (truncated). No secrets, no shell, no filesystem writes beyond the store. ✅
- `ethos-kanban/frontend/app.js` — full review (667 lines): delegated action listener (no inline `on*=` handlers, CSP-safe since 1.0.3), HTML5 drag & drop with insertion indicator + post-drag click suppression, card editor via the shared `ctx.modal.form`, toasts via `ctx.notifications.toast`, own `--kb-*` palette loaded from the package asset endpoint. Findings F-03/F-04 below.
- `ethos-kanban/frontend/styles.css` — 8 `--kb-*` tokens, light base + `:root.dark` override, `color-scheme` in both palettes, `.kb-modal` mirrored for the shared form modal. Matches the `package-ui` theme vocabulary (ethos-packages#64). ✅
- `ethos-kanban/README.md` — accurate: service/port/proxy path, state file, `ctx.*` contract, bump+sign dev loop. ✅
- `ethos-kanban/icon.svg` — present, listed in `files[]`, absolute `icon_url`, emoji fallback 🗂️. ✅
- Core integration `frontend/static/package-windows.js` (`_pkgConfirm`) — both `ctx.modal.confirm` styles (unified-confirm object form and modal.js positional form) are wired; kanban uses both correctly (object form for board/column deletes, positional awaited form for card delete). ✅
- `index.json` / `index.json.sig` — entry consistent; no package file changed by this audit.

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Install → job completed; private venv came up and `/health` answered on `127.0.0.1:8098`. Note: on the 2-vCPU QA VM the install (venv creation) took roughly 10 minutes — environment artifact, same class as #19; the job-completion refresh is core-owned and worked. | `02`, `03`, `04` |
| Open | ✅ `openApp('pkg-ethos-kanban')` → window rendered with the seeded "Getting Started" demo board (3 columns, 4 cards), board meta "3 columns · 4 cards", zero pageerrors. | `05` |
| Main actions | ✅ Verified live: card editor modal (title/description/labels/due date + delete), inline card composer (Enter submits, Escape closes), WIP limit set/enforce/clear, column rename/WIP/delete buttons, new board, board switcher, board delete, empty state. Drag & drop code-reviewed (insertion indicator, column highlight, post-drag click suppression); the move-card API path was exercised through the 409/WIP probes. | `06`–`08c` |
| Uninstall | ✅ Package Center → Uninstall → confirm → job completed; install button returned; **service stopped** (port 8098 closed after uninstall — verified live). No leftover listener. | `13`, `14` |
| Edge flows | Invalid JSON → `400 {"detail": "invalid JSON"}` ✅ · 600 KB body → `413` ✅ · 5000-char name → `400 "name is too long (max 80)"` ✅ · missing title → `400` ✅ · unknown route → `404` ✅ · WIP exceeded → `409` with a clear message, surfaced as a toast ✅ · **non-numeric column `position` → `500`** ❌ (F-02). Policy-restart / malformed-manifest edges are core installer machinery, identical across packages — not exercised (documented gap, same decision as #19/#20/#24). | API probes below |

### 2. Loading / error states

- **Install progress** is core-owned (`core/progress.js` + package job panel) — observed working during install/uninstall; zero pageerrors in every run. ✅
- **Service status**: manifest `healthcheck` (`http :8098 /health`) matches the service exactly and answered healthy on a fresh install. ⚠️ The reported `version` is stale (F-01).
- **Failure handling**: load failure renders an inline ❌ message in the board area (toolbar 🔄 remains as retry); every API mutation surfaces server `detail` strings through `ctx.notifications` toasts (409 WIP verified live). ✅
- **Empty/degraded states**: deleting all boards renders the "No boards yet" empty state with a "+ Create your first board" CTA (verified live, both themes). The server reseeds a demo board when the store is unreadable/corrupt. ✅

### 3. Window handling

- Native package window opens/closes through the standard shell; board select, toolbar and columns render inside it without overflow issues at 1440×900. No ribbon declared (`ui.ribbon` absent — not required). Notifications flow through `ctx.notifications.toast` (observed: WIP 409 toast). The EthOS shell showed **zero pageerrors** across install, board flows, theme switch and uninstall runs. ✅

### 4. Component & style consistency

- `styles.css` satisfies the package-ui contract: ≥8 own `--kb-*` variables, light base + `:root.dark`, `color-scheme` both palettes, values mapped 1:1 from host tokens. Dark mode verified via DOM state (`html.dark`) + screenshots. ✅
- ⚠️ `app.js` inline styles carry literal accent/error/drag colors outside the token block (F-03) — contract drift per the theme-vocabulary rule, not a visual bug in either theme.
- Repo hard rules: icon present + listed in `files[]` ✅, absolute `icon_url` + emoji fallback ✅, no third-party deps (`requirements: []`, `wheels: []`) ✅, `requires_python: 3.14` matches the core runtime ✅, venv runtime (compose caps/rules not applicable) ✅, `ethos-pack lint` clean for this package (41 linted; the four warnings belong to jellyfin / mail-server / plex / vmm) ✅.

### API probe battery (live on QA VM, package installed)

| Probe | Expected | Result |
|---|---|---|
| `GET /health` | `{"ok": true, "version": …}` | ⚠️ `{"ok": true, "version": "1.0.0", …}` — stale vs manifest 1.0.4 (F-01) |
| `Server` header | shipped version | ⚠️ `EthosKanban/1.0.0 Python/3.14.4` (F-01); `HEAD` → 501 (BaseHTTPRequestHandler has no `do_HEAD` — cosmetic, standard-library default) |
| `GET /api/kanban` | board list | ✅ seeded/demo boards returned |
| `POST /api/kanban` (create) | 201 + board | ✅ |
| `PUT …/columns/<c>` `{"position": "abc"}` | 400 | ❌ **500** `{"detail": "internal error"}` (F-02) |
| WIP limit 1 + second card | 409 | ✅ `409 {"detail": "Column “c1” is at its WIP limit (1)"}` — and the UI shows it as a toast |
| 600 KB body | 413 | ✅ `413` |
| Invalid JSON body | 400 | ✅ `{"detail": "invalid JSON"}` |
| Name over max length | 400 | ✅ `{"detail": "name is too long (max 80)"}` |
| Unknown route | 404 | ✅ |
| Bind scope | loopback only | ✅ `LISTEN 127.0.0.1:8098` |
| After uninstall | service down | ✅ port 8098 closed |

### WIP-limit clearing — hypothesis disproved live (audit note)

Code review suggested the WIP limit could not be cleared from the UI (the package's own `showPrompt` validates non-empty, while its message says "leave empty for unlimited"). **Live probe disproved it:** in production the shell's global `window.showPrompt` (core `modal.js`, no validation) shadows the package fallback, so an empty submit reaches the callback and clears the limit — verified: set WIP=1 → badge "2/1" red → clear with empty input → icon back to ∞, badge "2". The real residue of that observation is the dead fallback code + missing feedback on empty *name* prompts, filed as F-04 (#129). This is why the audit runs probes against the live shell rather than trusting the module source alone.

## Findings

### F-01 · Low · diagnostic version stale — `TOOL_VERSION` pinned at 1.0.0 while manifest is 1.0.4 → fix ticket filed (ethos-packages#127, task)
`server/main.py` hardcodes `TOOL_VERSION = "1.0.0"`, used for the `/health` version and the HTTP `Server: EthosKanban/<ver>` header. Four version bumps never touched it, so diagnostics report a version matching no shipped artifact. Same class as ethos-packages#126 (ethos-media-enhance). **Ticket ethos-packages#127 filed.**

### F-02 · Low · non-numeric column `position` returns 500 instead of 400 → fix ticket filed (ethos-packages#128, bug)
`update_column()` calls `int(position)` directly on the reorder branch; a non-numeric value raises `ValueError` → generic `500 {"detail": "internal error"}`. Every other path uses the safe `_clamp()`. The UI never sends bad positions (columns have no drag & drop), so this is API robustness only. **Ticket ethos-packages#128 filed.**

### F-03 · Low · literal accent/error/drag colors outside the `--kb-*` token block → fix ticket filed (ethos-packages#130, task)
`app.js` inline styles hardcode `#2563eb` (primary buttons), `#ef4444` (error text / delete), `#3b82f6` (drag highlight + drop indicator), `rgba(0,0,0,.15)` card shadow and `rgba(239,68,68,.4)` delete border. Per the package-ui theme vocabulary these literals are contract drift (every theme change must touch every template). Functionally fine in both themes today. `LABEL_COLORS`/`COLUMN_DOTS` are deterministic data palettes and stay. **Ticket ethos-packages#130 filed.**

### F-04 · Low · empty board/column names are silently ignored (no feedback) → fix ticket filed (ethos-packages#129, feature)
The package's validated `showPrompt` is dead code in production (the shell's global unvalidated prompt shadows it), so an empty-name submit closes the dialog with zero feedback. The WIP-clear flow depends on the global prompt accepting empty values and must keep working — constraint recorded in the ticket. **Ticket ethos-packages#129 filed.**

### Non-findings (checked, clean)
- Manifest/index/hash integrity — consistent. ✅
- Icon rules (absolute `icon_url`, emoji fallback, listed in `files[]`). ✅
- `ethos-pack lint` — zero warnings for this package. ✅
- Loopback-only bind + 512 KiB body cap + atomic store writes + stderr logging with truncated user id — no security concerns; no secrets logged. ✅
- Healthcheck manifest/service agreement — fresh install healthy. ✅
- Both `ctx.modal.confirm` styles used by the package are supported by the core `_pkgConfirm` wrapper (#330). ✅
- CSP-safe delegated actions (no inline `on*=`), XSS escaping via `ctx.escape.*` on every interpolated value. ✅
- Install/uninstall flows with confirm; service stops cleanly on uninstall (port closed). ✅
- Zero pageerrors across all walkthrough runs. ✅

## Environment notes (not package findings)

1. **Install duration on the QA VM**: the 2-vCPU guest needs roughly 10 minutes for venv creation; the job-completion refresh is core-owned and worked — environment artifact, same class as #19.
2. **Theme verification without vision**: DOM state (`html.dark` after toggle) + screenshot checks, same method as #19/#20/#21/#23/#24. Dark coverage: board, card editor, empty state, Package Center; light covers the full flow set (prompt-level shots are theme-neutral dialogs).
3. **Drag & drop**: exercised at the API level (move-card probes) and code-reviewed in the UI; synthetic HTML5 drag events are unreliable under headless Chromium, so no pixel-level DnD evidence — the insertion-indicator/column-highlight logic is straightforward DOM manipulation with no server dependency.

## Verdict

The package is clean and well-behaved: correct loopback-only binding, tight body caps, atomic persistence, graceful degradation on every failure path probed, a healthy fresh install with a seeded demo board, working WIP enforcement (set/enforce/clear verified live), a proper empty state, clean uninstall with the service actually stopping, CSP-safe event handling and an accurate README. Four Low findings — stale diagnostic version (#127), one 500-instead-of-400 API robustness hole (#128), token drift in inline styles (#130) and missing feedback on empty name prompts (#129) — each filed as its own ticket. No Medium/High problems found.
