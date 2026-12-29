"""Peer store, validation and config rendering for the EthOS WireGuard package.

One JSON document keeps everything the control plane owns::

    {"version": 1, "settings": {...}, "peers": [...]}

Peer records hold the client's private key and preshared key, because the UI has
to be able to hand the configuration out again later. They live only in the
package data volume (mode 0600) and never appear in the state payload, a log
line or an error message — :func:`public_view` is what the API returns.

The WireGuard container owns the interface, the server keys and NAT. This module
only renders the ``[Peer]`` list that ``wg setconf`` applies and the per-client
``.conf`` the phone imports.
"""

import ipaddress
import json
import logging
import os
import re
import secrets
import tempfile
import threading
import time
from pathlib import Path

import keys

logger = logging.getLogger("vpn.peers")

DATA_DIR = Path(os.environ.get("VPN_DATA_DIR", "/data"))
STATE_FILE = DATA_DIR / "peers.json"
SCHEMA_VERSION = 1
MAX_PEERS = 100
MAX_NAME = 32
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,31}$")
MODES = ("full", "split")

DEFAULT_SETTINGS = {
    "endpoint_host": "vpn.myserver.pl",
    "wg_port": 51820,
    "wg_subnet": "10.8.0.0/24",
    "lan_subnet": "192.168.0.0/16",
    "dns_full": ["1.1.1.1", "9.9.9.9"],
    "dns_split": ["1.1.1.1", "9.9.9.9"],
    "mtu": 1420,
    "keepalive": 25,
    "vpn_type": "wireguard",
}

_LOCK = threading.RLock()


class ValidationError(Exception):
    """A payload the operator can fix; surfaced as HTTP 400."""


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _empty() -> dict:
    return {"version": SCHEMA_VERSION, "settings": dict(DEFAULT_SETTINGS), "peers": []}


# ── Validation ──────────────────────────────────────────────────────────────

def normalize_name(value) -> str:
    name = str(value or "").strip()
    if not name:
        raise ValidationError("A peer needs a name")
    if len(name) > MAX_NAME or not NAME_RE.match(name):
        raise ValidationError(
            "Peer names use 1–32 letters, digits, spaces, dots, dashes or underscores and start with a letter or digit"
        )
    return name


def normalize_mode(value) -> str:
    mode = str(value or "split").strip().lower()
    if mode not in MODES:
        raise ValidationError('Tunnel mode must be "full" or "split"')
    return mode


def normalize_dns(value, field: str = "DNS") -> list[str]:
    if value is None:
        return []
    items = value if isinstance(value, list) else str(value).replace(";", ",").split(",")
    servers: list[str] = []
    for item in items:
        text = str(item or "").strip()
        if not text:
            continue
        try:
            address = ipaddress.ip_address(text)
        except ValueError as exc:
            raise ValidationError(f"{field}: {text!r} is not an IP address") from exc
        if address.version != 4:
            raise ValidationError(f"{field}: only IPv4 resolvers are supported")
        servers.append(str(address))
    if len(servers) > 3:
        raise ValidationError(f"{field}: at most 3 resolvers")
    return servers


def normalize_ipv4_network(value, field: str, *, min_prefix: int = 0, max_prefix: int = 32) -> str:
    text = str(value or "").strip()
    if not text:
        raise ValidationError(f"{field} is required")
    try:
        network = ipaddress.ip_network(text, strict=False)
    except ValueError as exc:
        raise ValidationError(f"{field}: {text!r} is not a CIDR subnet") from exc
    if network.version != 4:
        raise ValidationError(f"{field}: only IPv4 subnets are supported")
    if not min_prefix <= network.prefixlen <= max_prefix:
        raise ValidationError(f"{field}: prefix must be between /{min_prefix} and /{max_prefix}")
    return str(network)


def normalize_host(value) -> str:
    host = str(value or "").strip().lower()
    if not host:
        raise ValidationError("The endpoint host is required")
    if len(host) > 253:
        raise ValidationError("The endpoint host is too long")
    if not re.match(r"^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$", host) or ".." in host:
        raise ValidationError("The endpoint host must be a domain name or an IP address, without a scheme, port or path")
    return host


def normalize_port(value) -> int:
    try:
        port = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError("The WireGuard port must be a number") from exc
    if not 1 <= port <= 65535:
        raise ValidationError("The WireGuard port must be between 1 and 65535")
    return port


def normalize_mtu(value) -> int:
    try:
        mtu = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError("MTU must be a number") from exc
    if not 576 <= mtu <= 1500:
        raise ValidationError("MTU must be between 576 and 1500")
    return mtu


def normalize_keepalive(value) -> int:
    try:
        seconds = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError("Persistent keepalive must be a number") from exc
    if not 0 <= seconds <= 120:
        raise ValidationError("Persistent keepalive must be between 0 and 120 seconds")
    return seconds


def normalize_settings(payload, current: dict | None = None) -> dict:
    """Merge a settings payload over the current values, validating each field."""
    base = {**DEFAULT_SETTINGS, **(current or {})}
    fields = dict(base)
    if "endpoint_host" in payload:
        fields["endpoint_host"] = normalize_host(payload["endpoint_host"])
    if "wg_port" in payload:
        fields["wg_port"] = normalize_port(payload["wg_port"])
    if "wg_subnet" in payload:
        fields["wg_subnet"] = normalize_ipv4_network(payload["wg_subnet"], "WireGuard subnet", min_prefix=8, max_prefix=29)
    if "lan_subnet" in payload:
        fields["lan_subnet"] = normalize_ipv4_network(payload["lan_subnet"], "LAN subnet", min_prefix=8, max_prefix=32)
    if "dns_full" in payload:
        fields["dns_full"] = normalize_dns(payload["dns_full"], "Full-tunnel DNS")
    if "dns_split" in payload:
        fields["dns_split"] = normalize_dns(payload["dns_split"], "Split-tunnel DNS")
    if "mtu" in payload:
        fields["mtu"] = normalize_mtu(payload["mtu"])
    if "keepalive" in payload:
        fields["keepalive"] = normalize_keepalive(payload["keepalive"])
    if "vpn_type" in payload:
        v = str(payload["vpn_type"]).strip().lower()
        if v not in ("wireguard", "openvpn", "l2tp"):
            raise ValidationError('vpn_type must be "wireguard", "openvpn" or "l2tp"')
        fields["vpn_type"] = v
    network = ipaddress.ip_network(fields["wg_subnet"], strict=False)
    if network.prefixlen >= 31:
        raise ValidationError("The WireGuard subnet needs at least two usable addresses")
    return fields


# ── Store ───────────────────────────────────────────────────────────────────

def normalise(doc) -> dict:
    state = _empty()
    if not isinstance(doc, dict):
        return state
    settings = doc.get("settings")
    if isinstance(settings, dict):
        for key, default in DEFAULT_SETTINGS.items():
            if key not in settings:
                continue
            value = settings[key]
            if isinstance(default, list):
                state["settings"][key] = [str(item) for item in value] if isinstance(value, list) else list(default)
            elif isinstance(default, int):
                try:
                    state["settings"][key] = int(value)
                except (TypeError, ValueError):
                    state["settings"][key] = default
            else:
                state["settings"][key] = str(value or default)
    peers = doc.get("peers")
    if isinstance(peers, list):
        for peer in peers:
            if not isinstance(peer, dict):
                continue
            if not peer.get("id") or not peer.get("public_key"):
                continue
            state["peers"].append(peer)
    state["peers"] = state["peers"][:MAX_PEERS]
    return state


def load() -> dict:
    with _LOCK:
        try:
            return normalise(json.loads(STATE_FILE.read_text(encoding="utf-8")))
        except FileNotFoundError:
            return _empty()
        except (OSError, ValueError) as exc:
            logger.error("Cannot read %s: %s", STATE_FILE, exc, exc_info=True)
            return _empty()


def save(state: dict) -> None:
    """Atomic, 0600 write — the document holds private keys."""
    with _LOCK:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(state, indent=2, sort_keys=True) + "\n"
        fd, tmp = tempfile.mkstemp(dir=str(DATA_DIR), prefix=".peers-", suffix=".json")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.chmod(tmp, 0o600)
            os.replace(tmp, STATE_FILE)
        except OSError:
            logger.error("Cannot write %s", STATE_FILE, exc_info=True)
            try:
                os.unlink(tmp)
            except OSError:
                pass  # already gone; the write failure above is the real error
            raise


# ── Peers ───────────────────────────────────────────────────────────────────

def allocate_address(subnet: str, peers: list, preferred: str = "") -> str:
    """First free host address, skipping the server address (first host)."""
    network = ipaddress.ip_network(subnet, strict=False)
    used = {str(peer.get("address") or "") for peer in peers}
    if preferred:
        try:
            candidate = ipaddress.ip_address(str(preferred).split("/")[0].strip())
        except ValueError as exc:
            raise ValidationError(f"Address {preferred!r} is not an IP address") from exc
        if candidate not in network:
            raise ValidationError(f"Address {candidate} is outside {network}")
        if candidate == next(network.hosts()):
            raise ValidationError("The first address of the subnet belongs to the server")
        if str(candidate) in used:
            raise ValidationError(f"Address {candidate} is already assigned")
        return str(candidate)
    for index, candidate in enumerate(network.hosts()):
        if index == 0:  # server
            continue
        if str(candidate) not in used:
            return str(candidate)
        if index > 4096:
            break
    raise ValidationError("No free address left in the WireGuard subnet")


def create_peer(state: dict, payload: dict) -> dict:
    """Add a peer and return the stored record (secrets included)."""
    name = normalize_name(payload.get("name"))
    if len(state["peers"]) >= MAX_PEERS:
        raise ValidationError(f"At most {MAX_PEERS} peers are supported")
    if any(str(peer.get("name", "")).lower() == name.lower() for peer in state["peers"]):
        raise ValidationError(f"A peer named {name!r} already exists")
    mode = normalize_mode(payload.get("mode"))
    address = allocate_address(
        state["settings"]["wg_subnet"], state["peers"], str(payload.get("address") or "")
    )
    override_dns = normalize_dns(payload.get("dns"), "DNS") if payload.get("dns") not in (None, "", []) else []
    private = keys.generate_private_key()
    psk = keys.generate_preshared_key() if payload.get("psk", True) else b""
    peer = {
        "id": f"p_{secrets.token_hex(4)}",
        "name": name,
        "mode": mode,
        "address": address,
        "private_key": keys.encode(private),
        "public_key": keys.encode(keys.public_key(private)),
        "psk": keys.encode(psk) if psk else "",
        "dns": override_dns,
        "created_at": _now(),
        "updated_at": _now(),
    }
    state["peers"].append(peer)
    return peer


def find_peer(state: dict, peer_id: str) -> dict:
    wanted = str(peer_id or "").strip()
    for peer in state["peers"]:
        if peer.get("id") == wanted:
            return peer
    raise ValidationError("Peer not found")


def update_peer(state: dict, payload: dict) -> dict:
    peer = find_peer(state, str(payload.get("id") or ""))
    if "name" in payload:
        name = normalize_name(payload.get("name"))
        if any(
            other is not peer and str(other.get("name", "")).lower() == name.lower()
            for other in state["peers"]
        ):
            raise ValidationError(f"A peer named {name!r} already exists")
        peer["name"] = name
    if "mode" in payload:
        peer["mode"] = normalize_mode(payload.get("mode"))
    if "dns" in payload:
        value = payload.get("dns")
        peer["dns"] = normalize_dns(value, "DNS") if value not in (None, "", []) else []
    if "address" in payload and str(payload.get("address") or "").strip() not in {"", peer.get("address")}:
        others = [item for item in state["peers"] if item is not peer]
        peer["address"] = allocate_address(
            state["settings"]["wg_subnet"], others, str(payload.get("address") or "")
        )
    if payload.get("rotate_psk"):
        peer["psk"] = keys.encode(keys.generate_preshared_key())
    if str(payload.get("psk", "")).lower() in {"false", "0", "no"}:
        peer["psk"] = ""
    elif str(payload.get("psk", "")).lower() in {"true", "1", "yes"} and not peer.get("psk"):
        peer["psk"] = keys.encode(keys.generate_preshared_key())
    peer["updated_at"] = _now()
    return peer


def delete_peer(state: dict, peer_id: str) -> dict:
    peer = find_peer(state, peer_id)
    state["peers"] = [item for item in state["peers"] if item is not peer]
    return peer


def public_view(peer: dict) -> dict:
    """Everything the UI may see: no private key, no preshared key."""
    return {
        "id": peer.get("id", ""),
        "name": peer.get("name", ""),
        "mode": peer.get("mode", "split"),
        "address": peer.get("address", ""),
        "public_key": peer.get("public_key", ""),
        "preshared": bool(peer.get("psk")),
        "dns": list(peer.get("dns") or []),
        "created_at": peer.get("created_at", ""),
        "updated_at": peer.get("updated_at", ""),
    }


def state_payload(state: dict) -> dict:
    return {
        "version": SCHEMA_VERSION,
        "settings": {k: (list(v) if isinstance(v, list) else v) for k, v in state["settings"].items()},
        "peers": [public_view(peer) for peer in state["peers"]],
    }


# ── Rendering ───────────────────────────────────────────────────────────────

def render_client_config(peer: dict, settings: dict, server_public_key: str) -> str:
    """The ``.conf`` the WireGuard app imports on the phone."""
    vpn_type = str(settings.get("vpn_type", "wireguard")).lower()
    if vpn_type != "wireguard":
        # Stub OpenVPN / L2TP config generation
        name = str(peer.get("name", "peer"))
        address = str(peer.get("address", ""))
        endpoint = f"{settings.get('endpoint_host','vpn.myserver.pl')}:{settings.get('wg_port',51820)}"
        if vpn_type == "openvpn":
            lines = [
                "client",
                "dev tun",
                "proto udp",
                f"remote {settings.get('endpoint_host','vpn.myserver.pl')} {settings.get('wg_port',51820)}",
                "resolv-retry infinite",
                "nobind",
                "persist-key",
                "persist-tun",
                f"# Peer: {name}",
                f"# Address: {address}",
                "remote-cert-tls server",
                "<ca>",
                "# CA placeholder",
                "</ca>",
                "<cert>",
                "# Client cert placeholder",
                "</cert>",
                "<key>",
                "# Client key placeholder",
                "</key>",
            ]
        else:  # l2tp
            lines = [
                "# L2TP/IPsec client stub",
                f"# Peer: {name}",
                f"# Address: {address}",
                f"server = {settings.get('endpoint_host','vpn.myserver.pl')}",
                "protocol = l2tp",
                "psk = placeholder",
            ]
        return "\n".join(lines) + "\n"
    mode = normalize_mode(peer.get("mode"))
    dns = list(peer.get("dns") or []) or list(settings.get(f"dns_{mode}") or [])
    allowed = ["0.0.0.0/0"] if mode == "full" else [settings["wg_subnet"], settings["lan_subnet"]]
    lines = [
        "[Interface]",
        f"PrivateKey = {peer['private_key']}",
        f"Address = {peer['address']}/32",
    ]
    if dns:
        lines.append(f"DNS = {', '.join(dns)}")
    lines += [
        f"MTU = {settings['mtu']}",
        "",
        "[Peer]",
        f"PublicKey = {server_public_key}",
    ]
    if peer.get("psk"):
        lines.append(f"PresharedKey = {peer['psk']}")
    lines += [
        f"Endpoint = {settings['endpoint_host']}:{settings['wg_port']}",
        f"AllowedIPs = {', '.join(allowed)}",
    ]
    if settings.get("keepalive"):
        lines.append(f"PersistentKeepalive = {settings['keepalive']}")
    return "\n".join(lines) + "\n"


def render_peers_file(peers: list, server_private_key: str, listen_port: int) -> str:
    """The configuration applied with ``wg setconf wg0``.

    The interface section is mandatory: ``wg setconf`` replaces the whole device
    configuration, so a peer list without ``PrivateKey``/``ListenPort`` wipes the
    server key and resets the port to a random one (verified against
    wireguard-tools 1.0.20260223). The key comes from the WireGuard container's
    own file, so the defaults are re-stated, never invented.
    """
    blocks: list[str] = [
        "[Interface]",
        f"PrivateKey = {server_private_key}",
        f"ListenPort = {listen_port}",
    ]
    for peer in sorted(peers, key=lambda item: str(item.get("address", ""))):
        public = str(peer.get("public_key") or "").strip()
        if not keys.valid(public):
            logger.warning("Skipping peer %s: malformed public key", peer.get("id"))
            continue
        block = ["[Peer]", f"# {peer.get('name', '')}", f"PublicKey = {public}"]
        if peer.get("psk") and keys.valid(peer["psk"]):
            block.append(f"PresharedKey = {peer['psk']}")
        block.append(f"AllowedIPs = {peer.get('address')}/32")
        blocks.append("\n".join(block))
    return "\n\n".join(blocks) + "\n"


def usage(peers: list) -> dict:
    return {
        "peers": len(peers),
        "full": sum(1 for peer in peers if peer.get("mode") == "full"),
        "split": sum(1 for peer in peers if peer.get("mode") != "full"),
    }
