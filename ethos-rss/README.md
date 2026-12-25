# FreshRSS

A news reader that lives on the NAS and keeps your feeds, read state and stars in one place
instead of in a phone app's silo. Runs upstream [FreshRSS](https://freshrss.org) (pinned 1.30.4)
in an EthOS package: it fetches RSS/Atom feeds on its own schedule and gives every device the same
unread list.

- **Package id:** `ethos-rss` · **Runtime:** compose · **UI:** browser tab (see below)
- **Host requirements:** Docker (installed automatically through Package Center when missing).
- **Network:** needs outbound internet access to fetch feeds.

## Ports

| Host port | Container port | Purpose |
|---|---|---|
| **8085** | 80 | Web UI — own login, created by the first-visit installer |

Port 8080 is claimed by many dev servers, so the UI listens on 8085 since 1.0.1; the container
itself still serves on 80. There is no EthOS authentication in front of this port — treat the
first-visit administrator password as the key to the instance.

## Data

The SQLite database, feed cache, user state and configuration live in the `rss-data` named volume
mounted at `/var/www/FreshRSS/data`; third-party extensions live in `rss-extensions`
(`/var/www/FreshRSS/extensions`). No host bind, so no NAS share permissions are involved, and both
volumes survive package updates. The container is resource-capped: 512 MB memory, 1.0 CPU, 128
PIDs, rotated json-file logs (10 MiB × 3).

## Health

- **EthOS healthcheck:** `GET http://<nas>:8085/i/` (manifest `healthcheck`).
- **Container healthcheck:** a PHP probe inside the image (`php:apache` always has PHP); any HTTP
  answer counts as healthy.

## Opening the UI — browser tab, not an embedded frame

FreshRSS sends `Content-Security-Policy: frame-ancestors 'none'` and refuses to be framed, so the
manifest declares `ui.embed: false` (since 1.0.2) and EthOS shows an **“Open this UI in a browser
tab”** card with a working button instead of a blank iframe. That is by design — the page works
normally in a tab.

## First run

The first visit runs FreshRSS's installer — create the administrator account there, then add your
feeds. FreshRSS keeps its own display theme that does not follow the EthOS light/dark toggle; set
it under FreshRSS Settings → Display.

## Update / rollback

Update through **Package Center** — the pinned image and the volumes keep feeds and read state
across updates. There is no automatic downgrade path yet; a rollback runbook is planned in
ethos-packages#211 (until then, recovery means manual git archaeology plus re-signing the repo
index by the key holder).
