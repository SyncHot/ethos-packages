# Audiobookshelf

Server-grade audiobook and podcast library with position sync, multi-user support and metadata covers. Runs the **official** `ghcr.io/advplyr/audiobookshelf:3.0.1` container (pinned) in an EthOS package; the web UI opens in a browser tab on host port **8185**.

## First run — set a login

Audiobookshelf ships with a setup wizard. Create a root user on first access and enable authentication for regular accounts before leaving it on the LAN.

## What you get

- **Config in a folder you choose.** Installed → Settings → data folder; it survives updates and a reinstall. It holds the database, library metadata and user accounts.
- **Read-only library mounts** from `/mnt` and `/media` (mapped to `/audiobooks` and `/podcasts` inside the container), so the service can scan and stream files without writing to the shares.
- **Metadata covers** are generated from embedded tags and the library scan; the config folder stores the cache.
- Web UI and API on host port **8185** (`ui.expose: lan`, `auth: package`). If 8185 is already in use, EthOS remaps the host side to a free port and records it in the package detail dialog.

## Setting it up

1. Open the Audiobookshelf UI via Package Center.
2. Finish the setup wizard and create a root user.
3. In Settings → Library, add library folders that point to the mounted audiobook/podcast paths (e.g. `/audiobooks` for `/mnt` content and `/podcasts` for `/media` content).
4. Enable multi-user and permissions as needed.
5. Scan the library; position sync works per user account.

## Notes and limits

- The container runs as the EthOS service user (`PUID`/`PGID`) so files it writes under `/config` stay owned by the NAS account.
- `/mnt` and `/media` are mounted read-only; Audiobookshelf never writes to the shares.
- Health probe is `/healthcheck` inside the container.

## Changelog

- **1.0.0** — first release: Audiobookshelf 3.0.1, config folder that survives updates, read-only `/mnt` and `/media` mounts, healthcheck, CPU/memory caps.