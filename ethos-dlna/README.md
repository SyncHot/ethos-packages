# DLNA Server (Gerbera)

DLNA/UPnP media server for the LAN — streams the NAS media library to TVs, AV receivers and phone
apps that only speak DLNA. Runs upstream [Gerbera](https://gerbera.io) (pinned 3.3.0) in an EthOS
package. This closes the gap the Jellyfin and Plex packages document: EthOS forbids `network_mode:
host`, so those servers cannot do SSDP discovery or DLNA at all — a dedicated DLNA server can.

## What you get

- **Library from the shares.** `/home`, `/mnt` and `/media` are mounted **read-only** under
  `/content` (`/content/home`, `/content/mnt`, `/content/media`). Gerbera auto-scans
  `/mnt/content` (the image's default), so everything below those roots is indexed on first start —
  no library setup needed.
- **Config in a folder you choose.** Installed → Settings → data folder; `config.xml` and the SQLite
  database live there and survive updates and reinstalls (unless you tick "delete package data" on
  uninstall).
- **Web UI + media transport** on host port **49494** (`ui.expose: lan`, no login — see
  "Security" below). Gerbera serves both its web UI and the DLNA HTTP content over this single port.
- **Service identity.** The container runs with `PUID`/`PGID` set to the EthOS service uid/gid, so
  it reads the shares with exactly the permissions EthOS uses for file operations.
- **AirPlay audio receiver.** `shairport-sync` (5.9-classic) runs in a separate container with `network_mode: host`
  for AirPlay discovery, binds `/dev/snd` for audio output and requires the NAS to have a sound device
  (ALSA/PulseAudio). If no audio device is available, playback will fail silently — check container logs
  for "ALSA device not found" errors. Host network is required for mDNS/RAOP discovery; this is the only
  service in the package that uses host networking.

## Discovery limitation — read this first

UPnP/DLNA clients find servers via **SSDP**, which is UDP multicast on port 1900. EthOS packages run
in Docker **bridge** networks and EthOS policy forbids `network_mode: host` (and macvlan would need
host network configuration EthOS does not manage). **The Docker bridge does not forward multicast,
so SSDP auto-discovery cannot reach LAN clients from this container.** Your TV will not "see" the
server automatically.

Two ways around it:

1. **Add the server by address (works everywhere).** Most DLNA/UPnP clients let you add a manual
   server or content directory by URL.

   **First, tell EthOS the address clients will use.** The install dialog asks for a required
   **server address** — your NAS IP or hostname (e.g. `192.168.1.50`; no `http://`, no port).
   Gerbera runs on the Docker bridge with a private IP that LAN clients cannot reach, and it checks
   each request's `Host` header and builds its content URLs from a configured *virtual URL*. On first
   start the package writes this setting into Gerbera's config (`gerbera_config.sh`), so requests
   carrying `Host: <your-nas-address>` are accepted and the media URLs point at the NAS. **Without it
   the web UI and DLNA clients are rejected** — this one field is what makes the manual path work.

   Then point the client at that same address:

   ```
   http://<nas-ip>:49494
   ```

   Gerbera's root answers with its UPnP description, and the media tree is browsable from there.
   Examples: VLC → *Universal Plug'n'UP* needs discovery, but *Local Network → Network Share* or a
   manual UPnP/URL source works; many TV apps (Kodi, XMLV, VidOn, F17, "files by DLNA"-style apps)
   have an "add server / add NAS by IP" option — enter the address above.

2. **Use a client that accepts a direct URL.** Gerbera also serves plain HTTP content URLs; any
   client that can open `http://<nas-ip>:49494/...` (browser, VLC's network stream, a file manager)
   can play the library even without UPnP at all.

If your router supports it and you truly need multicast discovery, the only EthOS-sanctioned path
would be an operator-managed macvlan/ipvlan network — deliberately **out of scope** for this
package (it changes host networking configuration, which EthOS owns). The manual-address path above
covers the normal living-room case.

## Why Gerbera (software decision)

The ticket asked to evaluate Gerbera / miniDLNA / ushare and record the choice:

- **Gerbera — chosen.** Actively maintained (v3.3.0, Sep 2026), C++/lightweight, official
  multi-arch Docker image (`gerbera/gerbera`, amd64/arm64/armv7), built-in web UI for management,
  SQLite database, transcoding variants available, active upstream. Runs fine as a plain bridge
  service; only discovery needs the workaround above.
- **miniDLNA — rejected.** Effectively unmaintained (last release 2018, deprecated in Debian); no
  official container image; web UI absent.
- **ushare — rejected.** Dead upstream (last release ~2011), no container, minimal feature set.

Gerbera is the only one of the three that is maintained, containerized and manageable — the choice
is not close.

## Security notes

- **The web UI has no login.** Gerbera's account feature exists but is disabled by default and this
  package ships the stock image behaviour; the manifest therefore declares `ui.auth: "none"` — a
  conscious decision, shown in the install dialog. Keep the NAS on a trusted network and **do not
  forward port 49494 from the internet**.
- **Blast radius is small:** the media mounts are read-only (Gerbera cannot modify your files), and
  even a reconfiguration through the UI can only re-share what is already mounted read-only.
- The container is capped at 512 MB / 1 CPU / 512 pids with rotated logs; a runaway scan cannot take
  the NAS down.

## Setup walkthrough

1. Install **DLNA Server** from Package Center (it declares `docker`; EthOS installs the engine if
   missing). When asked, pick a data folder for the config and enter your **NAS address** (IP or
   hostname, e.g. `192.168.1.50`) as the server address — it is what DLNA clients will use and is
   required for LAN access (see "Discovery limitation").
2. Wait for the first start: Gerbera generates `config.xml`, creates its database and scans
   `/content` (your `/home`, `/mnt`, `/media` trees). Large libraries take a few minutes; progress is
   visible in the web UI once it answers.
3. Open the package window (or browse to `http://<nas-ip>:49494`) — the Gerbera web UI shows the
   indexed content under *Content*. Use it to browse, rescan (*Control → Recursively add/refresh*) or
   adjust what is shared.
4. On your TV/receiver/phone app, add the server by address: `http://<nas-ip>:49494` (see
   "Discovery limitation" above). The library appears as media categories (Video/Audio/Image).

## Notes and limits

- Gerbera listens on port **49494** inside the container (upstream requires > 49152); EthOS publishes
  the same number on the host. If 49494 is taken on your NAS, EthOS remaps the published side
  automatically and the package record shows the effective port.
- Files the service user cannot read (other users' `0600` files) are skipped by the scan — DLNA only
  exposes what EthOS itself may read.
- Transcoding: this package ships the stock image (no ffmpeg/vlc). Devices that can play a file's
  codec natively (most TVs: H.264/H.265, MP3/AAC, JPEG) stream directly; for exotic formats use the
  `-transcoding` image variant in a future release or play via a client that decodes locally.
- The server address is written into `config.xml` on **first start** (the config hook runs once). To
  change it later, update the setting and either delete the package data folder (a fresh config is
  generated on next start) or edit `<data-folder>/config.xml` by hand, then restart the container.
- Changelog lives in `manifest.json`; releases follow the repo's build → sign → verify ritual.
