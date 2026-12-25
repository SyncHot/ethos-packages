# UX Audit — AntiVirus (`ethos-antivirus` 2.1.10)

| | |
|---|---|
| **Ticket** | ethos-packages#11 |
| **Date** | 2026-12-25 |
| **Package** | `ethos-antivirus` 2.1.10 · runtime: **compose** (2 containers: `clamav/clamav:1.5.5` pinned + `python:3.12-alpine` UI/server, port 8092) · UI `frontend/app.js` (1358 lines, single module, `.av-*` token palette + `:root.dark` overrides) · server `server/app.py` (800 lines, hand-rolled ClamD null-terminated protocol client over TCP 3310) · state in the package data volume |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start (`HTTP 401` on `:18190`). Docker Engine present with a live stack. Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`, admin account `qa`); clean state restored at the end (package uninstalled **with data**, EICAR test artifacts removed, 0 package state dirs left). |
| **Method** | Code review of all package files + core integration points (`package-windows.js` ctx contract) · sha256 + `index.json` integrity verification · live install → open → scans → all views × light+dark → settings/schedule/quarantine/logs/update → native-confirm capture → injected-500 error state + recovery → maximize/close → uninstall with data checkbox (25 screenshots, `facts.json` DOM-state checks — no vision capability in the audit session, same method as the cleaner/domains audits). Plus: API probe battery, **raw ClamD socket probes** (from inside the `ui` container and from localhost inside the `clamav` container), EICAR detection verified end-to-end, two focused repro scripts (`repro-quickscan.py`, `repro-sequence.py`). Harness: `assets/ethos-antivirus-2026-12-25/walkthrough.py`. |

## Scope & files audited

- `ethos-antivirus/manifest.json` — schema 2, version **2.1.10**, runtime `compose`, `ui: native`, port 8092. **Integrity verified:** sha256 of `frontend/app.js`, `server/app.py`, `icon.svg`, `docker-compose.yml` all match the manifest entries and the `index.json` record (`2.1.10` / `stable` / `runtime: compose`). ✅
- `ethos-antivirus/frontend/app.js` — full review (1358 lines): shared package shell (text-only rail, `.av-*` token palette with `:root.dark` override), Overview (Full/Custom/Quick scan cards + status line + results panel), Quarantine table (sort, single delete, delete-all), Logs (last-scans table, clear), Settings (whitelist tags, schedule CRUD, definitions reload), Update view. Findings F-02…F-06, F-08, F-09 below.
- `ethos-antivirus/server/app.py` — full review (800 lines): ClamD client (`scan_files` batches files over **one** connection per batch — root cause of F-01), `run_scan` (per-path `scan_files` calls = fresh connection per path, which is why explicit multi-path calls work), quarantine move/restore/delete, settings normalization (`safe_host_path`, allowed roots `/home`, `/mnt`, `/media`), schedule store, definitions reload, scan log (`LOG_LIMIT` 200). `VERSION = "2.1.0"` constant stale vs manifest (F-07).
- `ethos-antivirus/docker-compose.yml` — `clamav/clamav:1.5.5` **pinned** (changelog 2.1.6: was floating `:stable`), resource caps (`ui`: 256 MiB / 0.5 CPU; clamd memory cap), read-only mounts `/home,/mnt,/media → /scan`. Structure sound; the pin is implicated in F-01's regression window (see finding).
- `ethos-antivirus/README.md` — accurate: ClamAV engine, scan modes, quarantine, schedules, definitions reload. ✅
- Core integration — every endpoint the app calls goes through the core JWT+admin proxy (`/api/packages/ethos-antivirus/proxy/*`); `package-windows.js` provides the whole ctx surface the module uses (`proxy`, `notify`, `notifications.toast`, `progress.startTask`, `pkg`). ✅ (The module uses the legacy `ctx.notify` alias — same toast stack, works; noted, not filed.)

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Available card → Install → compose-runtime job (pull + up) completed; card moved to Installed. | `01`–`03` |
| Open | ✅ `openApp('pkg-ethos-antivirus')` → window renders, pill **Starting scanner…** → **Scanner ready** after ~30 s (freshclam DB download); zero pageerrors on boot. | `04` |
| Main actions | ⚠️ **Detection verified end-to-end**: single-file scan of a canonical EICAR file (md5 `44d88612…`, 68 B) → `Eicar-Test-Signature` detected, quarantined and stored (`stored: true`). **Directory scans truncate (F-01)**: `/home/qa` → `clean:1`; `/home` (1511 files) → completed in **0.02 s** having checked **1** file, then `empty scanner reply` + `Broken pipe` — a threat anywhere but the first file of a tree is never reached. Schedule add/toggle/delete ✅; quarantine single-delete ✅ (1→0); definitions reload ✅ (engine 1.5.5, signature 28221); update view ✅. | `05`–`06`, `13`–`15` |
| Uninstall | ✅ Package Center → Installed → Uninstall → inventory form (delete-data checkboxes) → confirm → gone from the installed list; state restored on the VM (0 package state dirs, no containers). | `24`–`25` |
| Edge: API failure | ✅ `/api/status` 500 (route-intercepted) → pill **Scanner offline** + error status ("Waiting for the scanner: audit-injected outage"); un-route → recovers to **Scanner ready**. | `22` |

### 2. Loading / error states

- Boot state: **Starting scanner…** pill + startup panel until ClamAV reports ready. ✅
- Injected outage → **Scanner offline** pill + explanatory status; recovery on next poll. ✅ (`22`)
- Scan errors are listed in the error box, but the headline `role="status"` line reads plain success whenever `threats === 0` — during this audit that masked a scan that checked 1 of ~50 files with 2 errors (F-02 → #275).
- The completion status is **transient**: `pollHealth()` resets the status line to "Ready." every 5 s whenever not scanning, so "…finished", "Settings applied.", "Virus definitions reloaded." can be erased before they are read. Observed live: a quick scan that completed server-side in 4 s showed only "scanning /home…" → "Ready." (F-09 → #282).
- No cancel for a running scan and no mid-scan progress for single-target scans — the shared progress row sits at 0% until completion; `SCAN_TIMEOUT` is 1800 s (F-08 → #281).

### 3. Window handling

- Native window inside the shared shell ✅; maximize/restore ✅ (`23`); close ✅; re-open works.
- Theming: `:root.dark` overrides complete — all six views captured in both themes (light `07`–`11`, dark `16`–`21`; root bg light `rgb(238,242,247)` / dark `rgb(8,17,29)`). No hardcoded colours found in the module; everything routes through `.av-*` tokens. ✅

### 4. Component & style consistency

- Shell/rail/panels/tables consistent with the package-ui contract (`.av-*` tokens, status pill, both themes). ✅
- Deviations: destructive actions (quarantine **Delete all**, logs **Clear log**) use native `window.confirm` instead of `ctx.modal.confirm` (F-03 → #277; native confirm captured live for Clear log); quarantine size column renders everything in KB — the 68 B quarantined EICAR item displayed as "1 KB" (F-06 → #279, live evidence).

## API probe battery (live on QA VM)

| Probe | Result |
|---|---|
| `GET /api/status` | ✅ ready + engine `ClamAV 1.5.5/28221` + mounts `/home,/mnt,/media`. ⚠️ `version` field reports **2.1.0** (stale vs manifest 2.1.10 — F-07 → #280). |
| `POST /api/scan` single file | ✅ `clean:1` (and with canonical EICAR: `infected` + `quarantined`, see below). |
| `POST /api/scan` two explicit paths | ✅ `clean:2` — works because `run_scan` calls `scan_files` **per path** (fresh connection each). |
| `POST /api/scan` directory | ❌ **F-01**: `/home/qa` → `clean:1` + `empty scanner reply`; `/home` (1511 files, 257 MB) → `duration_s: 0.02`, `clean:1`, errors `[empty scanner reply, Broken pipe]`. Reproduced 8+ times incl. after a fresh clamd restart. |
| Raw ClamD socket probes | Sequential multi-command on one connection → **second command always EOF** (verified from inside the `ui` container *and* from localhost inside the `clamav` container — not a network issue). Pipelining both commands keeps the connection alive but yields `Error processing command. ERROR` then the OK reply. Framing inconsistent: `zSCAN` replies terminate with `\0`, `SCAN`/`VERSION` with `\n`. Official `clamdscan` scans the same directory fine against the same daemon. |
| EICAR single-file scan | ✅ canonical 68-byte file (md5 `44d88612fea8a8f36de82e1278abb02f`) → `Eicar-Test-Signature`, quarantined, `stored: true`. Detection→quarantine pipeline works; only directory batching is broken. |
| `POST /api/settings` | ✅ whitelist tag persisted + toast fired; status line erased by pollHealth (F-09). |
| `GET /api/quarantine` · `DELETE` item | ✅ list + single delete (1→0). |
| `GET /api/logs` | ✅ entries returned; server clamps limit to 200 but the UI fetches 50 while the panel copy says "last 200 scans" (F-04 → #276). |
| `/api/schedule` CRUD · `/api/definitions/reload` · `/api/update` | ✅ add/toggle/delete row lifecycle; reload → `Ready.` with engine 1.5.5 / sig 28221; update view renders. |

## Findings

### F-01 · Critical · Directory scans silently truncate after the first file — clamd closes sequential multi-command connections → fix ticket filed (ethos-packages#274, bug)
`scan_files()` sends N `zSCAN` commands sequentially over one ClamD connection per batch; `clamav/clamav:1.5.5` closes the connection after a single command, so only the first file of every tree is ever scanned and the rest are silently dropped — while the UI reports success. This is the core function of an antivirus failing silently: threats in any other file are missed. Raw-socket probes prove it is clamd/image behaviour (second command EOF even from localhost inside the container), `clamdscan` is unaffected, and per-path fresh connections work — the fix is reconnect/retry (or one connection per file) plus error accounting so truncation can never be silent. Changelog 2.1.6 pinned the image to 1.5.5 (was floating `:stable`); directory scans may have regressed with that pin — verify. Production runs the same pinned image; if reproducible there, every user's full scan is truncated.

### F-02 · Medium · Scan completion status ignores errors — truncated/failed scans reported as success → fix ticket filed (ethos-packages#275, bug)
`runScan()` builds the completion status from threats/clean/skipped only; with `threats === 0` it shows "…finished: N clean file(s) checked" even when `errors.length > 0`. During this audit that read as normal success for a scan that checked 1 of ~50 files and hit 2 errors. Include the error count + warn styling + toast in the completion status.

### F-03 · Low · Destructive actions use native `window.confirm` instead of `ctx.modal.confirm` → fix ticket filed (ethos-packages#277, task)
Quarantine **Delete all** and logs **Clear log** open unstyled blocking browser dialogs; the package-ui contract and every other native package use the shared EthOS modal (`unified-confirm-dialog`). Native confirm captured live for Clear log.

### F-04 · Trivial · Logs panel claims "last 200 scans" but only fetches 50 → fix ticket filed (ethos-packages#276, task)
`loadLogs()` fetches `limit=50` while the copy says 200 and the server keeps 200 (`LOG_LIMIT`). Users with >50 scans silently never see the older half. Fetch 200 (server clamps anyway) or correct the copy.

### F-05 · Low · Invalid whitelist paths are silently dropped on save → fix ticket filed (ethos-packages#278, bug)
The server's `_clean_whitelist()` correctly drops entries outside `/home`, `/mnt`, `/media` (defense in depth — keep it), but the UI accepts any string and the tag just disappears after **Apply** with no explanation. Validate client-side against `state.allowedRoots` with an inline warning and surface dropped entries.

### F-06 · Trivial · Quarantine size always rendered in KB → fix ticket filed (ethos-packages#279, task)
`Math.max(1, Math.round(size/1024)) KB`: the 68 B quarantined EICAR item displayed "1 KB"; a 50 MB file would display "51200 KB". Use adaptive B/KB/MB/GB formatting (core `_formatBytes` pattern).

### F-07 · Trivial · Server `VERSION` constant stale (2.1.0) vs manifest (2.1.10) → fix ticket filed (ethos-packages#280, task)
`/api/info` and `/api/status` report `2.1.0` to API consumers; the frontend fallback repeats it. Keep in sync on release (guard test or install-time injection).

### F-08 · Low · Scans are uncancellable with no mid-scan progress → fix ticket filed (ethos-packages#281, feature)
A manual scan is one synchronous `POST /api/scan` (up to 1800 s); no cancel, closing the window doesn't stop it, and single-target progress sits at 0% until completion. Minimal job-based scan (job id + status + cancel + real percent via `ctx.progress`) — ethos-cleaner already demonstrates the pattern.

### F-09 · Low · `pollHealth` erases every transient status within 5 s → fix ticket filed (ethos-packages#282, task)
`pollHealth()` unconditionally calls `setStatus('Ready.')` every 5 s whenever not scanning (`app.js:743`), wiping scan-completion lines, "Settings applied." and "Virus definitions reloaded." Observed live: a quick scan completed server-side in 4 s but the UI timeline showed only "scanning /home…" → "Ready." — the completion line never survived to be read. Keep the last meaningful status until superseded by a real state change.

### Non-findings (checked, clean)

- **Integrity**: all four sha256 entries match manifest + `index.json`; index record consistent (`2.1.10`/`stable`/`compose`). ✅
- **Detection → quarantine pipeline**: canonical EICAR detected (`Eicar-Test-Signature`), quarantined and stored; list/delete work. The failure is batching only (F-01), not the engine. ✅
- **AuthZ / path scope**: all package traffic behind the core JWT+admin proxy; server-side whitelist normalization (`safe_host_path`, allowed roots) is correct — F-05 is UI feedback only, not a security hole. ✅
- **Schedule CRUD, definitions reload, update flow**: all exercised live, all work. ✅
- **Theming**: complete `:root.dark` coverage across all six views; no hardcoded colours. ✅
- **Boot stability**: zero pageerrors; console errors were pre-login 401s and the injected 500s only. ✅
- **`ctx.notify` legacy alias**: same toast stack as `ctx.notifications.toast`; works — convention drift only, not filed.

## Environment notes (not package findings)

- The walkthrough's quick-scan step no-oped once (clicked immediately after the custom-scan results appeared; no server-side entry for 480 s, status stayed "Ready."). Not reproducible in isolation: a fresh-session quick scan fires and completes normally (`repro-quickscan.json`), and the custom→quick sequence does fire the POST (`repro-sequence.json`). Likely a click-time state interaction (button re-enabled vs `state.scanning` tail); left as an observation — insufficient evidence to file. F-08's job-based scan would make this class of failure visible.
- The `ui` container is capped at 0.5 CPU / 256 MiB; large-tree walks are slow there by design (the `/home` walk itself is fast — the 0.02 s figure above is server-side scan time after collection). F-08's progress reporting would surface walk duration to users.
- The walkthrough's `settings-apply` step read "Ready." 1.2 s after Apply despite the toast firing — harness timing colliding with pollHealth's 5 s reset; folded into F-09's evidence, not a separate finding.