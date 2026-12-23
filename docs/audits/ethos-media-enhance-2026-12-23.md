# UX Audit — Media Enhancements (`ethos-media-enhance` 1.0.4)

| | |
|---|---|
| **Ticket** | ethos-packages#19 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-media-enhance` 1.0.4 · runtime: **venv (engine, no window)** · service `server/main.py` on `127.0.0.1:8108` (`GET /health`, `POST /face`) · OpenCV headless 4.14.0.94 from pinned offline wheels (numpy 2.5.4 too, both arches) · consumer: core File Station face-aware thumbnails (`backend/services/thumbnails.py` → `package_client.post_bytes("ethos-media-enhance", "/face", …)`) |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start. Package installed, exercised and uninstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`); API probes run over SSH on the guest. |
| **Method** | Code review of all package files + core consumer · sha256 + `index.json` integrity verification · `ethos-pack lint` · live install → health/API probe battery → uninstall (screenshots) · loopback/external bind probes · luminance/DOM state checks (no vision capability in the audit session — same method as #20/#21/#23/#24) |

## Scope & files audited

- `ethos-media-enhance/manifest.json` — schema 2, version **1.0.4** (the ticket body says 1.0.2 — stale metadata, noted; the audit ran against the shipped 1.0.4). **Integrity verified:** `files[0].sha256` (`server/main.py`) = `7dfb760d…4c2` and `files[1].sha256` (`icon.svg`) = `a4da2705…3e97` both match the shipped bytes; `index.json` entry is `1.0.4` / `stable` with `manifest_sha256` = `b0de2ea…e4e5` matching the manifest bytes. ✅
- `ethos-media-enhance/server/main.py` — full review (110 lines): Haar-cascade frontal-face detection on a 480 px downscaled copy, largest box returned in original pixel coordinates; `ThreadingHTTPServer` bound to **127.0.0.1 only**; `MAX_BODY` 16 MiB with Content-Length pre-check; every failure path answers JSON and logs to stderr; error strings truncated to 300 chars. No secrets, no shell, no filesystem writes beyond the request cycle. ✅
- `ethos-media-enhance/README.md` — accurate: engine/no-window, port 8108, lossless fallback documented. ✅
- `ethos-media-enhance/icon.svg` — present, listed in `files[]`, absolute `icon_url` under `raw.githubusercontent.com/SyncHot/…/main`, emoji fallback 🎯. ✅
- Core consumer `backend/services/thumbnails.py` (`_detect_face_in_frame`) — `PackageUnavailable` → silent fallback to first valid frame; `PackageCallError` → warning log + fallback; malformed/non-4-box replies ignored; crop only when `w>0 and h>0`. The package is strictly optional. ✅
- `index.json` / `index.json.sig` — entry consistent; no rebuild needed (no package file changed by this audit).
- `ethos-pack lint --repo ~/apps/compose/ethos-packages` → **41 packages linted, zero warnings for `ethos-media-enhance`** (the four warnings belong to jellyfin / mail-server / plex / vmm — out of scope).

## Results per audit area

This is an **engine package with no UI surface** (manifest has no `ui` block; the README says "Engine package (no window)"). The ticket's window/ribbon/theme criteria therefore have nothing to render; they are answered as "not applicable" below, and the audit focused on flows, service states, API contract and repo rules.

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Install → job completed; the private venv came up and `/health` answered `{"ok": true, "opencv": "4.14.0"}` on `127.0.0.1:8108`. Note: on the 2-vCPU QA VM the install (wheel verification + venv creation) took roughly 9–10 minutes — the first audit script's 600 s wait expired shortly before completion; the job-completion refresh is code-verified (`_watchJob` → `_loadAll()` in `frontend/static/apps/packages.js`), so this is an environment artifact, not a UI defect (see Environment notes). | `02`, `03`, `09` |
| Open | **N/A — engine package, no window.** `openApp('pkg-ethos-media-enhance')` was attempted anyway; the shell handled it without errors (no window content expected). | `05` |
| Main actions | ✅ The only "action" is the core calling `POST /face`. Verified live on the guest with a real portrait (`lena.jpg`, 512×512): `{"face": [214, 201, 171, 171]}` — a valid box in original pixel coordinates, exactly the contract `thumbnails.py` consumes. A weak side-angle photo with a small face (`messi5.jpg`) correctly returned `{"face": null}` (detection miss, not an error — the Haar cascade is frontal-face only by design). | API probes below |
| Uninstall | ✅ Package Center → Uninstall → confirm modal → job completed; install button returned; **service stopped** (port 8108 closed after uninstall — verified live). No leftover listener. | `10`, `11` |
| Edge flows | Empty body → `400 {"error": "invalid body size"}` ✅ · 17 MB body → `400` ✅ · garbage bytes → `200 {"face": null}` (undecodable image, graceful) ✅ · unknown path → `404 {"error": "not found"}` ✅. Policy-restart / malformed-manifest edges are core installer machinery, identical across packages — not exercised (documented gap, same decision as #20/#21/#24). | API probes below |

### 2. Loading / error states

- **Install progress** is core-owned (`core/progress.js` + package job panel) — observed working during install/uninstall; zero pageerrors in every run. ✅
- **Service status**: manifest `healthcheck` (`http :8108 /health`) matches the service exactly and answered healthy on a fresh install. ✅
- **Failure handling**: `/face` wraps detection in try/except → `500 {"error": …}` (truncated) + stderr log; the core treats any call error as "skip face, use first frame" — a broken package can never break File Station thumbnails. ✅
- **Empty/degraded states**: undecodable or face-less images → `{"face": null}` → core falls back. ✅

### 3. Window handling

- **N/A** — no window, no ribbon (`ui.ribbon` absent), no `ctx.notifications` usage required. Install/uninstall notifications flow through the standard core job center (observed). The EthOS shell showed **zero pageerrors** across install, open-attempt, theme switch and uninstall runs. ✅

### 4. Component & style consistency

- **N/A** — the package ships no UI of its own; EthOS-side tokens/metrics apply to the shell only and were verified consistent around the Package Center (light + dark shots below). ✅
- Repo hard rules: icon present + listed in `files[]` ✅, absolute `icon_url` + emoji fallback ✅, pinned wheels with sha256 for both architectures ✅, `requires_python: 3.14` matches the core runtime ✅, no compose (venv runtime — compose caps/rules not applicable) ✅, `ethos-pack lint` clean ✅.

### API probe battery (live on QA VM, package installed)

| Probe | Expected | Result |
|---|---|---|
| `GET /health` | `{"ok": true, "opencv": …}` | ✅ `{"ok": true, "opencv": "4.14.0"}` |
| `POST /face` (lena.jpg 512×512) | face box `[x,y,w,h]` | ✅ `{"face": [214, 201, 171, 171]}` |
| `POST /face` (messi5.jpg, small side face) | `null` or box | ✅ `{"face": null}` (graceful miss) |
| `POST /face` (5 KB random bytes) | `null` or 4xx/5xx | ✅ `{"face": null}` |
| `POST /face` (empty body) | 400 | ✅ `400` |
| `POST /face` (17 MB body) | 400 | ✅ `400 {"error": "invalid body size"}` |
| `GET /nope` | 404 | ✅ `404 {"error": "not found"}` |
| Bind scope | loopback only | ✅ `LISTEN 127.0.0.1:8108`; external probe to the guest LAN IP → connection refused |
| After uninstall | service down | ✅ port 8108 closed |

## Findings

### F-01 · Low · diagnostic `Server` header stale — TOOL_VERSION pinned at 1.0.0 while manifest is 1.0.4 → fix ticket filed (ethos-packages#126, task)
`server/main.py` hardcodes `TOOL_VERSION = "1.0.0"`, used for the HTTP `Server: EthosMediaEnhance/<ver>` header. Three version bumps (1.0.1–1.0.4, port moves) never touched it, so any diagnostic reading the header reports a version matching no shipped artifact. Cosmetic/diagnostic only — no behaviour impact; `/health` still reports the real OpenCV version. **Ticket ethos-packages#126 filed.**

### Non-findings (checked, clean)
- Manifest/index/hash integrity — consistent (manifest bytes hash matches `index.json:manifest_sha256`). ✅
- Icon rules (absolute `icon_url`, emoji fallback, listed in `files[]`) — ✅.
- `ethos-pack lint` — zero warnings for this package. ✅
- Loopback-only bind + 16 MiB body cap + truncated error strings + stderr logging — no security concerns; no secrets logged. ✅
- Healthcheck manifest/service agreement — fresh install healthy. ✅
- Core fallback contract (`PackageUnavailable`/`PackageCallError` → first-frame thumbnails) — code-verified; package is strictly optional. ✅
- Install/uninstall flows with confirm modal; service stops cleanly on uninstall (port closed). ✅
- Zero pageerrors across all walkthrough runs. ✅

## Environment notes (not package findings)

1. **Install duration on the QA VM**: the 2-vCPU guest needs roughly 9–10 minutes for wheel verification + venv creation; the first audit script's 600 s completion wait expired shortly before the job finished. The card-refresh path on job completion is code-verified (`_watchJob` → `await _loadAll()`), and a fresh Package Center load showed the installed state immediately — no live-refresh defect observed or inferred.
2. **Core end-to-end gap**: exercising real File Station thumbnail generation would require a video in the gallery plus read access to `backend/data/packages/installed.json`, which is owner-only (`ethos-nas` service user) and not readable by the `qa` SSH user. The core↔package contract was instead verified at both ends: code review of `thumbnails.py` + live HTTP probes with the exact payload shape. Same documented-gap class as #20/#21/#24.
3. **Theme verification without vision**: DOM state (`html.dark` after toggle) + screenshot luminance/size checks, same method as #20/#21/#23/#24.

## Verdict

The package is clean: correct loopback-only binding, tight body caps, graceful degradation on every failure path probed, a healthy fresh install, clean uninstall with the service actually stopping, an accurate README, and a strictly-optional integration where the core cannot be broken by it. One Low cosmetic finding (stale diagnostic `Server` header, F-01) — fix ticket **ethos-packages#126** filed. No other real problems found.
