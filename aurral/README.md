# Aurral

Self-hosted music server for the NAS — discovery based on your listening history, automatic
playlists/flows, downloads with a built-in fallback downloader, and playback in the browser or
Subsonic apps. Runs the **official** Aurral container (`ghcr.io/lklynet/aurral:3.5.2`, MIT) in an
EthOS package; the web UI opens in a browser tab.

## What you get

- **One data folder you choose.** Installed → Settings → data folder; it survives updates and a
  reinstall (unless you tick “delete package data” on uninstall). It holds the database, settings,
  users and jobs.
- **Downloads and the Library** live inside that same folder, at
  `downloads/aurral` (Aurral's default Library path `/config/downloads/aurral`) — one folder to back
  up or move. Put it on a big share if the collection grows: change the data folder under
  **Installed → Settings**, or pick another Library path under
  **Settings → Library → Library folder**.
- **Existing NAS music, read-only.** `/home`, `/mnt` and `/media` are mounted at `/media/home`,
  `/media/mnt` and `/media/media`. Add them under **Settings → Library → Read-only folders** and
  Aurral plays them directly without downloading a second copy. “Browse folders” already offers
  `/config/downloads`, `/media/home`, `/media/mnt` and `/media/media`.
- Web UI and API on host port **3092** (`ui.expose: lan`, Aurral's own login). The container still
  listens on 3001 internally; 3092 was chosen because 3001 collides with dev servers. If 3092 is
  ever taken, EthOS remaps the host side to a free port and records it in the package detail dialog.
- The container runs as the EthOS service account (`PUID`/`PGID`), so downloads and library scans
  stay readable by the NAS and its accounts. The shares are mounted read-only, so Aurral never
  modifies them.
- Health is probed with the app's own `/api/health` (the image has no curl/wget; the probe uses its
  bundled Node runtime), so a wedged container shows up in Packages instead of looking “running”.

## Notes and limits

- **First run no longer needs Lidarr.** The 2.10.0 setup wizard hard-required a reachable Lidarr
  (no skip on “Connect Lidarr”), so users without one could not reach the main UI. Upstream made
  Lidarr optional in **2.11.0** (PR lklynet/aurral#925) and removed Lidarr mode entirely later;
  this package pins **3.5.2**, where onboarding completes without it (#302 / audit F-02 of #301).
  Note the 3.x line drops Last.fm support and Navidrome/Plex/Jellyfin playlist sync (it writes M3U
  files under `_playlists/` instead) — neither affects the package compose/env.
- **No host networking** (EthOS policy). Aurral is a web app, so nothing is lost; point the browser
  or Subsonic apps at `http://<nas>:3092`.
- The port has **no EthOS login**: Aurral authenticates its own users (local, SSO/OIDC). Keep the
  NAS on a trusted network and do not forward port 3092 from the internet.
- Aurral's optional paid add-on (“Aurral Connect”) and any cloud login are entirely the operator's
  choice; the package installs the MIT, self-hosted container only.

## Changelog

- **1.2.0** — container bumped 2.10.0 → **3.5.2**: first-run onboarding completes without Lidarr
  (optional since upstream 2.11.0; #302, audit F-02 of #301). 3.x drops Last.fm and external
  playlist sync (M3U files instead); no compose/env changes required.
- **1.1.0** — Web UI moved from host port 3001 to **3092**: 3001 collides with dev servers and was
  silently remapped on hosts where it is taken (#1). The container still listens on 3001 internally.
- **1.0.0** — first release: official Aurral container 2.10.0, config folder that survives updates,
  library + downloads inside the data folder, read-only NAS music shares, `/api/health` probe.
