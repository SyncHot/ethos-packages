#!/usr/bin/env python3
"""EthOS Shared Folder Sync — one-way folder replication over rsync/SSH.

DSM "Shared Folder Sync" equivalent: mirror a share/folder under ``/mnt`` or
``/media`` to a second NAS over SSH on a cron schedule, without versioning
(that is backup-manager's job) and without two-way sync (that is ethos-sync).

Runs inside the package's private virtualenv (``runtime: "venv"``) with no
third-party dependencies: stdlib ``ThreadingHTTPServer`` plus an asyncio
scheduler thread. The core proxies ``/api/packages/ethos-replication/proxy/...``
to it on loopback and stamps the caller as ``X-Ethos-User`` / ``X-Ethos-Role``;
the Package Center proxy is admin-only for this package (no ``user_access``).

Endpoints (all under /api/replication)
    GET    /health                        liveness + version + rsync/ssh probe
    GET    /jobs                          list jobs (with last run + history)
    POST   /jobs                          create job
    GET    /jobs/<id>                     one job
    PUT    /jobs/<id>                     update job (incl. key rotation)
    DELETE /jobs/<id>                     delete job + its SSH key file
    POST   /jobs/<id>/run                 run now {dry_run?} → 202, 409 if busy
    GET    /jobs/<id>/history             run history (newest first)

Security model (ethos-packages#250)
  • source must realpath inside ``/mnt`` or ``/media`` and be a directory —
    traversal (``..``), symlinks out of the roots and anything else is rejected;
  • the SSH private key is accepted once (create/update), written to
    ``<data>/keys/<job>.pem`` with mode 0600 and never returned by any endpoint,
    logged, or passed on a command line — only its path reaches ``ssh -i``;
  • password authentication is deliberately NOT supported: ssh runs with
    ``BatchMode=yes`` so it can never prompt, and a password field does not
    exist in the API (README documents key-only auth);
  • rsync is spawned as an argument list (never ``shell=True``); host/user/
    remote path/exclude patterns are validated against conservative charsets;
  • run errors are stored as short sanitized summaries (key paths replaced,
    credential-looking fragments redacted) — the source is never touched when
    the target side fails, because ``--delete`` only applies to the remote.

State: one JSON file (``jobs.json``) under ``ETHOS_PACKAGE_DATA_DIR``, loaded
per operation under a lock; a corrupt store is quarantined as
``jobs.json.corrupt-<stamp>`` instead of being silently overwritten.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("ethos-packages.ethos-replication")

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
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8101"))
STATE_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR") or os.getcwd()
STORE_FILE = os.path.join(STATE_DIR, "jobs.json")
KEYS_DIR = os.path.join(STATE_DIR, "keys")

MAX_BODY = 256 * 1024          # a private key PEM fits comfortably below this
MAX_HISTORY = 20               # run history kept per job
MAX_EXCLUDES = 20
RUN_TIMEOUT_SEC = 6 * 3600     # a runaway rsync must not hold the lock forever
SCHEDULER_TICK_SEC = 10

SOURCE_ROOTS = ("/mnt", "/media")

# Conservative charsets — every value ends up inside an rsync/ssh argument, so
# shell metacharacters, whitespace and quotes are rejected outright.
_HOST_RE = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9._-]{0,253})$")
_IPV4_RE = re.compile(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$")
_USER_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_REMOTE_PATH_RE = re.compile(r"^/[A-Za-z0-9._/-]{0,300}$")
_EXCLUDE_RE = re.compile(r"^[A-Za-z0-9._/*?+-]{1,100}$")
_NAME_MAX = 80

_LOCK = threading.RLock()
_RUNNING: set[str] = set()          # job ids with an in-flight run (per-job lock)
_FIRED: dict[str, str] = {}         # job id → minute stamp already scheduled
_STOP = threading.Event()


# ── Small helpers ────────────────────────────────────────────────────────────


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


class ValidationError(ValueError):
    """User-facing validation failure (answered as 400)."""


# ── Validation ───────────────────────────────────────────────────────────────


def validate_source(path: object) -> str:
    """Source folder must realpath inside /mnt or /media and exist as a directory."""
    raw = str(path or "").strip()
    if not raw:
        raise ValidationError("source path is required")
    if len(raw) > 400 or "\n" in raw or "\r" in raw:
        raise ValidationError("source path is invalid")
    real = os.path.realpath(raw)
    inside = any(real == root or real.startswith(root + os.sep) for root in SOURCE_ROOTS)
    if not inside:
        raise ValidationError("source must be a folder inside /mnt or /media")
    if not os.path.isdir(real):
        raise ValidationError("source folder does not exist")
    return real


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
    raw = str(path or "").strip()
    if not _REMOTE_PATH_RE.match(raw):
        raise ValidationError("remote path must be absolute, without spaces or '..'")
    if ".." in raw.split("/"):
        raise ValidationError("remote path must not contain '..'")
    return raw


def validate_port(port: object) -> int:
    try:
        value = int(str(port).strip() or "22")
    except (TypeError, ValueError):
        raise ValidationError("target port must be a number") from None
    if not 1 <= value <= 65535:
        raise ValidationError("target port must be between 1 and 65535")
    return value


def validate_excludes(value: object) -> list[str]:
    if value in (None, ""):
        return []
    if isinstance(value, str):
        items = [part.strip() for part in value.split(",")]
    elif isinstance(value, list):
        items = [str(part).strip() for part in value]
    else:
        raise ValidationError("excludes must be a list or comma-separated string")
    items = [item for item in items if item]
    if len(items) > MAX_EXCLUDES:
        raise ValidationError(f"at most {MAX_EXCLUDES} exclude patterns")
    for item in items:
        if not _EXCLUDE_RE.match(item):
            raise ValidationError(f"invalid exclude pattern: {item!r}")
    return items


def validate_name(name: object) -> str:
    raw = str(name or "").strip()
    if not raw:
        raise ValidationError("job name is required")
    if len(raw) > _NAME_MAX:
        raise ValidationError(f"job name must be at most {_NAME_MAX} characters")
    return raw


# ── Cron (5-field, standard semantics incl. the dom/dow OR quirk) ───────────

_CRON_BOUNDS = ((0, 59), (0, 23), (1, 31), (1, 12), (0, 6))


def _parse_cron_field(field: str, lo: int, hi: int) -> set[int]:
    values: set[int] = set()
    for part in field.split(","):
        part = part.strip()
        if not part:
            raise ValidationError("cron field has an empty component")
        step = 1
        if "/" in part:
            part, _, step_text = part.partition("/")
            try:
                step = int(step_text)
            except ValueError:
                raise ValidationError(f"invalid cron step in {field!r}") from None
            if step <= 0:
                raise ValidationError("cron step must be positive")
        if part == "*":
            start, end = lo, hi
        elif "-" in part:
            start_text, _, end_text = part.partition("-")
            try:
                start, end = int(start_text), int(end_text)
            except ValueError:
                raise ValidationError(f"invalid cron range in {field!r}") from None
            if start > end:
                raise ValidationError("cron range is backwards")
        else:
            try:
                start = end = int(part)
            except ValueError:
                raise ValidationError(f"invalid cron value in {field!r}") from None
        if start < lo or end > hi:
            raise ValidationError(f"cron value out of range in {field!r}")
        values.update(range(start, end + 1, step))
    if not values:
        raise ValidationError("cron field matched nothing")
    return values


def compile_cron(expr: object) -> tuple[list[set[int]], list[str]]:
    """Parse a 5-field cron expression → (per-field value sets, raw fields)."""
    raw = str(expr or "").strip()
    fields = raw.split()
    if len(fields) != 5:
        raise ValidationError("cron must have exactly 5 fields: minute hour dom month dow")
    sets = [_parse_cron_field(field, lo, hi) for field, (lo, hi) in zip(fields, _CRON_BOUNDS)]
    return sets, fields


def cron_matches(sets: list[set[int]], raw_fields: list[str], moment: datetime) -> bool:
    minute, hour, dom, month, dow = sets
    if moment.minute not in minute or moment.hour not in hour:
        return False
    if moment.month not in month:
        return False
    # Python weekday(): Monday=0 … Sunday=6 → cron: Sunday=0 … Saturday=6
    cron_dow = moment.isoweekday() % 7
    dom_star, dow_star = raw_fields[2] == "*", raw_fields[4] == "*"
    if dom_star and dow_star:
        return True
    dom_hit = moment.day in dom
    dow_hit = cron_dow in dow
    if dom_star:
        return dow_hit
    if dow_star:
        return dom_hit
    return dom_hit or dow_hit  # classic cron: both restricted → OR


# ── Store ────────────────────────────────────────────────────────────────────


def _empty_store() -> dict:
    return {"version": 1, "jobs": []}


def _load_store() -> dict:
    """Load jobs.json; quarantine a corrupt file instead of silently reseeding."""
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
    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
        logger.error("store has unexpected shape; starting empty")
        return _empty_store()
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


def _find_job(store: dict, job_id: str) -> dict | None:
    for job in store.get("jobs") or []:
        if job.get("id") == job_id:
            return job
    return None


# ── SSH key handling ─────────────────────────────────────────────────────────


def _key_path(job_id: str) -> str:
    return os.path.join(KEYS_DIR, f"{job_id}.pem")


def _store_key(job_id: str, pem: object) -> dict:
    """Write a pasted private key to keys/<job>.pem (mode 0600). Never logged."""
    text = str(pem or "")
    if "-----BEGIN" not in text:
        raise ValidationError("SSH key does not look like a PEM private key")
    if len(text) > 64 * 1024:
        raise ValidationError("SSH key is too large")
    try:
        os.makedirs(KEYS_DIR, exist_ok=True)
    except OSError:
        logger.error("could not create keys directory %s", KEYS_DIR, exc_info=True)
        raise
    path = _key_path(job_id)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, text.encode("utf-8"))
    finally:
        os.close(fd)
    os.chmod(path, 0o600)  # belt and braces: enforce even on a pre-existing file
    return {"key_name": os.path.basename(path), "has_key": True}


def _public_target(job: dict) -> dict:
    """Target as returned by the API — key material never included."""
    target = dict(job.get("target") or {})
    target.pop("key_pem", None)
    target.setdefault("has_key", bool(target.get("key_name")))
    return target


def _sanitize_message(text: object, job_id: str = "") -> str:
    """Short, secret-free summary of an rsync/ssh failure for the history."""
    cleaned = str(text or "").strip()
    key_path = _key_path(job_id) if job_id else ""
    if key_path and key_path in cleaned:
        cleaned = cleaned.replace(key_path, "<ssh-key>")
    cleaned = re.sub(r"(?i)\b(password|passwd|pwd|secret|token)\b\s*[:=]\s*\S+", r"\1=<redacted>", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:300]


# ── rsync execution ──────────────────────────────────────────────────────────


def _have_binary(name: str) -> bool:
    return shutil.which(name) is not None


def build_rsync_args(job: dict, dry_run: bool) -> list[str]:
    """Assemble the rsync argument list (never a shell string)."""
    target = job.get("target") or {}
    key_path = _key_path(str(job.get("id") or ""))
    if not os.path.isfile(key_path):
        raise ValidationError("job has no stored SSH key")
    ssh_opts = [
        "ssh",
        "-p", str(target.get("port") or 22),
        "-i", key_path,
        "-o", "IdentitiesOnly=yes",
        "-o", "BatchMode=yes",           # never prompt — password auth unsupported
        "-o", "StrictHostKeyChecking=accept-new",
        "-o", "ConnectTimeout=10",
    ]
    args = ["rsync", "-aHA", "--delete", "--stats"]
    if dry_run:
        args.append("--dry-run")
    for pattern in job.get("excludes") or []:
        args.extend(["--exclude", str(pattern)])
    args.extend(["-e", " ".join(ssh_opts)])
    source = validate_source(job.get("source"))
    args.append(source + "/")
    args.append(
        f"{target.get('user')}@{target.get('host')}:{validate_remote_path(target.get('remote_path'))}"
    )
    return args


def _parse_rsync_stats(stdout: str) -> dict:
    """Best-effort size/progress summary from ``rsync --stats`` output."""
    stats: dict = {}
    match = re.search(r"[Tt]otal file size:\s*([\d,]+)\s*bytes", stdout)
    if not match:
        match = re.search(r"total size is\s*([\d,]+)", stdout)
    if match:
        try:
            stats["total_size"] = int(match.group(1).replace(",", ""))
        except ValueError:
            pass
    match = re.search(r"Number of regular files transferred:\s*(\d+)", stdout)
    if match:
        stats["files_transferred"] = int(match.group(1))
    match = re.search(r"Total transferred file size:\s*([\d,]+)\s*bytes", stdout)
    if match:
        try:
            stats["transferred_size"] = int(match.group(1).replace(",", ""))
        except ValueError:
            pass
    return stats


def _execute_run(job_id: str, dry_run: bool, trigger: str, user: str) -> None:
    """Run one job to completion and record the outcome in its history."""
    started = time.monotonic()
    entry = {
        "id": _new_id("run"),
        "started_at": _now(),
        "finished_at": None,
        "status": "running",
        "trigger": trigger,
        "dry_run": bool(dry_run),
        "duration_s": None,
        "exit_code": None,
        "message": "",
        **_parse_rsync_stats(""),
    }

    def _record(store: dict, mutate) -> None:
        job = _find_job(store, job_id)
        if job is None:
            return
        history = list(job.get("history") or [])
        for index, item in enumerate(history):
            if item.get("id") == entry["id"]:
                history[index] = mutate(dict(item))
                break
        else:
            history.insert(0, dict(entry))
        job["history"] = history[:MAX_HISTORY]
        job["last_run"] = job["history"][0] if job["history"] else None
        job["updated_at"] = _now()

    try:
        _mutate_store(lambda store: _record(store, lambda item: item))
        with _LOCK:
            job_snapshot = None
            store = _load_store()
            job_snapshot = _find_job(store, job_id)
        if job_snapshot is None:
            return
        args = build_rsync_args(job_snapshot, dry_run)
        missing = [tool for tool in ("rsync", "ssh") if not _have_binary(tool)]
        if missing:
            # Name every missing tool up front — retrying a binary that is not
            # on PATH will not help. EthOS installs declared system_requires
            # with the package; this path is for hosts outside that flow.
            message = (f"{', '.join(missing)} not found on PATH — replication needs rsync "
                       "and ssh (openssh-client); EthOS installs declared system_requires "
                       "with the package")
            _mutate_store(lambda store: _record(store, lambda item: item.update(
                status="error", finished_at=_now(),
                duration_s=round(time.monotonic() - started, 1), message=message)))
            logger.error("run %s job=%s: %s", entry["id"], job_id, message)
            return
        logger.info("run %s start job=%s trigger=%s user=%s", entry["id"], job_id, trigger, user or "?")
        proc = subprocess.run(  # noqa: S603 — fixed argv list, no shell
            args,
            capture_output=True,
            text=True,
            timeout=RUN_TIMEOUT_SEC,
            check=False,
        )
        duration = round(time.monotonic() - started, 1)
        stats = _parse_rsync_stats(proc.stdout or "")
        if proc.returncode == 0:
            status, message = "ok", _sanitize_message(
                (proc.stdout or "").strip().splitlines()[-1] if (proc.stdout or "").strip() else "done", job_id
            )
        else:
            status = "error"
            message = _sanitize_message(proc.stderr or f"rsync exited with {proc.returncode}", job_id)
        logger.info(
            "run %s finish job=%s status=%s exit=%s duration=%.1fs",
            entry["id"], job_id, status, proc.returncode, duration,
        )

        def _finish(item: dict) -> dict:
            item.update(
                status=status,
                finished_at=_now(),
                duration_s=duration,
                exit_code=proc.returncode,
                message=message,
                **stats,
            )
            return item

        _mutate_store(lambda store: _record(store, _finish))
    except subprocess.TimeoutExpired:
        _mutate_store(
            lambda store: _record(
                store,
                lambda item: item.update(
                    status="error", finished_at=_now(), duration_s=round(time.monotonic() - started, 1),
                    message=_sanitize_message(f"rsync timed out after {RUN_TIMEOUT_SEC}s", job_id),
                ),
            )
        )
        logger.error("run %s job=%s timed out", entry["id"], job_id)
    except ValidationError as exc:
        _mutate_store(
            lambda store: _record(
                store,
                lambda item: item.update(
                    status="error", finished_at=_now(), duration_s=round(time.monotonic() - started, 1),
                    message=_sanitize_message(str(exc), job_id),
                ),
            )
        )
    except Exception as exc:  # noqa: BLE001 — a run must never kill the service
        _mutate_store(
            lambda store: _record(
                store,
                lambda item: item.update(
                    status="error", finished_at=_now(), duration_s=round(time.monotonic() - started, 1),
                    message=_sanitize_message(f"{type(exc).__name__}: {exc}", job_id),
                ),
            )
        )
        logger.error("run %s job=%s failed", entry["id"], job_id, exc_info=True)
    finally:
        with _LOCK:
            _RUNNING.discard(job_id)


def start_run(job_id: str, dry_run: bool, trigger: str, user: str = "") -> bool:
    """Start a run unless one is already in flight (per-job lock). True = started."""
    with _LOCK:
        if job_id in _RUNNING:
            return False
        _RUNNING.add(job_id)
    thread = threading.Thread(
        target=_execute_run, args=(job_id, dry_run, trigger, user), daemon=True, name=f"rsync-{job_id}"
    )
    thread.start()
    return True


# ── Scheduler (asyncio loop in a daemon thread) ──────────────────────────────


async def _scheduler_loop() -> None:
    while not _STOP.is_set():
        try:
            now = datetime.now()
            stamp = now.replace(second=0, microsecond=0).isoformat(timespec="minutes")
            with _LOCK:
                store = _load_store()
                jobs = [dict(job) for job in store.get("jobs") or []]
            for job in jobs:
                job_id = str(job.get("id") or "")
                if not job_id or not job.get("enabled"):
                    continue
                try:
                    sets, raw_fields = compile_cron(job.get("cron"))
                except ValidationError:
                    continue  # invalid cron surfaced on save; skip silently here
                if not cron_matches(sets, raw_fields, now):
                    continue
                if _FIRED.get(job_id) == stamp:
                    continue
                _FIRED[job_id] = stamp
                start_run(job_id, bool(job.get("dry_run")), "schedule", user="scheduler")
        except Exception:  # noqa: BLE001 — the scheduler must survive any tick error
            logger.error("scheduler tick failed", exc_info=True)
        await asyncio.sleep(SCHEDULER_TICK_SEC)


def _start_scheduler() -> None:
    def _run() -> None:
        try:
            asyncio.run(_scheduler_loop())
        except Exception:  # noqa: BLE001
            logger.error("scheduler loop crashed", exc_info=True)

    threading.Thread(target=_run, daemon=True, name="replication-scheduler").start()


# ── Job CRUD ─────────────────────────────────────────────────────────────────


def _clean_job_payload(payload: dict, existing: dict | None) -> dict:
    """Validate + normalize a create/update payload against an existing job.

    Target fields may arrive flat (``host``, ``port``, …) or nested under
    ``target``; on update, omitted fields keep the stored values (revalidated).
    """
    if not isinstance(payload, dict):
        raise ValidationError("body must be a JSON object")
    current = existing or {}
    current_target = dict(current.get("target") or {})

    def pick(key: str):
        nested = payload.get("target")
        if isinstance(nested, dict) and key in nested:
            return nested[key]
        if key in payload:
            return payload[key]
        return current_target.get(key)

    job: dict = {}
    job["name"] = validate_name(payload.get("name", current.get("name")))
    if "source" in payload or not current:
        job["source"] = validate_source(payload.get("source"))
    else:
        job["source"] = current.get("source")

    job["target_fields"] = {
        "host": validate_host(pick("host")),
        "port": validate_port(pick("port")),
        "user": validate_user(pick("user")),
        "remote_path": validate_remote_path(pick("remote_path")),
    }
    if "excludes" in payload:
        job["excludes"] = validate_excludes(payload.get("excludes"))
    elif current:
        job["excludes"] = list(current.get("excludes") or [])
    else:
        job["excludes"] = []
    if "dry_run" in payload:
        job["dry_run"] = bool(payload.get("dry_run"))
    elif current:
        job["dry_run"] = bool(current.get("dry_run"))
    else:
        job["dry_run"] = False
    if "enabled" in payload:
        job["enabled"] = bool(payload.get("enabled"))
    elif current:
        job["enabled"] = bool(current.get("enabled", True))
    else:
        job["enabled"] = True
    cron_value = payload.get("cron", current.get("cron"))
    compile_cron(cron_value)  # raises ValidationError on a bad expression
    job["cron"] = str(cron_value or "").strip()

    key_pem = payload.get("key_pem")
    if key_pem:
        job["_key_pem"] = str(key_pem)
    elif current_target.get("key_name"):
        job["_keep_key"] = current_target["key_name"]
    return job


def create_job(payload: dict, user: str = "") -> dict:
    prepared = _clean_job_payload(payload, None)
    key_pem = prepared.pop("_key_pem", None)
    if not key_pem:
        raise ValidationError("an SSH private key is required")
    target_fields = prepared.pop("target_fields")

    def _apply(store: dict) -> dict:
        job_id = _new_id("job")
        key_info = _store_key(job_id, key_pem)
        job = {
            "id": job_id,
            "created_at": _now(),
            "updated_at": _now(),
            "created_by": user or None,
            "last_run": None,
            "history": [],
            **prepared,
            "target": {**target_fields, **key_info},
        }
        store.setdefault("jobs", []).append(job)
        return job

    with _LOCK:
        store = _load_store()
        job = _apply(store)
        _save_store(store)
    logger.info("job created id=%s name=%r user=%s", job["id"], job["name"], user or "?")
    return _public_job(job)


def update_job(job_id: str, payload: dict, user: str = "") -> dict:
    def _apply(store: dict) -> dict:
        job = _find_job(store, job_id)
        if job is None:
            raise KeyError(job_id)
        prepared = _clean_job_payload(payload, job)
        key_pem = prepared.pop("_key_pem", None)
        keep_key = prepared.pop("_keep_key", None)
        target_fields = prepared.pop("target_fields")
        target = dict(job.get("target") or {})
        target.update(target_fields)
        if key_pem:
            target.update(_store_key(job_id, key_pem))
        elif not keep_key and not target.get("key_name"):
            raise ValidationError("an SSH private key is required")
        job.update(prepared)
        job["target"] = target
        job["updated_at"] = _now()
        job["updated_by"] = user or None
        return job

    with _LOCK:
        store = _load_store()
        job = _apply(store)
        _save_store(store)
    logger.info("job updated id=%s user=%s", job_id, user or "?")
    return _public_job(job)


def delete_job(job_id: str, user: str = "") -> None:
    def _apply(store: dict) -> bool:
        jobs = store.get("jobs") or []
        remaining = [job for job in jobs if job.get("id") != job_id]
        if len(remaining) == len(jobs):
            raise KeyError(job_id)
        store["jobs"] = remaining
        return True

    with _LOCK:
        store = _load_store()
        _apply(store)
        _save_store(store)
    try:
        os.unlink(_key_path(job_id))
    except FileNotFoundError:
        pass
    except OSError:
        logger.error("could not remove key file for %s", job_id, exc_info=True)
    logger.info("job deleted id=%s user=%s", job_id, user or "?")


def _public_job(job: dict) -> dict:
    out = {k: v for k, v in job.items() if k not in ("target",)}
    out["target"] = _public_target(job)
    return out


# ── HTTP layer ───────────────────────────────────────────────────────────────

_JOBS_RE = re.compile(r"^/api/replication/jobs/?$")
_JOB_RE = re.compile(r"^/api/replication/jobs/([A-Za-z0-9_-]+)/?$")
_RUN_RE = re.compile(r"^/api/replication/jobs/([A-Za-z0-9_-]+)/run/?$")
_HISTORY_RE = re.compile(r"^/api/replication/jobs/([A-Za-z0-9_-]+)/history/?$")


class Handler(BaseHTTPRequestHandler):
    server_version = f"ethos-replication/{TOOL_VERSION}"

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
            if _JOBS_RE.match(path):
                with _LOCK:
                    store = _load_store()
                jobs = [_public_job(job) for job in store.get("jobs") or []]
                self._send_json(200, {"jobs": jobs})
                return
            match = _JOB_RE.match(path)
            if match:
                with _LOCK:
                    store = _load_store()
                    job = _find_job(store, match.group(1))
                if job is None:
                    self._send_json(404, {"error": "job not found"})
                    return
                self._send_json(200, _public_job(job))
                return
            match = _HISTORY_RE.match(path)
            if match:
                with _LOCK:
                    store = _load_store()
                    job = _find_job(store, match.group(1))
                if job is None:
                    self._send_json(404, {"error": "job not found"})
                    return
                self._send_json(200, {"history": list(job.get("history") or [])})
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
            if _JOBS_RE.match(path):
                payload = self._read_json()
                job = create_job(payload, user=self._user)
                self._send_json(201, job)
                return
            match = _RUN_RE.match(path)
            if match:
                job_id = match.group(1)
                payload = self._read_json()
                with _LOCK:
                    store = _load_store()
                    job = _find_job(store, job_id)
                if job is None:
                    self._send_json(404, {"error": "job not found"})
                    return
                dry_run = bool(payload.get("dry_run", job.get("dry_run")))
                if not start_run(job_id, dry_run, "manual", user=self._user):
                    self._send_json(409, {"error": "this job is already running"})
                    return
                self._send_json(202, {"status": "started", "dry_run": dry_run})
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
            match = _JOB_RE.match(path)
            if match:
                payload = self._read_json()
                job = update_job(match.group(1), payload, user=self._user)
                self._send_json(200, job)
                return
            self._send_json(404, {"error": "not found"})
        except KeyError:
            self._send_json(404, {"error": "job not found"})
        except ValidationError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception:  # noqa: BLE001
            logger.error("PUT %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})

    def do_DELETE(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        try:
            match = _JOB_RE.match(path)
            if match:
                delete_job(match.group(1), user=self._user)
                self._send_json(200, {"status": "deleted"})
                return
            self._send_json(404, {"error": "not found"})
        except KeyError:
            self._send_json(404, {"error": "job not found"})
        except Exception:  # noqa: BLE001
            logger.error("DELETE %s failed", path, exc_info=True)
            self._send_json(500, {"error": "internal error"})


def main() -> None:
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
    except OSError:
        logger.error("could not create data directory %s", STATE_DIR, exc_info=True)
        raise
    if not _have_binary("rsync") or not _have_binary("ssh"):
        logger.warning(
            "rsync/ssh not found on PATH — jobs will fail until the NAS provides them "
            "(see README requirements)"
        )
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    _start_scheduler()
    logger.info("ethos-replication %s listening on 127.0.0.1:%s (data: %s)", TOOL_VERSION, PORT, STATE_DIR)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        _STOP.set()
        server.server_close()


if __name__ == "__main__":
    main()
