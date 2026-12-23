# UX Audit — Samba Shares (`ethos-shares` 1.3.0)

| | |
|---|---|
| **Ticket** | ethos-packages#25 |
| **Date** | 2026-12-23 |
| **Package** | `ethos-shares` 1.3.0 · runtime: files (native window) · `ui.entry: frontend/app-shell.js` |
| **Environment** | QA VM `vm-0fe778` (qwen4), ethos-nas on `:18190`, Samba 4.23 preinstalled, `smbd` active |
| **Method** | Code review of all package files + live UI audit via Playwright (Chromium headless, 1440×900) against the QA VM instance, light + dark themes, error simulation via route interception |

## Scope & files audited

- `ethos-shares/manifest.json` — schema 2, hashes verified against shipped files (**both OK**), changelog consistent with version.
- `ethos-shares/frontend/app-shell.js` (292 lines) — full review + live exercise.
- `ethos-shares/README.md`, `icon.svg` — reviewed; claims match implementation.
- Core contract surface used by the package: `/api/shares*` (ethos-nas `routers/shares.py`), `ctx.modal.confirm/form`, `ctx.notifications.toast`, `ctx.pickFolder`, `ctx.escape.*`, `ctx.log`.

## Results per audit area

### 1. Flows (install → open → main actions → uninstall)

| Step | Result | Evidence |
|---|---|---|
| Install | ✅ Catalog entry → `POST /api/packages/install` → job `success` in <2 s; package appears in `/api/packages` and desktop-icons | API job log |
| Open (desktop icon) | ✅ Single click on the pinned desktop icon opens the window (`data-testid="desktop-icon-ethos-shares"`); `openApp('pkg-ethos-shares')` also works | `01b-desktop-icon-open.png` |
| Shares list / empty state | ✅ Empty state renders with CTA; populated table after create | `02`, `04`, `10` |
| Create share | ✅ Form → `POST /api/shares` → row appears, success toast + status line | `03`, `04` |
| Edit share | ✅ Form prefilled, name readonly, `PUT /api/shares/{name}` | `05`, `11` |
| Delete share | ✅ Unified confirm dialog (OK/Cancel/×/Escape all resolve correctly — core `unified-confirm` fires `onCancel` on Escape; package wires the × button) → `DELETE` → empty state restored | `12` |
| Samba accounts | ✅ Users/groups listed; "Enable SMB" → password modal (`minlength=8` + inline validate) → `PUT …/password` → tag flips to Enabled; "Remove SMB" → confirm → removed | `06`–`09`, `13` |
| Uninstall | ⚠️ **Not executed** — `uninstall-preview` API verified present; the actual uninstall was deliberately skipped to keep the QA VM provisioned for the follow-up tickets (#114, #115). Documented decision, not a defect. | — |
| Edge: dependency missing | Code-verified only: `samba_installed=false` renders the amber banner, disables "Add share", accounts view shows an explanatory empty state. Not exercised live (would require removing Samba from the VM). | code review |
| Edge: policy reload failure | ❌ **Broken on the QA VM** — see finding **F-04** (core-side; VM environment drift repaired for the audit). | journal + `15` |

### 2. Loading / error states

❌ Weakest area — findings **F-01** and **F-03**. Summary: no loading state on first paint (instant empty state + "Service: Inactive" tile), on API failure the pill sticks on "Connecting" forever, the view keeps showing the misleading empty state, and there is no error card with retry. Install progress itself is core-owned (`core/progress.js` + package jobs) and worked.

### 3. Window handling

✅ Open/close/resize/maximize are core-managed (window chrome) and behaved normally. Responsive collapse at ≤780 px works (rail becomes a horizontal bar — verified computed `flex-direction: row` at 760 px, `14-narrow-760-light.png`). No `ui.ribbon` declared → no ribbon expectations. Notifications go exclusively through `ctx.notifications.toast` (no bespoke toast/panel/badge). Focus-visible outlines defined for nav/buttons/inputs; `prefers-reduced-motion` respected.

### 4. Component & style consistency

✅ All colours flow through scoped `--sh-*` tokens with a full `:root.dark` override — verified live via computed styles (light `rgb(238,242,247)` = `#eef2f7`, dark `rgb(8,17,29)` = `#08111d`). No hard-coded colours in component rules. Window metrics match the native-package shell convention (218 px rail, 24/28/32 main padding, 15 px panels, 11 px tables, tags, status pill) — identical approach to backup-manager / AntiVirus / Domains. `<style>` injection into `document.head` is the established native-package pattern (same in the reference packages). XSS: every dynamic value passes through `ctx.escape.html`/`ctx.escape.attr`, including `data-testid` attributes.

## Findings

### F-01 · Medium · package (`app-shell.js`) · load/error states → ethos-packages#114

When `GET /api/shares` or `/api/shares/status` fails:

1. The sidebar service pill stays on **"Connecting" forever** — `loadShares()` uses `Promise.all`, so a list failure leaves `state.status` null, and `servicePill()` early-returns (`if (!state.status) return;`).
2. The main view shows the **empty state "No shares configured"** as if there were no shares (data failed to load — it is not empty); the summary tile "Service: Inactive" is wrong pre-load too.
3. No dedicated **error card with retry** — only a status line + toast.

**Repro:** block/500 `GET /api/shares` (DevTools route or proxy) → open Samba Shares → pill stuck on "Connecting", empty state shown, toast + red status line are the only error signals.
**Evidence:** `assets/ethos-shares/15-error-state-light.png` (pill "Connecting" + error status + empty state simultaneously).

### F-02 · Low · package (`app-shell.js`) · logging → ethos-packages#115

Every catch block only calls `notice()`/`notify()`; the module has exactly one `ctx.log` call (`'Samba Shares opened'`). Native-package convention (and the EthOS logging spec) requires failure paths to be logged — compare `ethos-sticky-notes`, which logs every failure via `ctx.log('error', …)`. Share/account operation failures are invisible in `/api/logs`.
**Repro:** code review; or simulate a failing `POST /api/shares` and observe no entry in the log store.

### F-03 · Low · package (`app-shell.js`) · accounts-fetch coupling → ethos-packages#114

- `add-share`/`edit-share` first `await loadAccounts()`; a transient accounts-fetch failure means the form **never opens** (dead click, toast only).
- Switching to the accounts view renders stale/empty content before `loadAccounts()` resolves (flash); on failure it keeps the empty state with only a toast.

**Repro:** block `/api/shares/accounts` → click "Add share" → nothing happens except a toast.

### F-04 · Low–Medium · core (`ethos-nas shares_service`) · misleading reload error + sudoers coupling → ethos-nas#360

During the live audit `POST /api/shares` returned 500 **"Samba reload failed and previous config could not be restored"** — but the config file *was* restored; only `systemctl reload` failed (smbd keeps running with the previously loaded config, so state stayed consistent). The message describes the worst case and scares admins.

Root cause on the QA VM: `/etc/sudoers.d/ethos-nas` pins `/usr/local/sbin/systemctl reload samba|smbd` (computed by `setup_service.sh` at install time via `command -v systemctl`), while `_reload_samba()` invokes bare `systemctl`. The pinned path no longer existed on the VM (provisioning drift) → sudo could not match the NOPASSWD rule → every reload failed. Production is likely unaffected (`command -v systemctl` → `/usr/bin/systemctl`), but the install-time-path vs runtime-bare-name coupling breaks silently.

**VM repair performed for this audit:** created symlink `/usr/local/sbin/systemctl → /usr/bin/systemctl` on the QA VM (root helper); `sudo -n systemctl reload smbd` as `ethos-nas` verified working afterwards. The underlying core fragility is tracked in ethos-nas#360.

## Verified OK (no findings)

- Manifest `sha256` hashes match the shipped `app-shell.js` and `icon.svg`; version/changelog consistent.
- Theme tokens apply correctly in both themes (computed-style verified); no hard-coded colours.
- Window metrics match the native-package shell convention; responsive collapse ≤780 px works.
- XSS escaping throughout (`ctx.escape.html/attr`, including testids).
- Modal contracts used correctly: `confirm` resolves on OK/Cancel/×/Escape; `form` modal validate/onSubmit/setError flow works (password modal verified live).
- Notifications exclusively via `ctx.notifications.toast`; no bespoke notification UI.
- `pickFolder` wired with `/home`, `/mnt`, `/media` roots as documented.
- Install job flow (catalog → job → installed) fast and clean; desktop icon renders with manifest branding.
- Admin-only surface: all mutating endpoints require admin core-side (`require_admin`).

## Screenshots

All shots in `assets/ethos-shares/` (1440×900, downscaled from 2880×1800 captures):

| File | View × theme / state |
|---|---|
| `01-desktop-light.png` | Desktop after login (light) |
| `01b-desktop-icon-open.png` | Package opened via single click on the desktop icon |
| `02-shares-empty-light.png` | Shares view, empty state (light) |
| `03-create-form-light.png` | Create-share form (light) |
| `04-shares-populated-light.png` | Shares list with one share (light) |
| `05-edit-form-light.png` | Edit-share form (light) |
| `06-accounts-light.png` | Samba users view (light) |
| `07-password-modal-light.png` | Samba password modal (light) |
| `08-accounts-enabled-light.png` | Accounts with SMB enabled (light) |
| `09-accounts-dark.png` | Accounts view (dark) |
| `10-shares-populated-dark.png` | Shares list (dark) |
| `11-edit-form-dark.png` | Edit form (dark) |
| `12-delete-confirm-light.png` | Delete-share confirm dialog (light) |
| `13-remove-account-confirm-light.png` | Remove-SMB-account confirm dialog (light) |
| `14-narrow-760-light.png` | 760 px viewport — rail collapses to horizontal bar |
| `15-error-state-light.png` | **F-01 evidence:** `/api/shares` 500 → pill stuck "Connecting" + empty state |

## Follow-up tickets

| Ticket | Repo | Severity | Finding |
|---|---|---|---|
| [#114](http://git.myserver.pl:3005/marcin/ethos-packages/issues/114) | ethos-packages | Medium (bug) | F-01 + F-03 — load/error states, stuck pill, error card with retry, accounts-fetch resilience |
| [#115](http://git.myserver.pl:3005/marcin/ethos-packages/issues/115) | ethos-packages | Low (task) | F-02 — `ctx.log` on failure paths |
| [#360](http://git.myserver.pl:3005/marcin/ethos-nas/issues/360) | ethos-nas | Low–Medium (bug) | F-04 — misleading "could not be restored" error + systemctl path coupling |

## QA VM state after the audit

- `ethos-shares` 1.3.0 **left installed** (useful for #114/#115 verification); test share deleted via the UI; `/home/qa/smb-audit-test` folder remains (harmless).
- `/usr/local/sbin/systemctl` symlink created (F-04 repair) — keep or let a `setup_service.sh` re-run supersede it.
- Desktop layout for user `qa` now includes `pkg-ethos-shares` (was `visible: ["trash"]`).