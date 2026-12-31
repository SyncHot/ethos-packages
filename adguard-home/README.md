# AdGuard Home — DNS + ad-blocking + local names

Official AdGuard Home image providing network-wide ad blocking, DNS statistics and local hostname rewrites.

## What runs

| Container | Role | Ports |
|---|---|---|
| `ethos-adguard-home` | AdGuard Home DNS + web UI | DNS `5353/tcp+udp` → `53`, UI `8112/tcp` → `80`, wizard `8113/tcp` → `3000` |

Config and work data live in two named volumes: `adguard-conf` and `adguard-work`.

## Resource guard

Docker caps the container to avoid starving the NAS:

- Memory 256 MB, CPU 1.0, PIDs 256
- Logs `json-file` `max-size: 10m` `max-file: 3`

## Notes

- DNS is published on host port 5353 to avoid collision with systemd-resolved on 53.
- Complete the initial setup wizard at `http://<nas>:8113` before using the dashboard at `http://<nas>:8112`.
- Local name rewrites and ad-blocking filters are configured in the AdGuard Home web UI.

## DNS state messages

The AdGuard Home web UI shows the current DNS server state:
- **Running** — DNS is listening on port 5353 and resolving queries.
- **Stopped** — container is stopped or DNS service is down; check EthOS Logs for errors.
- **Starting** — container is initializing; wait for healthcheck to pass.

If the UI shows “DNS not responding”, verify that port 5353 is free on the host (`ss -ltnp | grep 5353`) and that no other DNS service (systemd-resolved, dnsmasq) is bound to it.

## Port conflict warnings

- **Host port 5353** — used for DNS TCP/UDP. If systemd-resolved is active on port 53, AdGuard Home will not conflict; if another service binds 5353, the container will fail to start and EthOS will emit a notification.
- **Web UI ports 8112/8113** — chosen to avoid common dev servers (3000, 8080, 9000). If these ports are already in use, Docker will refuse to start the container and Package Center will show an error.

## Configuration documentation

- **Upstream DNS** — set in Settings → DNS → Upstream DNS servers. Recommended: `1.1.1.1`, `8.8.8.8` or your ISP DNS.
- **Ad-blocking filters** — Settings → Filtering → Enable DNS-based ad blocking, then add filter lists (e.g., AdGuard Base, EasyList).
- **Local hostname rewrites** — Settings → DNS → Local DNS cache → Add custom DNS entry for NAS hostname (e.g., `nas.local` → `192.168.50.215`).
- **Statistics** — Dashboard → Query log shows recent DNS queries; use it to verify blocking and local name resolution.