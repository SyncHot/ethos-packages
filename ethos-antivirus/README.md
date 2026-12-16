# EthOS AntiVirus

ClamAV scanner for the NAS: full/quick/custom scans of `/home`, `/mnt` and `/media`, a
quarantine, completed-scan history and a scheduled scan.

- **Package id:** `ethos-antivirus` · **Runtime:** compose · **UI:** native (window)
- **Container:** ClamD + a small Python API bound to `127.0.0.1:8092`; the UI reaches it only
  through EthOS's authenticated `/api/packages/ethos-antivirus/proxy/…`.
- **Host mounts:** `/home`, `/mnt`, `/media` are mounted **read-only** under `/scan`.
- **State:** the `antivirus-data` named volume (settings, quarantine copies, scan history,
  schedule). Uninstall keeps the volume by design.

The scanner runs as root *inside* the container so it can read `0660` shares; the host mounts stay
read-only. Do not expose port 8092 to the LAN — it is loopback-only.

Scans report through the shared EthOS progress panel; diagnostics go to the unified Logs app
(`pkg:ethos-antivirus`), never to a package-local log file.

## Resource caps (bounded exception)

Both containers are resource-capped (`mem_limit`, `cpus`, `pids_limit`, rotated json-file logs).
The ClamD container is capped at **2 GB** — a deliberate, bounded exception per the repository
hard rule: ClamAV keeps its signature database resident in RAM (typically ~1–1.5 GB RSS with the
full daily + main databases) plus per-scan buffers, so it genuinely needs more than the 256–512 MB
other packages use. 2 GB is the tightest cap that still completes a full scan of a typical share
tree; if a workload ever exceeds it, the container is OOM-killed **inside its own cgroup** and
restarted by `restart: unless-stopped` instead of exhausting the NAS host (the failure mode this
cap exists to prevent). The control-plane container is capped at 256 MB — it only walks trees and
forwards scan requests to ClamD.

## Development

`manifest.json` + `docker-compose.yml` + `server/app.py` + `frontend/app.js` (native module
exporting `render(container, ctx)`). Bump `version`, prepend `changelog`, then rebuild/sign the
repository with `ethos-pack` as described in the main README.
