#!/usr/bin/env python3
"""EthOS Backup Manager — SSH snapshot replication service (ethos-packages#241).

Replicates one dated snapshot generation to a remote NAS over rsync/SSH and
verifies the transfer with sha256 manifests — the DSM *Snapshot Replication* /
QNAP *HBS* offsite step backup-manager was missing. The core `/api/backup/*`
router stays untouched: this loopback server owns only the replication surface
and is reached through the authenticated package proxy
``/api/packages/backup-manager/proxy/api/replication/...``, which stamps the
caller as ``X-Ethos-User`` / ``X-Ethos-Role`` (admin-only package).

Endpoints (all under /api/replication)
    GET    /health                     liveness + version + rsync/ssh probe
    GET    /targets                    list SSH targets (key material never included)
    POST   /targets                    create target {name, host, port, user, remote_path, key_pem}
    PUT    /targets/<id>               update target (fields optional, key rotation optional)
    DELETE /targets/<id>               delete target + its SSH key file
    POST   /runs                       start replication {target_id, source, generation} → 202
    GET    /runs                       run history, newest first (bounded)

Endpoints (snapshot browser, ethos-packages#242 — under /api/snapshots)
    GET    /files?target=&generation=&path=&offset=&limit=
                                       read-only file tree of one generation
                                       (paginated; size + mtime per entry)
    POST   /restore-file               {target, generation, path, source_root}
                                       copy one file back to the live backup
                                       source (atomic replace, folder backups)

Security model (mirrors ethos-replication#250)
  • the SSH private key is accepted once (create/update), written to
    ``<data>/ssh-keys/<target>.pem`` with mode 0600 and never returned by any
    endpoint, logged or passed on a command line — only its path reaches
    ``ssh -i``; password auth is impossible (``BatchMode=yes``, no field);
  • rsync/ssh are spawned as argument lists (never ``shell=True``); host, user,
    remote path and generation name are validated against conservative
    charsets before they reach an argv slot;
  • the replicated source must be an existing directory whose basename equals
    the generation name (a generation folder under a backup destination), it
    may not live inside a protected system root, and ``..`` is rejected —
    replication can never be pointed at an arbitrary system path;
  • run errors are stored as short sanitized summaries (key paths replaced,
    credential-looking fragments redacted); a failed target never touches the
    source — rsync only reads it and ``--delete`` applies to the remote side.

Run lifecycle: up to ``MAX_ATTEMPTS`` tries with ``RETRY_BACKOFF_SEC`` pauses
between them; every run records ``attempts``, the sanitized last error and —
after a successful transfer — a sha256 verification result (``ok`` /
``mismatch``) comparing local vs remote file manifests.

State: one JSON file (``replication.json``) under ``ETHOS_PACKAGE_DATA_DIR``,
loaded per operation under a lock; a corrupt store is quarantined as
``replication.json.corrupt-<stamp>`` instead of being silently overwritten.
"""

from __future__ import annotations

import hashlib
import json
import logging
from logging.handlers import RotatingFileHandler
import os
import re
import shlex
import shutil
import stat
import subprocess
import threading
import time
import uuid
from urllib.parse import parse_qs, urlsplit
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

logger = logging.getLogger("ethos-packages.backup-manager.replication")
logger.setLevel(logging.INFO)
_formatter = logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
_stream_handler = logging.StreamHandler()
_stream_handler.setFormatter(_formatter)
logger.addHandler(_stream_handler)


def _resolve_version() -> str:
    """Package version from the installed manifest copy, else the repo manifest."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = []
    package_dir = os.environ.get("ETHOS_PACKAGE_DIR") or ""
    if package_dir:
        candidates.append(os.path.join(package_dir, "ethos-package.json"))
        candidates.append(os.path.join(package_dir, "manifest.json"))
    candidates.append(os.path.join(here, os.pardir, "manifest.json"))
    for path in candidates:
        try:
            with open(path, encoding="utf-8") as handle:
                version = str(json.load(handle).get("version") or "").strip()
        except (OSError, ValueError):
            continue
        if version:
            return version
    return "1.1.0"


TOOL_VERSION = _resolve_version()
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8109"))
STATE_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR") or os.getcwd()
STORE_FILE = os.path.join(STATE_DIR, "replication.json")
# Keys live inside the package data dir (self-containment boundary, #447):
# EthOS removes <DATA_DIR>/packages/data/<id> with the package, and the service
# user can always create it. Legacy locations are drained on startup — see
# _migrate_legacy_keys().
KEYS_DIR = os.path.join(STATE_DIR, "ssh-keys")

MAX_BODY = 256 * 1024          # a private key PEM fits comfortably below this
MAX_RUNS = 50                  # run history kept (newest first)
MAX_TARGETS = 20
MAX_ATTEMPTS = 3               # connection failures retry with backoff, then fail
RETRY_BACKOFF_SEC = (2.0, 5.0)  # pause before attempt 2 and 3 (tests shrink this)
RUN_TIMEOUT_SEC = 6 * 3600     # a runaway rsync must not hold the lock forever
VERIFY_TIMEOUT_SEC = 1800      # sha256 manifest comparison budget per side

# System roots replication may never be pointed at (the source is an admin-
# chosen backup destination; these are OS internals, not data).
PROTECTED_ROOTS = (
    "/etc", "/usr", "/var", "/bin", "/sbin", "/lib", "/lib64", "/boot",
    "/dev", "/proc", "/sys", "/run",
)

# Conservative charsets — every value ends up inside an rsync/ssh argument.
_HOST_RE = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9._-]{0,253})$")
_IPV4_RE = re.compile(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$")
_USER_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_REMOTE_PATH_RE = re.compile(r"^/[A-Za-z0-9._/-]{0,300}$")
_GENERATION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$")
_NAME_MAX = 80

_LOCK = threading.RLock()
_RUNNING = False                # one replication run at a time (409 while busy)
_RUN_PROCESSES = {}             # run_id -> subprocess.Popen


# ── Small helpers ────────────────────────────────────────────────────────────


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


class ValidationError(ValueError):
    """User-facing validation failure (answered as 400)."""


# ── Validation ───────────────────────────────────────────────────────────────


def validate_host(host: object) -> str:
    raw = str(host or "").strip()
    if re.fullmatch(r"[\d.]+", raw):  # dotted-quad → must be a valid IPv4
        match = _IPV4_RE.match(raw)
        if match and all(0 <= int(part) <= 255 for part in match.groups()):
            return raw
        raise ValidationError("target host must be a hostname or IPv4 address")
    if _HOST_RE.match(raw):
        return raw
    raise ValidationError("target host must be a hostname or IPv4 address")


def validate_user(user: object) -> str:
    raw = str(user or "").strip()
    if not _USER_RE.match(raw):
        raise ValidationError("target user must be 1-64 chars of A-Z a-z 0-9 . _ -")
    return raw


def validate_remote_path(path: object) -> str:
    raw = str(path or "").strip().rstrip("/")
    if not _REMOTE_PATH_RE.match(raw):
        raise ValidationError("remote path must be absolute, without spaces or '..'")
    if ".." in raw.split("/"):
        raise ValidationError("remote path must not contain '..'")
    return raw


def validate_port(port: object) -> int:
    raw = "" if port is None else str(port).strip()
    try:
        value = int(raw or "22")
    except (TypeError, ValueError):
        raise ValidationError("target port must be a number") from None
    if not 1 <= value <= 65535:
        raise ValidationError("target port must be between 1 and 65535")
    return value


def validate_name(name: object) -> str:
    raw = str(name or "").strip()
    if not raw:
        raise ValidationError("target name is required")
    if len(raw) > _NAME_MAX:
        raise ValidationError(f"target name must be at most {_NAME_MAX} characters")
    return raw


def validate_generation(generation: object) -> str:
    """A generation is one safe path segment (core layout: %Y-%m-%dT%H-%M-%S)."""
    raw = str(generation or "").strip()
    if not _GENERATION_RE.match(raw):
        raise ValidationError("generation name must be 1-121 chars of A-Z a-z 0-9 . _ -")
    return raw


def validate_source(source: object, generation: str) -> str:
    """The replicated folder must exist and be named exactly like the generation.

    This ties a replication run to one snapshot generation (the target receives
    a directory with the same name) and keeps the endpoint from becoming an
    arbitrary-path rsync tool. System roots are rejected outright.
    """
    raw = str(source or "").strip()
    if not raw:
        raise ValidationError("source path is required")
    if len(raw) > 400 or "\n" in raw or "\r" in raw:
        raise ValidationError("source path is invalid")
    if not raw.startswith("/"):
        raise ValidationError("source path must be absolute")
    if ".." in raw.split("/"):
        raise ValidationError("source path must not contain '..'")
    real = os.path.realpath(raw)
    if real == "/" or any(real == root or real.startswith(root + os.sep) for root in PROTECTED_ROOTS):
        raise ValidationError("source may not be a system folder")
    if os.path.basename(real) != generation:
        raise ValidationError("source folder must be named after the generation")
    if not os.path.isdir(real):
        raise ValidationError("source generation folder does not exist")
    return real


# ── Snapshot browser & single-file restore (#242) ────────────────────────────
#
# The core backup API restores whole generations only. These endpoints add the
# DSM *File Station snapshot browser* step inside the package: list the files
# of one dated generation (read-only, paginated) and copy a single file back
# to the live backup source. The core layout is fixed: folder backups mirror
# ``schedule["source"]`` into ``<target>/snapshots/<generation>/data/`` (see
# ethos-nas backend/services/backup_engine._snapshot_folder), so restoring one
# file is an atomic copy of ``data/<rel>`` → ``<source_root>/<rel>``. Only the
# generation is ever read; no other generation and no snapshot metadata is
# touched.

SNAPSHOT_FILES_LIMIT_DEFAULT = 200
SNAPSHOT_FILES_LIMIT_MAX = 1000


def validate_data_root(root: object) -> str:
    """An existing absolute folder outside the protected system roots.

    Used for both the backup target (holds ``snapshots/``) and the live backup
    source a file is restored into. The admin-only package proxy supplies the
    paths from the authenticated core backup API; ``..`` and system roots are
    rejected so the endpoints never become an arbitrary-path read/write tool.
    """
    raw = str(root or "").strip()
    if not raw:
        raise ValidationError("path is required")
    if len(raw) > 400 or "\n" in raw or "\r" in raw:
        raise ValidationError("path is invalid")
    if not raw.startswith("/"):
        raise ValidationError("path must be absolute")
    if ".." in raw.split("/"):
        raise ValidationError("path must not contain '..'")
    real = os.path.realpath(raw)
    if real == "/" or any(real == root or real.startswith(root + os.sep) for root in PROTECTED_ROOTS):
        raise ValidationError("path may not be a system folder")
    if not os.path.isdir(real):
        raise ValidationError("folder does not exist")
    return real


def generation_dir(target: object, generation: object) -> str:
    """``<backup target>/snapshots/<generation>`` — must exist."""
    root = validate_data_root(target)
    name = validate_generation(generation)
    gen_dir = os.path.realpath(os.path.join(root, "snapshots", name))
    if not os.path.isdir(gen_dir):
        raise ValidationError("generation folder does not exist")
    return gen_dir


def payload_dir(gen_dir: str) -> tuple[str, str]:
    """The file payload of a generation: ``data`` (folder backups) or ``projects``."""
    for name in ("data", "projects"):
        candidate = os.path.join(gen_dir, name)
        if os.path.isdir(candidate):
            return candidate, name
    raise ValidationError("generation has no file payload")


def _resolve_payload_path(payload_dir: str, rel: object) -> str:
    """A relative path inside the payload, contained by realpath (no traversal)."""
    raw = str(rel or "").strip()
    if not raw or raw.startswith("/") or "\\" in raw:
        raise ValidationError("file path must be relative to the generation")
    if len(raw) > 1000 or any(seg in ("", ".", "..") for seg in raw.split("/")):
        raise ValidationError("file path is invalid")
    base = os.path.realpath(payload_dir)
    real = os.path.realpath(os.path.join(base, raw))
    if real != base and not real.startswith(base + os.sep):
        raise ValidationError("file path escapes the generation")
    return real


def _entry_dict(entry: os.DirEntry, payload_dir: str) -> dict:
    info = entry.stat(follow_symlinks=False)
    rel = os.path.relpath(entry.path, payload_dir).replace(os.sep, "/")
    return {
        "name": entry.name,
        "path": rel,
        "size": info.st_size,
        "mtime": datetime.fromtimestamp(info.st_mtime, timezone.utc).isoformat(timespec="seconds"),
        "is_dir": entry.is_dir(follow_symlinks=False),
        "is_symlink": entry.is_symlink(),
    }


def list_generation_files(target: object, generation: object, rel_path: object = "",
                          offset: object = 0, limit: object = None) -> dict:
    """One paginated directory of a generation's file tree (read-only)."""
    gen_dir = generation_dir(target, generation)
    payload, kind = payload_dir(gen_dir)
    raw_rel = str(rel_path or "").strip()
    if raw_rel:
        current = _resolve_payload_path(payload, raw_rel)
    else:
        current = os.path.realpath(payload)
    if not os.path.isdir(current):
        raise ValidationError("not a folder inside the generation")
    try:
        offset_int = int(str(offset if offset not in (None, "") else 0))
    except (TypeError, ValueError):
        raise ValidationError("offset must be a number") from None
    if offset_int < 0:
        raise ValidationError("offset must be >= 0")
    try:
        limit_int = SNAPSHOT_FILES_LIMIT_DEFAULT if limit in (None, "") else int(str(limit))
    except (TypeError, ValueError):
        raise ValidationError("limit must be a number") from None
    limit_int = max(1, min(limit_int, SNAPSHOT_FILES_LIMIT_MAX))

    entries: list[dict] = []
    with os.scandir(current) as scan:
        for entry in scan:
            try:
                entries.append(_entry_dict(entry, payload))
            except OSError:
                logger.warning("Could not stat %s inside generation %s", entry.path, gen_dir,
                               exc_info=True)
    entries.sort(key=lambda item: (not item["is_dir"], item["name"].lower()))
    total = len(entries)
    page = entries[offset_int:offset_int + limit_int]
    rel_current = os.path.relpath(current, os.path.realpath(payload))
    return {
        "generation": validate_generation(generation),
        "payload": kind,
        "path": "" if rel_current == "." else rel_current.replace(os.sep, "/"),
        "entries": page,
        "total": total,
        "offset": offset_int,
        "limit": limit_int,
        "has_more": offset_int + len(page) < total,
    }


def restore_snapshot_file(target: object, generation: object, rel_path: object,
                          source_root: object) -> dict:
    """Copy one file from a generation back to the live backup source.

    Atomic (temp file + ``os.replace``), mode and mtimes preserved via
    ``copystat`` — a real copy, never a hardlink, so editing the restored file
    cannot touch the snapshot. Only folder backups (``data/`` payload) are
    supported; symlinks and directories are rejected. The generation is only
    ever read.
    """
    gen_dir = generation_dir(target, generation)
    payload, kind = payload_dir(gen_dir)
    if kind != "data":
        raise ValidationError("single-file restore is only supported for folder backups")
    src = _resolve_payload_path(payload, rel_path)
    try:
        info = os.lstat(src)
    except OSError:
        raise ValidationError("file not found in the generation") from None
    if stat.S_ISLNK(info.st_mode):
        raise ValidationError("symlinks are not restored")
    if not stat.S_ISREG(info.st_mode):
        raise ValidationError("only regular files can be restored")

    dest_root = validate_data_root(source_root)
    rel = os.path.relpath(src, payload)
    dest = os.path.join(dest_root, rel)
    parent_real = os.path.realpath(os.path.dirname(dest))
    if not (parent_real == dest_root or parent_real.startswith(dest_root + os.sep)):
        raise ValidationError("destination escapes the backup source folder")

    # check size and free space before copying
    try:
        free = shutil.disk_usage(dest_root).free
    except OSError:
        free = 0
    if info.st_size > free:
        raise ValidationError("not enough free space for restore")

    try:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
    except OSError:
        raise ValidationError("could not create the destination folder") from None
    tmp = f"{dest}.ethos-restore-{os.getpid()}-{uuid.uuid4().hex[:8]}"
    try:
        shutil.copyfile(src, tmp)
        shutil.copystat(src, tmp)
        os.replace(tmp, dest)
    finally:
        if os.path.exists(tmp):
            try:
                os.unlink(tmp)
            except OSError:
                logger.warning("Could not remove temporary restore file %s", tmp, exc_info=True)
    return {
        "status": "restored",
        "generation": validate_generation(generation),
        "path": rel.replace(os.sep, "/"),
        "target": dest,
        "bytes": info.st_size,
    }


# ── Store ────────────────────────────────────────────────────────────────────


def _empty_store() -> dict:
    return {"version": 1, "targets": [], "runs": []}


def _load_store() -> dict:
    """Load replication.json; quarantine a corrupt file instead of reseeding."""
    try:
        with open(STORE_FILE, encoding="utf-8") as handle:
            data = json.load(handle)
    except FileNotFoundError:
        return _empty_store()
    except (OSError, ValueError) as exc:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        quarantine = f"{STORE_FILE}.corrupt-{stamp}"
        try:
            shutil.move(STORE_FILE, quarantine)
            logger.error("corrupt store quarantined as %s (%s)", quarantine, exc)
        except OSError:
            logger.error("could not quarantine corrupt store %s", STORE_FILE, exc_info=True)
        return _empty_store()
    if not isinstance(data, dict) or not isinstance(data.get("targets"), list):
        logger.error("store has unexpected shape; starting empty")
        return _empty_store()
    if not isinstance(data.get("runs"), list):
        data["runs"] = []
    return data


def _save_store(store: dict) -> None:
    tmp = f"{STORE_FILE}.tmp-{os.getpid()}"
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(store, handle, indent=1)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, STORE_FILE)
    except OSError:
        logger.error("could not persist store %s", STORE_FILE, exc_info=True)
        raise


def _mutate_store(fn):
    """Run ``fn(store)`` under the store lock and persist; returns fn's result."""
    with _LOCK:
        store = _load_store()
        result = fn(store)
        _save_store(store)
        return result


def _find_target(store: dict, target_id: str) -> dict | None:
    for target in store.get("targets") or []:
        if target.get("id") == target_id:
            return target
    return None


# ── SSH key handling ─────────────────────────────────────────────────────────


def _key_path(target_id: str) -> str:
    return os.path.join(KEYS_DIR, f"{target_id}.pem")


def _migrate_legacy_keys(src_dir: str) -> int:
    """Move key files from a legacy directory into KEYS_DIR (0600 each).

    Returns how many files were moved, or -1 when the source could not be
    read/written (logged here; the operator re-pastes keys through the UI —
    has_key reflects what actually exists on disk). A missing source is not
    an error and returns 0.
    """
    if not os.path.isdir(src_dir):
        return 0
    moved = 0
    try:
        os.makedirs(KEYS_DIR, exist_ok=True)
        os.chmod(KEYS_DIR, 0o700)
        for name in os.listdir(src_dir):
            src = os.path.join(src_dir, name)
            if not os.path.isfile(src):
                continue
            dst = os.path.join(KEYS_DIR, name)
            shutil.move(src, dst)
            os.chmod(dst, 0o600)
            moved += 1
    except OSError as exc:
        logger.error("SSH key migration from %s failed (%s) — re-paste keys "
                     "in the Backup Manager UI", src_dir, exc, exc_info=True)
        return -1
    try:
        os.rmdir(src_dir)
    except OSError:
        pass
    return moved


def _store_key(target_id: str, pem: object) -> dict:
    """Write a pasted private key to keys/<target>.pem (mode 0600). Never logged."""
    text = str(pem or "")
    if "-----BEGIN" not in text:
        raise ValidationError("SSH key does not look like a PEM private key")
    if len(text) > 64 * 1024:
        raise ValidationError("SSH key is too large")
    try:
        os.makedirs(KEYS_DIR, exist_ok=True)
        os.chmod(KEYS_DIR, 0o700)  # keys are private to the service user
    except OSError:
        logger.error("could not create keys directory %s", KEYS_DIR, exc_info=True)
        raise
    path = _key_path(target_id)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, text.encode("utf-8"))
    finally:
        os.close(fd)
    os.chmod(path, 0o600)  # belt and braces: enforce even on a pre-existing file
    return {"key_name": os.path.basename(path), "has_key": True}


def _public_target(target: dict) -> dict:
    """Target as returned by the API — key material never included."""
    out = {k: v for k, v in target.items() if k not in ("key_name",)}
    out["has_key"] = bool(target.get("key_name"))
    return out


def _sanitize_message(text: object, target_id: str = "") -> str:
    """Short, secret-free summary of an rsync/ssh failure for the run record."""
    cleaned = str(text or "").strip()
    key_path = _key_path(target_id) if target_id else ""
    if key_path and key_path in cleaned:
        cleaned = cleaned.replace(key_path, "<ssh-key>")
    cleaned = re.sub(r"(?i)\b(password|passwd|pwd|secret|token)\b\s*[:=]\s*\S+", r"\1=<redacted>", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:300]


# ── rsync / ssh execution ────────────────────────────────────────────────────


def _have_binary(name: str) -> bool:
    return shutil.which(name) is not None


def _ssh_opts(target: dict, target_id: str) -> list[str]:
    key_path = _key_path(target_id)
    if not os.path.isfile(key_path):
        raise ValidationError("target has no stored SSH key")
    return [
        "ssh",
        "-p", str(target.get("port") or 22),
        "-i", key_path,
        "-o", "IdentitiesOnly=yes",
        "-o", "BatchMode=yes",           # never prompt — password auth unsupported
        "-o", "StrictHostKeyChecking=accept-new",
        "-o", "ConnectTimeout=10",
    ]


def build_rsync_args(target: dict, source: str, generation: str) -> list[str]:
    """Assemble the rsync argument list (never a shell string).

    The remote receives ``<remote_path>/<generation>/`` — a directory with the
    same name as the replicated generation.
    """
    target_id = str(target.get("id") or "")
    ssh_opts = _ssh_opts(target, target_id)
    remote_dir = f"{validate_remote_path(target.get('remote_path'))}/{validate_generation(generation)}"
    args = ["rsync", "-aHA", "--delete", "--stats"]
    args.extend(["-e", " ".join(ssh_opts)])
    args.append(validate_source(source, generation) + "/")
    args.append(f"{target.get('user')}@{target.get('host')}:{remote_dir}")
    return args


def build_verify_command(target: dict, target_id: str, generation: str) -> list[str]:
    """ssh argv that prints ``<sha256>  <relative/path>`` lines for the remote copy."""
    ssh_opts = _ssh_opts(target, target_id)
    remote_dir = f"{validate_remote_path(target.get('remote_path'))}/{validate_generation(generation)}"
    remote_script = f"cd {shlex.quote(remote_dir)} && find . -type f -exec sha256sum {{}} +"
    return [*ssh_opts, f"{target.get('user')}@{target.get('host')}", remote_script]


def _parse_sha256_output(stdout: str) -> dict[str, str]:
    """Parse ``sha256sum``/``find -exec sha256sum`` output → {relpath: hash}."""
    manifest: dict[str, str] = {}
    for line in (stdout or "").splitlines():
        match = re.match(r"^([0-9a-f]{64})\s+[*\\]?(.*)$", line)
        if not match:
            continue
        digest, name = match.group(1), match.group(2).strip()
        if name.startswith("./"):
            name = name[2:]
        if name:
            manifest[name] = digest
    return manifest


def local_manifest(root: str) -> dict[str, str]:
    """{relative path: sha256} for every file under ``root`` (chunked reads)."""
    manifest: dict[str, str] = {}
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            if os.path.islink(full) or not os.path.isfile(full):
                continue
            rel = os.path.relpath(full, root)
            digest = hashlib.sha256()
            try:
                with open(full, "rb") as handle:
                    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                        digest.update(chunk)
            except OSError:
                logger.error("could not hash %s", full, exc_info=True)
                continue
            manifest[rel] = digest.hexdigest()
    return manifest


def compare_manifests(local: dict[str, str], remote: dict[str, str]) -> dict:
    """AC#2 — sha256 comparison result stored in the replication status."""
    mismatched = sum(1 for name, digest in local.items() if remote.get(name) != digest)
    missing = sum(1 for name in local if name not in remote)
    extra = sum(1 for name in remote if name not in local)
    ok = mismatched == 0 and missing == 0 and extra == 0
    return {
        "status": "ok" if ok else "mismatch",
        "checked": len(local),
        "mismatched": mismatched,
        "missing_on_target": missing,
        "extra_on_target": extra,
    }


def _run_argv(argv: list[str], timeout: int) -> subprocess.CompletedProcess:
    return subprocess.run(  # noqa: S603 — fixed argv list, no shell
        argv, capture_output=True, text=True, timeout=timeout, check=False,
    )


def verify_replication(target: dict, source: str, generation: str) -> dict:
    """Compare local vs remote sha256 manifests after a successful transfer."""
    target_id = str(target.get("id") or "")
    local = local_manifest(source)
    proc = _run_argv(build_verify_command(target, target_id, generation), VERIFY_TIMEOUT_SEC)
    if proc.returncode != 0:
        return {
            "status": "skipped",
            "checked": len(local),
            "mismatched": 0,
            "missing_on_target": 0,
            "extra_on_target": 0,
            "detail": _sanitize_message(proc.stderr or f"ssh exited with {proc.returncode}", target_id),
        }
    return compare_manifests(local, _parse_sha256_output(proc.stdout))


# ── Run execution ────────────────────────────────────────────────────────────


def _record_run(run_id: str, mutate) -> None:
    def _apply(store: dict) -> None:
        runs = list(store.get("runs") or [])
        for index, item in enumerate(runs):
            if item.get("id") == run_id:
                runs[index] = mutate(dict(item))
                break
        store["runs"] = runs[:MAX_RUNS]

    _mutate_store(_apply)


def _execute_run(run_id: str, target: dict, source: str, generation: str) -> None:
    """Replicate one generation with retries; verify and record the outcome."""
    started = time.monotonic()
    target_id = str(target.get("id") or "")
    last_error = ""
    attempts = 0
    global _RUN_PROCESSES
    try:
        missing = [tool for tool in ("rsync", "ssh") if not _have_binary(tool)]
        if missing:
            # Name every missing tool up front — retrying a binary that is not
            # on PATH will not help. EthOS installs declared system_requires
            # with the package; this path is for hosts outside that flow.
            last_error = (f"{', '.join(missing)} not found on PATH — replication needs "
                          "rsync and ssh (openssh-client); EthOS installs declared "
                          "system_requires with the package")
            logger.error("run %s: %s", run_id, last_error)
            _record_run(run_id, lambda item: {
                **item, "status": "failed", "finished_at": _now(),
                "duration_s": round(time.monotonic() - started, 1),
                "attempts": 0, "error": last_error, "verify": None,
            })
            return
        for attempt in range(1, MAX_ATTEMPTS + 1):
            attempts = attempt
            _record_run(run_id, lambda item: {**item, "attempts": attempts})
            argv = build_rsync_args(target, source, generation)
            proc = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            _RUN_PROCESSES[run_id] = proc
            try:
                stdout, stderr = proc.communicate(timeout=RUN_TIMEOUT_SEC)
            except subprocess.TimeoutExpired:
                proc.kill()
                last_error = f"rsync timed out after {RUN_TIMEOUT_SEC}s"
                logger.error("run %s attempt %d timed out", run_id, attempt)
            else:
                if proc.returncode == 0:
                    last_error = ""
                    break
                last_error = _sanitize_message(
                    stderr or f"rsync exited with {proc.returncode}", target_id)
                logger.warning("run %s attempt %d failed: %s", run_id, attempt, last_error)
            finally:
                _RUN_PROCESSES.pop(run_id, None)
            if attempt < MAX_ATTEMPTS:
                time.sleep(RETRY_BACKOFF_SEC[min(attempt - 1, len(RETRY_BACKOFF_SEC) - 1)])

        duration = round(time.monotonic() - started, 1)
        if last_error:
            # AC#3 — a connection failure never touches the source; it is
            # recorded as failed with the message and the number of attempts.
            _record_run(run_id, lambda item: {
                **item, "status": "failed", "finished_at": _now(), "duration_s": duration,
                "attempts": attempts, "error": last_error or "replication failed", "verify": None,
            })
            logger.error("run %s failed after %d attempt(s)", run_id, attempts)
            return

        verify = {"status": "running"}
        try:
            verify = verify_replication(target, source, generation)
        except subprocess.TimeoutExpired as exc:
            logger.error("verification timed out after %ss", VERIFY_TIMEOUT_SEC, exc_info=True)
            verify = {"status": "skipped", "checked": 0, "mismatched": 0,
                      "missing_on_target": 0, "extra_on_target": 0,
                      "detail": f"verification timed out after {VERIFY_TIMEOUT_SEC}s"}
        except Exception:  # noqa: BLE001 — verification must never kill the run record
            logger.error("run %s verification crashed", run_id, exc_info=True)
            verify = {"status": "skipped", "checked": 0, "mismatched": 0,
                      "missing_on_target": 0, "extra_on_target": 0, "detail": "verification error"}

        status = "ok" if verify.get("status") == "ok" else (
            "verify_mismatch" if verify.get("status") == "mismatch" else "ok_unverified")
        _record_run(run_id, lambda item: {
            **item, "status": status, "finished_at": _now(), "duration_s": duration,
            "attempts": attempts, "error": "", "verify": verify,
        })
        logger.info("run %s finished status=%s attempts=%d verify=%s",
                    run_id, status, attempts, verify.get("status"))
    except Exception as exc:  # noqa: BLE001 — a run must never kill the service
        _record_run(run_id, lambda item: {
            **item, "status": "failed", "finished_at": _now(),
            "duration_s": round(time.monotonic() - started, 1),
            "attempts": max(attempts, 1),
            "error": _sanitize_message(f"{type(exc).__name__}: {exc}", target_id),
        })
        logger.error("run %s crashed", run_id, exc_info=True)
    finally:
        global _RUNNING
        with _LOCK:
            _RUNNING = False


def start_run(target: dict, source: object, generation: object) -> str:
    """Validate + queue one replication. Returns the run id, or raises."""
    global _RUNNING
    generation = validate_generation(generation)
    real_source = validate_source(source, generation)
    with _LOCK:
        if _RUNNING:
            raise BusyError("another replication is already running")
        _RUNNING = True
    run_id = _new_id("run")
    entry = {
        "id": run_id,
        "target_id": target.get("id"),
        "target_name": target.get("name"),
        "generation": generation,
        "source": real_source,
        "remote": f"{target.get('user')}@{target.get('host')}:{validate_remote_path(target.get('remote_path'))}/{generation}",
        "status": "running",
        "attempts": 0,
        "error": "",
        "verify": None,
        "started_at": _now(),
        "finished_at": None,
        "duration_s": None,
    }

    def _apply(store: dict) -> None:
        store.setdefault("runs", []).insert(0, dict(entry))
        del store["runs"][MAX_RUNS:]

    _mutate_store(_apply)
    snapshot = dict(target)  # the target may be edited/deleted mid-run
    thread = threading.Thread(
        target=_execute_run, args=(run_id, snapshot, real_source, generation),
        daemon=True, name=f"bm-replication-{run_id}",
    )
    thread.start()
    return run_id


class BusyError(RuntimeError):
    """A replication run is already in flight (answered as 409)."""


# ── Target CRUD ──────────────────────────────────────────────────────────────


def _clean_target_payload(payload: dict, existing: dict | None) -> dict:
    if not isinstance(payload, dict):
        raise ValidationError("body must be a JSON object")
    current = existing or {}
    target: dict = {
        "name": validate_name(payload.get("name", current.get("name"))),
        "host": validate_host(payload.get("host", current.get("host"))),
        "port": validate_port(payload.get("port", current.get("port", 22))),
        "user": validate_user(payload.get("user", current.get("user"))),
        "remote_path": validate_remote_path(payload.get("remote_path", current.get("remote_path"))),
    }
    key_pem = payload.get("key_pem")
    if key_pem:
        target["_key_pem"] = str(key_pem)
    elif not existing or not (current.get("key_name")):
        raise ValidationError("an SSH private key is required")
    return target


def create_target(payload: dict, user: str = "") -> dict:
    prepared = _clean_target_payload(payload, None)
    key_pem = prepared.pop("_key_pem", None)

    def _apply(store: dict) -> dict:
        targets = store.setdefault("targets", [])
        if len(targets) >= MAX_TARGETS:
            raise ValidationError(f"at most {MAX_TARGETS} replication targets")
        target_id = _new_id("tgt")
        key_info = _store_key(target_id, key_pem)
        target = {
            "id": target_id,
            "created_at": _now(),
            "updated_at": _now(),
            "created_by": user or None,
            **prepared,
            **key_info,
        }
        targets.append(target)
        store.setdefault("key_audit", []).append({
            "action": "create",
            "target_id": target_id,
            "user": user,
            "timestamp": _now(),
        })
        return target

    with _LOCK:
        store = _load_store()
        target = _apply(store)
        _save_store(store)
    logger.info("replication target created id=%s name=%r user=%s", target["id"], target["name"], user or "?")
    return _public_target(target)


def update_target(target_id: str, payload: dict, user: str = "") -> dict:
    def _apply(store: dict) -> dict:
        target = _find_target(store, target_id)
        if target is None:
            raise KeyError(target_id)
        prepared = _clean_target_payload(payload, target)
        key_pem = prepared.pop("_key_pem", None)
        if key_pem:
            prepared.update(_store_key(target_id, key_pem))
            store.setdefault("key_audit", []).append({
                "action": "rotate",
                "target_id": target_id,
                "user": user,
                "timestamp": _now(),
            })
        target.update(prepared)
        target["updated_at"] = _now()
        target["updated_by"] = user or None
        return target

    with _LOCK:
        store = _load_store()
        target = _apply(store)
        _save_store(store)
    logger.info("replication target updated id=%s user=%s", target_id, user or "?")
    return _public_target(target)


def delete_target(target_id: str, user: str = "") -> None:
    def _apply(store: dict) -> None:
        targets = store.get("targets") or []
        remaining = [item for item in targets if item.get("id") != target_id]
        if len(remaining) == len(targets):
            raise KeyError(target_id)
        store["targets"] = remaining
        store.setdefault("key_audit", []).append({
            "action": "delete",
            "target_id": target_id,
            "user": user,
            "timestamp": _now(),
        })

    with _LOCK:
        store = _load_store()
        _apply(store)
        _save_store(store)
    try:
        os.unlink(_key_path(target_id))
    except FileNotFoundError:
        pass
    except OSError:
        logger.error("could not remove key file for %s", target_id, exc_info=True)
    logger.info("replication target deleted id=%s user=%s", target_id, user or "?")


# ── HTTP layer ───────────────────────────────────────────────────────────────

_TARGETS_RE = re.compile(r"^/api/replication/targets/?$")
_TARGET_RE = re.compile(r"^/api/replication/targets/([A-Za-z0-9_-]+)/?$")
_RUNS_RE = re.compile(r"^/api/replication/runs/?$")
_RUN_CANCEL_RE = re.compile(r"^/api/replication/runs/([A-Za-z0-9_-]+)/cancel/?$")
_SNAPSHOT_FILES_RE = re.compile(r"^/api/snapshots/files/?$")
_SNAPSHOT_RESTORE_RE = re.compile(r"^/api/snapshots/restore-file/?$")


class Handler(BaseHTTPRequestHandler):
    server_version = f"backup-manager-replication/{TOOL_VERSION}"

    def log_message(self, format: str, *args) -> None:  # noqa: A002 — stdlib signature
        logger.info("%s %s", self.address_string(), format % args)

    # -- plumbing ------------------------------------------------------------

    def _send_json(self, status: int, payload: object) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ValidationError("request body too large")
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ValidationError("body must be valid JSON") from None
        if not isinstance(payload, dict):
            raise ValidationError("body must be a JSON object")
        return payload

    @property
    def _user(self) -> str:
        return str(self.headers.get("X-Ethos-User") or "")[:64]

    # -- routes ---------------------------------------------------------------

    def do_GET(self) -> None:  # noqa: N802 — stdlib hook
        path = self.path.split("?", 1)[0]
        try:
            if path == "/health":
                self._send_json(200, {
                    "status": "ok",
                    "version": TOOL_VERSION,
                    "rsync": _have_binary("rsync"),
                    "ssh": _have_binary("ssh"),
                })
                return
            if _TARGETS_RE.match(path):
                with _LOCK:
                    store = _load_store()
                targets = [_public_target(item) for item in store.get("targets") or []]
                self._send_json(200, {"targets": targets})
                return
            if _RUNS_RE.match(path):
                with _LOCK:
                    store = _load_store()
                self._send_json(200, {"runs": list(store.get("runs") or [])[:MAX_RUNS]})
                return
            if _SNAPSHOT_FILES_RE.match(path):
                query = parse_qs(urlsplit(self.path).query)

                def _first(key: str) -> str:
                    values = query.get(key) or [""]
                    return str(values[0])

                result = list_generation_files(
                    _first("target"), _first("generation"), _first("path"),
                    _first("offset") or 0, _first("limit") or None,
                )
                self._send_json(200, result)
                return
            self._send_json(404, {"error": "not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("GET %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        try:
            match = _RUN_CANCEL_RE.match(path)
            if match:
                run_id = match.group(1)
                proc = _RUN_PROCESSES.get(run_id)
                if proc and proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                # update run status to cancelled
                def _apply(store: dict) -> None:
                    runs = store.get("runs") or []
                    for item in runs:
                        if item.get("id") == run_id and item.get("status") == "running":
                            item["status"] = "cancelled"
                            item["finished_at"] = _now()
                            item["duration_s"] = round(time.monotonic() - (time.time() - 0), 1) if False else None
                            # compute duration from started_at
                            try:
                                started = datetime.fromisoformat(item.get("started_at"))
                                duration = round((datetime.now(timezone.utc) - started).total_seconds(), 1)
                                item["duration_s"] = max(0, duration)
                            except Exception:
                                item["duration_s"] = None
                            break
                with _LOCK:
                    store = _load_store()
                    _apply(store)
                    _save_store(store)
                # clear running flag if this was the active run
                global _RUNNING
                with _LOCK:
                    _RUNNING = False
                self._send_json(200, {"status": "cancelled", "run_id": run_id})
                return
            if _TARGETS_RE.match(path):
                payload = self._read_json()
                target = create_target(payload, user=self._user)
                self._send_json(201, target)
                return
            if _RUNS_RE.match(path):
                payload = self._read_json()
                target_id = str(payload.get("target_id") or "")
                with _LOCK:
                    store = _load_store()
                    target = _find_target(store, target_id)
                if target is None:
                    self._send_json(404, {"error": "replication target not found"})
                    return
                try:
                    run_id = start_run(target, payload.get("source"), payload.get("generation"))
                except BusyError as exc:
                    self._send_json(409, {"error": str(exc)})
                    return
                self._send_json(202, {"status": "started", "run_id": run_id})
                return
            if _SNAPSHOT_RESTORE_RE.match(path):
                payload = self._read_json()
                result = restore_snapshot_file(
                    payload.get("target"), payload.get("generation"),
                    payload.get("path"), payload.get("source_root"),
                )
                logger.info("%s restored %s from generation %s", self._user or "unknown",
                            result["path"], result["generation"])
                self._send_json(200, result)
                return
            self._send_json(404, {"error": "not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("POST %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})

    def do_PUT(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        try:
            match = _TARGET_RE.match(path)
            if match:
                payload = self._read_json()
                target = update_target(match.group(1), payload, user=self._user)
                self._send_json(200, target)
                return
            self._send_json(404, {"error": "not found"})
        except KeyError:
            self._send_json(404, {"error": "replication target not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("PUT %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})

    def do_DELETE(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        try:
            match = _TARGET_RE.match(path)
            if match:
                delete_target(match.group(1), user=self._user)
                self._send_json(200, {"status": "deleted"})
                return
            self._send_json(404, {"error": "not found"})
        except KeyError:
            self._send_json(404, {"error": "replication target not found"})
        except Exception:  # noqa: BLE001
            logger.error("DELETE %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})


def main() -> None:
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
    except OSError:
        logger.error("could not create data directory %s", STATE_DIR, exc_info=True)
        raise
    # One-time key migrations into the package data dir (#447). The pre-1.2.5
    # release stored keys under a hardcoded /var/lib path that the service user
    # cannot create on a fresh install; an even older layout used
    # <STATE_DIR>/keys. Both are drained into KEYS_DIR on startup — an
    # unreadable source is logged and the operator re-pastes keys through the UI
    # (has_key goes false, the panel prompts).
    for legacy_dir in ("/var/lib/ethos/backup-manager/ssh-keys",
                       os.path.join(STATE_DIR, "keys")):
        moved = _migrate_legacy_keys(legacy_dir)
        if moved > 0:
            logger.info("migrated %d SSH key(s) from %s into %s",
                        moved, legacy_dir, KEYS_DIR)
    # setup rotating file log
    log_dir = os.path.join(STATE_DIR, "logs")
    try:
        os.makedirs(log_dir, exist_ok=True)
        log_file = os.path.join(log_dir, "backup-manager.log")
        file_handler = RotatingFileHandler(log_file, maxBytes=10*1024*1024, backupCount=3)
        file_handler.setFormatter(_formatter)
        logger.addHandler(file_handler)
    except OSError:
        logger.warning("could not create log directory %s", log_dir, exc_info=True)
    if not _have_binary("rsync") or not _have_binary("ssh"):
        logger.warning(
            "rsync/ssh not found on PATH — replication will fail until the NAS provides them"
        )
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    logger.info("backup-manager replication %s listening on 127.0.0.1:%s (data: %s)",
                TOOL_VERSION, PORT, STATE_DIR)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
