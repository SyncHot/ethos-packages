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