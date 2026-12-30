# Sonarr

TV series library manager for the NAS — monitors shows, asks your download client for episodes and files everything into your TV library. Runs the **LinuxServer** build (`lscr.io/linuxserver/sonarr:4.0.20.3014-ls11`) in an EthOS package, because the Sonarr project publishes **no official Docker image** (its own docs list third-party builds only). The web UI opens in an EthOS window.

## First run — set a login

Sonarr starts with authentication **disabled**. Open the window, finish the setup wizard and choose **Forms** authentication with a username and password before you leave it on the LAN. The port has no EthOS login: Sonarr's own users are the only protection (the API itself always needs the API key from Settings → General).

## What you get

- **Config in a folder you choose.** Installed → Settings → data folder; it survives updates and a reinstall (unless you tick “delete package data” on uninstall). It holds the database, indexers, download clients and logs.
- **The real shares, writable** at `/media/mnt` (for example `/media/mnt/SharedDrive/media/tv`), so Sonarr can import finished downloads into your TV root. It runs as the EthOS account (`PUID`/`PGID`), so it has exactly the access the NAS itself already has — and because imports land on the same disk, Sonarr **hardlinks** instead of copying (instant, no double space).
- `/home` and `/media` are mounted **read-only** (`/media/home`, `/media/media`): browsing a user home or the legacy nested mount cannot modify anything.
- Web UI and API on host port **8989** (`ui.expose: lan`). If 8989 is already in use, EthOS remaps the host side to a free port and records it in the package detail dialog.
- Files it writes are group-writable (`UMASK=002`), so other NAS accounts and the media servers can still edit them.

## Setting it up

1. **Root folders** (Settings → Media Management) — point at the TV root inside the share, e.g. `/media/mnt/SharedDrive/media/tv`. Keep one root; Sonarr sorts `Series/Season`.
2. **Download client** (Settings → Download Clients) — any client on the LAN (qBittorrent, Debian `rdtclient`, SABnzbd…). Its completed-downloads folder must be mounted **at the same path** in Sonarr, otherwise imports fail — either give the client the same `/media/mnt/...` mount or add a *Remote path mapping*.
3. **Aurral / Jellyfin / Plex** (optional) — library readers can point at the same TV root read-only through their own `/media/mnt` mount, so nothing else needs to change.

## Notes and limits

- **No vendor image.** There is no official `sonarr/sonarr` container; the LinuxServer build is used so updates, PUID/PGID and the s6 init are well understood. Pin/update through a new package version.
- **LinuxServer exception approved** — no official image exists; note added per AGENTS.md.
- **No host networking** (EthOS policy). Indexers and download clients are reached over the LAN by IP/hostname; nothing in Sonarr needs host networking.
- `curl` in this image is used for the `/ping` health probe, so a wedged container shows up in Packages instead of looking “running”.
- The series it downloads is only as good as your indexers and download client — the package ships none and adds no accounts.

## Changelog

- **1.0.0** — first release: Sonarr 4.0.20.3014 (LinuxServer build), config folder that survives updates, writable `/mnt` for imports with PUID/PGID and `UMASK=002`, `/media/home` + `/media/media` read-only, `/ping` health probe.