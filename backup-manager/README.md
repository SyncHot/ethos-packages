# EthOS Backup Manager

Versioned backups for folders and Docker Compose projects, shipped as a native
EthOS Package Center app.

- **Dated generations** — every run is a point-in-time snapshot built with
  `rsync --link-dest`, so unchanged files are hardlinks (cheap incrementals).
- **Snapshot plans with per-plan retention** — every backup schedule is a
  standalone snapshot plan (source path + cron interval + retention
  `keep_last` / `keep_daily` / `keep_weekly` / `keep_monthly`), created under
  *Schedules* → *+ New backup* and persisted in the EthOS backup store, so a
  plan survives a restart. The core scheduler fires each plan on its cron
  (missed runs are caught up once after startup) and creates a new dated
  generation visible in the *Restore* list; pruning keeps the newest
  generation plus the configured daily/weekly/monthly buckets (default
  7 daily / 4 weekly / 6 monthly) and only prunes after a newer complete
  generation exists.
- **Enable / disable a plan** — every schedule row carries a *Disable* /
  *Enable* toggle: a disabled plan stops firing on its cron but keeps its
  path, cron and retention in the store (and can still be snapshotted on
  demand with *Run*). Editing a plan never silently re-enables it.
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
- **Replication status & alerts** — the *Replication* view answers “is the
  backup current and does the target still have space?”: per schedule it shows
  the age of the last generation, the verify result (`ok` / `failed` /
  `differs` / `never`), the offsite replication result (`success` / `failed` /
  `disabled`) and free space on the destination. Alert thresholds (max
  generation age in days, min free space in GB) are configurable in the view;
  a breach is recorded once per day per schedule in the panel's *Alert history*
  and pushed to the global Notification Center (`ctx.notifications.emit`,
  `kind: warning`). *Copy status JSON* exports the computed status object
  for monitors/debugging.
- **SSH snapshot replication** — replicate any dated generation to a remote NAS
  over `rsync`/SSH (the DSM *Snapshot Replication* / QNAP *HBS* offsite step).
  Configure SSH targets under *Replication* → *SSH replication targets* (host,
  port, user, remote path, private key) and press *Replicate…* on a generation
  in the *Restore* view. The target receives a directory named after the
  generation (`<remote_path>/<generation>/`); connection failures retry up to 3
  times with backoff and are recorded as `failed` with the message and attempt
  count — the source is never touched. After a successful transfer sha256
  manifests are compared local-vs-remote and the `ok` / `mismatch` result is
  stored in the run status (*SSH replication runs*). The service runs inside the
  package (`server/main.py`, loopback `127.0.0.1:8109`, reached through the
  authenticated package proxy — no core changes); the private key is stored with
  mode `0600` under the package data directory, never returned by the API and
  never passed on a command line. Password auth is not supported (key-only,
  `BatchMode=yes`).
- **Snapshot browser & single-file restore** — the DSM *File Station snapshot
  browser* step: in the *Restore* view press *Browse…* on any generation to
  walk its file tree read-only (folders first, size and modified time per row,
  paginated for large directories) and press *Restore* on a single file to copy
  it back to its current path — with a confirmation showing the exact target
  path. The restore is an atomic copy (never a hardlink, mode and mtimes
  preserved), so editing the restored file can never touch the snapshot, and no
  other generation is ever modified. Available for folder backups; docker and
  package payloads keep using the full restore wizard. Endpoints: `GET
  /api/snapshots/files` and `POST /api/snapshots/restore-file` on the same
  loopback service (reached through the authenticated package proxy).

### Status JSON for monitors

The panel is a pure view over the core backup API — a monitor (for example the
`:8090` health dashboard) can poll the identical fields without this package:

| Panel field | Endpoint · field |
|---|---|
| Last generation / finished | `GET /api/backup/history` → newest `kind=backup` entry: `generation`, `finished_at` |
| Age | derived from `finished_at` (or `GET /api/backup/schedules` → `last_run_at`) |
| Verify result | history entry `verify.status` (`ok`/`failed`/`differs`; empty = never) |
| Replication result | history entry `remote_status` (`success`/`failed`/`disabled`) |
| Target free space / online | `GET /api/backup/overview` → `targets[].free_bytes`, `targets[].online` |
| Last success (summary) | `GET /api/backup/overview` → `summary.last_success_at` |

All endpoints are admin-only (`Authorization: Bearer <jwt>`), same as the app.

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
- `rclone` only for offsite copies: declared as an optional `system_requires`
  dependency, so Package Center installs it automatically when Backup Manager is
  installed or updated on a host with the `ethos-system-deps` helper. Configure
  remotes as the service user, for example
  `sudo -u ethos-nas rclone config`, or point `ETHOS_RCLONE_CONFIG` at a config
  file. Credentials never travel through the EthOS API.
- `rsync` and the OpenSSH client (`ssh`) for SSH snapshot replication:
  `openssh-client` is declared in `system_requires`, so Package Center installs
  it automatically with the package (and removes it with the last package that
  needs it). `/health` of the replication service reports `"rsync": false` /
  `"ssh": false` when one is missing, and a run that cannot start names the
  missing tool in its error. The target must accept
  the stored key (public half in the account's `authorized_keys`).

## Uninstalling the app

The backup engine and schedules live in EthOS core. Removing this package only
removes the window and desktop icon — scheduled backups keep running. Reinstall
the package to get the UI back.

## Security notes

### SSH keys
Private keys for SSH replication targets are stored **inside the package data
directory** — `<ETHOS_PACKAGE_DATA_DIR>/ssh-keys/<target>.pem` (directory mode
0700, files 0600) — so the EthOS package lifecycle owns them (#447): uninstall
removes the data dir together with the keys, and a fresh install can always
create the directory as the service user. On first start the service drains two
legacy locations into it: the pre-1.2.5 hardcoded
`/var/lib/ethos/backup-manager/ssh-keys` and the even older `<STATE_DIR>/keys`.
A legacy directory that cannot be read (e.g. root-owned) is logged and its keys
must be re-pasted through the UI — `has_key` then shows false and the target
prompts for a key. Key create/rotate/delete actions are recorded in
`replication.json` under `key_audit` with user and timestamp.

**Backup-scope note:** because the keys now live under the package data dir, a
full backup of the EthOS data directory includes the key material (0600). Protect
such backups accordingly — this is the documented trade-off of the
self-containment boundary (#447 reverses the 1.2.4 “outside backup scope” choice).

### Per-plan encryption
The UI now offers an *Encryption key* field per backup schedule. The key is stored
locally in the package state (`encryption_keys.json`) and displayed as a tag
`encrypted` in the Schedules list. Full AES-256 generation encryption requires core
engine support; this release prepares the UI and key storage only.

## Development

`frontend/app.js` is a self-contained ES module exporting
`render(container, ctx)`. It uses `ctx.apiFetch`, `ctx.pickFolder`,
`ctx.modal`, `ctx.progress` and `ctx.escape`; there are no relative imports
because EthOS loads the module from a blob URL.
`server/main.py` is the SSH replication + snapshot browser service (stdlib only,
`runtime: venv`, loopback port 8109): targets + on-demand generation replication
with sha256 verification, plus the read-only generation file browser and
single-file restore (`/api/snapshots/files`, `/api/snapshots/restore-file`). It
is reached through `/api/packages/backup-manager/proxy/api/...` and tested
offline (rsync/ssh mocked) with
`python3 -m unittest tests.test_backup_manager_replication tests.test_backup_manager_browse -v`.
