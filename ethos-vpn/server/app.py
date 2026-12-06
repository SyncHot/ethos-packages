"""EthOS VPN — control plane for the WireGuard package.

Serves a small JSON API on port 8105 (published as ``127.0.0.1:8105`` on the
host). EthOS reaches it through the authenticated
``/api/packages/ethos-vpn/proxy/`` endpoint, so it is never reachable from the
LAN and never needs its own login.

Division of labour with the WireGuard container:

* the container owns the interface, the server keys, listen port and NAT;
* this process owns the peer list, renders ``peers.conf`` into the shared
  volume and lets the container's watcher apply it with ``wg setconf``.

That keeps every privileged operation inside the one container that has
``NET_ADMIN``, and this process needs no capability at all.

A mutation therefore looks like::

    payload -> validate -> new state -> render peers.conf -> persist

Only GET and POST exist, matching what the EthOS package proxy forwards.
"""

import json
import logging
import os
import sys
import time
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import keys  # noqa: E402
import peers as store  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("vpn.api")

PORT = int(os.environ.get("VPN_PORT", "8105"))
VERSION = os.environ.get("VPN_VERSION", "1.0.0")
WG_DIR = Path(os.environ.get("VPN_WG_DIR", "/wg/ethos"))
PEERS_FILE = WG_DIR / "peers.conf"
STATUS_FILE = WG_DIR / "status.txt"
APPLY_LOG = WG_DIR / "apply.log"
SERVER_PUBKEY_FILE = Path(os.environ.get("VPN_SERVER_PUBKEY_FILE", "/wg/server/publickey-server"))
SERVER_KEY_FILE = Path(os.environ.get("VPN_SERVER_KEY_FILE", "/wg/server/privatekey-server"))
MAX_BODY = 64 * 1024
WATCHER_STALE_SECONDS = 30
ONLINE_WINDOW_SECONDS = 180


class ApiError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


# ── Shared volume ───────────────────────────────────────────────────────────

def _write_atomic(path: Path, text: str, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(text, encoding="utf-8")
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def server_public_key() -> str:
    """The WireGuard container's public key, or '' before its first boot."""
    try:
        value = SERVER_PUBKEY_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return ""
    return value if keys.valid(value) else ""


def server_private_key() -> str:
    """The WireGuard container's private key, read once per apply.

    ``wg setconf`` replaces the whole device configuration, so the rendered peer
    file has to restate the server key and listen port or WireGuard is left
    without one. The key is only ever written back into the shared volume — it
    never reaches the API, a log line or an error message.
    """
    try:
        value = SERVER_KEY_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return ""
    return value if keys.valid(value) else ""


def render_and_apply(state: dict) -> bool:
    """Write the configuration the container's watcher applies.

    Returns False (and leaves the previous file alone) while the container has
    not written its server key yet.
    """
    private = server_private_key()
    if not private:
        logger.warning("Cannot render peers: %s is missing", SERVER_KEY_FILE)
        return False
    listen_port = int(state["settings"]["wg_port"])
    _write_atomic(PEERS_FILE, store.render_peers_file(state["peers"], private, listen_port))
    return True


# ── Live status from the watcher ────────────────────────────────────────────

def _age(path: Path) -> float | None:
    try:
        return max(0.0, time.time() - path.stat().st_mtime)
    except OSError:
        return None


def parse_dump(text: str) -> dict:
    """Parse ``wg show <iface> dump`` (with or without the interface column)."""
    live: dict[str, dict] = {}
    interface: dict = {}
    for raw in str(text or "").splitlines():
        fields = raw.rstrip("\n").split("\t")
        if len(fields) >= 9:
            fields = fields[1:]  # `wg show all dump` prefixes the interface name
        if len(fields) == 4:
            _, public, listen_port, _fwmark = fields
            interface = {"public_key": public, "listen_port": listen_port}
            continue
        if len(fields) < 8:
            continue
        public, _psk, endpoint, allowed, handshake, rx, tx, keepalive = fields[:8]
        try:
            handshake_at = int(handshake or 0)
            received = int(rx or 0)
            sent = int(tx or 0)
        except ValueError:
            continue
        live[public] = {
            "endpoint": "" if endpoint == "(none)" else endpoint,
            "allowed_ips": [item for item in allowed.split(",") if item],
            "last_handshake": handshake_at,
            "rx": received,
            "tx": sent,
            "keepalive": keepalive if keepalive not in {"", "off"} else "",
        }
    return {"interface": interface, "peers": live}


def live_status() -> dict:
    age = _age(STATUS_FILE)
    text = ""
    if age is not None:
        try:
            text = STATUS_FILE.read_text(encoding="utf-8", errors="replace")
        except OSError:
            text = ""
    parsed = parse_dump(text) if text.strip() else {"interface": {}, "peers": {}}
    now = int(time.time())
    return {
        "interface": parsed["interface"],
        "peers": parsed["peers"],
        "watcher": {
            "alive": age is not None and age <= WATCHER_STALE_SECONDS,
            "age_seconds": None if age is None else round(age, 1),
            "last_apply": _tail(APPLY_LOG, 1, strip=True),
        },
        "now": now,
        "online_window": ONLINE_WINDOW_SECONDS,
    }


def _tail(path: Path, limit: int, strip: bool = False) -> list[str] | str:
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return "" if strip else []
    if strip:
        return lines[-1] if lines else ""
    return lines[-limit:]


def state_payload() -> dict:
    state = store.load()
    status = live_status()
    public = server_public_key()
    now = int(time.time())
    live_peers = status["peers"]
    peers = []
    for peer in store.state_payload(state)["peers"]:
        entry = live_peers.get(peer["public_key"]) or {}
        handshake = int(entry.get("last_handshake") or 0)
        peers.append(
            {
                **peer,
                "live": {
                    "endpoint": entry.get("endpoint", ""),
                    "last_handshake": handshake,
                    "online": bool(handshake and now - handshake <= ONLINE_WINDOW_SECONDS),
                    "rx": entry.get("rx", 0),
                    "tx": entry.get("tx", 0),
                },
            }
        )
    return {
        "version": VERSION,
        "settings": state["settings"],
        "peers": peers,
        "usage": store.usage(state["peers"]),
        "server": {
            "public_key": public,
            "key_ready": bool(public),
            "key_path": str(SERVER_PUBKEY_FILE),
            "listen_port": int(status["interface"].get("listen_port") or state["settings"]["wg_port"]),
        },
        "watcher": status["watcher"],
        "live": {"peers": len(live_peers)},
    }


# ── Endpoints ───────────────────────────────────────────────────────────────

def _health(_query, _payload=None) -> dict:
    status = live_status()
    state = store.load()
    key_ready = bool(server_public_key())
    ready = bool(status["watcher"]["alive"]) and key_ready
    return {
        "status": "ready" if ready else "degraded",
        "version": VERSION,
        "watcher": status["watcher"]["alive"],
        "server_key": key_ready,
        "peers": len(state["peers"]),
        "interface": status["interface"].get("public_key", "")[:8],
    }


def _state(_query, _payload=None) -> dict:
    return state_payload()


def _config_payload(peer_id: str) -> dict:
    state = store.load()
    peer = store.find_peer(state, peer_id)
    public = server_public_key()
    if not public:
        raise ApiError(
            409,
            "The WireGuard container has not written its server key yet. Start the package and retry in a few seconds.",
        )
    name = str(peer.get("name", "peer"))
    filename = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in name).strip("-") or "peer"
    return {
        "id": peer.get("id", ""),
        "name": name,
        "filename": f"{filename}.conf",
        "config": store.render_client_config(peer, state["settings"], public),
    }


def _config(query, _payload=None) -> tuple[int, str, str]:
    payload = _config_payload((query.get("id") or [""])[0])
    return 200, payload["config"], f'attachment; filename="{payload["filename"]}"'


def _config_json(_query, payload) -> dict:
    """JSON form of the download: ctx.proxy() only returns JSON."""
    return _config_payload(str((payload or {}).get("id") or ""))


def _save_state(state: dict) -> None:
    """Render, then persist. A missing server key is a hard stop, not a silent no-op."""
    if not render_and_apply(state):
        raise ApiError(
            409,
            "The WireGuard container has not written its server key yet. Start the package "
            "and retry in a few seconds.",
        )
    store.save(state)


def _add_peer(_query, payload) -> dict:
    state = store.load()
    peer = store.create_peer(state, payload)
    _save_state(state)
    logger.info("Peer %s created (%s, %s)", peer["id"], peer["mode"], peer["address"])
    public = server_public_key()
    return {
        "peer": store.public_view(peer),
        "config": store.render_client_config(peer, state["settings"], public) if public else "",
    }


def _update_peer(_query, payload) -> dict:
    state = store.load()
    peer = store.update_peer(state, payload)
    _save_state(state)
    logger.info("Peer %s updated", peer["id"])
    return {"peer": store.public_view(peer)}


def _delete_peer(_query, payload) -> dict:
    state = store.load()
    peer = store.delete_peer(state, str(payload.get("id") or ""))
    _save_state(state)
    logger.info("Peer %s deleted", peer.get("id"))
    return {"deleted": peer.get("id")}


def _settings(_query, payload) -> dict:
    state = store.load()
    # The WireGuard subnet is created by the container at install time
    # (INTERNAL_SUBNET, server address = first host). Moving it later would
    # leave the server on the old address, so it is a read-only fact.
    fields = {key: value for key, value in payload.items() if key != "wg_subnet"}
    state["settings"] = store.normalize_settings(fields, state["settings"])
    _save_state(state)
    logger.info("Settings updated")
    return {"settings": state["settings"]}


def _apply(_query, _payload) -> dict:
    state = store.load()
    _save_state(state)
    return {"applied": True, "peers": len(state["peers"])}


def _logs(query, _payload=None) -> dict:
    try:
        limit = max(1, min(400, int((query.get("limit") or ["120"])[0])))
    except ValueError:
        limit = 120
    return {
        "apply": _tail(APPLY_LOG, limit),
        "status": _tail(STATUS_FILE, limit),
        "watcher": live_status()["watcher"],
    }


ROUTES = {
    ("GET", "/health"): _health,
    ("GET", "/api/health"): _health,
    ("GET", "/api/state"): _state,
    ("GET", "/api/peers/config"): _config,
    ("GET", "/api/logs"): _logs,
    ("POST", "/api/peers"): _add_peer,
    ("POST", "/api/peers/update"): _update_peer,
    ("POST", "/api/peers/delete"): _delete_peer,
    ("POST", "/api/settings"): _settings,
    ("POST", "/api/peers/config"): _config_json,
    ("POST", "/api/apply"): _apply,
}


class Handler(BaseHTTPRequestHandler):
    server_version = f"ethos-vpn/{VERSION}"
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):  # noqa: A002 - stdlib signature name
        logger.info("%s - %s", self.address_string(), format % args)

    def _send(self, status: int, payload, content_type: str = "application/json", extra: str = "") -> None:
        if isinstance(payload, (dict, list)):
            body = json.dumps(payload).encode("utf-8")
        else:
            body = str(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", f"{content_type}; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra:
            self.send_header("Content-Disposition", extra)
        self.end_headers()
        self.wfile.write(body)

    def _body(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ApiError(400, "Invalid Content-Length") from None
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ApiError(413, "Payload too large")
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except ValueError as exc:
            raise ApiError(400, f"Invalid JSON: {exc}") from exc
        if not isinstance(payload, dict):
            raise ApiError(400, "Expected a JSON object")
        return payload

    def do_GET(self):  # noqa: N802 - stdlib signature
        self._dispatch("GET")

    def do_POST(self):  # noqa: N802 - stdlib signature
        self._dispatch("POST")

    def do_PUT(self):  # noqa: N802
        self._not_allowed()

    def do_PATCH(self):  # noqa: N802
        self._not_allowed()

    def do_DELETE(self):  # noqa: N802
        self._not_allowed()

    def _not_allowed(self) -> None:
        self._send(405, {"detail": "Only GET and POST are available through the EthOS package proxy"})

    def _dispatch(self, method: str) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = urllib.parse.parse_qs(parsed.query)
        try:
            handler = ROUTES.get((method, path))
            if handler is None:
                raise ApiError(404, f"No route for {method} {path}")
            if method == "GET":
                result = handler(query)
            else:
                result = handler(query, self._body())
            if isinstance(result, tuple) and len(result) == 3:
                status, body, disposition = result
                self._send(status, body, "text/plain", disposition)
            else:
                self._send(200, result)
        except store.ValidationError as exc:
            self._send(400, {"detail": str(exc)})
        except ApiError as exc:
            self._send(exc.status, {"detail": exc.detail})
        except Exception as exc:  # noqa: BLE001 - the HTTP boundary logs everything
            logger.error("Unhandled error on %s %s: %s", method, path, exc, exc_info=True)
            self._send(500, {"detail": f"Unexpected error: {exc}"})


def main() -> None:
    WG_DIR.mkdir(parents=True, exist_ok=True)
    store.DATA_DIR.mkdir(parents=True, exist_ok=True)
    # Bind inside the container network; compose publishes it as
    # 127.0.0.1:8105 on the host, so nothing is exposed to the LAN. A 127.0.0.1
    # bind here would be unreachable through Docker's port forwarding.
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    logger.info("VPN control plane listening on 0.0.0.0:%s (peer file %s)", PORT, PEERS_FILE)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Stopping")
    finally:
        server.server_close()


if __name__ == "__main__":
    try:
        main()
    except Exception:  # noqa: BLE001 - top-level crash must be visible in the log
        traceback.print_exc()
        sys.exit(1)
