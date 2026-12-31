import os
import sys
import json
import time
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
import urllib.request
import urllib.error

DATA_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR", "/data")
CONFIG_PATH = os.path.join(DATA_DIR, "config.json")
STATE_PATH = os.path.join(DATA_DIR, "state.json")

# EthOS assigns the effective service port via ETHOS_PACKAGE_PORT and re-maps a
# busy/reserved declared port to a free one nearby (package_runtime
# plan_service_port, #375); every runtime:venv package must bind it. Fall back to
# the manifest port for manual runs where EthOS did not set the variable.
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8111"))

# Load version from manifest to keep /health in sync
try:
    _manifest_path = os.path.join(os.path.dirname(__file__), "..", "manifest.json")
    with open(_manifest_path, "r") as _mf:
        _manifest = json.load(_mf)
    VERSION = _manifest.get("version", "0.1.1")
except Exception:
    VERSION = "0.1.1"

def load_config():
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r") as f:
                return json.load(f)
        except Exception:
            pass  # intentional: config file may be corrupted or unreadable, fall back to defaults
    return {"peer_host": "", "peer_port": 80, "role": "active", "my_host": ""}

def save_state(state):
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(STATE_PATH, "w") as f:
        json.dump(state, f)

def save_config(cfg):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(CONFIG_PATH, "w") as f:
            json.dump(cfg, f)
        return True
    except OSError:
        return False

def heartbeat_loop():
    while True:
        cfg = load_config()
        now = time.time()
        peer_host = cfg.get("peer_host", "")
        peer_port = int(cfg.get("peer_port", 80))
        # Load previous state for degradation tracking
        prev_state = {}
        if os.path.exists(STATE_PATH):
            try:
                with open(STATE_PATH, "r") as f:
                    prev_state = json.load(f)
            except Exception:
                # intentional: state file may be missing/corrupted on first run
                prev_state = {}
        last_success = prev_state.get("last_successful_heartbeat", now)
        my_role = cfg.get("role", "active")
        # Maintain rolling heartbeat history (timestamps) for sparkline
        history = prev_state.get("heartbeat_history", [])
        # Append current probe timestamp
        history.append(now)
        # Keep last 60 entries (~30 min at 30 s interval)
        MAX_HISTORY = 60
        if len(history) > MAX_HISTORY:
            history = history[-MAX_HISTORY:]
        # Default mirror logic as fallback
        peer_role = "passive" if my_role == "active" else "active"
        peer_reachable = False
        status = "active"
        last_successful_heartbeat = last_success

        if peer_host:
            # First check TCP reachability
            try:
                import socket
                s = socket.socket()
                s.settimeout(5)
                s.connect((peer_host, peer_port))
                s.close()
                reachable = True
            except Exception:
                reachable = False

            if reachable:
                # Probe peer role via HTTP status endpoint
                try:
                    url = f"http://{peer_host}:{peer_port}/api/twin/status"
                    req = urllib.request.Request(url, headers={"User-Agent": "ethos-twin"})
                    with urllib.request.urlopen(req, timeout=5) as resp:
                        if resp.status == 200:
                            data = json.load(resp)
                            peer_my_role = data.get("my_role")
                            if peer_my_role in ("active", "passive"):
                                peer_role = peer_my_role
                except Exception:
                    # Probe failed, keep mirror fallback
                    pass
                peer_reachable = True
                status = "active"
                last_successful_heartbeat = now
            else:
                peer_reachable = False
                # degrade after 3 periods (~90s) without successful probe
                age = now - last_success
                if age > 90:
                    status = "degraded"
                else:
                    status = prev_state.get("status", "active")
        else:
            # No peer configured
            peer_reachable = False
            status = prev_state.get("status", "active")

        state = {
            "my_role": my_role,
            "peer_role": peer_role,
            "last_heartbeat": now,
            "last_successful_heartbeat": last_successful_heartbeat,
            "status": status,
            "peer_reachable": peer_reachable,
            "peer_host": peer_host,
            "heartbeat_history": history,
        }
        save_state(state)
        time.sleep(30)

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"status": "ok", "version": VERSION}).encode())
        elif self.path == "/api/twin/status":
            state = {}
            if os.path.exists(STATE_PATH):
                try:
                    with open(STATE_PATH, "r") as f:
                        state = json.load(f)
                except Exception:
                    # intentional: state file may be missing/corrupted, return empty
                    state = {}
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(state).encode())
        elif self.path == "/api/twin/config":
            self._send_json(200, load_config())
        elif self.path == "/api/twin/peer-role":
            cfg = load_config()
            peer_host = cfg.get("peer_host", "")
            peer_port = int(cfg.get("peer_port", 80))
            my_role = cfg.get("role", "active")
            peer_role = "passive" if my_role == "active" else "active"
            source = "mirror"
            error = None
            if peer_host:
                try:
                    url = f"http://{peer_host}:{peer_port}/api/twin/status"
                    req = urllib.request.Request(url, headers={"User-Agent": "ethos-twin"})
                    with urllib.request.urlopen(req, timeout=5) as resp:
                        if resp.status == 200:
                            data = json.load(resp)
                            peer_my_role = data.get("my_role")
                            if peer_my_role in ("active", "passive"):
                                peer_role = peer_my_role
                                source = "probe"
                except Exception as e:
                    # Probe failed, keep mirror fallback
                    error = str(e)
            self._send_json(200, {"peer_role": peer_role, "source": source, "error": error})
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path not in ("/api/twin/config", "/api/twin/test-connection"):
            self.send_response(404)
            self.end_headers()
            return
        length = int(self.headers.get("Content-Length", 0) or 0)
        raw = self.rfile.read(length) if length else b""
        try:
            data = json.loads(raw.decode("utf-8")) if raw else {}
        except (ValueError, UnicodeDecodeError):
            self._send_json(400, {"ok": False, "error": "invalid JSON body"})
            return
        if not isinstance(data, dict):
            self._send_json(400, {"ok": False, "error": "body must be a JSON object"})
            return
        if self.path == "/api/twin/test-connection":
            peer_host = str(data.get("peer_host", "")).strip()
            try:
                peer_port = int(data.get("peer_port", 80))
            except (TypeError, ValueError):
                self._send_json(400, {"ok": False, "error": "peer_port must be an integer"})
                return
            if not 1 <= peer_port <= 65535:
                self._send_json(400, {"ok": False, "error": "peer_port must be 1-65535"})
                return
            if not peer_host:
                self._send_json(400, {"ok": False, "error": "peer_host is required"})
                return
            try:
                import socket
                s = socket.socket()
                s.settimeout(5)
                s.connect((peer_host, peer_port))
                s.close()
                self._send_json(200, {"ok": True, "detail": "Peer reachable"})
            except Exception as e:
                self._send_json(200, {"ok": False, "detail": f"Peer unreachable: {e}"})
            return
        cfg = load_config()
        peer_host = str(data.get("peer_host", cfg.get("peer_host", ""))).strip()
        try:
            peer_port = int(data.get("peer_port", cfg.get("peer_port", 80)))
        except (TypeError, ValueError):
            self._send_json(400, {"ok": False, "error": "peer_port must be an integer"})
            return
        if not 1 <= peer_port <= 65535:
            self._send_json(400, {"ok": False, "error": "peer_port must be 1-65535"})
            return
        role = data.get("role", cfg.get("role", "active"))
        if role not in ("active", "passive"):
            self._send_json(400, {"ok": False, "error": "role must be 'active' or 'passive'"})
            return
        my_host = str(data.get("my_host", cfg.get("my_host", ""))).strip()
        new_cfg = {
            "peer_host": peer_host,
            "peer_port": peer_port,
            "role": role,
            "my_host": my_host,
        }
        if not save_config(new_cfg):
            self._send_json(500, {"ok": False, "error": "failed to write config"})
            return
        self._send_json(200, {"ok": True, "config": new_cfg})

    do_PUT = do_POST

    def _send_json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return

def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    t = threading.Thread(target=heartbeat_loop, daemon=True)
    t.start()
    # Loopback bind: the manifest declares no ui.expose (loopback is the default)
    # and EthOS core reaches the service on localhost — same pattern as
    # ethos-nzb-engine. (Ticket 449: port moved 8110 → 8111.)
    try:
        server = HTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as exc:
        # A busy port is a misconfiguration, not a crash: exit with a readable
        # message instead of a traceback the supervisor would restart-loop on (#207).
        print(f"ethos-twin cannot bind 127.0.0.1:{PORT}: {exc} — another process holds "
              f"this port; EthOS re-maps busy ports automatically, so a manual "
              f"ETHOS_PACKAGE_PORT must point at a free one.", file=sys.stderr, flush=True)
        raise SystemExit(2) from None
    print(f"ethos-twin listening on 127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass

if __name__ == "__main__":
    main()
