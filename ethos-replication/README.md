# Shared Folder Sync (`ethos-replication`)

One-way replication of a NAS folder to another machine over SSH — the DSM
*Shared Folder Sync* / QNAP *HBS folder sync* equivalent for EthOS.

Pick a folder under `/mnt` or `/media`, point it at a second NAS (host, port,
user, remote path, SSH private key), give it a cron schedule, and EthOS mirrors
it with `rsync -aHA --delete` on every tick. No versioning, no snapshots — for
that use **backup-manager**; for two-way device sync use **ethos-sync**.

## Requirements

- **`rsync` and OpenSSH client (`ssh`, `ssh-keygen`)**: `openssh-client` is
  declared in `system_requires`, so Package Center installs it automatically
  with the package (and removes it with the last package that needs it).
  `rsync` ships in the EthOS core baseline. If one is missing, `/health`
  reports `"rsync": false` / `"ssh": false` and a job that cannot start fails
  with a clear error naming the missing tool.
- **SSH key access to the target.** Paste the *private* key into the job form;
  it is stored under the package data directory as `keys/<job>.pem` with mode
  `0600`, is never returned by the API, never logged and never passed on a
  command line (only its path reaches `ssh -i`). The public half must be in the
  target account's `authorized_keys`.
- **Password authentication is deliberately not supported.** `ssh` runs with
  `BatchMode=yes`, so it can never prompt for a password, and the API has no
  password field at all. Key-only auth keeps credentials out of argv, logs and
  the store by construction.
- The EthOS service account must be able to **read** the source folder and the
  target must accept the key.

## Features

- **Jobs**: name, source (`/mnt`/`/media` only — realpath-validated, no
  traversal), SSH target (host, port, user, remote path), 5-field cron,
  optional `--exclude` patterns, dry-run toggle, enable/disable.
- **Run now** with an optional dry run; a second parallel run of the same job
  is rejected (`409`) — one run per job at a time.
- **Scheduler**: built-in asyncio loop (no system cron), fires each job when
  its cron expression matches the current minute.
- **History**: the last 20 runs per job with status (`ok`/`error`), start time,
  duration, transferred size/file count from `rsync --stats`, and a short
  sanitized error message (key paths replaced, credential-looking fragments
  redacted). A failed target never touches the source — `--delete` applies to
  the remote side only.
- **Native UI** in the EthOS window shell: light/dark tokens, empty/error/
  success states, mobile layout, run history panel per job.

## Limitations

- **One-way only.** The target is overwritten to match the source
  (`--delete`); files that exist only on the target are removed. There is no
  merge, no conflict handling and no versioning.
- **No auto-discovery** of targets — enter the host manually (peer discovery
  from `/api/network/peers` may be wired in later).
- **Admin-only.** The Package Center proxy is admin-only for this package (no
  `user_access`): every signed-in account can open the window, but only admins
  can call the API.
- **Loopback service.** The server binds `127.0.0.1:8101` and is reached only
  through the authenticated `/api/packages/ethos-replication/proxy/` endpoint;
  the port is not published to the LAN.
- Remote paths must not contain spaces or `..`; hostnames/IPv4 and users are
  validated against conservative charsets (everything ends up inside an
  rsync/ssh argument list — never a shell string).

## Data layout

Under the package data directory (`ETHOS_PACKAGE_DATA_DIR`):

```text
jobs.json          # job definitions + bounded run history (corrupt files are
                   # quarantined as jobs.json.corrupt-<stamp>, not overwritten)
keys/<job>.pem     # SSH private keys, mode 0600, never exposed via the API
```

Uninstalling the package keeps these files by design (same policy as every
EthOS package); delete them manually if you want a clean slate.

## API

All endpoints live under `/api/replication` on the loopback service and are
reached through the package proxy: `GET/POST /jobs`, `GET/PUT/DELETE
/jobs/<id>`, `POST /jobs/<id>/run`, `GET /jobs/<id>/history`, `GET /health`.

## Security notes

- Source paths are resolved with `realpath` and must stay inside `/mnt` or
  `/media`; symlinks that escape the roots are rejected.
- rsync is spawned as an argument list (`shell=True` is never used); host,
  user, remote path and exclude patterns are validated before they reach it.
- SSH runs with `IdentitiesOnly=yes`, `BatchMode=yes` and
  `StrictHostKeyChecking=accept-new` (the target's host key is recorded on
  first contact; a later key change makes the run fail loudly).
- Run errors are stored as ≤300-char sanitized summaries; request bodies with
  credentials are never logged.
