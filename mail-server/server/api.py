"""EthOS Mail Server — package directory, setup-wizard and accounts API.

Listens inside the container on ``MAIL_API_PORT`` (default 8097); compose
publishes it as ``127.0.0.1:8097`` on the NAS, so the only way in is EthOS's
authenticated ``/api/packages/mail-server/proxy/`` endpoint — the same
loopback pattern vmm uses.

The service reads the docker-mailserver config volume (v17 stores
``address|{hash}`` lines in ``*.cf`` files; older layouts used
``address:secret``) and, since 1.2.0 (ethos-packages#179), also manages the
hybrid account model from the EthOS window: NAS-linked accounts, mail-only
accounts with their own password, aliases and per-domain catch-all. Mutations
are written back into the same volume — managed accounts are projected to
``ethos-accounts.cf`` in the docker-mailserver v17 format with a
``{SHA512-CRYPT}`` hash, metadata (kind/nas_user, aliases, catch-all) lives in
``ethos-mail-meta.json`` — and take effect after a stack restart that the UI
triggers through EthOS's package action endpoint (no manual ``docker exec``,
no docker socket). Passwords are only ever received in request bodies, hashed
with SHA512-CRYPT and never returned by any endpoint nor written to logs; the
one-shot generated first-account note remains the single exception it always
was. Mutating endpoints require the ``X-Ethos-Role: admin`` header that EthOS's
package proxy derives server-side from the session.

If the scan finds nothing — a layout this version does not know yet — the
window shows an empty state with the ``setup email add`` hint instead of
guessing.

Configuration (domain, hostname, relay provider, public IP) is owned by the
EthOS core: the native window saves manifest ``settings`` through
``POST /api/packages/mail-server/settings`` and the core interpolates them into
compose. This service only reads the non-secret values to render the wizard,
DNS checklist and reverse-proxy guidance; ``MAIL_RELAY_PASSWORD`` is never
passed to this container.
"""

import hashlib
import json
import os
import re
import secrets
import threading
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

# Hybrid-account management (ethos-packages#179). Managed accounts are
# projected into MANAGED_ACCOUNTS_FILE in the docker-mailserver v17
# ``address|{hash}`` format so the existing mailbox scan (and docker-mailserver
# itself after a restart) sees them; EthOS-only metadata (account kind, NAS
# user link, aliases, catch-all) lives in MANAGED_META_FILE. Both are written
# atomically (tmp + os.replace) with mode 0600 — the .cf file holds password
# hashes and must never become world-readable.
MANAGED_ACCOUNTS_FILE = "postfix-accounts.cf"
LEGACY_MANAGED_ACCOUNTS_FILE = "ethos-accounts.cf"
VIRTUAL_FILE = "postfix-virtual.cf"
MANAGED_META_FILE = "ethos-mail-meta.json"
MIN_PASSWORD_LENGTH = 10
MAX_PASSWORD_LENGTH = 128
MAX_BODY_BYTES = 64 * 1024
# Mutations are serialized: the stdlib server is threaded and two concurrent
# writes would race on the read-modify-write of the meta file.
_state_lock = threading.Lock()


class MailApiError(Exception):
    """Error carrying an HTTP status for the window; message is user-safe."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message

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


# ---------------------------------------------------------------------------
# Hybrid accounts, aliases and catch-all (ethos-packages#179)
#
# Storage model — two files inside the mail-config volume:
#
#   ethos-accounts.cf     docker-mailserver v17 format: one ``address|{hash}``
#                         line per managed account. The mailbox scan above
#                         reads these back, so after a restart
#                         docker-mailserver serves exactly the accounts EthOS
#                         wrote.
#   ethos-mail-meta.json  EthOS-only metadata: {"accounts": {address: {kind,
#                         nas_user, hash}}, "aliases": [{source,
#                         destinations[]}], "catchall": {domain: destination}}.
#
# Passwords are received in request bodies only, hashed with SHA512-CRYPT
# (dovecot's ``{SHA512-CRYPT}`` scheme — the same one docker-mailserver uses)
# and never returned by any endpoint nor logged. NAS-linked accounts are linked
# to an EthOS user by metadata only; because there is no PAM/LDAP bridge they
# still need their own mail password to be real Docker Mailserver mailboxes.
# ---------------------------------------------------------------------------

ADDRESS_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")


def _known_domains() -> set[str]:
    """Domains this server may serve: MAIL_DOMAIN plus every scanned one."""
    found = {DOMAIN.strip().lower()} if DOMAIN else set()
    for mailbox in scan_mailboxes():
        found.add(mailbox["domain"].lower())
    return {d for d in found if d}


def _validate_address(raw: object, what: str = "Adres") -> str:
    address = str(raw or "").strip().lower()
    if not ADDRESS_RE.match(address):
        raise MailApiError(400, f"{what} '{raw}' nie jest poprawnym adresem e-mail.")
    return address


def _validate_domain(raw: object) -> str:
    domain = str(raw or "").strip().lower().rstrip(".")
    if not re.match(r"^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$", domain):
        raise MailApiError(400, f"Domena '{raw}' nie jest poprawna.")
    known = _known_domains()
    if known and domain not in known:
        raise MailApiError(
            400,
            f"Domena '{domain}' nie istnieje na tym serwerze "
            f"(znane domeny: {', '.join(sorted(known))}).",
        )
    return domain


def _validate_password(raw: object) -> str:
    password = str(raw or "")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise MailApiError(
            400, f"Hasło musi mieć co najmniej {MIN_PASSWORD_LENGTH} znaków."
        )
    if len(password) > MAX_PASSWORD_LENGTH:
        raise MailApiError(
            400, f"Hasło może mieć co najwyżej {MAX_PASSWORD_LENGTH} znaków."
        )
    return password


# ---------------------------------------------------------------------------
# Pure-Python SHA512-CRYPT ($6$) — the sha2-crypt algorithm.
#
# Implemented in-module (no stdlib ``crypt`` dependency, which Python 3.13+
# removed and musl/Alpine only partially provides) so account hashing behaves
# identically in the python:3.12 runtime container and on any host. The output
# is byte-for-byte compatible with ``openssl passwd -6`` / glibc crypt(3), which
# is what Dovecot (and therefore docker-mailserver) verifies against.
# ---------------------------------------------------------------------------

_SHA512_B64 = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_SHA512_SALT_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
_SHA512_ROUNDS = 5000
# Byte transposition applied to the final digest before base64 (sha2-crypt spec).
_SHA512_TRANSPOSE = (
    42, 21, 0, 1, 43, 22, 23, 2, 44, 45, 24, 3, 4, 46, 25, 26, 5, 47, 48, 27,
    6, 7, 49, 28, 29, 8, 50, 51, 30, 9, 10, 52, 31, 32, 11, 53, 54, 33, 12, 13,
    55, 34, 35, 14, 56, 57, 36, 15, 16, 58, 37, 38, 17, 59, 60, 39, 18, 19, 61,
    40, 41, 20, 62, 63,
)


def _sha512_repeat(source: bytes, size: int) -> bytes:
    """Repeat ``source`` to at least ``size`` bytes, then truncate to ``size``."""
    mult = 1 + (size - 1) // len(source)
    return (source * mult)[:size]


def _sha512_b64(data: bytes) -> str:
    """Little-endian crypt base64 (the ``./0-9A-Za-z`` alphabet sha2-crypt uses)."""
    out: list[str] = []
    chunks, tail = divmod(len(data), 3)
    i = 0
    for _ in range(chunks):
        v1, v2, v3 = data[i], data[i + 1], data[i + 2]
        out.append(_SHA512_B64[v1 & 0x3F])
        out.append(_SHA512_B64[((v2 & 0x0F) << 2) | (v1 >> 6)])
        out.append(_SHA512_B64[((v3 & 0x03) << 4) | (v2 >> 4)])
        out.append(_SHA512_B64[v3 >> 2])
        i += 3
    if tail == 1:
        v1 = data[i]
        out.append(_SHA512_B64[v1 & 0x3F])
        out.append(_SHA512_B64[v1 >> 6])
    elif tail == 2:
        v1, v2 = data[i], data[i + 1]
        out.append(_SHA512_B64[v1 & 0x3F])
        out.append(_SHA512_B64[((v2 & 0x0F) << 2) | (v1 >> 6)])
        out.append(_SHA512_B64[v2 >> 4])
    return "".join(out)


def _sha512_crypt_raw(password: str, salt: str, rounds: int = _SHA512_ROUNDS) -> str:
    """Return the ``$6$<salt>$<hash>`` string for ``password``/``salt``."""
    pwd = password.encode("utf-8")
    salt_b = salt.encode("ascii")
    pwd_len = len(pwd)
    salt_len = len(salt_b)

    # B = H(P + S + P)
    db = hashlib.sha512(pwd + salt_b + pwd).digest()

    # A = H(P + S + repeat(B, len(P)) + <B-or-P per bit of len(P)>)
    a_ctx = hashlib.sha512(pwd + salt_b)
    a_ctx.update(_sha512_repeat(db, pwd_len))
    i = pwd_len
    while i:
        a_ctx.update(db if i & 1 else pwd)
        i >>= 1
    da = a_ctx.digest()

    # P digest: the password hashed len(P) times, repeated to len(P) bytes.
    # Passwords are capped at MAX_PASSWORD_LENGTH, so this stays cheap.
    dp = _sha512_repeat(hashlib.sha512(pwd * pwd_len).digest(), pwd_len)

    # S digest: salt stretched by the first A byte.
    ds = hashlib.sha512(salt_b * (16 + da[0])).digest()[:salt_len]

    # C digest: variable-rounds mix of A, P and S (sha2-crypt spec loop).
    dc = da
    for i in range(rounds):
        ctx = hashlib.sha512(dp if i & 1 else dc)
        if i % 3:
            ctx.update(ds)
        if i % 7:
            ctx.update(dp)
        ctx.update(dc if i & 1 else dp)
        dc = ctx.digest()

    transposed = bytes(dc[offset] for offset in _SHA512_TRANSPOSE)
    return "$6$" + salt + "$" + _sha512_b64(transposed)


def _hash_password(password: str) -> str:
    """SHA512-CRYPT hash in dovecot's ``{SHA512-CRYPT}$6$…`` form.

    Uses the pure-Python sha2-crypt above (openssl-compatible) with a fresh
    random salt per password, so it works on every runtime regardless of
    whether the stdlib crypt(3) module exists.
    """
    salt = "".join(secrets.choice(_SHA512_SALT_ALPHABET) for _ in range(16))
    try:
        hashed = _sha512_crypt_raw(password, salt)
    except (TypeError, ValueError) as exc:  # pragma: no cover — defensive
        print(f"password hashing failed: {exc}", flush=True)
        raise MailApiError(500, "Nie udało się zahashować hasła.") from exc
    return "{SHA512-CRYPT}" + hashed


def _meta_path() -> Path:
    return CONFIG_ROOT / MANAGED_META_FILE


def _accounts_cf_path() -> Path:
    return CONFIG_ROOT / MANAGED_ACCOUNTS_FILE


def _load_meta() -> dict:
    path = _meta_path()
    if not path.is_file():
        return {"accounts": {}, "aliases": [], "catchall": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        # Never destroy a corrupt meta file silently; start from empty and let
        # the next mutation rewrite it (the .cf projection stays readable).
        print(f"cannot read {path}: {exc} - starting from empty metadata", flush=True)
        return {"accounts": {}, "aliases": [], "catchall": {}}
    if not isinstance(data, dict):
        return {"accounts": {}, "aliases": [], "catchall": {}}
    data.setdefault("accounts", {})
    data.setdefault("aliases", [])
    data.setdefault("catchall", {})
    return data


def _save_meta(meta: dict) -> None:
    path = _meta_path()
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(meta, indent=2, sort_keys=True), encoding="utf-8")
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _atomic_write(path: Path, text: str) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _save_accounts_cf(meta: dict, drop: set[str] | None = None) -> None:
    """Project managed accounts into docker-mailserver's postfix-accounts.cf.

    DMS reads only ``postfix-accounts.cf``; managed lines are replaced while
    lines created by ``setup email add`` / mail-init are preserved. A legacy
    ``ethos-accounts.cf`` projection is migrated once and removed (#182).
    """
    dropped = {a.lower() for a in (drop or set())}
    managed: dict[str, str] = {}
    for line in _managed_lines(meta):
        match = ACCOUNT_LINE.match(line.strip())
        if match:
            managed[match.group(1).lower()] = line
    path = _accounts_cf_path()
    existing = path.read_text(encoding="utf-8", errors="replace").splitlines() if path.is_file() else []
    kept: list[str] = []
    seen: set[str] = set()
    for line in existing:
        match = ACCOUNT_LINE.match(line.strip())
        if match:
            address = match.group(1).lower()
            if address in managed or address in dropped or address in seen:
                continue
            seen.add(address)
        kept.append(line)
    legacy = CONFIG_ROOT / LEGACY_MANAGED_ACCOUNTS_FILE
    if legacy.is_file() and legacy.resolve() != path.resolve():
        for line in legacy.read_text(encoding="utf-8", errors="replace").splitlines():
            match = ACCOUNT_LINE.match(line.strip())
            if match:
                address = match.group(1).lower()
                if address in managed or address in dropped or address in seen:
                    continue
                seen.add(address)
            kept.append(line)
        legacy.unlink(missing_ok=True)
    lines = kept + [managed[address] for address in sorted(managed)]
    _atomic_write(path, "".join(f"{line}\n" for line in lines))


def _save_virtual_cf(meta: dict, drop: set[str] | None = None) -> None:
    """Project managed aliases and catch-all into postfix-virtual.cf.

    DMS reads aliases/catch-all only from ``postfix-virtual.cf``. External
    lines are preserved; managed source keys are replaced atomically (#182).
    """
    dropped = {key.lower() for key in (drop or set())}
    managed: dict[str, str] = {}
    for item in meta.get("aliases") or []:
        if not isinstance(item, dict):
            continue
        source = str(item.get("source", "")).strip().lower()
        destinations = [str(d).strip().lower() for d in item.get("destinations", []) if str(d).strip()]
        if source and destinations:
            managed[source] = f"{source} {','.join(destinations)}"
    for domain, destination in sorted((meta.get("catchall") or {}).items()):
        domain = str(domain).strip().lower()
        destination = str(destination).strip().lower()
        if domain and destination:
            managed[f"@{domain}"] = f"@{domain} {destination}"
    path = CONFIG_ROOT / VIRTUAL_FILE
    existing = path.read_text(encoding="utf-8", errors="replace").splitlines() if path.is_file() else []
    kept: list[str] = []
    for line in existing:
        stripped = line.strip()
        first = stripped.split()[0].lower() if stripped and not stripped.startswith("#") else ""
        if first and (first in managed or first in dropped):
            continue
        kept.append(line)
    lines = kept + [managed[key] for key in sorted(managed)]
    _atomic_write(path, "".join(f"{line}\n" for line in lines))


def _managed_lines(meta: dict) -> list[str]:
    """Rebuild the full ``address|{hash}`` projection from stored hashes."""
    lines = []
    for address in sorted(meta["accounts"]):
        entry = meta["accounts"][address]
        hashed = entry.get("hash", "") if isinstance(entry, dict) else ""
        if hashed:
            lines.append(f"{address}|{hashed}")
    return lines


def _find_account_file(address: str) -> Path | None:
    """Locate a non-managed account's ``*.cf`` file (created via setup email)."""
    address = address.lower()
    for path in sorted(CONFIG_ROOT.rglob("*.cf")):
        try:
            content = path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            print(f"cannot read {path}: {exc}", flush=True)
            continue
        for line in content.splitlines():
            match = ACCOUNT_LINE.match(line.strip())
            if match and match.group(1).lower() == address:
                return path
    return None


def list_accounts() -> dict:
    """Accounts (NAS-linked + mail-only), aliases and catch-all for the window.

    Passwords/hashes never appear in the result — only addresses, kinds and
    the NAS user link. Accounts docker-mailserver knows about but EthOS did not
    create are reported with ``kind: "external"`` so the window can show them
    without pretending to manage their passwords.
    """
    meta = _load_meta()
    managed = {
        address.lower(): entry
        for address, entry in meta["accounts"].items()
        if isinstance(entry, dict)
    }
    accounts: list[dict] = []
    seen: set[str] = set()
    for mailbox in scan_mailboxes():
        address = mailbox["address"].lower()
        seen.add(address)
        entry = managed.get(address)
        accounts.append(
            {
                "address": address,
                "domain": mailbox["domain"],
                "kind": (entry.get("kind") if entry else "external") or "external",
                "nas_user": (entry or {}).get("nas_user", ""),
                "managed": bool(entry),
                "has_password": bool((entry or {}).get("hash")),
            }
        )
    for address, entry in sorted(managed.items()):
        if address in seen:
            continue
        accounts.append(
            {
                "address": address,
                "domain": address.rsplit("@", 1)[-1],
                "kind": entry.get("kind") or "mail",
                "nas_user": entry.get("nas_user", ""),
                "managed": True,
                "has_password": bool(entry.get("hash")),
            }
        )
    accounts.sort(key=lambda item: (item["domain"], item["address"]))
    aliases = [
        {
            "source": str(item.get("source", "")).lower(),
            "destinations": [str(d).lower() for d in item.get("destinations", [])],
        }
        for item in meta["aliases"]
        if isinstance(item, dict)
    ]
    catchall = {
        str(domain).lower(): str(target).lower()
        for domain, target in meta["catchall"].items()
    }
    return {"accounts": accounts, "aliases": aliases, "catchall": catchall}


def create_account(payload: dict) -> dict:
    """Create a mail-only account or a NAS-linked account (both need a mail password)."""
    address = _validate_address(payload.get("address"), what="Konto")
    domain = address.rsplit("@", 1)[-1]
    _validate_domain(domain)
    kind = str(payload.get("kind") or "mail").lower()
    if kind not in ("nas", "mail"):
        raise MailApiError(400, f"Nieznany typ konta: '{kind}'.")
    nas_user = str(payload.get("nas_user") or "").strip()
    if kind == "nas" and not nas_user:
        raise MailApiError(400, "Konto powiązane z NAS wymaga pola 'nas_user'.")
    if kind == "nas" and not str(payload.get("password") or ""):
        raise MailApiError(
            400,
            "Konto powiązane z NAS wymaga hasła poczty (min. 10 znaków) — "
            "to osobne hasło, inne niż hasło do NAS.",
        )
    password = _validate_password(payload.get("password"))

    with _state_lock:
        meta = _load_meta()
        existing = {a.lower() for a in meta["accounts"]}
        for mailbox in scan_mailboxes():
            existing.add(mailbox["address"].lower())
        if address in existing:
            raise MailApiError(409, f"Konto {address} już istnieje.")

        entry: dict = {"kind": kind, "hash": _hash_password(password)}
        if nas_user:
            entry["nas_user"] = nas_user
        meta["accounts"][address] = entry
        _save_accounts_cf(meta)
        _save_meta(meta)
    print(f"mail account {address} created (kind={kind})", flush=True)
    return {"ok": True, "address": address, "kind": kind, "restart_required": True}


def change_password(payload: dict) -> dict:
    """Set a new mail password for any EthOS-managed account (including NAS-linked)."""
    address = _validate_address(payload.get("address"), what="Konto")
    password = _validate_password(payload.get("password"))
    with _state_lock:
        meta = _load_meta()
        entry = meta["accounts"].get(address)
        if entry is None:
            raise MailApiError(
                404,
                f"Konto {address} nie jest zarządzane przez EthOS — zmień jego "
                "hasło narzędziem docker-mailserver (setup email update).",
            )
        entry["hash"] = _hash_password(password)
        _save_accounts_cf(meta)
        _save_meta(meta)
    print(f"mail account {address} password changed", flush=True)
    return {"ok": True, "address": address, "restart_required": True}


def delete_account(payload: dict) -> dict:
    """Remove a managed account, its projection line and its metadata."""
    address = _validate_address(payload.get("address"), what="Konto")
    with _state_lock:
        meta = _load_meta()
        if address not in meta["accounts"]:
            # Maybe it lives in a setup-email-created .cf file instead.
            other = _find_account_file(address)
            if other is None:
                raise MailApiError(404, f"Konto {address} nie istnieje.")
            content = other.read_text(encoding="utf-8", errors="replace")
            kept = []
            for line in content.splitlines():
                match = ACCOUNT_LINE.match(line.strip())
                if match and match.group(1).lower() == address:
                    continue
                kept.append(line)
            other.write_text("".join(f"{line}\n" for line in kept), encoding="utf-8")
            print(f"mail account {address} deleted from {other.name}", flush=True)
            return {"ok": True, "address": address, "restart_required": True}
        del meta["accounts"][address]
        # Drop aliases that pointed at the removed account so no dangling
        # delivery target survives a delete.
        removed_sources: set[str] = set()
        kept_aliases = []
        for item in meta["aliases"]:
            if not isinstance(item, dict):
                kept_aliases.append(item)
                continue
            source = str(item.get("source", "")).lower()
            if source == address or any(str(d).lower() == address for d in item.get("destinations", [])):
                if source:
                    removed_sources.add(source)
                continue
            kept_aliases.append(item)
        meta["aliases"] = kept_aliases
        removed_catchall = {
            domain for domain, target in meta["catchall"].items() if str(target).lower() == address
        }
        meta["catchall"] = {
            domain: target
            for domain, target in meta["catchall"].items()
            if domain not in removed_catchall
        }
        _save_accounts_cf(meta, drop={address})
        _save_virtual_cf(
            meta, drop=removed_sources | {f"@{domain}" for domain in removed_catchall}
        )
        _save_meta(meta)
    print(f"mail account {address} deleted", flush=True)
    return {"ok": True, "address": address, "restart_required": True}


def upsert_alias(payload: dict) -> dict:
    """Add or replace an alias ``source -> destinations[]``."""
    source = _validate_address(payload.get("source"), what="Alias")
    raw_targets = payload.get("destinations")
    if isinstance(raw_targets, str):
        raw_targets = [part.strip() for part in raw_targets.split(",")]
    if not isinstance(raw_targets, list) or not raw_targets:
        raise MailApiError(400, "Alias musi mieć co najmniej jeden adres docelowy.")
    destinations = [
        _validate_address(target, what="Adres docelowy aliasu") for target in raw_targets
    ]
    domains_to_check = {source.rsplit("@", 1)[-1]}
    domains_to_check.update(d.rsplit("@", 1)[-1] for d in destinations)
    for domain in domains_to_check:
        _validate_domain(domain)
    with _state_lock:
        meta = _load_meta()
        meta["aliases"] = [
            item
            for item in meta["aliases"]
            if not (
                isinstance(item, dict)
                and str(item.get("source", "")).lower() == source
            )
        ]
        meta["aliases"].append({"source": source, "destinations": destinations})
        meta["aliases"].sort(key=lambda item: item["source"])
        _save_meta(meta)
        _save_virtual_cf(meta)
    print(f"mail alias {source} -> {', '.join(destinations)}", flush=True)
    return {"ok": True, "source": source, "restart_required": True}


def delete_alias(payload: dict) -> dict:
    """Remove an alias by its source address."""
    source = _validate_address(payload.get("source"), what="Alias")
    with _state_lock:
        meta = _load_meta()
        before = len(meta["aliases"])
        meta["aliases"] = [
            item
            for item in meta["aliases"]
            if not (
                isinstance(item, dict)
                and str(item.get("source", "")).lower() == source
            )
        ]
        if len(meta["aliases"]) == before:
            raise MailApiError(404, f"Alias {source} nie istnieje.")
        _save_meta(meta)
        _save_virtual_cf(meta, drop={source})
    print(f"mail alias {source} deleted", flush=True)
    return {"ok": True, "source": source, "restart_required": True}


def set_catchall(payload: dict) -> dict:
    """Route all mail for ``domain`` to ``destination`` (empty = disable)."""
    domain = _validate_domain(payload.get("domain"))
    destination = str(payload.get("destination") or "").strip().lower()
    with _state_lock:
        meta = _load_meta()
        if not destination:
            if domain not in meta["catchall"]:
                raise MailApiError(404, f"Domena {domain} nie ma catch-all.")
            del meta["catchall"][domain]
            action = "removed"
        else:
            destination = _validate_address(destination, what="Adres docelowy catch-all")
            if destination.rsplit("@", 1)[-1] != domain:
                raise MailApiError(
                    400,
                    f"Adres docelowy catch-all musi być w domenie {domain}.",
                )
            meta["catchall"][domain] = destination
            action = "set"
        _save_meta(meta)
        _save_virtual_cf(meta, drop={f"@{domain}"} if not destination else None)
    print(f"mail catch-all for {domain} {action}", flush=True)
    return {"ok": True, "domain": domain, "restart_required": True}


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
    server_version = "EthOSMailDir/1.2"

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict:
        """Parse a bounded JSON object body; never log the body itself."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise MailApiError(400, "Nieprawidłowy nagłówek Content-Length.")
        if length <= 0:
            raise MailApiError(400, "Brak treści żądania (JSON object wymagany).")
        if length > MAX_BODY_BYTES:
            raise MailApiError(413, "Treść żądania jest zbyt duża.")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as exc:
            raise MailApiError(400, "Treść żądania musi być poprawnym JSON-em.") from exc
        if not isinstance(data, dict):
            raise MailApiError(400, "Żądanie musi być obiektem JSON.")
        return data

    def _handle_mutation(self, func, payload: dict) -> None:
        """Admin-gated mutation dispatch with uniform error mapping.

        EthOS's package proxy derives ``X-Ethos-Role`` server-side from the
        session (this package has no ``user_access``, so only admins reach the
        proxy at all); re-checking here keeps the service safe even if it is
        ever reached some other way.
        """
        role = str(self.headers.get("X-Ethos-Role") or "").strip().lower()
        if role != "admin":
            self._send(403, {"error": "Zarządzanie kontami wymaga uprawnień administratora."})
            return
        try:
            result = func(payload)
        except MailApiError as exc:
            self._send(exc.status, {"error": exc.message})
            return
        self._send(200, result)

    def do_POST(self) -> None:  # noqa: N802 — stdlib naming
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        try:
            payload = self._read_json_body()
        except MailApiError as exc:
            self._send(exc.status, {"error": exc.message})
            return
        routes = {
            "/api/accounts": create_account,
            "/api/accounts/password": change_password,
            "/api/accounts/delete": delete_account,
            "/api/aliases": upsert_alias,
            "/api/aliases/delete": delete_alias,
            "/api/catchall": set_catchall,
        }
        func = routes.get(path)
        if func is None:
            self._send(404, {"error": "not found"})
            return
        self._handle_mutation(func, payload)

    def do_GET(self) -> None:  # noqa: N802 — stdlib naming
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = parse_qs(parsed.query)
        if path == "/api/health":
            self._send(200, {"status": "ok", "service": "mail-server"})
        elif path == "/api/config":
            self._send(200, config_payload())
        elif path == "/api/accounts":
            # Addresses, kinds and the NAS link only — never hashes/passwords.
            self._send(200, list_accounts())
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
