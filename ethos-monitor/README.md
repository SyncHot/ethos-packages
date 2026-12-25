# Uptime Monitor

Watch the things a NAS is supposed to keep alive — web apps, routers, printers, cameras and other
servers. Runs upstream [Uptime Kuma](https://uptime.kuma.pet) (pinned 2.5.12) in an EthOS package:
HTTP, TCP, DNS and ICMP monitors on a schedule, response-time history, and alerts by email,
Telegram, Discord, ntfy or webhook.

- **Package id:** `ethos-monitor` · **Runtime:** compose · **UI:** window on `:3091` (own login)
- **Host requirements:** Docker (installed automatically through Package Center when missing).

## Ports

| Host port | Container port | Purpose |
|---|---|---|
| **3091** | 3001 | Web UI — Uptime Kuma's own login, created on the first visit |

Port 3001 is a common default already taken on many hosts (compose projects, dev servers), so the
UI listens on 3091 since 1.0.1; the container itself still serves on 3001. There is no EthOS
authentication in front of this port — treat the first-visit administrator password as the key to
the instance.

## Data

Monitors, history and notification settings live in the `uptime-data` named volume mounted at
`/app/data` (SQLite) — no host bind, so no NAS share permissions are involved, and the data
survives package updates. The container is resource-capped: 768 MB memory, 1.0 CPU, 256 PIDs,
rotated json-file logs (10 MiB × 3).

## Health

- **EthOS healthcheck:** `GET http://<nas>:3091/` (manifest `healthcheck`).
- **Container healthcheck:** a Node probe inside the image; any HTTP answer < 400 counts as healthy,
  including the 302 of the first-visit setup wizard, so a fresh install reports healthy.

## First run and embedding

The first visit runs Uptime Kuma's setup wizard — create the administrator account there; the
instance is then locked to that account. The EthOS window frames the UI thanks to
`UPTIME_KUMA_DISABLE_FRAME_SAMEORIGIN=1` (Kuma's own official opt-out, set in the signed compose
file); without it Kuma 2.5.12 sends `X-Frame-Options: SAMEORIGIN` and the embedded window would be
blank after setup (#125).

## Update / rollback

Update through **Package Center** — the pinned image and the volume keep monitors and history
across updates. There is no automatic downgrade path yet; a rollback runbook is planned in
ethos-packages#211 (until then, recovery means manual git archaeology plus re-signing the repo
index by the key holder).

## Known limitations

- Alerts go through Uptime Kuma's own notification integrations — not the EthOS Notification
  Center.
- The UI keeps its own display theme and does not follow the EthOS light/dark toggle.
