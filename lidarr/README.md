# Lidarr

Music library manager for the NAS — monitors artists and albums, asks your download client for
releases and files everything into the music library. Runs the **LinuxServer** build
(`lscr.io/linuxserver/lidarr:3.1.6.5079-ls50`) in an EthOS package, because the Lidarr project
publishes **no vendor image** (its own docs list third-party builds only). The web UI opens in an
EthOS window.

## First run — set a login

Lidarr starts with authentication **disabled**. Open the window, finish the setup wizard and choose
**Forms** authentication with a username and password before you leave it on the LAN. The port has
no EthOS login: Lidarr's own users are the only protection (the API itself always needs the API key
from Settings → General).

## What you get

- **Config in a folder you choose.** Installed → Settings → data folder; it survives updates and a
  reinstall (unless you tick “delete package data” on uninstall). It holds the database, indexers,
  download clients and logs.
- **The real shares, writable** at `/media/mnt` (for example `/media/mnt/SharedDrive`), so Lidarr can
  import finished downloads into your music root. It runs as the EthOS account (`PUID`/`PGID`), so it
  has exactly the access the NAS itself already has — and because imports land on the same disk,
  Lidarr **hardlinks** instead of copying (instant, no double space).
- `/home` and `/media` are mounted **read-only** (`/media/home`, `/media/media`): browsing a user
  home or the legacy nested mount cannot modify anything.
- Web UI and API on host port **8686** (`ui.expose: lan`). If 8686 is already in use, EthOS remaps
  the host side to a free port and records it in the package detail dialog.
- Files it writes are group-writable (`UMASK=002`), so other NAS accounts and the media servers can
  still edit them.

## Setting it up

1. **Root folders** (Settings → Media Management) — point at the music root inside the share, e.g.
   `/media/mnt/SharedDrive/media/music`. Keep one root; Lidarr sorts `Artist/Album` inside it.
2. **Download client** (Settings → Download Clients) — any client on the LAN (qBittorrent, Debian
   `rdtclient`, SABnzbd…). Its completed-downloads folder must be mounted **at the same path** in
   Lidarr, otherwise imports fail — either give the client the same `/media/mnt/...` mount or add a
   *Remote path mapping*.
3. **Aurral** (optional) — Aurral's Settings → Integrations accepts a Lidarr URL + API key, so
   “request this artist/album” in Aurral lands here.
4. **Jellyfin / Plex / Aurral** read the same library read-only through their own `/media/mnt` mount,
   so nothing else needs to change.

## Notes and limits

- **No vendor image.** There is no official `lidarr/lidarr` container; the LinuxServer build is used
  so updates, PUID/PGID and the s6 init are well understood. Pin/update through a new package version.
- **No host networking** (EthOS policy). Indexers and download clients are reached over the LAN by
  IP/hostname; nothing in Lidarr needs host networking.
- `curl` in this image is used for the `/ping` health probe, so a wedged container shows up in
  Packages instead of looking “running”.
- The music it downloads is only as good as your indexers and download client — the package ships
  none and adds no accounts.

## Changelog

- **1.0.2** — install-dialog caveat: Lidarr starts with authentication disabled until the first-run
  wizard completes, so the LAN port has no login during that window.
- **1.0.1** — catalog icon (256 px package-icon template) so the Package Center does not fall back
  to the emoji.
- **1.0.0** — first release: Lidarr 3.1.6 (LinuxServer build), config folder that survives updates,
  writable `/mnt` for imports with PUID/PGID and `UMASK=002`, `/media/home` + `/media/media`
  read-only, `/ping` health probe.
