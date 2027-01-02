# EthOS Community Packages

Signed package repository for [EthOS NAS](https://github.com/SyncHot/ethos-nas).

The catalog is generated from `index.json` — run `ethos-pack readme` after a build.

<!-- catalog:start -->
| Package | Version | UI | What it is |
|---|---|---|---|
| `adguard-home` 🛡️ | 1.0.2 | window 8112 | Network-wide DNS server with ad-blocking, local hostname rewrites and DNS stats. Official AdGuard Home image, DNS on host port 5353 (avoids systemd-r… |
| `audiobookshelf` 🎧 | 1.0.1 | window 8185 | Server-grade audiobook and podcast library with position sync, multi-user support and metadata covers. Reads libraries from /mnt and /media, keeps pr… |
| `aurral` 🎵 | 1.2.0 | window 3092 | Self-hosted music discovery, downloads and playback — one container, no API keys. Runs the official Aurral container (ghcr.io/lklynet/aurral:3.5.2) w… |
| `backup-manager` 🔄 | 1.2.6 | native | Versioned backups for folders and Docker Compose projects. Dated hardlink snapshots, GFS retention, quick/deep verify, a restore wizard, SSH snapshot… |
| `caldav` 📅 | 1.0.2 | window 8114 | Self-hosted CalDAV/CardDAV server for calendars and contacts. Runs Radicale 3.9.4 (official Docker image ghcr.io/kozea/radicale:3.9.4) with persisten… |
| `domains` 🌐 | 1.2.10 | native | Reverse proxy with free, automatically renewed HTTPS certificates. Point your own domains at this NAS and forward them to any host and port - another… |
| `download-manager` ⬇️ | 1.6.0 | native | HTTP, magnet and debrid downloads with a priority queue, categories, a daily schedule, bandwidth limits and RSS rules — in a native EthOS window. |
| `ethos-antivirus` 🛡️ | 2.1.19 | native | ClamAV antivirus with a native EthOS window: full, custom and scheduled scans, quarantine copies, scan logs and configurable scan options. Read-only… |
| `ethos-backup-vault` 🗄️ | 1.0.0 | native | Hyper Backup Vault equivalent: the receiver side for backups sent by another EthOS. Indexes the generations backup-manager delivered into a vault dir… |
| `ethos-books` 📚 | 2.0.6 | native | Read EPUB and PDF books and listen to audiobooks that already live on your NAS. Folders are browsed through the EthOS file API, so nothing is copied… |
| `ethos-chrome-downloader` 📥 | 1.2.0 | engine | Browser extension that sends links, magnets and downloads from your browser to the EthOS NAS Download Manager. This package is download-only: it carr… |
| `ethos-cleaner` 🧹 | 2.0.5 | native | Find what is eating your disk — folder sizes, biggest files, junk cleanup, EthOS caches and Docker leftovers — with recoverable deletes. |
| `ethos-dlna` 📺 | 1.2.0 | window 49494 | DLNA/UPnP media server for your LAN — streams the NAS media library to TVs, receivers and phone apps that only speak DLNA. Runs Gerbera (pinned 3.3.0… |
| `ethos-docker` 🐳 | 1.0.21 | native | Engine status, containers, images, volumes and Compose projects in one place: start, stop, restart, inspect logs, prune and install Docker Engine on… |
| `ethos-download-engine` 📥 | 1.0.5 | engine | Streaming and direct downloads for the EthOS Download Manager: a private yt-dlp engine on loopback that resolves page/stream URLs (YouTube, HLS/DASH,… |
| `ethos-editor` ⌨️ | 1.12.0 | native | A VS Code-style workbench in the browser: single files or whole folders, tabs and breadcrumbs, search, Source Control with inline git gutters, split… |
| `ethos-git` 🦊 | 1.0.4 | window 3005 | Self-hosted Git for your NAS: repositories, issues, pull requests, releases and a web editor, reachable on your LAN or through the Domains package. G… |
| `ethos-git-diff` ⎇ | 1.0.8 | native | Side-by-side diff with partial (hunk and line) staging, commit box, pull/push and recent history for any Git repository on your shares. Opening a dif… |
| `ethos-kanban` 🗂️ | 1.0.13 | native | Boards, columns and cards with drag and drop, labels, due dates and a card editor. Now a Packages app: the board lives in the package's own service a… |
| `ethos-media-enhance` 🎯 | 1.0.5 | engine | Face-aware video thumbnails for Files: picks the frame with the largest face and crops around it instead of using a random shot. OpenCV runs in a pri… |
| `ethos-monitor` 📈 | 1.0.3 | window 3091 | Watch the things a NAS is supposed to keep alive: web apps, routers, printers, cameras and other servers. Uptime Kuma pings HTTP, TCP, DNS and ICMP e… |
| `ethos-music` 🎵 | 1.20.4 | native | Spotify-style player for your NAS: search and stream from YouTube, a downloaded library, playlists, likes, radio stations and podcasts, all shared wi… |
| `ethos-music-engine` 🎵 | 1.2.4 | engine | YouTube search, streaming and downloads for the Music app and the EthOS Music Android app. yt-dlp runs in a private environment that only this packag… |
| `ethos-nzb-engine` 📰 | 1.0.0 | engine | NNTP segment fetching for EthOS Download Manager NZB downloads: a dependency-free loopback engine that fetches article bodies by message-id from news… |
| `ethos-photos` 📷 | 1.5.7 | native | Photos for your NAS: a timeline of every photo and video on your shares, albums, favourites, a private PIN-protected section and a full-screen viewer… |
| `ethos-photos-ml` 👥 | 1.4.1 | engine | Face clustering and AI tag suggestions for the Photos app: groups photos of the same person so Photos can offer people albums, and proposes searchabl… |
| `ethos-replication` 🔁 | 1.0.2 | native | DSM Shared Folder Sync equivalent: one-way replication of a /mnt or /media folder to another NAS over rsync/SSH, on a cron schedule, with run history… |
| `ethos-rss` 📰 | 1.0.4 | window 8085 | A news reader that lives on the NAS and keeps your feeds, read state and stars in one place instead of in a phone app's silo. FreshRSS fetches RSS/At… |
| `ethos-shares` 📁 | 1.4.1 | native | Manage SMB shares, per-user and group access rules, Samba credentials for existing Linux accounts, and NFS exports. Includes permission masks, servic… |
| `ethos-sticky-notes` 🗒️ | 2.0.6 | native | Per-account notes and checklist tasks: search, pin, archive, due dates, reminders with browser push, and a collapsible right-edge desktop ribbon. |
| `ethos-subtitle-engine` 🎬 | 1.0.0 | engine | Local transcription of video to SRT subtitles using faster-whisper in a private venv. |
| `ethos-surveillance` 📹 | 2.0.9 | native | Surveillance Station for EthOS: live HLS wall, continuous or scheduled recording with retention, timeline playback and MP4 export, masked motion zone… |
| `ethos-sync` 🔁 | 1.0.4 | window 8384 | Keep folders in sync between this NAS, laptops, phones and other servers. Syncthing transfers directly between devices — no cloud account in the midd… |
| `ethos-torrent-engine` 🧲 | 1.1.1 | engine | Local torrent downloads for EthOS (no debrid): a private aria2c engine supervised over JSON-RPC on loopback. The EthOS core adds magnets/.torrent fil… |
| `ethos-twin` 🔗 | 0.2.2 | native | Active/passive HA pair with automatic failover monitoring for EthOS NAS. |
| `ethos-velvet` 🍑 | 1.1.0 | native | A private library for your personal 18+ video collection. Pick folders on the NAS and get single-eye thumbnails for VR/180° side-by-side files, a fra… |
| `ethos-video` 🎬 | 2.3.5 | native | Browse and watch the videos on your NAS: a cinema library with poster shelves, Continue Watching, Movies/Series, search and My List; HLS playback for… |
| `ethos-vpn` 🛡️ | 1.0.5 | native | A VPN endpoint on your NAS supporting WireGuard, OpenVPN and L2TP/IPsec: add a peer, download its configuration and import it into the client app on… |
| `grafana` 📈 | 1.3.2 | window 3010 | Dashboards for the metrics that already live on the NAS: point Grafana at InfluxDB (or Prometheus, SQL and other sources) and build graphs, alerts an… |
| `homeassistant` 🏠 | 1.0.6 | window 8123 | Open-source home automation hub: lights, switches, sensors, scenes and automations in one dashboard. Runs the official Home Assistant container (imag… |
| `influxdb` 📊 | 1.0.2 | window 8086 | Store metrics, sensor readings and events from your NAS, Home Assistant and other devices in a time-series database that lives on the NAS. InfluxDB 2… |
| `jellyfin` 🎬 | 1.0.4 | window 8094 | Free media server for your NAS: movies, series, music and photos with posters, subtitles and Chromecast. Hardware transcoding uses the NAS's Intel/AM… |
| `lidarr` 🎧 | 1.0.2 | window 8686 | Music library manager and downloader for artists and albums — monitors releases, talks to your download client and files everything into your music l… |
| `mail-server` ✉️ | 1.3.7 | native | Self-hosted mail for the NAS: docker-mailserver (Postfix/Dovecot SMTP + IMAPS) with Roundcube webmail, a setup wizard (domain, relay/presets, DNS, re… |
| `onlyoffice` 📄 | 1.0.1 | window 3095 | Online office suite for docs, sheets, slides with co-editing. Runs the official OnlyOffice Document Server container with read-only NAS shares, JWT s… |
| `open-webui` 💬 | 1.3.0 | window 8210 | A ChatGPT-style chat UI that lives on the NAS and talks to OpenAI-compatible models. Open WebUI 0.14.3 keeps users, conversation history, uploads and… |
| `overseerr` 🎞️ | 1.0.0 | window 5055 | Media request manager for Jellyfin/Plex — users request movies/shows, admins approve, and the system triggers download via Sonarr/Radarr. Runs the of… |
| `plex` ▶️ | 1.0.6 | window 32400 | Plex for the NAS: films, series, music and photos with rich metadata, apps on every TV and phone, and hardware transcoding on the host GPU (Intel/AMD… |
| `radarr` 🎬 | 1.0.0 | window 7878 | Movie library manager and downloader for movies — monitors releases, talks to your download client and files everything into your movie library. Runs… |
| `sonarr` 📺 | 1.0.1 | window 8989 | TV series library manager — monitors releases, talks to your download client and files episodes into your TV library. Runs the LinuxServer build (no… |
| `tailscale` 🔗 | 1.0.0 | native | Zero-config remote access for your NAS — join a Tailnet and reach the NAS and its LAN devices from anywhere without port forwarding, parity with Syno… |
| `task-scheduler` ⏰ | 1.0.2 | native | Browse and manage EthOS scheduled cron jobs: schedule with human description, next run, last result, run-now, and per-job execution history with outp… |
| `vaultwarden` 🔐 | 1.0.0 | window 8090 | Self-hosted password manager, Bitwarden-compatible. Web Vault UI, admin UI and persistent data folder. Official vaultwarden/server image. |
| `vmm` 🖥️ | 1.2.12 | native | Run Windows and Linux virtual machines on this NAS with hardware acceleration. Create a VM from an ISO or boot a ready-made system image such as the… |
| `webbrowser` 🧭 | 1.4.3 | window 8091 | A real Chromium browser inside an EthOS window, installable as a home-screen PWA on a phone. Pages render on the NAS and stream to whatever device yo… |
<!-- catalog:end -->

Every manifest declares the EthOS version it needs (`min_ethos_version`, enforced at install
time) and ships a Package Center icon (`<package-id>/icon.svg`) referenced by `icon_url`.

## Add this repository

In EthOS open **Package Center → Sources → Add source** and use:

- **URL:** `https://raw.githubusercontent.com/SyncHot/ethos-packages/main/index.json`
- **Trust:** Signed (pinned key)
- **Public key:**

```text
sXiL7v0droY2BVyttuDt0Bqq6jB7MpknylJo+/iavqE=
```

- **Key fingerprint:** `47254c572056ec99` — compare it out-of-band with the
  publisher before adding the source. The private key is never stored in this
  repository.

A pinned source verifies `index.json.sig` before reading the catalog, and every
manifest, compose file and package file is checked against its `sha256`.

After adding the source, open **Available**, select a package, and click
**Install**. Packages with `ui.mode: "native"` render their module directly in an
EthOS window and do not need an exposed port. The antivirus container binds its API
to `127.0.0.1:8092`; EthOS reaches it through an authenticated proxy.

Native UI packages require a **pinned, signed** source because their module runs
with the EthOS session. Only install them from publishers you trust.

The antivirus package runs ClamD as root **inside its container** so it can read
shares with `0660` permissions. The host shares are mounted read-only and the
container has no writable host bind. Settings, scan logs, quarantine copies and
schedule definitions live in the `antivirus-data` volume, so they survive
package updates.

## Repository layout

```text
index.json          generated catalog
index.json.sig      detached Ed25519 signature over index.json
repo.pub            public key (the matching private key is never committed)
compat/<epoch>/     immutable legacy archives for old EthOS cores (generated)
scripts/            repo tooling: compat_gen.py + vendored old-core validators
tests/              repo-level tests (compat archive guarantees)
docs/               maintainer documentation
<package-id>/
├── manifest.json
├── icon.svg        Package Center icon (icon_url)
└── …               package content (site/, docker-compose.yml, src/, …)
```

## Package icons

Package Center renders `icon_url` as an image in the catalog, installed list and
detail header; the emoji `icon` stays as the desktop-shortcut fallback.
The same `manifest.name` and `icon_url` are used by the package **window header
and taskbar**, so `name` must be the human-readable product name (not the package
id).

- Icon file: `<package-id>/icon.svg` — 256×256 viewBox, rounded-square
  background, no text, legible at 20 px.
- Manifest: `"icon_url": "https://raw.githubusercontent.com/SyncHot/ethos-packages/main/<package-id>/icon.svg"`
  and `"icon.svg"` in `files[]`.
- Bump `version`, rebuild and sign, or installed clients keep the old icon.

Details and a checklist: [`AGENTS.md`](AGENTS.md) and
[`.github/skills/package-icon/SKILL.md`](.github/skills/package-icon/SKILL.md).

## Light and dark themes

Every package UI supports both themes; EthOS keeps one appearance for the whole session and the
topbar toggle switches `<html class="light">` / `<html class="dark">` at runtime.

- Native modules (`ui.mode: "native"`) define light defaults on the package root and dark
  overrides under `:root.dark`, using CSS variables and `color-scheme`.
- Port/iframe UIs receive `?theme=light|dark` and fall back to `prefers-color-scheme`.
- No dark-only palettes or hard-coded surface/text colours.

Details and a checklist: [`.github/skills/package-theme/SKILL.md`](.github/skills/package-theme/SKILL.md).

## Window UIs and ports

A package with a web UI is embedded in an EthOS window by loading its own port, so the manifest
must state whether that port is reachable on your network and whether the app brings a login:

```json
"ui": { "mode": "window", "port": 3001, "path": "/", "expose": "lan", "auth": "package" }
```

`expose` is `loopback` (default) or `lan`; `auth` is `package` or `none` and is required for `lan`.
Package Center shows that in the detail dialog and asks for an explicit confirmation when a port
has no login. A service that writes to `/mnt` or `/media` should run as the NAS account
(`PUID: "${ETHOS_SERVICE_UID:-1000}"`) — EthOS passes `ETHOS_SERVICE_UID`/`ETHOS_SERVICE_GID` to
`docker compose`.

## Self-contained packages & dependency lifecycle

Every package is **self-contained**: its UI, service/engine, private venv/wheels, state and host
tools ship in this repository, and EthOS core stays thin — a package talks to core only through
documented generic APIs with the caller's JWT (`ctx.*` for native modules), never through
package-specific core code. A dependency on ethos-core is justified only when the operation is
security-owned (root helper, `path_scope`) or genuinely shared across packages.

Declared dependencies follow the package: **installing a package installs what it declared**
(`system_requires` host software via the root helper, `requires` package chains depth-first), and
**uninstalling removes what no other installed package needs** — refcounted host-software cleanup
(only what EthOS installed itself; hand-installed software and shared infrastructure like `docker`
are never touched), opt-in image/volume removal that skips images still in use, private venv
deleted with the package directory, and package state kept by default. Uninstalling a package
another installed package still `requires` is blocked until the dependents go.

Full rules and the install/uninstall matrix: **[`AGENTS.md`](AGENTS.md)** — *Self-contained package /
thin core* and *Dependency lifecycle (install / uninstall)*; core-side boundary policy:
`ethos-nas/docs/app-store.md` → “Thin core / self-contained packages”.

## Rebuilding and signing

The CLI lives in the EthOS NAS repository. `lint` enforces the catalog rules (pinned images,
`restart:`, `ui.expose`/`ui.auth`, README drift) and `readme` regenerates the table above.

```bash
cd ~/apps/compose/ethos-nas

# One-time key generation (keep the private key outside this repo)
.venv/bin/python scripts/ethos-pack keygen --out-dir ~/.ethos-pack/ethos-packages
cp ~/.ethos-pack/ethos-packages/repo.pub ~/apps/compose/ethos-packages/repo.pub

# After editing a package, regenerate the index and signature
.venv/bin/python scripts/ethos-pack build \
  --repo ~/apps/compose/ethos-packages \
  --base-url https://raw.githubusercontent.com/SyncHot/ethos-packages/main
.venv/bin/python scripts/ethos-pack readme --repo ~/apps/compose/ethos-packages
.venv/bin/python scripts/ethos-pack lint   --repo ~/apps/compose/ethos-packages
.venv/bin/python scripts/ethos-pack sign \
  --repo ~/apps/compose/ethos-packages \
  --key ~/.ethos-pack/ethos-packages/repo.key
.venv/bin/python scripts/ethos-pack verify \
  --repo ~/apps/compose/ethos-packages \
  --pub ~/.ethos-pack/ethos-packages/repo.pub
```

Bump `version` in the changed package's `manifest.json` before publishing so
Package Center offers an update.

## Legacy epochs (`compat/`)

Old EthOS cores (e.g. 2.0.x) read their catalog from this repository but only
understand their own era's schema, and every manifest URL points at the mutable
`main` branch. `scripts/compat_gen.py` derives per-epoch archives under
`compat/<epoch>/`: downgraded manifests whose URLs are pinned to an immutable
tag, plus a signed `index.json` validated by a byte-faithful copy of that
core's own validator. Packages the old core cannot honour (unknown
capabilities / `system_requires`) are excluded loudly, never silently
downgraded. Generated archives are immutable history — CI verifies
reproducibility (`compat_gen.py --check`). Full workflow and guarantees:
**[docs/compat-repository.md](docs/compat-repository.md)**.

## Maintainer workflow

Every non-trivial change in this repository follows a ticket-first flow: a Forgejo issue first
(`git.myserver.pl`, user `marcin`), claimed with `in-progress`, a QA gate (repo tests, plus the
QA VM level-1 gate and UI-first verification for runtime changes), then a commit referencing the
issue, a push to both remotes and a close with a linked `[QA]` follow-up ticket. Full rules:
**[`AGENTS.md`](AGENTS.md)** — section *Ticket workflow & QA (mandatory)*; worker/orchestrator
procedures live in the `work-issue` and `ticket-loop` skills.

## License

MIT
