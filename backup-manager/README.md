# EthOS Backup Manager

Versioned backups for folders and Docker Compose projects, shipped as a native
EthOS Package Center app.

- **Dated generations** — every run is a point-in-time snapshot built with
  `rsync --link-dest`, so unchanged files are hardlinks (cheap incrementals).
- **GFS retention** — default 7 daily / 4 weekly / 6 monthly, pruned only after
  a newer complete generation exists.
- **Completion manifest + verify** — a killed run never looks complete; quick
  (size/mtime) verify runs after each backup, deep (checksum) verify on demand.
- **Queue and cancel** — one operation at a time, additional runs are queued,
  and the UI can cancel the running job.
- **Restore wizard** — pick a generation, restore in place (with an automatic
  pre-restore snapshot) or into another folder, merge or exact.
- **Docker Compose** — discovers every running compose project under the chosen
  folder and snapshots the project config, named volumes and images.
- **Offsite** — optional `rclone` mirror of the newest generation with a
  30-day versioned history on the remote.
- **Pre-update points** — every package update snapshots the old version's
  config/compose before the swap (hardlink copy + record, up to 5 per package,
  oldest pruned). Overview → *Pre-update points* lists them and rolls a package
  back to any point: the service is stopped, the snapshotted app directory and
  record restored, then started again. Package data (`packages/data/<id>`) is
  never part of a point and never touched by a rollback.

## Scope — what is not backed up

Backup Manager snapshots only the folders you add as backup destinations plus
any Docker Compose projects it discovers there (config, named volumes, images).
Two important EthOS areas are **not** in that default scope:

- **Package data directories.** Every package that declares `data` gets its own
  state folder under `<DATA_DIR>/packages/data/<package-id>` — for example
  sticky-notes boards, kanban boards, the books library or the photos-ml cache.
  These live in EthOS core state, not in a user folder, so they are never picked
  up automatically.
- **EthOS core state.** `<DATA_DIR>` (the `ETHOS_DATA_DIR` of the `ethos-nas`
  service) holds users/JWT settings, sharing grants, notifications, logs and the
  package registry. A restore from a Backup Manager generation will not bring
  this state back.

To include them, add each path explicitly as a backup folder in the app's folder
picker (e.g. `<DATA_DIR>/packages/data` for all package data, or a single
package folder, and `<DATA_DIR>` itself for core state). Note that `<DATA_DIR>`
is never user-facing in the Files app — use the picker/admin path access. Backing
up core state while the service runs is not crash-consistent; stop `ethos-nas`
(or accept a point-in-time snapshot) for a coherent restore.

## Requirements

- EthOS NAS with Backup Manager API v2 (`GET /api/backup/meta`). The app shows
  "Update EthOS" on older cores.
- Admin account: the backup API is admin-only.
- Docker Engine only for compose-project schedules.
- `rclone` (installed by `setup_scripts/install.sh`) only for offsite copies.
  Configure remotes as the service user, for example
  `sudo -u ethos-nas rclone config`, or point `ETHOS_RCLONE_CONFIG` at a config
  file. Credentials never travel through the EthOS API.

## Uninstalling the app

The backup engine and schedules live in EthOS core. Removing this package only
removes the window and desktop icon — scheduled backups keep running. Reinstall
the package to get the UI back.

## Development

`frontend/app.js` is a self-contained ES module exporting
`render(container, ctx)`. It uses `ctx.apiFetch`, `ctx.pickFolder`,
`ctx.modal`, `ctx.progress` and `ctx.escape`; there are no relative imports
because EthOS loads the module from a blob URL.
