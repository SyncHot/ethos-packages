# Home Assistant

Open-source home automation hub for the NAS — lights, switches, sensors, scenes, dashboards and
automations in one place. Runs the **official** Home Assistant container
(`ghcr.io/home-assistant/home-assistant:2026.11.2`, pinned since 1.0.1) in an EthOS package; the
web UI opens in a browser tab (Home Assistant refuses to be framed).

## What you get

- **Config in a folder you choose.** Installed → Settings → data folder; it survives updates and a
  reinstall (unless you tick “delete package data” on uninstall). It holds `configuration.yaml`,
  `.storage`, the SQLite recorder (`home-assistant_v2.db`), custom components and themes.
- **First-run onboarding.** Open `http://<nas>:8123`, create the owner account, then add devices and
  automations. Home Assistant has its own login — no EthOS SSO.

  > **Open-window warning:** until the first-run onboarding completes, Home Assistant has **no login at
  > all** — the setup form is open, not locked. Any device on the LAN that reaches
  > `http://<nas-ip>:8123` first can complete it and claim the administrator account. Finish
  > onboarding immediately after installing; if you cannot do it right away, do not expose the
  > package to the LAN.
- Web UI and API on host port **8123** (`ui.expose: lan`). If 8123 is already in use, EthOS
  remaps the host side to a free port and records it in the package detail dialog.
- **Reach other EthOS packages** through `host.docker.internal` (for example the InfluxDB package or
  an MQTT broker on the NAS) — no hardcoded IPs needed.

## Notes and limits (bridge network, no host access)

The EthOS compose policy does not allow `network_mode: host`, `privileged` or `devices`, so this
package is a standard, IP-based install:

- **No automatic device discovery** (SSDP/mDNS/Zeroconf/DHCP). Add integrations by IP address or
  through an MQTT broker.
- **No USB Z-Wave / Zigbee / Bluetooth dongles or serial ports.** Use IP integrations or keep the
  dongle on a separate bridge container that talks to HA over MQTT/HTTP.
- Some cloud/streaming features that rely on host-level mDNS reflection (for example Google Cast
  discovery) may not find devices automatically.
- SQLite is the default recorder; there is no bundled PostgreSQL.
- The port has **no EthOS login**: Home Assistant authenticates its own users — but **not until the
  first-run onboarding completes**. During that window anyone on the LAN can claim the administrator
  account (see the warning above), so finish onboarding right after installing. Keep the NAS on a
  trusted network and do not forward port 8123 from the internet.
- **Do not run alongside a manual `homeassistant` Compose stack.** This package's Compose project is
  named `homeassistant` (the package id), the same name Docker Compose gives a stack started from a
  `homeassistant/` folder. Two stacks with that name share the `homeassistant_default` network, and
  uninstalling this package removes it — which would disconnect the other stack's containers. Stop
  and remove the old stack before installing this package on the same host.

## Backups
EthOS packages backups (`type: "packages"`) rsync this package's data folder as the `ethos-nas`
service user. **The container runs as root** — the official Home Assistant image does not honour
`PUID`/`PGID` (a LinuxServer.io convention; live-verified on the QA VM, ethos-packages#94) — so
everything it writes under `/config`, above all `.storage` (every integration, automation and the
owner account), is **root-owned**. The backup still reads it because EthOS grants a default ACL on
the package data folder at install time, which keeps `.storage` readable by `ethos-nas`.
A compose `user:` was tested and rejected: it works on a fresh install but breaks existing
installs, whose root-owned config files the non-root EthOS service cannot chown.

**Installs whose data folder predates the ACL** (or where `.storage` ended up `0700`) are not
readable by the backup service: `rsync` exits 23 and the package is **skipped** from the
packages backup instead of failing the whole run. Grant the service user read access once, after
the first start:
```bash
sudo setfacl -m u:ethos-nas:rX <data folder>
```
The mask is what blocks access — if `getfacl` shows `user:ethos-nas:rwx #effective:---`, widen it
with `sudo setfacl -m m::rX <data folder>`. Never "fix" this with a group chmod: on an ACL'd
directory the group bits are the mask, and `chmod g-w` strips the service user's access.
Sub-folders Home Assistant created with `0700` before the ACL existed need the same entry
(`sudo setfacl -R -m u:ethos-nas:rX <data folder>`), or re-create them after the ACL is in place.
Verify with `sudo -u ethos-nas test -r <data folder>/.storage && echo ok`, then run a packages
backup and check the history row for homeassistant. Because the container runs as root, **all**
files it creates stay root-owned — the folder ACL (above) is what keeps them backup-readable,
so re-apply it if a data folder is ever recreated without EthOS's install-time ACL.

## Changelog

- **1.0.6** — docs correction: the image does not honour `PUID`/`PGID` (container runs as root);
  backups read `.storage` via the EthOS data-folder ACL, not via env vars. Compose comments and
  this README corrected; compose `user:` tested and rejected (breaks existing installs) (#94).
- **1.0.3** — install-dialog caveat: Home Assistant has no login until the first-run onboarding
  completes, so anyone on the LAN can claim the administrator account during that window (audit #34 F1).
- **1.0.2** — Backups section: how to make the root-owned `config/.storage` readable by the
  packages backup service (`setfacl` remedy, mask gotcha); compose-level identity fix tracked in
  ethos-packages#85.
- **1.0.1** — image pinned to `2026.11.2`, catalog icon added.
- **1.0.0** — first release: official `ghcr.io/home-assistant/home-assistant:stable`, config folder
  that survives updates, SQLite recorder, LAN UI on port 8123.
