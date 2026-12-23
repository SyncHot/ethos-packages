# Samba & NFS Shares

Create and edit Samba shares and NFS exports without touching `smb.conf` or `/etc/exports` by hand.
The core `/api/shares` endpoints own config validation, service reload, account administration, ACL
validation, and NFS export management; the package ships the UI only.

- **Package id:** `ethos-shares` · **Runtime:** files · **UI:** native (window)
- **Host dependencies:** `system_requires: ["samba", "nfs-kernel-server"]` — EthOS installs them
  through the root helper and removes them on uninstall when no other package needs it. Missing
  dependencies are shown in the window and dependent actions are disabled; the NFS view offers a
  one-click **Install NFS server** (`POST /api/shares/nfs/install-server`).
- **Themes:** light and dark; no hard-coded text colours.
- **Pickers:** Browse uses `ctx.pickFolder` restricted to `/home`, `/mnt`, and `/media`; the path
  field remains editable.
- **Accounts:** Set/reset or remove Samba credentials for existing Linux users. Linux accounts are
  never created or deleted by this package.
- **Existing EthOS hosts:** After updating the EthOS core, rerun
  `sudo bash setup_scripts/setup_service.sh` once to install the Samba account helper.
- **Access rules:** Configure read-only and read/write users or groups, plus create/directory masks.
- **NFS exports:** List EthOS-managed exports, add/edit/delete them (path + comma-separated clients,
  optionally with `(options)`), toggle enabled/disabled, all through `/api/shares/nfs*`. The core
  renders the EthOS block of `/etc/exports`, validates before writing, and applies with `exportfs -r`.

## Development

`frontend/app-shell.js` exports `render(container, ctx)`. Bump `version`, prepend `changelog`, then
rebuild/sign with `ethos-pack`.
