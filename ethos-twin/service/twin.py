import os
import json
import time
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

DATA_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR", "/data")
CONFIG_PATH = os.path.join(DATA_DIR, "config.json")
STATE_PATH = os.path.join(DATA_DIR, "state.json")

def load_config():
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r") as f:
                return json.load(f)
        except Exception:
            pass
    return {"peer_host": "", "peer_port": 80, "role": "active", "my_host": ""}

def save_state(state):
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(STATE_PATH, "w") as f:
        json.dump(state, f)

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
                prev_state = {}
        last_success = prev_state.get("last_successful_heartbeat", now)
        state = {
            "my_role": cfg.get("role", "active"),
            "peer_role": "passive",
            "last_heartbeat": now,
            "last_successful_heartbeat": last_success,
            "status": "active",
            "peer_reachable": False,
            "peer_host": peer_host,
        }
        if peer_host:
            try:
                import socket
                s = socket.socket()
                s.settimeout(5)
                s.connect((peer_host, peer_port))
                s.close()
                state["peer_reachable"] = True
                state["status"] = "active"
                state["last_successful_heartbeat"] = now
            except Exception as e:
                state["peer_reachable"] = False
                # degrade after 3 periods (~90s) without successful probe
                age = now - last_success
                if age > 90:
                    state["status"] = "degraded"
                else:
                    state["status"] = prev_state.get("status", "active")
        save_state(state)
        time.sleep(30)

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"status": "ok", "version": "0.1.1"}).encode())
        elif self.path == "/api/twin/status":
            state = {}
            if os.path.exists(STATE_PATH):
                try:
                    with open(STATE_PATH, "r") as f:
                        state = json.load(f)
                except Exception:
                    state = {}
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(state).encode())
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format, *args):
        return

def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    t = threading.Thread(target=heartbeat_loop, daemon=True)
    t.start()
    # Loopback bind: the manifest declares no ui.expose (loopback is the default)
    # and EthOS core reaches the service on localhost — same pattern as
    # ethos-nzb-engine. (Ticket 449: port moved 8110 → 8111.)
    server = HTTPServer(("127.0.0.1", 8111), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass

if __name__ == "__main__":
    main()
