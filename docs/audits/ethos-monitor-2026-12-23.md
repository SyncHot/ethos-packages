# UX Audit — Uptime Monitor (`ethos-monitor` 1.0.2)

| | |
|---|---|
| **Ticket** | ethos-packages#20 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-monitor` 1.0.2 · runtime: Docker Compose (`louislam/uptime-kuma:2.5.12`, pinned) · `ui.mode: window`, `ui.scheme: http`, port 3091, `expose: lan`, `auth: package`, embed default (true) · resource caps: 768 MB / 1 CPU / 256 PIDs / rotated json-file logs |
| **Environment** | Live walkthrough on QA VM `vm-0fe778` (qwen4, 192.168.50.119), health-checked OK before start. Package installed, exercised and reinstalled through the real EthOS UI (Playwright/Chromium from host against `:18190`). The package UI port is not forwarded on the QA VM, so the embedded iframe was reached through an SSH local forward (`-L 3091:localhost:3091`) — an environment artifact, documented below. |
| **Method** | Code review of all package files · sha256 + `index.json` integrity verification · `ethos-pack lint` · live install → first-visit setup → dashboard → monitor creation → theme checks → uninstall → reinstall (screenshots, views × light/dark) · in-image source inspection of Uptime Kuma 2.5.12 (`/app/server/server.js`, `/app/server/setup-database.js`) · header probes (`curl -sI`) · pixel/luminance statistics for theme verification (no vision capability in the audit session — same method as #21/#23/#24) |

## Scope & files audited

- `ethos-monitor/manifest.json` — schema 2, version **1.0.2**. **Integrity verified:** `compose.sha256` = `c89c3747…d91` and `files[0].sha256` (icon.svg) = `97236182…df15` both match the shipped bytes; `index.json` entry is `1.0.2` / `stable` — consistent. ✅
- `ethos-monitor/docker-compose.yml` — full review: pinned image, named volume `uptime-data`, `restart: unless-stopped`, memory/CPU/PID caps, log rotation, Node-based healthcheck accepting the first-visit 302. Hard-rule spot checks (no `:latest`, restart policy, limits) pass.
- `ethos-monitor/icon.svg` — present, listed in `files[]`, absolute `icon_url` under `raw.githubusercontent.com/SyncHot/…/main`, emoji fallback 📈. ✅
- `index.json` / `index.json.sig` — entry consistent; no rebuild needed (no package file changed by this audit).
- `ethos-pack lint --repo ~/apps/compose/ethos-packages` → **41 packages linted, zero warnings for `ethos-monitor`** (the four warnings belong to jellyfin / mail-server / plex / vmm — out of scope).

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Package Center → Install → job completed; container `ethos-monitor` came up **healthy** on a fresh volume (healthcheck accepts the first-visit 302 — the 1.0.2 fix works). Host-port remap engaged as designed: the first install landed on **3092** (core `package_ports.py` override), the reinstall on **3091**; the window iframe, health probe and package record all followed the effective port. | `05`, `06`, `13` |
| Open | ⚠️→❌ The window opens with the Kuma iframe (`data-testid="pkg-ui-frame-ethos-monitor"`, sandboxed, `?theme=light` passed through). **Before** DB init the setup wizard frames fine (throwaway setup server, no XFO). **After** first-visit setup the main server takes over and every response carries `X-Frame-Options: SAMEORIGIN` → the browser blocks framing (`net::ERR_BLOCKED_BY_RESPONSE`) and the window stays a permanently blank/dark pane. See finding **F-01 (High)**. | `x01`, `07`–`10`, header probes, image source |
| Main actions | ✅ Verified in a top-level browser tab (the only way to reach the UI while F-01 stands): admin account creation wizard (language + username/password/confirm), dashboard with Quick Stats, **Add New Monitor** form, monitor created and reported **Up / 100 %**, public Status Page renders. Zero pageerrors in every run. | `14`–`18`, `d06`, `d07` |
| Uninstall | ✅ Package Center → Uninstall → confirm modal (`modal-form-ok`) → job completed, install button returned; named volume kept by core design (`package_cleanup.py`: "named volumes and images are kept by default") so data survives reinstall — verified: the reinstalled container reused `ethos-monitor_uptime-data`. | `11`, `12`, `13` |
| Edge flows | ✅ Fresh-install healthcheck (302 accepted) verified live; port-collision remap verified live (3092 vs 3091 across two installs). Policy-restart / malformed-manifest edges are core installer machinery, identical across packages — not exercised (documented gap, same decision as #21/#24). | `05`–`06`, `13` |

### 2. Loading / error states

- **Install progress** is core-owned (`core/progress.js` + package jobs) — observed working during install/uninstall. ✅
- **Container status**: healthcheck reports healthy on a fresh install (the 1.0.2 302-tolerant probe). ✅
- **Blocked-frame state**: when the iframe is refused (F-01, or an unreachable port), the window shows the iframe's dark background (`#0b1220`) with **no error card and no retry** — the browser gives the parent no event for an XFO block, which `backend/services/package_schema.py` documents ("The browser gives the window no event to detect that, so the package declares it…"). The package does not declare `ui.embed: false`, so users get a blank pane instead of the "Open in a browser tab" card. This is the user-visible face of F-01; the fix belongs in the compose env flag (ticket #125), not in a per-package error UI. ⚠️
- **Empty state**: Kuma's own dashboard renders its empty/first-run states correctly (verified pre-monitor). ✅ (third-party UI)

### 3. Window handling

- Open/close/resize/maximize are core-managed window chrome; the EthOS shell showed **zero pageerrors** across install, open, theme switch and uninstall runs. ✅
- The iframe is created sandboxed (`allow-scripts allow-forms allow-same-origin allow-popups allow-downloads`) with a proper `title` and `data-testid`. ✅
- **No `ui.ribbon` declared** — no ribbon expectations apply. ✅
- **Notifications**: none needed from the package side; EthOS job notifications for install/uninstall observed through the standard center. ✅
- Theme hand-off: the shell appends `?theme=light|dark` to the iframe URL and `window.toggleTheme()` re-themes the whole window (verified light↔dark, mean luminance 240 ↔ 23 on the package-center/window shots). Kuma itself follows `prefers-color-scheme` (no in-app toggle in 2.5.12's navbar — checked; dark verified via emulated color scheme). ✅

### 4. Component & style consistency

- The package ships **no UI of its own** (window mode, third-party iframe) — EthOS-side metrics/tokens apply to the shell only and were verified consistent (`--ui-*` tokens, light+dark, no hardcoded colours in the EthOS chrome around the window). ✅
- Kuma's own visuals are third-party and out of EthOS styling scope; its dark mode responds to the OS preference (d06/d07: mean 18.4 / 14.3, 97–99 % dark pixels vs light 250.6 / 253.8). ✅
- Compose hard rules: pinned image ✅, restart policy ✅, mem/CPU/PID caps ✅ (1.0.2), log rotation ✅, no privileged mode, single named volume. ✅

## Findings

### F-01 · High · embedded window permanently blank after first-visit setup → fix ticket filed (ethos-packages#125, bug)
Uptime Kuma 2.5.12 sets `X-Frame-Options: SAMEORIGIN` on **every** response of its main server (`/app/server/server.js:216-222`, gated by `disableFrameSameOrigin` at L164-165). EthOS frames the UI from the NAS origin into a different-port iframe → cross-origin → browser refuses (`net::ERR_BLOCKED_BY_RESPONSE`, captured live). The first-visit wizard escapes this only because it is served by a throwaway express server without the middleware (`/app/server/setup-database.js:138-144`) — which is why the #4-era embed check ("framing OK") passed: it saw the wizard, never the dashboard. **Fix:** `UPTIME_KUMA_DISABLE_FRAME_SAMEORIGIN=1` in the compose environment (Kuma's official opt-out), version bump + re-signed index. **Ticket ethos-packages#125 filed.**
### F-02 · Low · manifest `embed_note` is misleading → folded into #125
`embed_note` claims "verified 2026-12-16 (#4 audit): Uptime Kuma 2.5.12 sends no X-Frame-Options/CSP frame-ancestors — framing OK". True only for the pre-setup wizard; post-setup the header is present on every route (curl-verified on `/`, `/dashboard`, `/setup-database`). The note must be corrected as part of #125 so the next audit does not trust it.
### Non-findings (checked, clean)
- Manifest/index/hash integrity — consistent. ✅
- Icon rules (absolute `icon_url`, emoji fallback) — ✅.
- `ethos-pack lint` — zero warnings for this package. ✅
- Healthcheck tolerates the first-visit 302 — fresh install reports healthy (1.0.2 fix verified live). ✅
- Resource caps + log rotation present (1.0.2). ✅
- Port remap on collision works and is honoured by iframe/health/record (observed 3092→3091 across two installs). ✅
- Uninstall/reinstall flow with confirm modal; volume kept by core design (data survives reinstall — verified). ✅
- Theme hand-off to the iframe (`?theme=`) and EthOS light/dark response. ✅
- Zero pageerrors across all walkthrough runs. ✅

## Environment notes (not package findings)

1. **QA VM port forwarding**: only `:18190`/`:18191` are forwarded from the guest; the package UI port (3091/3092 after remap) is not, so the host browser cannot reach the iframe directly. The walkthrough used an SSH local forward (`-L 3091:localhost:3091`) to inspect Kuma itself; the F-01 block was captured **without** any tunnel assistance (the block is response-header based, reproducible on a real NAS where the port is reachable).
2. **Theme verification without vision**: luminance statistics per screenshot (light means 229–254 / 0 % dark px vs dark means 14–29 / 97–99 % dark px), same method as #21/#23/#24.
3. **Kuma dark mode** has no navbar toggle in 2.5.12 (checked: nav contains only Status Pages / Dashboard / user dropdown); it follows `prefers-color-scheme`, verified with an emulated dark context.

## Verdict

The package is well-built on the EthOS integration side (pinned image, caps, tolerant healthcheck, clean install/uninstall, working port remap), but its **core UX is broken after first-visit setup**: the embedded window is permanently blank because Uptime Kuma frames itself out with `X-Frame-Options: SAMEORIGIN` (F-01). One-line official opt-out exists; fix ticket **ethos-packages#125** filed. No other real problems found — everything else checked clean.
