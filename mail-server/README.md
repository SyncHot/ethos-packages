# EthOS Mail Server

Self-hosted mail: [docker-mailserver](https://docker-mailserver.github.io/docker-mailserver/)
(SMTP 25/465/587, IMAPS 993) + Roundcube webmail, a read-only mailbox directory API and a native
EthOS window.

## Ports

| What | Host port | Notes |
|---|---|---|
| SMTP / SUBMISSION / SMTPS | 25 / 465 / 587 | published for mail clients |
| IMAPS | 993 | published for mail clients |
| Webmail (Roundcube) | **8200** | `${MAIL_WEBMAIL_PORT:-8200}` — configurable; the API and window report the remapped port |
| Package API + EthOS window | 8097 | loopback only, reached through the EthOS package proxy |

The webmail default was **8096 until 1.0.2** — that is `ethos-music-engine`'s catalog port — and
**8110 in 1.0.3** — that port can be taken by the core's dynamic remap of a `venv` package (on the
reference NAS `ethos-photos-ml` remapped `8104 → 8110`), which made a fresh install fail with
`Port 8110 is already used` (ethos-packages#177). The default is now **8200**, above the package
remap window. If 8200 is taken on your host, set `MAIL_WEBMAIL_PORT` in the package `.env` (see
`files/config.env.example`) and restart the package; check a port with
`ss -ltnp 'sport = :8200'`.

## Configuration

Copy `files/config.env.example` to `.env` in the package directory and adjust:

- `MAIL_HOSTNAME` / `MAIL_DOMAIN` — FQDN and primary domain (defaults `mail.ethos.lan` / `ethos.lan`).
- `MAIL_WEBMAIL_PORT` — webmail host port (default `8200`).
- `MAIL_ADMIN_EMAIL` / `MAIL_ADMIN_PASSWORD` — first account provisioned at install time; when left
  empty a random password is generated for `admin@<MAIL_DOMAIN>` and shown once in the EthOS window.

Further mailboxes are created after the first start:

```sh
docker exec ethos-mail setup email add alice@example.com 'strong-password'
docker exec ethos-mail setup email list
```

The EthOS window lists every mailbox it finds in the mail config volume; it never writes account
files itself.

## Changelog

- **1.0.4** — webmail default host port moved 8110 → 8200: 8110 can be taken by the core's dynamic
  port remap (`ethos-photos-ml` was remapped `8104 → 8110` on the reference NAS), so mail-server
  install failed with `Port 8110 is already used` (ethos-packages#177).
- **1.0.3** — webmail default host port moved 8096 → 8110 (collision with `ethos-music-engine`,
  ethos-packages#142).
- **1.0.2** — one-shot `mail-init` provisions the first account before Dovecot starts.
- **1.0.1** — webmail host port configurable via `MAIL_WEBMAIL_PORT`.
- **1.0.0** — first release.
