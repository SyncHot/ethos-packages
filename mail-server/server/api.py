"""EthOS Mail Server — package directory and setup-wizard API.

Listens inside the container on ``MAIL_API_PORT`` (default 8097); compose
publishes it as ``127.0.0.1:8097`` on the NAS, so the only way in is EthOS's
authenticated ``/api/packages/mail-server/proxy/`` endpoint — the same
loopback pattern vmm uses.

The service is read-only. It never touches mail accounts, never sees passwords
beyond the one-shot generated first-account note and never writes: it scans the
docker-mailserver config volume for account files (v17 stores
``address|{hash}`` lines in ``*.cf`` files; older layouts used
``address:secret``) and reports the addresses plus the static port map to the
EthOS window. If the scan finds nothing — a layout this version does not know
yet — the window shows an empty state with the ``setup email add`` hint instead
of guessing.

Configuration (domain, hostname, relay provider, public IP) is owned by the
EthOS core: the native window saves manifest ``settings`` through
``POST /api/packages/mail-server/settings`` and the core interpolates them into
compose. This service only reads the non-secret values to render the wizard,
DNS checklist and reverse-proxy guidance; ``MAIL_RELAY_PASSWORD`` is never
passed to this container.
"""

import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

CONFIG_ROOT = Path(os.environ.get("MAIL_CONFIG_DIR", "/mail-config"))


def _int_env(name: str, default: int, low: int = 1, high: int = 65535) -> int:
    """Read an integer environment variable, falling back to ``default``."""
    try:
        value = int(str(os.environ.get(name, str(default))).strip())
    except (TypeError, ValueError):
        return default
    return max(low, min(high, value))


PORT = _int_env("MAIL_API_PORT", 8097)
HOSTNAME = os.environ.get("MAIL_HOSTNAME", "mail.ethos.lan")
DOMAIN = os.environ.get("MAIL_DOMAIN", "")
PUBLIC_IP = os.environ.get("MAIL_PUBLIC_IP", "")
RELAY_PROVIDER = (os.environ.get("MAIL_RELAY_PROVIDER", "selfhosted") or "selfhosted").strip().lower()
RELAY_HOST = os.environ.get("MAIL_RELAY_HOST", "").strip()
RELAY_PORT = _int_env("MAIL_RELAY_PORT", 587)
RELAY_USER = os.environ.get("MAIL_RELAY_USER", "").strip()


def _webmail_port() -> int:
    """Host port Roundcube is published on (compose MAIL_WEBMAIL_PORT, default 8200)."""
    try:
        return int(os.environ.get("MAIL_WEBMAIL_PORT", "8200"))
    except (TypeError, ValueError):
        return 8200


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

# Known outbound relays for the setup wizard. Port 587 (STARTTLS) is the safe
# default for docker-mailserver's RELAY_PORT; providers may still need an app
# password / SMTP credential or an account-specific sender address.
PROVIDERS = [
    {
        "id": "selfhosted",
        "label": "Własny serwer (bez relay)",
        "host": "",
        "port": 587,
        "spf_include": "",
        "imap": "",
        "note": "Poczta wysyłana bezpośrednio z NAS. Wymaga publicznego IP, otwartego portu 25 i rekordu PTR.",
    },
    {
        "id": "ovh",
        "label": "OVH",
        "host": "ssl0.ovh.net",
        "port": 587,
        "spf_include": "mx.ovh.com",
        "imap": "ssl0.ovh.net",
        "note": "Login to pełny adres e-mail; port 587 STARTTLS (OVH oferuje też 465).",
    },
    {
        "id": "gmail",
        "label": "Gmail / Google Workspace",
        "host": "smtp.gmail.com",
        "port": 587,
        "spf_include": "_spf.google.com",
        "imap": "imap.gmail.com",
        "note": "Zwykle wymaga hasła aplikacji (2FA) albo OAuth2; konto musi mieć włączone SMTP.",
    },
    {
        "id": "microsoft365",
        "label": "Microsoft 365",
        "host": "smtp.office365.com",
        "port": 587,
        "spf_include": "spf.protection.outlook.com",
        "imap": "outlook.office365.com",
        "note": "Basic auth jest często wyłączony w tenantach M365 — użyj hasła aplikacji / connectora SMTP.",
    },
    {
        "id": "homepl",
        "label": "home.pl",
        "host": "smtp.home.pl",
        "port": 587,
        "spf_include": "",
        "imap": "imap.home.pl",
        "note": "Wpisz login i hasło skrzynki home.pl; SPF/include skopiuj z panelu providera.",
    },
    {
        "id": "nazwapl",
        "label": "nazwa.pl",
        "host": "smtp.nazwa.pl",
        "port": 587,
        "spf_include": "",
        "imap": "imap.nazwa.pl",
        "note": "Wpisz login i hasło skrzynki nazwa.pl; SPF/include skopiuj z panelu providera.",
    },
    {
        "id": "custom",
        "label": "Inny provider (custom)",
        "host": "",
        "port": 587,
        "spf_include": "",
        "imap": "",
        "note": "Podaj host SMTP, port (najlepiej 587) oraz login i hasło; SPF uzupełnij wg panelu providera.",
    },
]
PROVIDER_BY_ID = {item["id"]: item for item in PROVIDERS}

_HOST_RE = re.compile(
    r"^(?=.{1,253}$)(?!-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    r"(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$"
)
_PUBLIC_IP_RE = re.compile(r"^[0-9A-Za-z:.%_-]{1,64}$")


def _clean_host(value: object, fallback: str) -> str:
    text = str(value or "").strip().lower().rstrip(".")
    if text and _HOST_RE.fullmatch(text):
        return text
    return fallback.strip().lower()


def _clean_provider(value: object, fallback: str) -> str:
    text = str(value or "").strip().lower()
    if text in PROVIDER_BY_ID:
        return text
    return fallback if fallback in PROVIDER_BY_ID else "selfhosted"


def _clean_public_ip(value: object, fallback: str) -> str:
    text = str(value or "").strip()
    if not text:
        return fallback
    if _PUBLIC_IP_RE.fullmatch(text):
        return text
    return fallback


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


def scan_dkim(domain: str) -> list[dict]:
    """Find public DKIM TXT records generated in the docker-mailserver config volume."""
    records: list[dict] = []
    if not CONFIG_ROOT.is_dir():
        return records
    checked = 0
    for path in sorted(CONFIG_ROOT.rglob("*.txt")):
        if checked >= 200 or len(records) >= 4:
            break
        checked += 1
        if path.name == FIRST_ACCOUNT_FILE or not path.is_file():
            continue
        if domain and domain not in str(path):
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="replace")[:32768]
        except OSError:
            continue
        if "DKIM1" not in text.upper():
            continue
        compact = " ".join(
            line.strip()
            for line in text.splitlines()
            if line.strip() and not line.strip().startswith(";")
        )
        match = re.search(r"(v=DKIM1;.*?)(?:\"?\s*\)?\s*)$", compact, re.IGNORECASE)
        value = match.group(1).strip().strip('"').strip() if match else compact
        value = re.sub(r"\s+", " ", value).strip().strip('"').strip()
        if not value:
            continue
        selector = path.stem.split(".", 1)[0] or "mail"
        if selector in ("key", "public"):
            selector = "mail"
        records.append({"selector": selector, "domain": domain, "value": value, "file": path.name})
    return records


def dns_records(domain: str, hostname: str, provider: str, public_ip: str,
                dkim: list[dict] | None = None) -> list[dict]:
    """Build the DNS checklist for the wizard from the selected mode/provider."""
    preset = PROVIDER_BY_ID.get(provider) or PROVIDER_BY_ID["selfhosted"]
    mail_host = hostname or f"mail.{domain}"
    ip_value = public_ip or "<publiczny-IP-NAS>"
    relay_mode = provider != "selfhosted"
    spf_parts = ["v=spf1", "mx"]
    spf_note = "SPF: zezwól serwerowi NAS na wysyłkę."
    if relay_mode:
        include = str(preset.get("spf_include") or "").strip()
        if include:
            spf_parts.append(f"include:{include}")
            spf_note = f"SPF: NAS + relay {preset.get('label')} (include:{include})."
        else:
            spf_note = (
                "SPF: dopisz include providera z jego panelu (np. include:twoj-provider.tld) "
                "obok mx; bez tego część odbiorców odrzuci relay."
            )
    spf_parts.append("~all")
    spf_value = " ".join(spf_parts)

    dkim_records = dkim if dkim is not None else scan_dkim(domain)
    if dkim_records:
        dkim_selector = str(dkim_records[0].get("selector") or "mail")
        dkim_value = str(dkim_records[0].get("value") or "")
        dkim_note = "Wykryto klucz DKIM w wolumenie docker-mailserver."
    else:
        dkim_selector = "mail"
        dkim_value = "<wklej klucz v=DKIM1; ... z setup config dkim>"
        dkim_note = (
            f"Po pierwszym starcie wygeneruj klucz: docker exec ethos-mail setup config dkim "
            f"domain {domain}; potem odśwież ten krok."
        )

    return [
        {
            "type": "A",
            "name": mail_host,
            "value": ip_value,
            "note": "Rekord A (oraz AAAA, jeśli masz IPv6) wskazujący host poczty na NAS.",
        },
        {
            "type": "MX",
            "name": domain,
            "value": mail_host,
            "priority": 10,
            "note": "Poczta przychodząca na NAS (jeśli domena ma odbierać pocztę tutaj).",
        },
        {
            "type": "TXT",
            "name": domain,
            "value": spf_value,
            "note": spf_note,
        },
        {
            "type": "TXT",
            "name": f"{dkim_selector}._domainkey.{domain}",
            "value": dkim_value,
            "note": dkim_note,
        },
        {
            "type": "TXT",
            "name": f"_dmarc.{domain}",
            "value": f"v=DMARC1; p=none; rua=mailto:postmaster@{domain}",
            "note": "DMARC: zacznij od p=none, po weryfikacji zaostrz do quarantine/reject.",
        },
        {
            "type": "PTR",
            "name": ip_value,
            "value": mail_host,
            "note": "Reverse DNS (PTR) ustaw w panelu ISP; ważne przy bezpośredniej wysyłce bez relay.",
        },
    ]


def reverse_proxy_guide(public_ip: str, hostname: str) -> dict:
    """Human-readable instructions for both reverse-proxy situations (#180)."""
    host = hostname or "mail.example.com"
    ip_hint = public_ip or "<publiczny-IP-NAS>"
    return {
        "with_proxy": {
            "title": "Mam reverse proxy (np. pakiet Domains / Caddy)",
            "summary": "Proxy HTTPS dotyczy tylko webmaila; SMTP/IMAP działają bezpośrednio.",
            "steps": [
                f"W pakiecie Domains dodaj route {host} → http://127.0.0.1:{WEBMAIL_PORT} (Roundcube).",
                "Certyfikat ACME wystaw dla webmaila; porty 25/465/587/993 nadal publikuj bezpośrednio z NAS.",
                "Nie proxuj SMTP/IMAPS przez HTTP reverse proxy — klienci poczty łączą się z portami 465/587/993.",
            ],
        },
        "without_proxy": {
            "title": "Nie mam reverse proxy — co zrobić",
            "summary": "Reverse proxy nie jest wymagany, żeby poczta działała.",
            "steps": [
                f"Webmail otwórz bezpośrednio: http://{ip_hint}:{WEBMAIL_PORT} (Roundcube); certyfikat jest self-signed — zaakceptuj ostrzeżenie lub podmień cert.",
                "Na routerze przekieruj porty 25 (SMTP), 465 (SMTPS), 587 (STARTTLS), 993 (IMAPS) na IP NAS; port 8200 tylko jeśli webmail ma być dostępny z WAN.",
                "W DNS ustaw A/AAAA hosta na publiczny IP NAS, MX domeny na ten host i PTR; poczta działa bez HTTPS/rev proxy.",
                "Jeśli ISP blokuje port 25 lub nie masz publicznego IP: wybierz relay u providera (OVH/Gmail/M365) w kroku 2; odbiór poczty bez publicznego IP wymaga MX u providera albo VPS.",
                "Później możesz doinstalować pakiet Domains i dodać route HTTPS dla webmaila — bez zmian w SMTP/IMAP.",
            ],
        },
    }


def config_payload() -> dict:
    mailboxes = scan_mailboxes()
    return {
        "hostname": HOSTNAME,
        "domain": DOMAIN,
        "public_ip": PUBLIC_IP,
        "domains": domains(mailboxes),
        "ports": PORTS,
        "webmail_port": WEBMAIL_PORT,
        "first_account": first_account(),
        "relay": {
            "provider": RELAY_PROVIDER,
            "host": RELAY_HOST,
            "port": RELAY_PORT,
            "user": RELAY_USER,
            "configured": bool(RELAY_HOST),
        },
        "dkim": scan_dkim(DOMAIN),
    }


def wizard_payload(domain: str | None = None, hostname: str | None = None,
                   provider: str | None = None, public_ip: str | None = None) -> dict:
    clean_domain = _clean_host(domain if domain is not None else DOMAIN, DOMAIN or "ethos.lan")
    clean_hostname = _clean_host(hostname if hostname is not None else HOSTNAME,
                                 HOSTNAME or f"mail.{clean_domain}")
    clean_provider = _clean_provider(provider if provider is not None else RELAY_PROVIDER, RELAY_PROVIDER)
    clean_ip = _clean_public_ip(public_ip if public_ip is not None else PUBLIC_IP, PUBLIC_IP)
    dkim = scan_dkim(clean_domain)
    return {
        "domain": clean_domain,
        "hostname": clean_hostname,
        "provider": clean_provider,
        "public_ip": clean_ip,
        "providers": PROVIDERS,
        "records": dns_records(clean_domain, clean_hostname, clean_provider, clean_ip, dkim),
        "dkim": dkim,
        "reverse_proxy": reverse_proxy_guide(clean_ip, clean_hostname),
        "config": config_payload(),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "EthOSMailDir/1.1"

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 — stdlib naming
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = parse_qs(parsed.query)
        if path == "/api/health":
            self._send(200, {"status": "ok", "service": "mail-server"})
        elif path == "/api/config":
            self._send(200, config_payload())
        elif path == "/api/mailboxes":
            mailboxes = scan_mailboxes()
            self._send(200, {"mailboxes": mailboxes, "count": len(mailboxes)})
        elif path == "/api/providers":
            self._send(200, {"providers": PROVIDERS, "current": RELAY_PROVIDER, "default_port": 587})
        elif path == "/api/dns":
            payload = wizard_payload(
                domain=(query.get("domain") or [None])[0],
                hostname=(query.get("hostname") or [None])[0],
                provider=(query.get("provider") or [None])[0],
                public_ip=(query.get("public_ip") or [None])[0],
            )
            self._send(200, payload)
        elif path == "/api/wizard":
            self._send(200, wizard_payload())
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
