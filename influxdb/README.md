# InfluxDB

A time-series database for metrics, sensor readings and events, running on the NAS. A Package Center
app: InfluxDB OSS 2.10.1 in Docker, its web UI and HTTP API on port 8086, and a native EthOS window
that embeds the UI.

- **Package id:** `influxdb` · **Runtime:** compose · **UI:** window on `:8086`
- **Data:** `influxdb-data` volume (`/var/lib/influxdb2`) and `influxdb-config`
  (`/etc/influxdb2`), both named Docker volumes that survive updates.
- **Host requirements:** Docker (installed automatically through Package Center when missing).
- **Network:** port 8086 is reachable on the LAN. InfluxDB has **no login until the first-visit
  onboarding completes** — during that window anyone on the LAN can open the UI and claim the
  administrator account, so finish onboarding right after installing and set a strong password.
  API tokens are created there too.

## First visit

> **Open-window warning:** until the onboarding below completes, InfluxDB has no login at all — the
> setup form is open, not locked. Any device on the LAN that reaches `http://<nas-ip>:8086` first can
> complete the form and claim the administrator account. Finish onboarding immediately after
> installing; if you cannot do it right away, do not expose the package to the LAN.

Open the **InfluxDB** window (or `http://<nas-ip>:8086`) and complete the onboarding form:

1. Create the administrator user and password.
2. Pick an organisation name (for example `home`).
3. Create the first bucket (for example `home_assistant`) and choose its retention period.
4. Copy the generated **API token** — clients use it instead of a password.

The token is shown again under **Data → API Tokens**. A token with all-access rights can write to
every bucket; create narrower tokens per client when you need to.

Nothing is pre-seeded: a fresh install has no users, so the only way in is this setup form — which
is exactly why the first person to reach it wins (see the warning above). The
package files are public and signed, which is why no credentials live in them.

## Home Assistant

In Home Assistant open **Settings → Devices & services → Add integration → InfluxDB** and fill in:

| Field | Value |
|---|---|
| URL | `http://<nas-ip>:8086` |
| Organisation | the organisation created during onboarding |
| Bucket | the bucket for sensor history |
| API token | the token copied during onboarding |
| Verify SSL | off (plain HTTP on the LAN) |

Home Assistant writes a point per state change; use the bucket's retention period to bound disk use
(for example 90 days for raw sensor data). The same token works for Telegraf, Grafana or any
InfluxDB 2.x client.

## Retention, tasks and dashboards

Everything is managed in the UI: buckets and retention under **Data → Buckets**, Flux queries under
**Data Explorer**, downsampling or alerting under **Tasks**, and charts under **Dashboards**.

## Resource guard

The container is deliberately capped so a bad query or a large import cannot take the NAS down:

| Limit | Value |
|---|---|
| Memory | 2 GB (`mem_limit`) |
| CPU | 1.5 cores (`cpus`) |
| Processes | 256 (`pids_limit`) |
| Container logs | 10 MB × 3 files (`json-file`, 30 MB max) |

A home telemetry workload fits comfortably. If you keep years of high-cardinality data, raise the
memory limit in the package's `docker-compose.yml`; the caps protect the host and are not an
InfluxDB setting.

## Backups

`influx backup` walks the data directory; run it inside the container and copy the archive out.
Export your API token first — `INFLUX_TOKEN` is not set in the container environment:

```bash
docker exec -e INFLUX_TOKEN ethos-influxdb sh -c 'influx backup /tmp/influx-backup --token "$INFLUX_TOKEN" --host http://127.0.0.1:8086'
docker cp ethos-influxdb:/tmp/influx-backup ./influx-backup
```

Create a dedicated read-only token for backups if you prefer. A stopped container can also be
archived with any Docker volume backup tool; keep the two volumes together.

## Updates and uninstall

Package updates keep both volumes. Uninstalling stops and removes the container; Package Center asks
separately whether the volumes and images should be deleted, so the data survives a reinstall unless
you confirm the cleanup.

## Limits

- One node: InfluxDB OSS has no clustering. For a single NAS that is the normal setup.
- The UI is embedded over HTTP. If EthOS itself is served over HTTPS, the browser blocks the
  embedded page; use the window's **Open in new tab** button.
- Version 2.x is the current line with Flux and the built-in UI; InfluxDB 3 Core is a different
  product with a SQL-first API and is not what this package runs.
