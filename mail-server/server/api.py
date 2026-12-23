"""EthOS Mail Server — package directory service.

Listens inside the container on ``MAIL_API_PORT`` (default 8097); compose
publishes it as ``127.0.0.1:8097`` on the NAS, so the only way in is EthOS's
authenticated ``/api/packages/mail-server/proxy/`` endpoint — the same
loopback pattern vmm uses.

The service is strictly read-only. It never touches mail accounts, never sees
passwords beyond the one-shot generated first-account note and never writes:
it scans the docker-mailserver config volume for account files (v17 stores
``address|{hash}`` lines in ``*.cf`` files; older layouts used
``address:secret``) and reports the addresses plus the static port map to the
EthOS window. If the scan finds nothing — a layout this version does not know
yet — the window shows an empty state with the ``setup email add`` hint instead
of guessing.
"""

import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

CONFIG_ROOT = Path(os.environ.get("MAIL_CONFIG_DIR", "/mail-config"))
PORT = int(os.environ.get("MAIL_API_PORT", "8097"))
HOSTNAME = os.environ.get("MAIL_HOSTNAME", "mail.ethos.lan")
DOMAIN = os.environ.get("MAIL_DOMAIN", "")


def _webmail_port() -> int:
    """Host port Roundcube is published on (compose MAIL_WEBMAIL_PORT, default 8110)."""
    try:
        return int(os.environ.get("MAIL_WEBMAIL_PORT", "8110"))
    except (TypeError, ValueError):
        return 8110


WEBMAIL_PORT = _webmail_port()

# `address|{hash}` (docker-mailserver v17) or `address:secret` (older layouts).
ACCOUNT_LINE = re.compile(r"^([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})[|:]")

# One-shot generated first-account note written by files/first-account.sh
# (ethos-packages#89) so a fresh install's credentials are discoverable in the
# window instead of only in container logs. Read-only; deleting the file hides
# the note again.
FIRST_ACCOUNT_FILE = "ethos-first-account.txt"

PORTS = [
    {"port": 25, "service": "SMTP", "description": "Server-to-server delivery"},
    {"port": 465, "service": "SMTPS", "description": "Submission over implicit TLS"},
    {"port": 587, "service": "STARTTLS", "description": "Client submission"},
    {"port": 993, "service": "IMAPS", "description": "IMAP over TLS"},
    {"port": WEBMAIL_PORT, "service": "HTTP", "description": "Roundcube webmail"},
]


def scan_mailboxes() -> list[dict]:
    """Collect mailbox addresses from every ``*.cf`` file in the config volume."""
    mailboxes: list[dict] = []
    seen: set[str] = set()
    if not CONFIG_ROOT.is_dir():
        return mailboxes
    for path in sorted(CONFIG_ROOT.rglob("*.cf")):
        if not path.is_file():
            continue
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for line in lines:
            match = ACCOUNT_LINE.match(line.strip())
            if not match:
                continue
            address = match.group(1)
            if address in seen:
                continue
            seen.add(address)
            mailboxes.append({"address": address, "domain": address.split("@", 1)[1]})
    mailboxes.sort(key=lambda item: item["address"])
    return mailboxes


def first_account() -> dict | None:
    """Return the generated first-account note, or None when absent/unreadable."""
    path = CONFIG_ROOT / FIRST_ACCOUNT_FILE
    if not path.is_file():
        return None
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    fields: dict[str, str] = {}
    for line in text.splitlines():
        key, _, value = line.partition("=")
        if key.strip() and value.strip():
            fields[key.strip()] = value.strip()
    address = fields.get("address", "")
    password = fields.get("password", "")
    if not address or not password:
        return None
    return {"address": address, "password": password}


def domains(mailboxes: list[dict]) -> list[str]:
    found = {item["domain"] for item in mailboxes}
    if DOMAIN:
        found.add(DOMAIN)
    return sorted(found)


class Handler(BaseHTTPRequestHandler):
    server_version = "EthOSMailDir/1.0"

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 — stdlib naming
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path == "/api/health":
            self._send(200, {"status": "ok", "service": "mail-server"})
        elif path == "/api/config":
            self._send(200, {
                "hostname": HOSTNAME,
                "domain": DOMAIN,
                "domains": domains(scan_mailboxes()),
                "ports": PORTS,
                "webmail_port": WEBMAIL_PORT,
                "first_account": first_account(),
            })
        elif path == "/api/mailboxes":
            mailboxes = scan_mailboxes()
            self._send(200, {"mailboxes": mailboxes, "count": len(mailboxes)})
        else:
            self._send(404, {"error": "not found"})

    def log_message(self, format: str, *args) -> None:  # noqa: A003 — stdlib signature
        # EthOS shows container stdout in the Logs app; keep one line per call.
        print(f"{self.command} {self.path} -> {format % args}", flush=True)


def main() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"mail-server directory API listening on :{PORT} (config root {CONFIG_ROOT})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()