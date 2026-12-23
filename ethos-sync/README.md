# Syncthing

Keep folders in sync between this NAS, laptops, phones and other servers. Syncthing transfers
files directly between devices — no cloud account in the middle — and the shared folders are your
real shares under `/mnt` and `/media`. Runs upstream `syncthing/syncthing` (pinned 2.1.7) in an
EthOS package; the web GUI opens in its own EthOS window.

- **Package id:** `ethos-sync` · **Runtime:** compose · **UI:** window on `:8384`
- **Data:** configuration lives in the `sync-config` named volume; synced files live in your own
  folders under `/mnt` and `/media` — the only two trees the package bind-mounts.
- **Host requirements:** Docker (installed automatically through Package Center when missing).
- **Network:** port 8384 (GUI) is reachable on the LAN, plus the sync protocol on 22000 tcp/udp and
  local discovery on 21027/udp. Syncthing has its own login.

## First run — set a GUI username and password

The EthOS window opens `http://<nas>:8384` with **no EthOS authentication in front of it** — the
port is LAN-reachable by design, so the very first thing to do is protect the GUI:

1. Open **Actions → Settings** (the gear icon).
2. Under **GUI**, set a **Username** and **Password**.
3. **Save**. Syncthing asks you to sign in again; from then on the GUI requires those credentials.

Until you do this, anyone on your network can open the GUI and add or change sync folders. If you
lose the password, reset it from the NAS shell:

```bash
docker exec ethos-sync syncthing --gui-password=<new>   # or edit the config via the volume
```

The GUI answers with `X-Frame-Options: SAMEORIGIN`, so EthOS shows an **“Open this UI in a browser
tab”** card instead of embedding it — that is expected, the page works normally in a tab.

## Sync your folders

Syncthing can only see the two trees the package bind-mounts — `/mnt` and `/media`:

1. In the GUI, **Add Folder**, give it a label and pick a path **under `/mnt` or `/media`**
   (for example `/mnt/SharedDrive/Documents`). A path outside those trees will not exist inside
   the container and cannot be synced.
2. On each other device run Syncthing (desktop app, Android/iOS app) and **share** that folder with
   it: copy the device ID from the NAS GUI (**Actions → Show ID**) into the other device, or scan
   the QR code.
3. Accept the share on the other side and pick a local path there. Files then sync directly between
   the devices — the NAS does not need to stay online for two other devices to talk to each other.

Folders added on other devices appear here automatically; you accept or reject them in the same way.

## Ownership, data and backups

- **Service identity.** Syncthing runs with the EthOS service uid/gid (`PUID`/`PGID` from
  `ETHOS_SERVICE_UID/GID`, `UMASK 0002`), so files it creates or updates on `/mnt` and `/media`
  stay editable by EthOS, the Files app and share users — synced files never end up root-owned.
- **Config volume.** Device IDs, folder definitions and the TLS certificate live in the
  `sync-config` named volume; they survive package updates and container restarts. The volume is
  covered by EthOS package backups (docker volume tar), so a backup/restore keeps your device
  pairing intact.
- **Synced files are yours.** They live on your shares, not in the package — an uninstall never
  touches them. Deleting the `sync-config` volume (Package Center asks separately on uninstall)
  only forgets the Syncthing configuration, not the synced data.

## Resource guard

The container is capped so a heavy sync burst cannot take the NAS down:

| Limit | Value |
|---|---|
| Memory | 1 GB (`mem_limit`) |
| CPU | 1.0 core (`cpus`) |
| Processes | 128 (`pids_limit`) |
| Container logs | 10 MB × 3 files (`json-file`, 30 MB max) |

Typical NAS use stays under 500 MB; raise the memory limit in the package's `docker-compose.yml`
only if you sync very many or very large folders.

## Updates and uninstall

Package updates keep the `sync-config` volume — Syncthing starts again with the same device IDs,
folders and shares. Uninstalling stops and removes the container; Package Center asks separately
whether the config volume should be deleted, so your pairing survives a reinstall unless you
confirm the cleanup. Synced files under `/mnt` and `/media` are never removed by an uninstall.

## Changelog

- **1.0.4** — resource-capped (1 GB memory, CPU and PID limits plus rotated json-file logs) so sync
  bursts stay bounded.
- **1.0.3** — the Syncthing window no longer shows an empty pane: the GUI answers with
  `X-Frame-Options: SAMEORIGIN` and refuses to be framed, so the manifest declares
  `ui.embed: false` and EthOS shows an “Open this UI in a browser tab” card instead of a blank
  iframe. The GUI itself is unchanged (port 8384, your own login).
- **1.0.2** — shorter release notes in Package Center (no behaviour change).
- **1.0.1** — Syncthing runs with the NAS service uid/gid, so synced files stay editable by EthOS
  and share users; the healthcheck uses `/rest/noauth/health`.
- **1.0.0** — first release: Syncthing 2.1.7 pinned, a config volume that survives updates, `/mnt`
  and `/media` mounted read-write for syncing, the sync protocol on 22000 tcp/udp and local
  discovery on 21027/udp. The GUI listens on port 8384; set a GUI username and password on the
  first visit.
