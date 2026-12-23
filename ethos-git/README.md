# Forgejo

Self-hosted Git for your NAS: repositories, issues, pull requests, releases and a web editor,
reachable on your LAN or through the Domains package. Give the Code Editor and Git Diff apps a
remote to push to. Runs upstream `codeberg.org/forgejo/forgejo` (pinned 17.0.2) in an EthOS
package; the web UI opens in its own EthOS window — which forwards you to a browser tab.

- **Package id:** `ethos-git` · **Runtime:** compose · **UI:** window on `:3005` (browser tab)
- **Data:** repositories, LFS objects, attachments, the SQLite database and all configuration live
  in the `forgejo-data` named volume mounted at `/data` — no host bind, so no NAS share
  permissions are involved.
- **Host requirements:** Docker (installed automatically through Package Center when missing).
- **Network:** port 3005 (web UI) and port 2222 (Git over SSH) are reachable on the LAN. Forgejo
  has its own login — there is no EthOS authentication in front of these ports.

## What runs

The signed compose file pins `codeberg.org/forgejo/forgejo:17.0.2` — the exact bytes that run, so
an update never changes the image silently. The container (`ethos-git`) starts Forgejo's web server
on container port 3000 (published as host **3005**) and its OpenSSH server on container port 22
(published as host **2222**). Everything Forgejo writes — git repositories, LFS objects, upload
attachments, the SQLite database under `/data` — stays inside the `forgejo-data` volume.

## Ports and clone URLs

| Host port | Container port | Purpose |
|---|---|---|
| **3005** | 3000 | Web UI (own login) |
| **2222** | 22 | Git over SSH |

Port 3000 is a common default already taken on many hosts (other compose projects, dev servers),
which made the first install of earlier versions fail with “port is already allocated” — hence
3005. The SSH port avoids the NAS's own sshd on 22.

Clone URLs use the published SSH port:

```bash
git clone ssh://git@<nas>:2222/<user>/<repo>.git
git remote add origin ssh://git@<nas>:2222/<user>/<repo>.git
```

HTTP(S) clones work the same way through the web port (`http://<nas>:3005/<user>/<repo>.git`), or
through the Domains package if you proxy it.

## First run — installer and admin lock

The **first visit runs the Forgejo installer** with the SQLite database pre-filled from the compose
environment: pick your administrator account there. After that first setup the instance is locked —
only the administrator exists, and **self-registration is disabled**
(`FORGEJO__service__DISABLE_REGISTRATION=true`), so nobody else on your network can sign up. There
is no install dialog step: open the UI, create the admin, done. Because port 3005 is LAN-reachable,
treat that first administrator password as the key to all your repositories.

## Opening the UI — browser tab, not an embedded frame

Forgejo answers with `X-Frame-Options: SAMEORIGIN` and refuses to be framed, so the manifest
declares `ui.embed: false` (since 1.0.3) and EthOS shows an **“Open this UI in a browser tab”**
card with a working button instead of a blank iframe. That is expected — the page works normally in
a tab.

The browser tab does **not** receive a `?theme=` handoff from EthOS (the core adds that only for
embedded iframes). Forgejo uses its own theme setting (Account → Repository/Profile preferences),
falling back to your system's `prefers-color-scheme` — light or dark follows the OS by default.

## Resource guard

The container is capped so a busy Git server cannot starve the NAS:

| Limit | Value |
|---|---|
| Memory | 1 GB (`mem_limit`) |
| CPU | 1.0 core (`cpus`) |
| Processes | 256 (`pids_limit`) |
| Container logs | 10 MB × 3 files (`json-file`, 30 MB max) |

Forgejo with SQLite idles around 300–600 MB RSS; 1 GB leaves headroom for git operations. If you
serve large repositories or heavy CI-like workloads, raise the memory limit in the package's
`docker-compose.yml`.

## SSH note — keep `START_SSH_SERVER` off

The Forgejo image already runs OpenSSH through its s6 service on container port 22 (published as
2222). The `FORGEJO__server__SSH_PORT=2222` setting only shapes the clone URLs Forgejo prints.
Do **not** set `START_SSH_SERVER=true`: it starts a second SSH server that cannot bind :22, the
container exits with “bind: address already in use” and crash-loops (this was the 1.0.2 bug; the
Domains proxy then answered 502).

## Updates and uninstall

Package updates keep the `forgejo-data` volume — Forgejo starts again with the same repositories,
users and settings. Uninstalling stops and removes the container; Package Center asks separately
whether the data volume should be deleted, so your repositories survive a reinstall unless you
confirm the cleanup.

## Changelog

- **1.0.4** — resource caps: 1 GB memory, 1.0 CPU and 256 PIDs plus rotated json-file logs (10 MB × 3),
  so a busy Git server cannot starve the NAS.
- **1.0.3** — the Git window no longer shows an empty pane: Forgejo refuses to be framed
  (`X-Frame-Options: SAMEORIGIN`), so the manifest declares `ui.embed: false` and EthOS shows an
  “Open this UI in a browser tab” card with a working button.
- **1.0.2** — fixed a crash loop right after install: the image already runs OpenSSH on container
  port 22, and `START_SSH_SERVER=true` started a second SSH server that failed to bind and kept
  restarting (the Domains proxy then answered 502).
- **1.0.1** — the web UI moved to host port 3005; port 3000 is taken by many other compose
  projects, which made the first install fail with “port is already allocated”.
- **1.0.0** — first release: Forgejo 17.0.2 pinned, SQLite in a package volume, web UI on port 3000
  and SSH on 2222 (so it never collides with the NAS sshd). The first visit runs the installer with
  the database pre-filled; create the administrator account there. Self-registration is disabled.