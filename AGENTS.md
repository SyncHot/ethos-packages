# AGENTS.md — EthOS Community Packages

Signed static repository for [EthOS NAS](https://github.com/SyncHot/ethos-nas) Package Center.
The catalog is `index.json` + `index.json.sig`; every manifest, compose file and `files[]` entry is
referenced by `sha256`. Nothing is served until the index is rebuilt and signed.

## Layout

```text
index.json          generated catalog (never hand-edit)
index.json.sig      detached Ed25519 signature over index.json
repo.pub            publisher public key (private key never committed)
<package-id>/
├── manifest.json
├── icon.svg          required — Package Center icon
├── docker-compose.yml
└── ...files listed in manifest.files[]
```

## Hard rules

- **Self-contained package / thin core (mandatory).** Keep the UI, service/engine, private
  venv/wheels, package-specific state, schedules/automation and icons inside `ethos-packages`;
  EthOS core stays as thin as possible. A package must not depend on ethos-core beyond the
  documented generic interfaces below — never ask core to grow a package-specific endpoint, state
  store, dependency or core-baseline apt tool for one package. If an API is missing, prefer a
  package-private service/UI; propose a generic shared core API only when it is truly
  cross-package or security-owned. Core boundary policy: `ethos-nas/docs/app-store.md` →
  “Thin core / self-contained packages”. What EthOS installs with the package and removes after it
  (refcounted): see *Dependency lifecycle (install / uninstall)* below.
  - **Allowed core interfaces** — the only sanctioned ways a package touches EthOS: documented
    generic HTTP APIs called with the caller's JWT (Files, Shares status, notifications, progress,
    logs, desktop icons, catalog preflight…), the `ctx.*` shell API for native modules (`ctx.log`,
    `ctx.notifications`, `ctx.progress`, `ctx.modal`, `ctx.pickFolder`/`pickFile`, …), the signed
    catalog contract (`min_ethos_version`, `system_requires`, `requires`), and the root-owned core
    helpers EthOS invokes on the package's behalf (`ethos-system-deps`, `ethos-docker-install`).
  - **Never:** import core Python, modify the core venv or core data stores, require a
    package-specific core endpoint/state/cron, or assume host software exists unless it is declared
    in `system_requires` (or shipped privately inside the package).
  - **When a core dependency is justified:** only when the operation is security-owned (must run
    with the service identity / root helper / `path_scope`) or genuinely shared by multiple
    packages/clients — then keep it generic, minimal and documented in `ethos-nas/docs/packages.md`.
- **Every package ships an icon.** `manifest.json` must contain an absolute `icon_url` pointing at
  `<package-id>/icon.svg` in this repository, and `"icon.svg"` must be listed in `files[]`. The
  emoji `icon` stays as the desktop-shortcut fallback. See
  `.github/skills/package-icon/SKILL.md`.
- **Manifest identity is the window identity.** EthOS renders the package window header and
  taskbar entry from `manifest.name` and `manifest.icon_url`. `name` must be the human-readable
  product name (not the package id, no `pkg-` prefix) and `icon_url` must be the same artwork as
  the Package Center icon. Bump the version so installed clients refresh the identity. Native
  modules must not set the window title themselves. See `.github/skills/package-icon/SKILL.md`.
- **Path selection uses the EthOS picker.** Native package UIs call `ctx.pickFolder(opts)` /
  `ctx.pickFile(opts)` instead of shipping their own browser or forcing users to type absolute
  paths. Pass `roots: ['/home', '/mnt', '/media']` (or the paths the service accepts) so the
  picker cannot navigate outside what the backend will allow; `startPath` and `acceptLabel` are
  optional. Keep a typed input as a fallback for older EthOS versions where `ctx.pickFolder` is
  missing.
- **Every package UI ships light _and_ dark themes.** EthOS persists one theme for the
  whole session: the `<html>` element always carries `light` or `dark`, and the topbar toggle
  switches it at runtime. Native modules must define both palettes and follow the class
  (light is the default); port/iframe UIs receive `?theme=light|dark` and must also fall back to
  `prefers-color-scheme`. No dark-only palettes, no hard-coded surface/text colours outside the
  variable block. See `.github/skills/package-theme/SKILL.md`.
- **Every native window uses the shared package shell.** A package with `ui.mode: "native"` must
  follow `.github/skills/package-ui/SKILL.md` — the same layout and tokens as `backup-manager`,
  `ethos-antivirus`, `domains` and `vmm` (218 px rail, text-only nav, panels, summary tiles,
  tables, tags, status pill). A one-off layout is a review blocker. Only the two media apps
  (`ethos-video`, `ethos-music`) may differ; do not extend the exception.
- **Both yt-dlp engines share one pin.** `ethos-music-engine` and `ethos-download-engine` must pin
  the same `yt-dlp==X` and identical wheel URL/sha256 in `manifest.json` `python.requirements` +
  `python.wheels[]`. Never bump just one; there is no core auto-updater. Guard:
  `tests/test_ytdlp_version_sync.py`; update runbook below (“yt-dlp pin”).
- **Bump `version` and prepend `changelog`** for anything users can receive. Without a bump,
  Package Center never offers the update and installed rows keep the old manifest (including the
  old icon).
- **Commit the manifest the build wrote, never a hand-edited one.** `ethos-pack build` rewrites
  each `manifest.json` with the normalized form (recomputed `files[].sha256`, added
  `runtime`/`capabilities`, stripped helper keys) and hashes *those bytes* into
  `index.json:manifest_sha256`. A hand-edited manifest that was not run through the build makes
  Package Center fail with **“Manifest checksum does not match the signed index”**.
- **Rebuild, sign and verify** after every edit — an unsigned or stale `index.json` is rejected by
  pinned clients. `lint` must be green (CI runs the same rules) and `readme` keeps the catalog table
  in this file's sibling `README.md` in sync:
  ```bash
  cd ~/apps/compose/ethos-nas
  # one command: build -> readme -> lint -> sign -> verify -> commit -> push both remotes (#906)
  .venv/bin/python scripts/ethos-pack auto --repo ~/ethos-packages --ticket <N>
  ```
  `auto` refuses a dirty tree / wrong branch / `HEAD != origin/main`; `--dry-run`
  and `--no-push` exist for dry checks. Individual steps (`build`, `readme`,
  `lint`, `sign`, `verify`) still work if you need them separately — the
  default `--base-url` is `https://raw.githubusercontent.com/SyncHot/ethos-packages/main`
  because clients (Package Center) read the catalog from GitHub raw, never from
  `git.myserver.pl`.
- **Trusted sources (`trusted_sources.json`, #227).** The repo-level validator
  (`.github/scripts/validate_repo.py`, run by CI) verifies `index.json` against the
  allowlist in `trusted_sources.json`: the source URL must be listed and the signature
  must verify with the public key registered for it — an unlisted source or a key
  mismatch fails validation. `repo.pub` must stay in sync with the listed key.
  After `ethos-pack rotate`, update the `pubkey` in `trusted_sources.json` in the same
  commit as `repo.pub`. Guard: `tests/test_trusted_sources.py`.
- **Images are pinned and services restart.** `ethos-pack lint` (and the repo CI) fails on `:latest`,
  `:stable`, `:edge`, any tag without a version number, an untagged image, or a compose service
  without a `restart:` policy. Add a `healthcheck:` whenever the image makes one possible — it is a
  warning today and the EthOS package-health monitor reports unhealthy containers from it.
- **Images come from official sources only.** Every docker-based package must reference an image
  published by the project itself or its official org/registry — never forks, unofficial mirrors or
  third-party rebuilds. Official means: Docker Official Images on Docker Hub (`library/*`), or the
  image the project publishes from its own repository/org (e.g. `ghcr.io/<project-org>/…`).
  **Verify before adding:** open the project's homepage or source repo and confirm it documents the
  exact registry/repo that publishes the image you reference (the 2026-12-13 audit confirmed e.g.
  `ghcr.io/lklynet/aurral` is official — published from the author's own repo linked from aurral.org).
  **LinuxServer.io exception:** `lscr.io/linuxserver/*` images are allowed only when upstream
  publishes no official image of its own (e.g. WireGuard, Lidarr, Chromium). The exception requires
  explicit approval recorded in the package's Forgejo ticket and a note in the package README saying
  why no official image exists. Everything else — random Docker Hub mirrors, renamed forks, "optimized"
  rebuilds — is rejected at review.
- **Every container is minimized and capped.** A compose service must declare the smallest
  `mem_limit` that still works, a `cpus` cap, a `pids_limit`, and `json-file` log rotation
  (`max-size: 10m`, `max-file: 3`). A package must never be able to OOM the NAS or fill the root
  disk. Document any exception that genuinely needs more (ClamAV signature memory, VM guest RAM)
  and bound it as tightly as the workload allows. `ethos-pack lint` warns when memory or log limits
  are missing.
- **Never hand-edit the README catalog table.** It lives between `<!-- catalog:start -->` and
  `<!-- catalog:end -->` and is generated from `index.json` by `ethos-pack readme`; lint fails on a
  missing row or an older version.
- **Never commit `repo.key`** or any private key material. Only `repo.pub` belongs here.
- Remote URLs must be HTTPS under
  `https://raw.githubusercontent.com/SyncHot/ethos-packages/main/`. No relative URLs and no
  `main`-less forks — clients resolve the manifest against the internet, not against the NAS.
- Lifecycle scripts (`preinst`, `postinst`, `prerm`, `postrm`) are rejected by EthOS; ship compose +
  declarative `files[]` instead.
- Package ids: `^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$`; reserved ids (`packages`, `trash`,
  `snapshots`, …) are rejected. New EthOS-native packages must use the `ethos-*` prefix — see
  “Package id naming policy” below.
- **`compat/<epoch>/` is generated, immutable history.** Legacy archives for old EthOS cores come
  from `scripts/compat_gen.py`: downgraded manifests with URLs pinned to an immutable tag (e.g.
  `compat-2.0-r1` — the documented exception to the `main`-branch URL rule above), gated by a
  vendored byte-faithful copy of that core's validator, signed like the root index. Never
  hand-edit them; CI re-runs generation and diffs (`--check`). To re-cut an archive: regenerate
  from a new source-ref and publish a new pin tag. See `docs/compat-repository.md`.
- **Never ship a package-local notification UI.** Use `ctx.notifications.{toast,emit,open}` — one
  global Notification Center, see “Notifications (mandatory)” below.
- **Declare host software in `system_requires`** — never install it yourself. See
  “Host dependencies (mandatory)” below.

## Package id naming policy

The package id is a stable install identity: it keys installed clients (`pkg-<id>` window/app
entries), data directories, port records and the `compat/` archives. Renaming an id after release
orphans every installed client and needs a core-side alias/migration path that EthOS does not have
today.

- **New EthOS-native packages must be named `ethos-<name>`.** First-party apps, engines and tools
  built for EthOS always carry the prefix (e.g. `ethos-antivirus`, `ethos-download-engine`). This is
  a review rule — `ethos-pack lint` only enforces the id charset and reserved ids, not the prefix.
- **External integrations keep their upstream project name.** A package that wraps a third-party
  project or image (Grafana, Jellyfin, Plex, …) is named after that project; adding an `ethos-`
  prefix would misrepresent ownership. These are explicit, permanent exceptions.
- **Legacy unprefixed native ids are frozen exceptions.** The ids below predate the policy and stay
  as documented exceptions; do not rename them in place. A rename is only allowed together with a
  core-supported alias/migration (future work, separate ticket), never as a drive-by change.

Inventory of manifests without the `ethos-` prefix (15, audited 2026-12-24 — issue #141):

| Id | Kind | Decision |
| --- | --- | --- |
| `aurral` | external integration | keep upstream name (permanent exception) |
| `backup-manager` | EthOS native (legacy) | frozen exception — no rename without core alias support |
| `domains` | EthOS native (legacy) | frozen exception — no rename without core alias support |
| `download-manager` | EthOS native (legacy) | frozen exception — no rename without core alias support |
| `grafana` | external integration | keep upstream name (permanent exception) |
| `homeassistant` | external integration | keep upstream name (permanent exception) |
| `influxdb` | external integration | keep upstream name (permanent exception) |
| `jellyfin` | external integration | keep upstream name (permanent exception) |
| `lidarr` | external integration | keep upstream name (permanent exception) |
| `mail-server` | EthOS native (legacy) | frozen exception — EthOS-branded product over docker-mailserver |
| `plex` | external integration | keep upstream name (permanent exception) |
| `task-scheduler` | EthOS native (legacy) | frozen exception — no rename without core alias support |
| `vmm` | EthOS native (legacy) | frozen exception — “EthOS VM Manager”, no rename without core alias support |
| `webbrowser` | external image wrapper | keep generic name (permanent exception) |

## Ports, logins and the NAS account

EthOS embeds a package UI by loading the package's own port in a window frame, so the port is
reachable by the browser and EthOS cannot authenticate it. Say so in the manifest:

```json
"ui": { "mode": "window", "port": 3001, "path": "/", "expose": "lan", "auth": "package" }
```

- `ui.expose` is `"loopback"` (default) or `"lan"`. Only `"lan"` is embedded; a loopback UI shows
  an “Open in a new tab” card instead of a dead frame.
- `ui.auth` is **required** for `"lan"`: `"package"` when the app has its own login, `"none"` when
  it deliberately does not. Package Center shows that in the detail dialog and the install dialog
  requires the operator to tick a box for `"none"` — shipping an unauthenticated panel is a
  conscious decision, never a default.
- Never publish a port that collides with the EthOS core (`9000`, `9001`, `9002`) or with another
  official package. Known in-use ports (full inventory audited 2026-12-28, #449): git `3005/2222`,
  grafana `3010`, monitor `3091`, aurral `3092`, plex `32400`, dlna `49494`, rss `8085`,
  influxdb `8086`, books `8089`, webbrowser `8091`, antivirus `8092`, domains `80/443/8093`,
  jellyfin `8094`, vmm `8095` + `18190-18194` (console `8094` is a container-only mapping, Docker
  picks the host port), music-engine `8096`, mail-server `8097` (+ webmail `8200`, kept above the
  dynamic package-remap window 8080–8184), kanban `8098`, sticky notes `8099`, velvet `8100`,
  replication `8101`, torrent-engine `8102`, download-engine `8103`, photos-ml `8104`, vpn `8105`,
  backup-vault `8106`, editor `8107`, media-enhance `8108`, backup-manager `8109`, nzb-engine
  `8110`, twin `8111` (moved off 8110 in #449 — nzb-engine is the prior owner), homeassistant
  `8123`, open-webui `8210`, lidarr `8686`, sync `8384/22000/21027`.
- **Stay off the ports dev servers expect.** A package UI on `3000`, `3001`, `3008`, `8080`, `8081`
  or `9000` collides with whatever the operator already runs (compose projects, framework dev
  servers, other NAS apps). EthOS remaps a busy **compose** host port since 2.28.5, but the manifest,
  README and changelog then promise a port the user does not get — and a **venv/native** service
  cannot be remapped at all, so the install fails. `ethos-monitor` (3001 → 3091) and `ethos-rss`
  (8080 → 8085) were moved for exactly this reason.
- **Files on the shares must belong to the NAS account.** A service that writes to `/mnt` or
  `/media` runs with the EthOS service identity — EthOS exports `ETHOS_SERVICE_UID` and
  `ETHOS_SERVICE_GID` to `docker compose`, so use `PUID: "${ETHOS_SERVICE_UID}"` (with a `:-1000`
  fallback for older cores) or `user:`. `ethos-pack lint`/the policy warns when a read-write share
  bind has neither.

## Host dependencies (mandatory)

A package never runs `apt`, never bundles OS binaries and never asks the operator to install
something by hand. It **declares** what it needs and EthOS owns the lifecycle:

```json
{ "system_requires": ["samba"] }
```

A manifest that ships a compose file **does not need to list `docker`**: `ethos-pack build` and the
core's `validate_manifest` add it automatically, so Package Center can offer the engine install
before the first `compose up`.

- **Allowed ids are a closed registry** in EthOS — source of truth:
  `ethos-nas/backend/services/system_deps.py` (`SYSTEM_REQUIREMENTS`); today: `docker`, `samba`,
  `archive-tools`, `nfs-kernel-server`, `openssh-client`, `rclone`. Packages already declare them
  (`download-manager` → `archive-tools`, `ethos-shares` → `samba` + `nfs-kernel-server`,
  `backup-manager` → `rclone`). An id outside the registry is rejected at manifest validation —
  that is not “extra safety”, it breaks the install; to add a new id follow the release path below.
  Each registry entry carries flags that drive the lifecycle: `optional` (a failed install never
  blocks the package — `archive-tools`, `rclone`) and `autoremove: false` (shared infrastructure,
  never auto-removed — `docker`, `nfs-kernel-server`).
- **Lifecycle guarantees** (EthOS side, do not reimplement; verified against `package_installer.py`
  + `system_deps.py`):
  - install/update runs `system_deps.ensure()`: probe the host, install every missing requirement
    through a root-owned helper — `ethos-system-deps <install|remove> <id>` (one exact sudoers rule
    per `(action, id)` pair) or `ethos-docker-install` for the engine — and record it as
    EthOS-owned in `<DATA_DIR>/packages/system_deps.json`;
  - an `optional` requirement that fails to install only logs a warning; a **required** one that
    cannot be satisfied fails the install (503) and rolls back staging before anything is deployed,
    with a visible error naming the tool — the UI must degrade visibly from the preflight (below);
  - uninstall runs `system_deps.release()`: a requirement is removed **only** when EthOS installed
    it (`owned_requirements`), the registry marks it `autoremove`, and no remaining installed
    package declares it (refcount — `required_by_others`). Software the operator installed by hand
    is never touched, and a failed host cleanup never fails the uninstall; removal emits one
    Notification Center event (“Removed X — no installed package needs it any more”);
  - `docker` and `nfs-kernel-server` are never auto-removed: shared infrastructure.
- **Do not emulate it.** No lifecycle scripts, no `sudo apt` in a service, no “run this command in
  a terminal” as the only plan. If a package needs privileged host work that policy forbids in a
  container (`/var/run/docker.sock`, `smb.conf`, file operations through `path_scope`), ship the
  **UI only** and let the core API keep the privilege — `ethos-shares` and `ethos-docker` are the
  reference packages.
- **Adding a new host tool is an EthOS release, not a manifest change.** Register it in
  `backend/services/system_deps.py`, add the apt mapping to `deploy/ethos-system-deps`, add the id
  to `SYSTEM_DEPS_IDS` in `setup_scripts/setup_service.sh`, publish EthOS, then declare the id here.
  `tests/test_system_deps_helper.py` in the EthOS repo checks the three stay in sync.
- **Degrade visibly.** Read the preflight (`GET /api/packages/catalog/{id}` → `system_status`, or the
  core endpoint your app uses, e.g. `/api/shares/status` → `samba_installed`) and disable the actions
  that need the missing tool with a banner naming it. A dead button is a review blocker.
- **Never instruct the user to `purge`.** Removal keeps config (`apt-get remove`, not `purge`); a
  package must not depend on the host tool's data being deleted.

## Dependency lifecycle (install / uninstall)

A package brings its own weight and takes it back again: **installing a package installs everything
it declared; uninstalling removes everything no other installed package needs.** EthOS owns the
whole lifecycle — a package never installs or removes anything itself. Verified against
`ethos-nas/backend/services/package_installer.py` + `system_deps.py`; do not reimplement any of it.

| Dependency kind | Declared as | Install / update | Uninstall |
| --- | --- | --- | --- |
| Host software (`samba`, `rclone`, …) | `system_requires` (closed registry) | `ensure()` probes and installs missing ids via the root helper, recorded as EthOS-owned; `optional` ids never fail the install; an unsatisfiable required id fails with 503 before deploy | `release()` refcount: removed only if EthOS installed it, the registry allows `autoremove`, and no other installed package declares it; `docker`/`nfs-kernel-server` and hand-installed software are never touched |
| Another package | `requires: ["<package-id>"]` | missing dependencies are installed depth-first inside the same job (max 5 levels; cycles and self-dependency rejected) | **blocked with 409** while any installed package still `requires` this one — uninstall the dependents first; a dependency is never auto-removed with its dependent |
| Container images / volumes | `docker-compose.yml` | pulled by `compose up` (pinned tags only) | `compose down`; image removal is opt-in and skips images still used by other containers (`package_cleanup.plan`); volumes only with explicit opt-in |
| Private venv / wheels | `runtime: "venv"` + `python.*` | created inside the package directory | deleted together with the package directory |
| Package state | `<DATA_DIR>/packages/data/<id>` | created on first run | **kept by default** (settings, scan logs, certificates survive reinstall); removed only when the operator opts into data removal |

Package-level dependency example: `ethos-music` declares `"requires": ["ethos-music-engine"]` —
installing Music pulls the missing engine in first (one job, depth-first); uninstalling the
**engine** while Music is installed is refused with 409 (`required by ethos-music; uninstall those
first`). Uninstalling Music itself leaves the engine installed — package-level dependencies are
never auto-removed with their dependent.

The author rule that follows: declare every dependency you need (`system_requires`, `requires`,
pinned compose images) and nothing else — the refcounted lifecycle above is what keeps the NAS
clean without ever removing something another package still uses.

## Native package UI shell (mandatory)

Every native package window reuses the **shared EthOS package shell** — do not invent a new visual
language. Reference implementations: **`backup-manager/frontend/app.js`** (newest) and
**`ethos-antivirus/frontend/app.js`** (canonical); `domains` and `vmm` follow it too. The full
contract, a copyable skeleton and the class inventory live in
**`.github/skills/package-ui/SKILL.md`** — load it before building or restyling a package window.
The human-readable standard (typography scale, token vocabulary, layout metrics, exception registry,
known-deviation audit) is **`docs/design-standards.md`**; deviations found in review are recorded
there with a ticket.

- **Root**: `display:flex; height:100%; overflow:hidden;` with the package palette scoped to the
  root element (light defaults + `:root.dark` overrides, see the `package-theme` skill). No teal or
  purple gradients, no raw colours in component rules.
- **Rail**: `flex:none; width:218px; padding:20px 14px; border-right; overflow-y:auto`. Brand =
  26 px emoji + product name + `EthOS package`; nav items are **text-only**, 12 px/600, 9×11 px
  padding, 9 px radius, active `.is-active` uses `--accent-soft`; the foot is pinned (`margin-top:auto`)
  with a status pill (`ready` / `starting` / `offline`) and one short note.
- **Main**: `flex:1; min-width:0; overflow-y:auto; padding:24px 28px 32px`. Header = `<h1>`
  `clamp(22px, 3.4vw, 30px)`, a 12 px muted subtitle and one `role="status"` line. Views are
  `display:flex; flex-direction:column; gap:14px; margin-top:16px`.
- **Building blocks**: panel (17×18 px, 15 px radius), 4-tile summary (9 px uppercase labels,
  20 px values), 11 px tables with 9 px uppercase headers, buttons (`primary` / `danger` / `small`),
  monospace 12 px inputs, tag pills for states, dashed empty state, amber `.startup` callout.
- **Progress & dialogs**: `ctx.progress.startTask` for long work and `ctx.modal` for confirms; never
  hand-roll a progress bar or a second modal implementation.
- **Responsive**: below 780 px the rail becomes a horizontal strip, the foot hides its note and grids
  collapse to one column.
- **Both themes are part of the shell**, not an afterthought: screenshot the window in light and dark
  before publishing.
- **Definition of done**: rail 218 px with a text-only nav, status pill in the foot, panels/summary/
  tables/tags only, `ctx.progress` for long work, `ctx.modal` for confirms, responsive ≤780 px, light
  **and** dark screenshots checked. The checklist in `package-ui/SKILL.md` is the review gate.
- **Legacy exceptions**: `ethos-video` (cinema/media exception) keeps its layout. New packages and
redesigns must not copy this exception.
- **`ethos-video` cinema exception**: a media library is browsed as artwork, not as a table. The
window may use a full-bleed top nav (or a bottom tab bar on phones), a backdrop hero, poster
shelves, a detail page and an immersive player. It must still use the EthOS theme variables,
both light and dark palettes, `ctx.notifications`, `ctx.progress`, `ctx.modal.confirm`,
`ctx.pickFolder` and `data-testid` on interactive elements. Its Settings and popovers keep the
panel/tag/token vocabulary. No other package may copy this layout without the same documented
approval.
- Never copy another package's *content*; copy its *layout and tokens*.

## i18n (en/pl, mandatory)

Packages ship two locales: **English (canonical, default)** and **Polish**. The manifest keeps
`name` / `description` in English; translations live under `i18n` and are validated by
`tests/test_package_i18n.py` in both CI workflows:

```json
"i18n": {
  "default": "en",
  "metadata": { "pl": { "name": "…", "description": "…" } },
  "catalogs": { "en": "frontend/locales/en.json", "pl": "frontend/locales/pl.json" }
}
```

- **Every new native-UI package** (`ui.mode == "native"`) must ship `i18n.metadata.pl` with `name`
  and `description`, plus flat `en` and `pl` catalog JSON files declared in `files[]`. Both catalogs
  must have the same keys and `{placeholder}` names.
- **Legacy allowlist**: `tests/package_i18n_legacy.json` lists native packages not yet migrated. Each
  UI i18n ticket removes its package from that list once migrated; a stale entry fails the guard.
- **Native UI runtime** uses `ctx.t(key, params)`, `ctx.tp(key, count, params)`, `ctx.locale` and
  `ctx.locales` (catalogs loaded by the core package window). No new hardcoded UI strings; missing
  keys log a warning through the core logger, never `console.*`.
- **Iframe/compose packages** keep their upstream UI language; only their Package Center metadata
  is localized. **Technical logs**, IDs and user content are never translated.
- Full contract: `docs/i18n.md` and `docs/packages.md` in `marcin/ethos-nas`.

## Logging (mandatory)

EthOS has **one** log system (`docs/logs.md` in the EthOS repo). Packages feed it; they never ship a
log viewer, a history list or a log file. A package-local log UI is a review blocker — the Logs app
is the single place users read diagnostics.

```js
// native UI — stored as app="pkg:<id>", source="pkg-ui"
ctx.log('info', 'Scan started', path);
ctx.logger.warn('Cache empty');
```

- `ctx.log(level, message, detail)` / `ctx.logger.{debug,info,warn,error}`. Levels: `debug`, `info`,
  `warning`, `error`. The server verifies `pkg.id`; never send another package's id.
- **Backend/container logs**: write to stdout/stderr (plain or structured). EthOS shows them in the
  Logs app under the package (containers are grouped by the compose project = package id). Do not
  write your own log file or expose a `/api/logs` endpoint of your own.
- Domain datasets (scan results, job history, certificate lists) are **not** logs and may stay local.
- Never log credentials, tokens, API keys or full request bodies.
- Port/iframe UIs run on another origin; use `ctx.log` (native) or stdout — the EthOS reporter cannot
  see their console.

## Notifications (mandatory)

EthOS has **one** Notification Center: a bell badge, a right-edge history sheet,
toasts, optional sound and desktop alerts. Packages plug into it — they never
build their own toast, panel, badge or event list. A local notification UI is a
review blocker: it double-renders the unread count and breaks the global bell.

```js
// inside render(container, ctx) — ui.mode: "native" only
ctx.notifications.toast('Scan finished', 'success');          // transient toast
ctx.notifications.emit({                                      // persisted in the sheet
  kind: 'info', title: 'Scan finished', message: '0 threats found',
  action: { label: 'Open', appId: 'pkg-antivirus' },
});
ctx.notifications.open('unread');                             // focus the sheet
ctx.notify('Saved', 'success');                               // legacy toast-only alias
```

- `kind` is `success` | `error` | `warning` | `info`. `action` opens an EthOS app
  (`appId`) or a same-origin path (`href`).
- `emit()` is stored with `source="pkg:<package-id>"`, derived server-side from
  the installed package. Do not pass a `source`, and never try to impersonate
  another subsystem (`health`, `downloads`, `system`, …).
- `ctx.notifications` exists for `ui.mode: "native"` modules only. Port/iframe UIs
  run on their own origin and cannot reach the EthOS API — their events must come
  from their backend, and they must not build an in-iframe notification panel.
- Long-running work: `ctx.progress.startTask()` drives the shared progress panel,
  then **one** `emit()` at the end — not one notification per file or scan item.
- Style with EthOS CSS variables; no hardcoded colours or emoji icons in anything
  notification-shaped (the shell owns the visuals entirely).

Contract and rationale: `ethos-nas/docs/notifications.md`. EthOS enforces the
same rule on its own apps (`tests/test_notification_ui.py`).

## Icons

- File: `<package-id>/icon.svg`, 256×256 `viewBox`, rounded-square background (`rx="56"`), no text,
  legible at 20 px (Package Center uses 20–48 px, `object-fit: cover`, `border-radius: 8px`).
- Manifest:
  ```json
  "icon": "🛡️",
  "icon_url": "https://raw.githubusercontent.com/SyncHot/ethos-packages/main/ethos-antivirus/icon.svg",
  "files": [..., "icon.svg"]
  ```
- `raw.githubusercontent.com` serves `.svg` as `image/svg+xml`; other hosts may serve
  `text/plain` and the `<img>` will stay blank. Verify with `curl -sI`.
- Desktop icons and the App Drawer read `/api/packages/desktop-icons`, which exposes `icon_url`
  (absolute HTTPS only) and the emoji `icon` as fallback, so the same artwork appears everywhere.

## yt-dlp pin (Music Engine + Download Engine)

`ethos-music-engine` (port 8096) and `ethos-download-engine` (port 8103) both wrap yt-dlp in a
private venv. Their manifests pin it in `python.requirements` (`yt-dlp==X.Y.Z`) **and**
`python.wheels[]` (PyPI wheel URL + sha256 + filename, `arch: "any"`):

- **Both packages must pin the same yt-dlp version and the same wheel hash** (guard:
  `python3 -m unittest tests.test_ytdlp_version_sync -v`). One engine lagging behind reproduces the
  same YouTube breakage in a different app.
- yt-dlp is never installed by the core (`requirements.txt` stays without it) and there is no
  auto-updater, Settings toggle or UI update button. An update ships only as a new package release.
- **EJS is required with yt-dlp 2026.12+**: ship `yt-dlp-ejs==0.9.0` as a second pinned wheel in
  both engines, pass `js_runtimes={"node": {"path": …}}` (host Node at `/usr/local/bin/node`) and try
  the `web_music` client first (fallback `web_embedded`). The default `tv_samsung`/`visionos` clients
  answer `LOGIN_REQUIRED` (“Sign in to confirm you’re not a bot”) even with the latest yt-dlp; without
  the EJS solver yt-dlp warns that signature/n-challenge solving was skipped and returns no formats.
  Guard: `tests/test_ytdlp_version_sync.py` checks the shared `yt-dlp-ejs` pin too.
- Symptom of a stale pin: Music PWA/app searched YouTube tracks fail with
  `Sign in to confirm you're not a bot` / `ERROR: [youtube] …`; core logs show
  `music stream resolve failed`; `GET :8096/health` or `:8103/health` reports the old version.

Update runbook:

1. Take the latest yt-dlp release wheel from PyPI (`yt_dlp-<ver>-py3-none-any.whl`) and its sha256.
2. Smoke-test the new wheel in a throwaway venv against a previously failing video ID and the
   engine’s audio-only format selector; confirm `/health` reports the new version.
3. Bump `version` + prepend `changelog` in **both** `ethos-music-engine/manifest.json` and
   `ethos-download-engine/manifest.json`; update `python.requirements` and replace the yt-dlp entry
   in `python.wheels[]` (url, filename, sha256, `arch: "any"`). Do not hand-edit other manifest
   fields — `ethos-pack build` normalizes them.
4. Run `ethos-pack build`, `readme`, `lint`, `sign`, `verify`; run
   `python3 -m unittest discover -s tests` and the engine tests; commit and push to both remotes.
5. The operator updates both packages in **Package Center** on the NAS (production is update-only
   for agents). Verify `GET http://127.0.0.1:8096/health` and `http://127.0.0.1:8103/health` report
   the new version.

## Workflow

- **Publishing runbook** — bump → build → readme → lint → sign → verify → commit
  index+sig → push both remotes, client-visible effects and FAQ: `docs/releasing.md`.
- **Rollback of a broken package release** — the automated path (since 2026-12-25, #224) is
  `ethos-pack rollback <package-id> --to <good-sha>`: it restores the good content, fix-forward
  bumps the version, prepends a changelog entry and rebuilds/signs the index. There is still **no
  automatic downgrade in Package Center** (updates are offered only when the catalog version is
  strictly newer); the manual runbook covers the remaining paths — `docs/rollback.md`.
- One package change per commit: `feat(<package-id>): …` or `fix(<package-id>): …`.
- After editing: bump version, rebuild/sign/verify, commit `manifest.json`, `icon.svg`, `index.json`
  and `index.json.sig` together.
- Keep the README catalog table in sync (package, version, UI, description).
- **Every change follows the mandatory ticket workflow & QA process** — see the
  **Ticket workflow & QA (mandatory)** section below: Forgejo issue first, claim `in-progress`,
  QA gate before push, close on push + linked `[QA]` follow-up.

## Ticket workflow & QA (mandatory)

Forgejo (`git.myserver.pl`, user `marcin`) is the single backlog and progress dashboard for this
repo. The full procedure lives in the global `~/.pi/agent/AGENTS.md` and skill `work-issue`; this
section is the repo-level summary — a worker that has only read this file must still follow it.

- **Ticket before code.** Every non-trivial change (feature, bugfix, refactor, ops, docs plan)
  gets a Forgejo issue first: Problem/Why, Scope (in/out), acceptance criteria as `- [ ]`
  checkboxes, File map; label `feature` / `bug` / `task` (`epic` for trackers, never `feature`).
  Trivial one-liners (typo, single-line config) may skip the ticket — note them in the report.
- **Claim immediately.** Add `in-progress` as the first action on the ticket — before validating
  or coding; keep the acceptance checkboxes updated and post progress comments at milestones.
  A real dependency gets `blocked` + Forgejo dependency links (never `in-progress` together with
  `blocked`); an owner decision/action gets `owner` + one concrete `BLOCKER(owner):` comment.
- **QA gate before push/release.** Implementation and tests green → label `qa` and verify
  yourself: repo tests per the Tests section below, and for anything runtime-facing the **QA VM
  level-1 gate** (`--wip --changed` + guard/smoke tests + Playwright for the touched surface)
  through `ethos-nas/scripts/qa-vm-run.sh` / `qa-vm-ctl.sh` (skill `qa-vm` —
  `ethos-nas/.github/skills/qa-vm/SKILL.md`). A QA failure returns the ticket to
  `in-progress` with a comment saying what failed.
- **UI first, then API.** Verify delivered functionality through the real UI (Playwright/browser)
  whenever possible; “it answers via curl” is never a finished QA report.
- **Close on push, then `[QA]` follow-up.** After a green QA pass: commit
  `feat(<package-id>): … (#N)` / `fix(…): … (#N)` / `docs(…): … (#N)`, push to **both** remotes
  (`forgejo` + `github`), comment the sha + verification result and close. Every ticket that
  delivered real work gets a linked follow-up `[QA] <scope> (#N)` (labels `task` + `qa`,
  dependency on `#N`) with a full click-through checklist, polish list and feature-planning
  section — create it before ending the session.
- **Autonomous batches** implement tickets directly, one at a time (skill `work-issue` Mode F/G);
  there is no orchestrator — `ticket-loop` was removed at the owner's request (2026-12-28), never
  recreate or run it. QA VM runs happen only on qwen4 (`192.168.50.119`) — never on the NAS.
- **Parity tickets (gap-analysis 2026-12-28 — epic #472 + children):** mandatory QA VM gate —
  install/update/uninstall exercised through Package Center on the QA VM, full UI click-through
  (Playwright; zero JS errors, zero error notifications, no `error` log entries during the flow),
  UI consistent with `package-ui`/`docs/design-standards.md` in both themes, simple to use. Logs
  are part of QA: container stdout/stderr (`docker compose logs`) + EthOS Logs app during and after
  the click-through; fix every error and iterate until the package is polished in every detail —
  close only with clean logs. Two-machine package features get a second VM via the VMM API on qwen4
  (`http://127.0.0.1:8095`, separate ports). Full rule: global AGENTS.md → "Parity / gap-analysis
  tickets (2026-12-28)".

## Tests — two styles, one normalized run (#215)

The suite mixes two test styles; every `*/tests/test_*.py` must stay runnable through the
normalized runner without loader errors:

- **unittest style** (imports `unittest`) → `python3 -m unittest discover -s <dir>` from the repo
  root (this is what CI does per package suite).
- **script style** (module-level `check()` + exit code) → executed directly from the file's own
  directory (`cd <dir> && python3 <file>.py`, rc=0 = pass). The runner in
  `ethos-nas/scripts/qa-vm-run.sh` detects the style with `grep -qE '^(import unittest|from unittest)'`
  and dispatches accordingly — CI coverage work (#213) must reuse that per-file pattern.

Since #215 the `domains/tests` and `vmm/tests` suites are unittest style: their script bodies are
wrapped in `_run_checks()` + a `TestCase` that re-runs the file in a **subprocess** (each file sets
its own data-dir env and imports server modules once at import time, so discovery must not share
that state between files). Direct execution keeps the old rc=0/rc=1 behavior. Remaining script-style
files by design: `ethos-vpn/tests/test_vpn.py` and `tests/test_photos_browser_smoke.py` (the latter
is the Playwright smoke run separately by `qa-vm-run.sh`).
