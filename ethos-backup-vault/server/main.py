#!/usr/bin/env python3
"""EthOS Backup Vault — receiver side for backups sent by another EthOS.

The Synology *Hyper Backup Vault* equivalent for EthOS: index the backup
generations that backup-manager (or ethos-replication) delivered into a vault
directory, verify their completeness and restore a chosen generation into a
folder under ``/mnt`` or ``/media``.

Runs inside the package's private virtualenv (``runtime: "venv"``) with no
third-party dependencies: stdlib ``ThreadingHTTPServer`` plus one JSON store.
The core proxies ``/api/packages/ethos-backup-vault/proxy/...`` to it on
loopback and stamps the caller as ``X-Ethos-User``; the Package Center proxy is
admin-only for this package (no ``user_access``) — a vault holds other people's
backup data.

Endpoints (all under /api/vault)
    GET    /health                     liveness + version + vault/rsync probe
    GET    /settings                   {vault_dir}
    PUT    /settings                   set the vault directory {vault_dir}
    GET    /generations                list generations (newest first)
    GET    /generations/<id>           one generation + manifest summary
    POST   /generations/<id>/verify    quick verify (manifest vs. data/)
    POST   /restore                    restore {generation, target, mode}
    GET    /history                    operation history (newest first)

Vault layout (docs/backup.md in ethos-nas)
    <vault>/<set>/snapshots/<YYYY-MM-DDTHH-MM-SS>/manifest.json + data/…
The scanner finds every ``snapshots/<gen>/manifest.json`` under the vault root
(bounded depth, symlinks never followed) and reports each generation as
``complete`` / ``incomplete`` / ``corrupt``. Only complete generations can be
restored; verify compares the manifest's file/size totals against a walk of
``data/`` (quick verify — no full ``rsync -c`` checksum pass in v1).

Security model (ethos-packages#249)
  • the vault directory and every restore target must realpath inside
    ``/mnt`` or ``/media`` — traversal (``..``), symlinks out of the roots and
    anything else is rejected;
  • generation ids are relative paths validated against the vault root; a
    symlinked generation directory is refused, so a planted link can never
    point the restore at data outside the vault;
  • rsync is spawned as an argument list (never ``shell=True``);
  • restore never touches the generation itself — it only copies
    ``<generation>/data/`` into the chosen target folder (merge or exact),
    and a target inside the vault's own set directory is rejected;
  • operation errors are stored as short sanitized summaries — no paths beyond
    the validated ones, no credentials (the package handles none).

State: two JSON files (``settings.json``, ``history.json``) under
``ETHOS_PACKAGE_DATA_DIR``, loaded per operation under a lock; a corrupt store
is quarantined as ``<name>.corrupt-<stamp>`` instead of being silently
overwritten.
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("ethos-packages.ethos-backup-vault")

# ── Configuration ────────────────────────────────────────────────────────────


def _resolve_version() -> str:
    """Package version from the installed manifest copy, else the repo manifest.

    The core writes the verified manifest into the package directory as
    ``ethos-package.json`` at install time and exports ``ETHOS_PACKAGE_DIR``;
    in the source repo the manifest sits next to ``server/``.
    """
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
    return "1.0.0"


TOOL_VERSION = _resolve_version()
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8106"))
STATE_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR") or os.getcwd()
SETTINGS_FILE = os.path.join(STATE_DIR, "settings.json")
HISTORY_FILE = os.path.join(STATE_DIR, "history.json")

MAX_BODY = 64 * 1024
MAX_HISTORY = 100             # operation history cap (newest first)
MAX_GENERATIONS = 500         # scan cap — a vault with more is pathological
SCAN_MAX_DEPTH = 5            # snapshots live at depth ≤3 under the vault root
VERIFY_MAX_FILES = 200_000    # quick-verify walk bound (count/size only)
RESTORE_TIMEOUT_SEC = 6 * 3600

SOURCE_ROOTS = ("/mnt", "/media")

_GEN_DIR_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$")
_LOCK = threading.RLock()


# ── Small helpers ────────────────────────────────────────────────────────────


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class ValidationError(ValueError):
    """User-facing validation failure (answered as 400)."""


def _have_binary(name: str) -> bool:
    return shutil.which(name) is not None


# ── Validation ───────────────────────────────────────────────────────────────


def validate_scoped_path(path: object, *, must_exist: bool = False, what: str = "path") -> str:
    """A path must realpath inside /mnt or /media; symlinks may not escape."""
    raw = str(path or "").strip()
    if not raw:
        raise ValidationError(f"{what} is required")
    if len(raw) > 400 or "\n" in raw or "\r" in raw:
        raise ValidationError(f"{what} is invalid")
    real = os.path.realpath(raw)
    inside = any(real == root or real.startswith(root + os.sep) for root in SOURCE_ROOTS)
    if not inside:
        raise ValidationError(f"{what} must be inside /mnt or /media")
    if must_exist and not os.path.isdir(real):
        raise ValidationError(f"{what} folder does not exist")
    return real


def validate_vault_dir(path: object) -> str:
    return validate_scoped_path(path, what="vault directory")


def validate_generation_id(gid: object) -> str:
    """Generation id = relative path ``<set>/snapshots/<gen>`` inside the vault.

    No absolute paths, no ``..``, no symlinked components — the id is resolved
    against the vault root and must stay inside it.
    """
    raw = str(gid or "").strip()
    if not raw or len(raw) > 400:
        raise ValidationError("generation id is required")
    if raw.startswith("/"):
        raise ValidationError("generation id must be relative to the vault directory")
    parts = raw.strip("/").split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise ValidationError("generation id is invalid")
    return raw


def resolve_generation(vault_dir: str, gid: str) -> str:
    """Resolve a generation id to its directory inside the vault (no symlinks)."""
    vault_real = os.path.realpath(vault_dir)
    candidate = os.path.join(vault_real, *validate_generation_id(gid).split("/"))
    # Every component must be a real directory inside the vault — a symlinked
    # generation (or any parent) is refused so a planted link cannot redirect
    # the restore outside the vault.
    walked = vault_real
    for part in validate_generation_id(gid).split("/"):
        walked = os.path.join(walked, part)
        if os.path.islink(walked):
            raise ValidationError("generation must not be a symlink")
        if not os.path.isdir(walked):
            raise ValidationError("generation does not exist")
    if not (candidate == vault_real or candidate.startswith(vault_real + os.sep)):
        raise ValidationError("generation is outside the vault directory")
    return candidate


def validate_restore_target(target: object, generation_dir: str) -> str:
    """Restore target: a folder inside /mnt|/media, never inside the vault set."""
    real = validate_scoped_path(target, what="restore target")
    vault_real = os.path.realpath(get_vault_dir() or "")
    if vault_real and (real == vault_real or real.startswith(vault_real + os.sep)):
        raise ValidationError("restore target must not be inside the vault directory")
    gen_set = os.path.dirname(os.path.dirname(os.path.realpath(generation_dir)))
    if real == gen_set or real.startswith(gen_set + os.sep):
        raise ValidationError("restore target must not be inside the generation's own set")
    return real


# ── Store (settings + history) ───────────────────────────────────────────────


def _quarantine(path: str, exc: object) -> None:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    quarantine = f"{path}.corrupt-{stamp}"
    try:
        shutil.move(path, quarantine)
        logger.error("corrupt store quarantined as %s (%s)", quarantine, exc)
    except OSError:
        logger.error("could not quarantine corrupt store %s", path, exc_info=True)


def _load_settings() -> dict:
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as handle:
            data = json.load(handle)
    except FileNotFoundError:
        return {"version": 1, "vault_dir": os.environ.get("ETHOS_VAULT_DIR", "")}
    except (OSError, ValueError) as exc:
        _quarantine(SETTINGS_FILE, exc)
        return {"version": 1, "vault_dir": os.environ.get("ETHOS_VAULT_DIR", "")}
    if not isinstance(data, dict):
        logger.error("settings have unexpected shape; starting empty")
        return {"version": 1, "vault_dir": os.environ.get("ETHOS_VAULT_DIR", "")}
    data.setdefault("vault_dir", os.environ.get("ETHOS_VAULT_DIR", ""))
    return data


def _save_settings(settings: dict) -> None:
    tmp = f"{SETTINGS_FILE}.tmp-{os.getpid()}"
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(settings, handle, indent=1)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, SETTINGS_FILE)
    except OSError:
        logger.error("could not persist settings %s", SETTINGS_FILE, exc_info=True)
        raise


def get_vault_dir() -> str:
    with _LOCK:
        return str(_load_settings().get("vault_dir") or "")


def set_vault_dir(path: object) -> str:
    real = validate_vault_dir(path)
    with _LOCK:
        settings = _load_settings()
        settings["vault_dir"] = real
        settings["updated_at"] = _now()
        _save_settings(settings)
    logger.info("vault directory set to %s", real)
    return real


def _load_history() -> list[dict]:
    try:
        with open(HISTORY_FILE, encoding="utf-8") as handle:
            data = json.load(handle)
    except FileNotFoundError:
        return []
    except (OSError, ValueError) as exc:
        _quarantine(HISTORY_FILE, exc)
        return []
    if not isinstance(data, dict) or not isinstance(data.get("entries"), list):
        logger.error("history has unexpected shape; starting empty")
        return []
    return data["entries"]


def _save_history(entries: list[dict]) -> None:
    tmp = f"{HISTORY_FILE}.tmp-{os.getpid()}"
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump({"version": 1, "entries": entries[:MAX_HISTORY]}, handle, indent=1)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, HISTORY_FILE)
    except OSError:
        logger.error("could not persist history %s", HISTORY_FILE, exc_info=True)
        raise


def record_operation(entry: dict) -> dict:
    """Append one operation (verify/restore) to the bounded history."""
    with _LOCK:
        entries = _load_history()
        entries.insert(0, entry)
        _save_history(entries)
    return entry


def get_history(limit: int = 50) -> list[dict]:
    with _LOCK:
        entries = _load_history()
    return entries[: max(1, min(int(limit), MAX_HISTORY))]


def _sanitize_message(text: object) -> str:
    """Short, secret-free summary of a failure for the history."""
    cleaned = re.sub(r"(?i)\b(password|passwd|pwd|secret|token)\b\s*[:=]\s*\S+", r"\1=<redacted>",
                     str(text or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:300]


# ── Generation scanning ──────────────────────────────────────────────────────


def _walk_generation_dirs(vault_real: str):
    """Yield (relative_id, generation_dir) for every snapshots/<gen> with a manifest.

    Bounded depth, hidden directories and symlinks are never followed.
    """
    found = []

    def _walk(directory: str, rel_prefix: str, depth: int):
        if len(found) >= MAX_GENERATIONS:
            return
        try:
            entries = sorted(os.scandir(directory), key=lambda entry: entry.name)
        except OSError as exc:
            logger.warning("cannot scan %s: %s", directory, exc)
            return
        for entry in entries:
            if len(found) >= MAX_GENERATIONS:
                return
            if entry.name.startswith(".") or entry.is_symlink():
                continue
            rel = f"{rel_prefix}/{entry.name}" if rel_prefix else entry.name
            manifest = os.path.join(entry.path, "manifest.json")
            if entry.is_dir() and _GEN_DIR_RE.match(entry.name) and os.path.isfile(manifest):
                found.append((rel, entry.path))
                continue
            if depth < SCAN_MAX_DEPTH:
                try:
                    if entry.is_dir(follow_symlinks=False):
                        _walk(entry.path, rel, depth + 1)
                except OSError:
                    continue

    _walk(vault_real, "", 0)
    return found


def _manifest_summary(manifest: dict) -> dict:
    """The manifest fields the UI shows — nothing else is exposed."""
    return {
        "status": str(manifest.get("status") or ""),
        "source": str(manifest.get("source") or manifest.get("name") or ""),
        "type": str(manifest.get("type") or ""),
        "created_at": str(manifest.get("created_at") or ""),
        "finished_at": str(manifest.get("finished_at") or ""),
        "files_total": manifest.get("files_total"),
        "size_bytes": manifest.get("size_bytes"),
        "bytes_copied": manifest.get("bytes_copied"),
    }


def inspect_generation(gid: str, vault_dir: str) -> dict:
    """One generation: manifest summary + on-disk completeness verdict."""
    generation_dir = resolve_generation(vault_dir, gid)
    manifest_path = os.path.join(generation_dir, "manifest.json")
    entry = {
        "id": gid,
        "set": gid.split("/")[0] if "/" in gid else gid,
        "generation": os.path.basename(generation_dir),
        "path": generation_dir,
        "manifest_status": "",
        "status": "corrupt",
        "detail": "",
        "files_total": None,
        "size_bytes": None,
        "created_at": "",
        "restorable": False,
    }
    try:
        with open(manifest_path, encoding="utf-8") as handle:
            manifest = json.load(handle)
    except (OSError, ValueError) as exc:
        entry["detail"] = f"manifest unreadable: {type(exc).__name__}"
        return entry
    if not isinstance(manifest, dict):
        entry["detail"] = "manifest is not a JSON object"
        return entry

    summary = _manifest_summary(manifest)
    entry.update(
        manifest_status=summary["status"],
        files_total=summary["files_total"],
        size_bytes=summary["size_bytes"],
        created_at=summary["created_at"] or entry["generation"],
    )
    data_dir = os.path.join(generation_dir, "data")
    if summary["status"] not in ("complete", "legacy"):
        entry["status"] = "incomplete"
        entry["detail"] = f"backup status is {summary['status'] or 'unknown'}"
        return entry
    if not os.path.isdir(data_dir):
        entry["status"] = "incomplete"
        entry["detail"] = "data/ folder is missing"
        return entry
    entry["status"] = "complete"
    entry["restorable"] = True
    return entry


def list_generations(vault_dir: str) -> dict:
    """All generations in the vault, newest first, with completeness verdicts."""
    vault_dir = str(vault_dir or "").strip()
    if not vault_dir:
        return {"configured": False, "generations": [], "error": ""}
    if not os.path.isdir(vault_dir):
        return {"configured": True, "generations": [], "error": f"vault directory does not exist: {vault_dir}"}
    vault_real = os.path.realpath(vault_dir)
    generations = []
    for gid, _ in _walk_generation_dirs(vault_real):
        try:
            generations.append(inspect_generation(gid, vault_dir))
        except ValidationError as exc:
            logger.warning("skipping generation %s: %s", gid, exc)
    generations.sort(key=lambda item: item.get("created_at") or "", reverse=True)
    return {"configured": True, "generations": generations[:MAX_GENERATIONS], "error": ""}


# ── Quick verify ─────────────────────────────────────────────────────────────


def _walk_data_totals(data_dir: str) -> tuple[int, int, bool]:
    """(file count, total bytes, hit cap) over the generation's data/ folder."""
    files = 0
    total = 0
    capped = False
    for root, dirs, names in os.walk(data_dir, followlinks=False):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for name in names:
            path = os.path.join(root, name)
            try:
                if os.path.islink(path):
                    continue
                total += os.path.getsize(path)
                files += 1
                if files >= VERIFY_MAX_FILES:
                    capped = True
                    return files, total, capped
            except OSError:
                continue
    return files, total, capped


def verify_generation(gid: str, vault_dir: str, user: str = "") -> dict:
    """Quick verify: manifest totals vs. a walk of data/ (no checksum pass)."""
    started = time.monotonic()
    entry_gen = inspect_generation(gid, vault_dir)
    result = {
        "id": f"verify_{int(time.time() * 1000):x}",
        "op": "verify",
        "generation": gid,
        "status": "error",
        "detail": "",
        "files_found": None,
        "bytes_found": None,
        "duration_s": None,
        "at": _now(),
        "user": user or None,
    }
    try:
        if entry_gen["status"] == "corrupt":
            raise ValidationError(entry_gen["detail"] or "generation is corrupt")
        data_dir = os.path.join(entry_gen["path"], "data")
        files, total, capped = _walk_data_totals(data_dir)
        manifest_files = entry_gen.get("files_total")
        manifest_bytes = entry_gen.get("size_bytes")
        problems = []
        if isinstance(manifest_files, int) and manifest_files != files:
            problems.append(f"file count differs (manifest {manifest_files}, found {files})")
        if isinstance(manifest_bytes, int) and abs(int(manifest_bytes) - total) > max(1024, total // 100):
            problems.append(f"size differs (manifest {manifest_bytes}, found {total})")
        if capped:
            problems.append(f"walk hit the {VERIFY_MAX_FILES}-file cap — counts are lower bounds")
        if entry_gen["status"] == "incomplete":
            problems.append(entry_gen["detail"])
        result["files_found"] = files
        result["bytes_found"] = total
        if problems:
            result["status"] = "differs" if entry_gen["status"] == "complete" else "error"
            result["detail"] = "; ".join(problems)
        else:
            result["status"] = "ok"
            result["detail"] = f"{files} files, {total} bytes match the manifest"
    except ValidationError as exc:
        result["detail"] = _sanitize_message(str(exc))
    except Exception as exc:  # noqa: BLE001 — verify must never kill the service
        logger.error("verify %s failed", gid, exc_info=True)
        result["detail"] = _sanitize_message(f"{type(exc).__name__}: {exc}")
    result["duration_s"] = round(time.monotonic() - started, 2)
    record_operation(result)
    logger.info("verify %s → %s (%s)", gid, result["status"], result["detail"][:80])
    return result


# ── Restore ──────────────────────────────────────────────────────────────────


def build_rsync_restore_args(generation_dir: str, target: str, mode: str) -> list[str]:
    """Assemble the rsync argument list for a restore (never a shell string)."""
    if mode not in ("merge", "exact"):
        raise ValidationError("mode must be 'merge' or 'exact'")
    data_dir = os.path.join(generation_dir, "data")
    if not os.path.isdir(data_dir):
        raise ValidationError("generation has no data/ folder — it cannot be restored")
    args = ["rsync", "-aHA", "--stats"]
    if mode == "exact":
        args.append("--delete")
    args.extend(["--exclude", ".ethos-partial"])
    args.append(data_dir + os.sep)
    args.append(target + os.sep)
    return args


def restore_generation(gid: str, target: object, mode: str = "merge", user: str = "") -> dict:
    """Restore one generation's data/ into a chosen folder under /mnt|/media."""
    started = time.monotonic()
    vault_dir = get_vault_dir()
    entry_gen = inspect_generation(gid, vault_dir) if vault_dir else {"status": "corrupt", "detail": "vault not configured", "path": ""}
    result = {
        "id": f"restore_{int(time.time() * 1000):x}",
        "op": "restore",
        "generation": gid,
        "mode": str(mode or "merge"),
        "target": "",
        "status": "error",
        "detail": "",
        "duration_s": None,
        "exit_code": None,
        "at": _now(),
        "user": user or None,
    }
    try:
        if not vault_dir:
            raise ValidationError("set the vault directory first")
        if entry_gen["status"] != "complete" or not entry_gen.get("restorable"):
            raise ValidationError(
                f"generation is {entry_gen['status']} ({entry_gen.get('detail') or 'no detail'}) and cannot be restored"
            )
        real_target = validate_restore_target(target, entry_gen["path"])
        os.makedirs(real_target, exist_ok=True)
        result["target"] = real_target
        args = build_rsync_restore_args(entry_gen["path"], real_target, str(mode or "merge"))
        logger.info("restore %s → %s (mode=%s) user=%s", gid, real_target, mode, user or "?")
        proc = subprocess.run(  # noqa: S603 — fixed argv list, no shell
            args, capture_output=True, text=True, timeout=RESTORE_TIMEOUT_SEC, check=False,
        )
        result["exit_code"] = proc.returncode
        if proc.returncode == 0:
            result["status"] = "ok"
            result["detail"] = _sanitize_message(
                (proc.stdout or "").strip().splitlines()[-1] if (proc.stdout or "").strip() else "restored"
            )
        else:
            result["status"] = "error"
            result["detail"] = _sanitize_message(proc.stderr or f"rsync exited with {proc.returncode}")
    except subprocess.TimeoutExpired:
        result["detail"] = _sanitize_message(f"rsync timed out after {RESTORE_TIMEOUT_SEC}s")
        logger.error("restore %s timed out", gid)
    except ValidationError as exc:
        result["detail"] = _sanitize_message(str(exc))
    except OSError as exc:
        result["detail"] = _sanitize_message(f"{type(exc).__name__}: {exc}")
        logger.error("restore %s failed", gid, exc_info=True)
    result["duration_s"] = round(time.monotonic() - started, 2)
    record_operation(result)
    logger.info("restore %s → %s", gid, result["status"])
    return result


# ── HTTP layer ───────────────────────────────────────────────────────────────

_SETTINGS_RE = re.compile(r"^/api/vault/settings/?$")
_GENERATIONS_RE = re.compile(r"^/api/vault/generations/?$")
_GENERATION_RE = re.compile(r"^/api/vault/generations/(.+?)/?$")
_VERIFY_RE = re.compile(r"^/api/vault/generations/(.+)/verify/?$")
_RESTORE_RE = re.compile(r"^/api/vault/restore/?$")
_HISTORY_RE = re.compile(r"^/api/vault/history/?$")


class Handler(BaseHTTPRequestHandler):
    server_version = f"ethos-backup-vault/{TOOL_VERSION}"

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
                vault_dir = get_vault_dir()
                self._send_json(200, {
                    "status": "ok",
                    "version": TOOL_VERSION,
                    "vault_configured": bool(vault_dir),
                    "rsync": _have_binary("rsync"),
                })
                return
            if _SETTINGS_RE.match(path):
                self._send_json(200, {"vault_dir": get_vault_dir()})
                return
            if _GENERATIONS_RE.match(path):
                listing = list_generations(get_vault_dir())
                self._send_json(200, listing)
                return
            match = _GENERATION_RE.match(path)
            if match and not _VERIFY_RE.match(path):
                gid = validate_generation_id(match.group(1))
                vault_dir = get_vault_dir()
                if not vault_dir:
                    self._send_json(409, {"error": "set the vault directory first"})
                    return
                try:
                    entry = inspect_generation(gid, vault_dir)
                except ValidationError as exc:
                    self._send_json(404, {"error": str(exc)})
                    return
                self._send_json(200, entry)
                return
            if _HISTORY_RE.match(path):
                limit = 50
                query = self.path.split("?", 1)[1] if "?" in self.path else ""
                for part in query.split("&"):
                    if part.startswith("limit="):
                        try:
                            limit = int(part[6:])
                        except ValueError:
                            pass
                self._send_json(200, {"history": get_history(limit)})
                return
            self._send_json(404, {"error": "not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("GET %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})

    def do_PUT(self) -> None:  # noqa: N802 — stdlib hook
        path = self.path.split("?", 1)[0]
        try:
            if _SETTINGS_RE.match(path):
                payload = self._read_json()
                vault_dir = set_vault_dir(payload.get("vault_dir"))
                self._send_json(200, {"vault_dir": vault_dir})
                return
            self._send_json(404, {"error": "not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("PUT %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})

    def do_POST(self) -> None:  # noqa: N802 — stdlib hook
        path = self.path.split("?", 1)[0]
        try:
            match = _VERIFY_RE.match(path)
            if match:
                gid = validate_generation_id(match.group(1))
                vault_dir = get_vault_dir()
                if not vault_dir:
                    self._send_json(409, {"error": "set the vault directory first"})
                    return
                result = verify_generation(gid, vault_dir, user=self._user)
                self._send_json(200, result)
                return
            if _RESTORE_RE.match(path):
                payload = self._read_json()
                result = restore_generation(
                    str(payload.get("generation") or ""),
                    payload.get("target"),
                    str(payload.get("mode") or "merge"),
                    user=self._user,
                )
                self._send_json(200 if result["status"] == "ok" else 400, result)
                return
            self._send_json(404, {"error": "not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("POST %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})


def main() -> None:
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
    except OSError:
        logger.error("could not create data directory %s", STATE_DIR, exc_info=True)
        raise
    if not _have_binary("rsync"):
        logger.warning(
            "rsync not found on PATH — restores will fail until the NAS provides it "
            "(see README requirements)"
        )
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    logger.info("ethos-backup-vault %s listening on 127.0.0.1:%s (data: %s)", TOOL_VERSION, PORT, STATE_DIR)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()