#!/usr/bin/env python3
"""Generate immutable legacy package archives for old EthOS core epochs.

An old EthOS core (e.g. 2.0.x) fetches its Package Center catalog from THIS
repository, but only understands the manifest/index schema of its own era.
Current manifests keep moving forward (new capabilities, new system_requires,
new fields), so the live ``main`` tree slowly becomes unusable for old cores —
and every URL in a manifest points at the mutable ``main`` branch, which means
an old core can silently receive content it was never validated against.

This tool derives, for a chosen legacy epoch:

  * a downgraded per-package archive ``compat/<epoch>/<pkg-id>/manifest.json``
    whose repo-relative URLs are pinned to an immutable git ref (``--pin-ref``)
    instead of ``main``, and
  * a signed ``compat/<epoch>/index.json`` (+ ``index.json.sig``) that the old
    core validates with its own ``package_schema.validate_index``.

Hard rules baked into the generator:

  * Package content is read from an explicit ``--source-ref`` (commit sha or
    tag) via ``git show`` — never from the working tree. Regeneration from the
    same inputs is byte-identical (``generated_at`` = source commit date).
  * Every repo-based asset URL (compose, files[], icon_url, screenshots) is
    rewritten from the mutable ``main`` base to the immutable pin base and its
    sha256 is verified against the source tree. Mismatch or missing file =
    hard fail; a stale manifest never reaches an old core.
  * Packages declaring capabilities or system_requires the old core does not
    know are EXCLUDED with a printed report — the vendored old validator would
    reject them, and a silent downgrade would lie about what the package needs.
  * Everything generated is gated through the vendored old-core validator
    (``scripts/old_core_v200_validator.py``) before a single byte is written.
  * An existing epoch archive is never overwritten without ``--force``.

Usage — first run (the tag does not exist yet)::

    python3 scripts/compat_gen.py --epoch 2.0 \
        --source-ref <commit-sha> --pin-ref compat-2.0-r1 \
        --key ~/.ethos-pack/ethos-packages/repo.key

Then commit the generated tree, tag that exact commit and push BOTH remotes::

    git add compat scripts docs README.md AGENTS.md .github
    git commit -m "feat(compat): legacy archives for EthOS 2.0 (#N)"
    git tag compat-2.0-r1
    git push origin main && git push github main --tags

Reproducibility check (no private key needed, reads refs from the index)::

    python3 scripts/compat_gen.py --epoch 2.0 --check
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

REPO_ROOT_DEFAULT = Path(__file__).resolve().parent.parent

MAIN_BASE = "https://raw.githubusercontent.com/SyncHot/ethos-packages/main"
REPO_URL_RE = re.compile(
    r"https://raw\.githubusercontent\.com/SyncHot/ethos-packages/([^/]+)/"
)
# A pin ref must be immutable: branches and floating names move under us.
MUTABLE_REFS = frozenset(
    {"main", "master", "head", "latest", "stable", "beta", "dev", "develop", "trunk"}
)

# One profile per legacy EthOS core epoch. Adding an epoch = adding a profile
# plus the matching vendored validator module (byte-faithful copy of that
# core's backend/services/package_schema.py, imports inlined).
EPOCH_PROFILES: dict[str, dict] = {
    "2.0": {
        "label": "EthOS 2.0.x",
        "validator_module": "old_core_v200_validator",
        "validator_origin": "ethos-nas v2.0.0 backend/services/package_schema.py (3e43475)",
        # backend/services/package_schema.py v2.0.0 PACKAGE_CAPABILITIES
        "known_capabilities": frozenset({"compose", "kvm"}),
        # v2.0.0 system_deps.SYSTEM_REQUIREMENTS keys
        "known_system_requires": frozenset({"docker", "samba"}),
        # Manifest fields the old core must not see (none today: v2.0.0
        # ignores unknown manifest keys, so nothing needs stripping yet).
        "strip_manifest_fields": (),
    },
}


class CompatError(RuntimeError):
    pass


# --------------------------------------------------------------------------
# git helpers — everything is read from explicit refs, never the worktree
# --------------------------------------------------------------------------

def git(repo: Path, *args: str) -> str:
    proc = subprocess.run(
        ["git", "-C", str(repo), *args], capture_output=True, text=True
    )
    if proc.returncode != 0:
        raise CompatError(f"git {' '.join(args)} failed: {proc.stderr.strip()}")
    return proc.stdout


def git_bytes(repo: Path, *args: str) -> bytes | None:
    proc = subprocess.run(
        ["git", "-C", str(repo), *args], capture_output=True
    )
    if proc.returncode != 0:
        return None
    return proc.stdout


def resolve_ref(repo: Path, ref: str) -> str | None:
    """Resolve a ref to a commit sha, or None when it does not exist."""
    out = git_bytes(repo, "rev-parse", "--verify", f"{ref}^{{commit}}")
    return out.decode().strip() if out else None


def read_at(repo: Path, sha: str, path: str) -> bytes | None:
    return git_bytes(repo, "show", f"{sha}:{path}")


def commit_date_iso(repo: Path, sha: str) -> str:
    """Deterministic generated_at: the source commit date, ethos-pack style."""
    raw = git(repo, "show", "-s", "--format=%cI", sha).strip()
    return datetime.fromisoformat(raw).isoformat(timespec="seconds")


def list_package_dirs(repo: Path, sha: str) -> list[str]:
    out = git(repo, "ls-tree", "-d", "--name-only", sha)
    dirs = []
    for name in out.splitlines():
        if not name or name.startswith(".") or name == "compat":
            continue
        if read_at(repo, sha, f"{name}/manifest.json") is not None:
            dirs.append(name)
    return sorted(dirs)


# --------------------------------------------------------------------------
# downgrade + pinning
# --------------------------------------------------------------------------

# Packages retired from the catalog entirely (ethos-packages#303): they must
# never appear in any epoch archive, even when an old source tree still has them.
RETIRED_PACKAGE_IDS = frozenset({"cancer-fighter", "tic-tac-toe", "ethos-welcome"})


def package_exclusion(manifest: dict, profile: dict, epoch: str) -> str | None:
    """Reason to exclude this package from the epoch archive, or None."""
    pkg_id = manifest.get("id") or ""
    if pkg_id in RETIRED_PACKAGE_IDS:
        return f"retired package ({pkg_id} removed from the catalog — ethos-packages#303)"
    unknown_caps = sorted(
        set(manifest.get("capabilities") or []) - profile["known_capabilities"]
    )
    if unknown_caps:
        return (
            f"unknown capabilities for EthOS {epoch}: {unknown_caps} "
            f"(known: {sorted(profile['known_capabilities'])})"
        )
    unknown_sys = sorted(
        set(manifest.get("system_requires") or []) - profile["known_system_requires"]
    )
    if unknown_sys:
        return (
            f"unknown system_requires for EthOS {epoch}: {unknown_sys} "
            f"(known: {sorted(profile['known_system_requires'])})"
        )
    return None


def downgrade_manifest(manifest: dict, profile: dict) -> dict:
    m = dict(manifest)
    for field in profile["strip_manifest_fields"]:
        m.pop(field, None)
    return m


def rewrite_urls(node: Any, pin_base: str) -> Any:
    """Rewrite repo-base URLs from the mutable main base to the pin base.

    Any other branch ref under SyncHot/ethos-packages is a hard error: assets
    must come from the epoch's pinned tree, nothing else.
    """
    if isinstance(node, dict):
        return {k: rewrite_urls(v, pin_base) for k, v in node.items()}
    if isinstance(node, list):
        return [rewrite_urls(v, pin_base) for v in node]
    if isinstance(node, str) and "raw.githubusercontent.com/SyncHot/ethos-packages/" in node:
        match = REPO_URL_RE.search(node)
        if match is None:
            raise CompatError(f"malformed repo URL in manifest: {node}")
        branch = match.group(1)
        if branch == "main":
            return node.replace(MAIN_BASE, pin_base)
        raise CompatError(
            f"manifest references a non-main repo URL (branch '{branch}'): {node}"
        )
    return node


def verify_assets(repo: Path, source_sha: str, manifest: dict, pin_base: str) -> int:
    """Verify every repo-based asset sha256 against the source tree.

    Returns the total asset size (ethos-pack ``size_bytes`` semantics:
    compose + files[], manifest bytes excluded).
    """
    size = 0
    pairs: list[tuple[str, str | None]] = []
    compose = manifest.get("compose")
    if isinstance(compose, dict) and compose.get("url"):
        pairs.append((str(compose["url"]), compose.get("sha256")))
    for entry in manifest.get("files") or []:
        if isinstance(entry, dict) and entry.get("url"):
            pairs.append((str(entry["url"]), entry.get("sha256")))
    for url, sha in pairs:
        if not url.startswith(pin_base + "/"):
            continue  # external asset (e.g. wheelhouse on pythonhosted)
        rel = url[len(pin_base) + 1:]
        parts = Path(rel).parts
        if rel.startswith("/") or ".." in parts:
            raise CompatError(f"unsafe asset path in manifest: {rel}")
        data = read_at(repo, source_sha, rel)
        if data is None:
            raise CompatError(
                f"asset missing at source {source_sha[:12]}: {rel}"
            )
        if sha:
            actual = hashlib.sha256(data).hexdigest()
            if actual != str(sha):
                raise CompatError(
                    f"sha256 mismatch for {rel}: manifest says {sha}, source has {actual}"
                )
        size += len(data)
    return size


# --------------------------------------------------------------------------
# serialization / signing (byte-identical to ethos-pack conventions)
# --------------------------------------------------------------------------

def dumps_json(value) -> bytes:
    return (json.dumps(value, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def sign_payload(payload: bytes, key_path: Path) -> bytes:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    raw = base64.b64decode(key_path.read_text().strip())
    private = Ed25519PrivateKey.from_private_bytes(raw)
    return base64.b64encode(private.sign(payload)) + b"\n"


def verify_signature(payload: bytes, sig_b64: bytes, pub_path: Path) -> bool:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    try:
        pub = base64.b64decode(pub_path.read_text().strip())
        sig = base64.b64decode(sig_b64.strip())
        Ed25519PublicKey.from_public_bytes(pub).verify(sig, payload)
        return True
    except Exception:
        return False


# --------------------------------------------------------------------------
# generation
# --------------------------------------------------------------------------

def index_entry(
    manifest: dict, manifest_bytes: bytes, size: int, pin_base: str, epoch: str
) -> dict:
    """Mirror of ethos-pack cmd_build's index entry (same keys/defaults)."""
    pkg_id = manifest["id"]
    has_compose = isinstance(manifest.get("compose"), dict)
    return {
        "id": pkg_id,
        "name": manifest.get("name") or pkg_id,
        "version": manifest["version"],
        "description": manifest.get("description") or "",
        "icon": manifest.get("icon") or "📦",
        "icon_url": manifest.get("icon_url"),
        "category": manifest.get("category") or "other",
        "author": manifest.get("author") or "",
        "homepage": manifest.get("homepage"),
        "license": manifest.get("license") or "",
        "channel": manifest.get("channel") or "stable",
        "requires": manifest.get("requires") or [],
        "runtime": manifest.get("runtime") or ("compose" if has_compose else "files"),
        "capabilities": manifest.get("capabilities")
        or (["compose"] if has_compose else []),
        "system_requires": list(manifest.get("system_requires") or []),
        "screenshots": manifest.get("screenshots") or [],
        "changelog": manifest.get("changelog") or "",
        "manifest_url": f"{pin_base}/compat/{epoch}/{pkg_id}/manifest.json",
        "manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
        "size_bytes": size,
    }


def generate(
    repo: Path,
    epoch: str,
    source_ref: str,
    pin_ref: str,
    key_path: Path | None = None,
    out_dir: Path | None = None,
    force: bool = False,
) -> tuple[bytes, dict[str, bytes], list[tuple[str, str]]]:
    """Build the epoch archive in memory; returns (index_bytes, archives, excluded)."""
    if epoch not in EPOCH_PROFILES:
        raise CompatError(
            f"unknown epoch '{epoch}' (known: {sorted(EPOCH_PROFILES)})"
        )
    profile = EPOCH_PROFILES[epoch]
    if pin_ref in MUTABLE_REFS or pin_ref.startswith("refs/"):
        raise CompatError(
            f"pin-ref '{pin_ref}' must be an immutable tag/sha, not a mutable ref"
        )

    source_sha = resolve_ref(repo, source_ref)
    if not source_sha:
        raise CompatError(f"source-ref '{source_ref}' does not resolve to a commit")
    pin_base = f"https://raw.githubusercontent.com/SyncHot/ethos-packages/{pin_ref}"
    generated_at = commit_date_iso(repo, source_sha)

    pkg_dirs = list_package_dirs(repo, source_sha)

    # When the pin tag already exists, the pinned tree must not modify or
    # remove any PACKAGE content relative to the source. Repo-level files
    # (README, docs, CI) and additions are fine — only package directories
    # are part of what old cores download.
    pin_sha = resolve_ref(repo, pin_ref)
    if pin_sha and pin_sha != source_sha:
        protected = set(pkg_dirs)
        diff = git(repo, "diff", "--name-status", source_sha, pin_sha)
        for line in diff.splitlines():
            status, _, path = line.partition("\t")
            first = path.split("/", 1)[0]
            if not status.startswith("A") and first in protected:
                raise CompatError(
                    f"pin-ref '{pin_ref}' must not modify/remove package "
                    f"content vs source: {line}"
                )
    elif not pin_sha:
        print(
            f"note: pin-ref '{pin_ref}' does not exist yet — create it on the "
            "generation commit BEFORE pushing (old cores resolve it by name)",
            file=sys.stderr,
        )

    # Published index at the source ref gives us name/publisher to mirror.
    published = {}
    raw_index = read_at(repo, source_sha, "index.json")
    if raw_index:
        try:
            published = json.loads(raw_index)
        except json.JSONDecodeError:
            published = {}

    entries: list[dict] = []
    archives: dict[str, bytes] = {}
    excluded: list[tuple[str, str]] = []

    for pkg_id in pkg_dirs:
        raw = read_at(repo, source_sha, f"{pkg_id}/manifest.json")
        assert raw is not None  # list_package_dirs guarantees it
        try:
            manifest = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise CompatError(
                f"{pkg_id}: manifest.json is not valid JSON: {exc}"
            ) from exc
        reason = package_exclusion(manifest, profile, epoch)
        if reason:
            excluded.append((pkg_id, reason))
            continue
        downgraded = downgrade_manifest(manifest, profile)
        pinned = rewrite_urls(downgraded, pin_base)
        size = verify_assets(repo, source_sha, pinned, pin_base)
        manifest_bytes = dumps_json(pinned)
        archives[pkg_id] = manifest_bytes
        entries.append(
            index_entry(pinned, manifest_bytes, size, pin_base, epoch)
        )

    index = {
        "schema": 2,
        "name": published.get("name") or repo.name,
        "publisher": published.get("publisher") or {},
        "generated_at": generated_at,
        "compat": {
            "epoch": epoch,
            "source_ref": source_ref,
            "source_sha": source_sha,
            "pin_ref": pin_ref,
            "validator": profile["validator_origin"],
            "generated_by": "scripts/compat_gen.py",
        },
        "packages": entries,
    }

    # Gate everything through the vendored old-core validator before writing.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        validator = __import__(profile["validator_module"])
    except ImportError as exc:
        raise CompatError(f"vendored validator missing: {exc}") from exc
    for pkg_id, manifest_bytes in archives.items():
        try:
            validator.validate_manifest(json.loads(manifest_bytes))
        except validator.PackageError as exc:
            raise CompatError(
                f"{pkg_id}: downgraded manifest rejected by the EthOS {epoch} "
                f"validator: {exc}"
            ) from exc
    try:
        validator.validate_index(index)
    except validator.PackageError as exc:
        raise CompatError(
            f"generated index rejected by the EthOS {epoch} validator: {exc}"
        ) from exc

    index_bytes = dumps_json(index)

    # Overwrite protection: an epoch archive is immutable history.
    target = out_dir or (repo / "compat" / epoch)
    if target.exists() and any(target.iterdir()) and not force:
        raise CompatError(
            f"{target} already exists — a published epoch archive is immutable. "
            "Re-running with --force overwrites history; prefer a new revision "
            "(new source-ref + new tag) unless you are repairing the archive."
        )

    if key_path is None:
        raise CompatError("generation requires --key (the archive must ship signed)")
    sig = sign_payload(index_bytes, key_path)

    target.mkdir(parents=True, exist_ok=True)
    (target / "index.json").write_bytes(index_bytes)
    (target / "index.json.sig").write_bytes(sig)
    for pkg_id, manifest_bytes in archives.items():
        pkg_dir = target / pkg_id
        pkg_dir.mkdir(exist_ok=True)
        (pkg_dir / "manifest.json").write_bytes(manifest_bytes)

    return index_bytes, archives, excluded


# --------------------------------------------------------------------------
# reproducibility check (public key only)
# --------------------------------------------------------------------------

def check(repo: Path, epoch: str, source_ref: str | None, pin_ref: str | None) -> int:
    """Regenerate in memory and compare byte-for-byte with the committed archive."""
    target = repo / "compat" / epoch
    index_path = target / "index.json"
    if not index_path.is_file():
        print(f"error: no archive at {target}", file=sys.stderr)
        return 1
    committed_index = index_path.read_bytes()
    try:
        committed = json.loads(committed_index)
    except json.JSONDecodeError as exc:
        print(f"error: {index_path} is not valid JSON: {exc}", file=sys.stderr)
        return 1
    meta = committed.get("compat") or {}
    source_ref = source_ref or meta.get("source_ref")
    pin_ref = pin_ref or meta.get("pin_ref")
    if not source_ref or not pin_ref:
        print("error: index has no compat.source_ref/compat.pin_ref; pass --source-ref/--pin-ref", file=sys.stderr)
        return 1

    # Regenerate through the same code path (into a temp dir with a throwaway
    # key) and compare byte-for-byte with what is committed.
    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        regen_index, archives, excluded = generate(
            repo, epoch, source_ref, pin_ref,
            key_path=_dummy_key(tmp), out_dir=Path(tmp), force=True,
        )
    drift = []
    if regen_index != committed_index:
        drift.append("index.json")
    for pkg_id, manifest_bytes in archives.items():
        on_disk = target / pkg_id / "manifest.json"
        if not on_disk.is_file() or on_disk.read_bytes() != manifest_bytes:
            drift.append(f"{pkg_id}/manifest.json")
    extra = sorted(
        p.name for p in target.iterdir()
        if p.is_dir() and p.name not in archives
    )
    if extra:
        drift.append(f"unexpected archive dirs: {extra}")

    sig_path = target / "index.json.sig"
    sig_ok = sig_path.is_file() and verify_signature(
        committed_index, sig_path.read_bytes(), repo / "repo.pub"
    )
    if not sig_ok:
        drift.append("index.json.sig (does not verify against repo.pub)")

    if drift:
        print(f"DRIFT in compat/{epoch}:")
        for item in drift:
            print(f"  - {item}")
        return 1
    print(
        f"compat/{epoch}: reproducible — index + {len(archives)} manifest(s) "
        f"match byte-for-byte, signature verifies, {len(excluded)} package(s) excluded"
    )
    return 0


def _dummy_key(tmp: str) -> Path:
    """check() signs into a temp dir only to exercise the code path; the temp
    key is discarded. Generate a throwaway keypair once per run."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    key_path = Path(tmp) / "check-only.key"
    if not key_path.exists():
        private = Ed25519PrivateKey.generate()
        key_path.write_bytes(
            base64.b64encode(private.private_bytes_raw()) + b"\n"
        )
    return key_path


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(__doc__ or "compat_gen").splitlines()[0]
    )
    parser.add_argument("--epoch", default="2.0", help="legacy EthOS epoch (default 2.0)")
    parser.add_argument("--repo", type=Path, default=REPO_ROOT_DEFAULT,
                        help="repository root (default: parent of scripts/)")
    parser.add_argument("--source-ref", help="commit sha/tag to read package content from")
    parser.add_argument("--pin-ref", help="immutable tag the archived URLs are pinned to")
    parser.add_argument("--key", type=Path, help="Ed25519 private key (base64), required to generate")
    parser.add_argument("--out", type=Path, help="output directory (default: <repo>/compat/<epoch>)")
    parser.add_argument("--force", action="store_true",
                        help="overwrite an existing epoch archive (breaks immutability)")
    parser.add_argument("--check", action="store_true",
                        help="regenerate in memory and compare with the committed archive")
    args = parser.parse_args(argv)

    repo = args.repo.resolve()
    try:
        if args.check:
            return check(repo, args.epoch, args.source_ref, args.pin_ref)
        if not args.source_ref or not args.pin_ref:
            parser.error("generation requires --source-ref and --pin-ref")
        index_bytes, archives, excluded = generate(
            repo, args.epoch, args.source_ref, args.pin_ref,
            key_path=args.key, out_dir=args.out, force=args.force,
        )
    except CompatError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    print(
        f"generated compat/{args.epoch}: index ({len(index_bytes)} bytes, signed) "
        f"+ {len(archives)} package archive(s)"
    )
    for pkg_id, reason in excluded:
        print(f"  excluded {pkg_id}: {reason}")
    print("next steps:")
    print("  git add compat && git commit -m 'feat(compat): ...'")
    print(f"  git tag {args.pin_ref}   # on the generation commit, BEFORE pushing")
    print("  git push origin main && git push github main --tags")
    return 0


if __name__ == "__main__":
    sys.exit(main())
