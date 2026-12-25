# Backup Vault (`ethos-backup-vault`)

Receiver side for backups sent by another EthOS — the Synology *Hyper Backup
Vault* equivalent for EthOS. **backup-manager** on the source NAS creates
versioned generations (`snapshots/<timestamp>/manifest.json` + `data/…`, see
`docs/backup.md` in ethos-nas); this package indexes the generations delivered
into a vault directory, quick-verifies their completeness and restores a chosen
generation into a folder under `/mnt` or `/media`.

## Requirements

- **`rsync`** must be available on the EthOS host (it is not declared via
  `system_requires` — the closed registry does not list it; on a standard
  EthOS install it is present). If it is missing, `/health` reports
  `"rsync": false` and restores fail with a clear error.
- A **vault directory** inside `/mnt` or `/media` (e.g. `/mnt/backups`) that
  receives the generations — typically an SSH/rsync target of a backup-manager
  schedule on another EthOS (`remote` replication) or a shared folder mounted
  from it.
- The EthOS service account must be able to **read** the vault and **write**
  the restore targets.

## Features

- **Generation index** — every `snapshots/<timestamp>/manifest.json` under the
  vault root is listed newest first with set name, created time, size, file
  count and a completeness verdict:
  - `complete` — manifest status `complete`/`legacy` and `data/` present;
    restorable.
  - `incomplete` — manifest says the run did not finish, or `data/` is
    missing; **not restorable**.
  - `corrupt` — `manifest.json` unreadable or not a JSON object; **not
    restorable**.
- **Quick verify** — compares the manifest's `files_total` / `size_bytes`
  against a walk of `data/` (count + size only; no full `rsync -c` checksum
  pass in v1). Results land in the operation history as `ok` / `differs` /
  `error`.
- **Restore** — copies `<generation>/data/` into a chosen folder with
  `rsync -aHA`:
  - *merge* (default) keeps extra files already in the target;
  - *exact* adds `--delete` so the target matches the backup exactly.
  The generation itself is never touched, and a target inside the vault (or
  inside the generation's own set directory) is rejected.
- **Operation history** — verify/restore results (newest first, capped at 100)
  with sanitized error summaries.
- Native light/dark UI in the shared package shell; empty/loading/error states;
  mobile layout below 780 px.

## Security model

- The vault directory and every restore target must **realpath inside `/mnt`
  or `/media`** — `..` traversal, symlinks out of the roots and anything else
  is rejected with a 400.
- Generation ids are relative paths validated against the vault root; a
  symlinked generation directory (or any parent component) is refused, so a
  planted link can never point a restore at data outside the vault.
- `rsync` runs as an argument list — never through a shell.
- The package handles no credentials; error summaries are sanitized and no
  secrets are logged.
- The Package Center proxy for this package is **admin-only** (no
  `user_access`): a vault holds other people's backup data.

## Limitations (v1)

- Quick verify only — no deep `rsync -c` checksum pass, no Docker volume/image
  archive verification, no package-payload restore orchestration (restore
  copies the `data/` payload; Docker/package payloads need the source-side
  backup-manager tooling).
- No encryption/decryption, deduplication or manifest editing — the vault only
  reads what backup-manager wrote.
- Transport (SSH/rsync delivery of the generations) is out of scope: use a
  backup-manager `remote` schedule or ethos-replication to get files here.

## API (via the authenticated package proxy)

All endpoints live under `/api/packages/ethos-backup-vault/proxy/api/vault`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | liveness + version + vault/rsync probe |
| GET/PUT | `/settings` | read/set the vault directory |
| GET | `/generations` | list generations with completeness verdicts |
| GET | `/generations/<id>` | one generation + manifest summary |
| POST | `/generations/<id>/verify` | quick verify (manifest vs. `data/`) |
| POST | `/restore` | restore `{generation, target, mode}` |
| GET | `/history` | operation history (newest first) |