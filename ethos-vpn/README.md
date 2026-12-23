# WireGuard VPN (`ethos-vpn`)

A WireGuard endpoint on your NAS. Add a peer, download its configuration, import it into the
WireGuard app on your phone, and the tunnel is up — from a hotel, a café, or another country. Each
peer is **full tunnel** (all IPv4 traffic exits at home) or **split tunnel** (only the home LAN and
this NAS), and revoking a device is one click.

Kernel WireGuard, no cloud account, no third-party relay: the phone talks straight to the NAS.

## Before you install

| Requirement | Why |
|---|---|
| EthOS **2.52.0** or newer | the package declares the `net_admin` capability; older cores reject the compose file |
| Docker engine | the package runs two containers |
| **UDP 51820** forwarded on the router to this NAS | WireGuard is a UDP protocol; Caddy (HTTPS) cannot carry it |
| A DNS name for the endpoint (default `vpn.myserver.pl`) | so the endpoint survives a dynamic WAN IP |

The firewall needs `allow 51820/udp` (Firewall & Access Control app). Nothing else is opened, and
no host networking is involved.

Optional: add `vpn.myserver.pl` as a Domains route to `host.docker.internal:9000` so the EthOS UI
itself is reachable over HTTPS from abroad.

## Install

1. Packages → WireGuard VPN → Install. The install job verifies the signed manifest, then the
   compose policy (the `net_admin` capability is what allows `cap_add: NET_ADMIN`).
2. Open the window. The Overview card turns green once the container has written its server key
   (a few seconds) and the watcher is reporting.
3. **Peers → + Add peer**: a name and a mode. The configuration appears immediately — copy it or
   download the `.conf`.
4. On Android: WireGuard app → **＋ → Import from file or archive** (or scan a QR you created
   yourself). Then enable **Always-on VPN** and **Block connections without VPN** in Android
   settings, so the phone never leaks traffic while the tunnel is down.
5. On iOS: WireGuard app → **Add a tunnel → Create from file or archive**.

## What runs

| Container | Image | Job |
|---|---|---|
| `ethos-vpn` | `linuxserver/wireguard:1.0.20260223-r0-ls132` | `wg0`, server keys, NAT. The only container with `NET_ADMIN`, and only inside its own network namespace |
| `ethos-vpn-ui` | `python:3.12-alpine` | peer list, `.conf` generation, live status. No capability at all; reachable only through `/api/packages/ethos-vpn/proxy/` on loopback 8105 |

A small watcher (`server/apply-peers`, the WireGuard container's `command`) applies the rendered peer
list with `wg setconf` within ~2 s of a change, re-asserts the route back into the tunnel subnet
(`ip route replace 10.8.0.0/24 dev wg0` — the image only adds the server address as a /32) and writes
`wg show wg0 dump` back into the shared volume. No container restart per peer, and the window shows
handshakes and transfer counters.

Keys: every peer gets its own X25519 keypair and a preshared key, generated on the NAS. The `.conf`
is the only copy you need; the private key stays in the package volume (`peers.json`, mode 0600) and
never appears in the API, the logs or the window.

## Limits

- **IPv4 only.** Full tunnel routes `0.0.0.0/0`; IPv6 traffic is not tunnelled and keeps using the
  local network. If that matters on a network you do not trust, disable IPv6 on the phone.
- **One address per peer**, allocated from `10.8.0.0/24` (the server keeps `10.8.0.1`). The subnet is
  created at install time and is read-only afterwards.
- **Changing the endpoint host or port** only rewrites what *new* configurations contain; download
  the configuration again for an existing peer.
- **No QR codes yet** (download/copy only) and no per-peer bandwidth cap.
- **Splitting a /16 LAN** (`192.168.0.0/16` by default) is what makes split tunnel work on almost any
  home network; narrow it in Settings if you tunnel between sites.

## Files

```text
manifest.json        package identity, native UI entry, healthcheck, capabilities
docker-compose.yml   wireguard + control plane, pinned image, caps and limits
server/app.py        control-plane API (stdlib http.server)
server/peers.py      peer store, validation, config rendering
server/keys.py       X25519 + WireGuard key encoding (RFC 7748: tests/test_vpn.py:19)
server/apply-peers   watcher: wg setconf, tunnel route + status dump (the container command)
frontend/app.js      native EthOS window (shared package shell, light + dark)
tests/test_vpn.py    84 checks — no Docker, no network
```

Testing:

```bash
python3 tests/test_vpn.py
```

## Uninstall

Packages → WireGuard VPN → Uninstall. Both containers and the `vpn-config` / `vpn-data` volumes go
with it (that deletes the server keys, so every configured phone stops connecting). Afterwards,
delete the router forward and the `51820/udp` firewall rule.

## Changelog

- **1.0.3** — fix: on a fresh install with zero peers the watcher logged “refusing to apply … no
  [Interface] section” every ~5 s because the empty peers.conf tripped the apply guard each cycle,
  burying the Diagnostics apply log in error-shaped lines; an empty file is now recorded without an
  apply attempt (#98).
- **1.0.2** — fix: the compose file hardcoded VPN_VERSION 1.0.0, so the window sidebar and
  /api/state reported a stale version; it now matches the manifest (audit #31 F2).
- **1.0.1** — fix: a connected peer could not reach anything: the WireGuard image added the server
  address as a /32, dropping return traffic after NAT. The watcher now re-asserts the tunnel route
  every cycle, healing restarts too.
- **1.0.0** — first release: kernel WireGuard endpoint on UDP 51820 with the
  linuxserver/wireguard 1.0.20260223 image, a python control plane and a native EthOS window. Peers
  are full-tunnel (all IPv4 traffic through home) or split-tunnel (home LAN + NAS only), each with
  its own X25519 keypair and preshared key; the configuration downloads as a .conf for the
  WireGuard Android/iOS app. Peer changes are applied live by a watcher with wg setconf — no
  container restart — and the window shows handshake and transfer counters. Needs the EthOS
  net_admin capability (2.52.0) so the container can create its own wg0 inside its own network
  namespace; host networking, privileged mode and devices stay rejected.
