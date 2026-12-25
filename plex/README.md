# Plex Media Server

Plex for the NAS — films, series, music and photos with rich metadata, apps on every TV and phone,
and hardware transcoding on the host GPU. Runs the **official** `plexinc/pms-docker` container
(pinned) in an EthOS package; the web UI opens in a browser tab on host port **32400**.

## Backups

EthOS packages backups (`type: "packages"`) rsync this package's data folder as the `ethos-nas`
service user. **The container may run as root** — the official Plex image does not document
`PUID`/`PGID` support (same situation as homeassistant, ethos-packages#94) — so files it writes
under `/config` can be **root-owned**. The backup still reads them because EthOS grants a default
ACL on the package data folder at install time. A compose `user:` was tested and rejected for
homeassistant (#94): it works on a fresh install but breaks existing installs, whose root-owned
config files the non-root EthOS service cannot chown.

**Installs whose data folder predates the ACL** (or where Plex created a sub-folder with `0700`)
are not readable by the backup service: `rsync` exits 23 and the package is **skipped** from the
packages backup instead of failing the whole run. Grant the service user read access once, after
the first start:

```bash
sudo setfacl -m u:ethos-nas:rX <data folder>
```

The mask is what blocks access — if `getfacl` shows `user:ethos-nas:rwx #effective:---`, widen it
with `sudo setfacl -m m::rX <data folder>`. Never "fix" this with a group chmod: on an ACL'd
directory the group bits are the mask, and `chmod g-w` strips the service user's access.
Sub-folders created with `0700` before the ACL existed need the same entry
(`sudo setfacl -R -m u:ethos-nas:rX <data folder>`), or re-create them after the ACL is in place.
Verify with `sudo -u ethos-nas test -r <data folder> && echo ok`, then run a packages backup and
check the history row for plex. Because the container may run as root, files it creates can stay
root-owned — the folder ACL (above) is what keeps them backup-readable, so re-apply it if a data
folder is ever recreated without EthOS's install-time ACL.

## Changelog

- **1.0.6** — documented the backup identity: compose `PUID`/`PGID` markers (recognised by
  `ethos-pack lint`, not documented by the image) and this README's Backups section with the
  `setfacl` remedy, so the packages backup can read the data folder (audit #160, ethos-packages#206).
- **1.0.5** — the claim-token setting is a masked password field.
- **1.0.4** — install-dialog caveat: the bundled `ALLOWED_NETWORKS` default allows LAN access
  without a Plex login until the server is claimed.
- **1.0.3** — catalog icon moved to the 256 px package-icon template.
- **1.0.2** — `ALLOWED_NETWORKS` setting, transcode scratch on its own volume, claim-token
  walkthrough.
- **1.0.1** — the icon ships in `files[]`.
- **1.0.0** — first release: Plex Media Server 1.43.5, data folder that survives updates,
  read-only media, VAAPI/QuickSync via `/dev/dri` and NVENC.
