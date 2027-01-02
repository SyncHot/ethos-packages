#!/usr/bin/env python3
"""i18n guard for ethos-packages (en/pl contract).

Every new native-UI package must ship `i18n.metadata` (en/pl canonical name and
description translations) and `i18n.catalogs` (en + pl flat JSON catalogs listed
in `files[]`, same keys and placeholders). Existing native packages are listed
in `tests/package_i18n_legacy.json`; the allowlist is shrink-only — an entry
whose package is migrated (or gone/non-native) fails this guard.
"""

from __future__ import annotations

import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEGACY_FILE = Path(__file__).resolve().parent / "package_i18n_legacy.json"
PLACEHOLDER_RE = re.compile(r"\{([a-zA-Z0-9_]+)\}")
REQUIRED_LOCALES = ("en", "pl")


def _placeholders(value: str) -> set[str]:
    return set(PLACEHOLDER_RE.findall(value))


def _load_allowlist(path: Path) -> set[str]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list) or any(not isinstance(item, str) for item in raw):
        raise ValueError(f"{path.name} must be a JSON array of package ids")
    return set(raw)


def _catalog_findings(pkg_dir: Path, manifest: dict, locale: str, rel: str, files: set[str]) -> tuple[list[str], dict | None]:
    findings: list[str] = []
    if not isinstance(rel, str) or not rel.strip():
        return [f"i18n.catalogs.{locale} must be a non-empty path"], None
    if rel.startswith("/") or ".." in Path(rel).parts:
        return [f"i18n.catalogs.{locale} escapes the package: {rel}"], None
    if rel not in files:
        findings.append(f"i18n catalog not listed in files[]: {rel}")
    catalog_path = pkg_dir / rel
    if not catalog_path.is_file():
        findings.append(f"i18n catalog file missing: {rel}")
        return findings, None
    try:
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        findings.append(f"i18n catalog {rel} is not valid JSON: {exc}")
        return findings, None
    if not isinstance(data, dict) or not data:
        findings.append(f"i18n catalog {rel} must be a non-empty JSON object")
        return findings, None
    for key, value in data.items():
        if not isinstance(key, str) or not key.strip() or not isinstance(value, str):
            findings.append(f"i18n catalog {rel} must map strings to strings (bad key/value: {key!r})")
            break
    return findings, data


def _package_findings(pkg_dir: Path, manifest: dict) -> tuple[list[str], list[str]]:
    """Return (missing_requirements, invalid_i18n) for one package directory."""
    ui = manifest.get("ui") or {}
    native = isinstance(ui, dict) and ui.get("mode") == "native"
    i18n = manifest.get("i18n")
    missing: list[str] = []
    invalid: list[str] = []
    if i18n is None:
        if native:
            missing.append("native package lacks i18n metadata and catalogs")
        return missing, invalid
    if not isinstance(i18n, dict):
        return missing, ["i18n must be an object"]

    default = i18n.get("default")
    locales: list[str] = []
    if not isinstance(default, str) or not default.strip():
        invalid.append("i18n.default must be a non-empty locale code")
    else:
        locales.append(default)
    metadata = i18n.get("metadata")
    if metadata is not None:
        if not isinstance(metadata, dict):
            invalid.append("i18n.metadata must be an object")
        else:
            for locale, fields in metadata.items():
                if not isinstance(locale, str) or not locale.strip() or not isinstance(fields, dict):
                    invalid.append(f"i18n.metadata[{locale!r}] must map a locale to field strings")
                    continue
                for field in ("name", "description"):
                    if field in fields and (not isinstance(fields[field], str) or not fields[field].strip()):
                        invalid.append(f"i18n.metadata.{locale}.{field} must be a non-empty string")
    catalogs = i18n.get("catalogs")
    files = {
        str(item.get("path"))
        for item in (manifest.get("files") or [])
        if isinstance(item, dict) and item.get("path")
    }
    if catalogs is not None:
        if not isinstance(catalogs, dict):
            invalid.append("i18n.catalogs must be an object")
            catalogs = {}
        else:
            loaded: dict[str, dict] = {}
            for locale, rel in catalogs.items():
                if not isinstance(locale, str) or not locale.strip():
                    invalid.append("i18n.catalogs locale codes must be non-empty")
                    continue
                issues, data = _catalog_findings(pkg_dir, manifest, locale, rel, files)
                invalid.extend(issues)
                if data is not None:
                    loaded[locale] = data
            if loaded:
                reference_locale = default if default in loaded else next(iter(loaded))
                reference = loaded[reference_locale]
                for locale, data in loaded.items():
                    if locale == reference_locale:
                        continue
                    if set(data) != set(reference):
                        missing_keys = sorted(set(reference) - set(data))
                        extra_keys = sorted(set(data) - set(reference))
                        invalid.append(
                            f"i18n catalog {locale} keys differ from {reference_locale}"
                            + (f"; missing={missing_keys[:5]}" if missing_keys else "")
                            + (f"; extra={extra_keys[:5]}" if extra_keys else "")
                        )
                    for key in sorted(set(data) & set(reference)):
                        if _placeholders(data[key]) != _placeholders(reference[key]):
                            invalid.append(f"i18n catalog {locale} placeholder mismatch for {key}")

    if native:
        if not metadata or not isinstance(metadata, dict):
            missing.append("i18n.metadata with pl translations")
        else:
            pl = metadata.get("pl")
            if not isinstance(pl, dict) or not str(pl.get("name", "")).strip() or not str(pl.get("description", "")).strip():
                missing.append("i18n.metadata.pl must carry name and description")
        if not catalogs or not isinstance(catalogs, dict):
            missing.append("i18n.catalogs with en and pl catalogs")
        else:
            for locale in REQUIRED_LOCALES:
                if locale not in catalogs:
                    missing.append(f"i18n.catalogs.{locale}")
        if isinstance(default, str) and default != "en":
            missing.append("i18n.default must be en")
    return missing, invalid


def check_repo(root: Path, allowlist_path: Path) -> list[str]:
    allowlist = _load_allowlist(allowlist_path)
    findings: list[str] = []
    seen_native: set[str] = set()
    for manifest_path in sorted(root.glob("*/manifest.json")):
        pkg_dir = manifest_path.parent
        pkg_id = pkg_dir.name
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            findings.append(f"{pkg_id}: manifest unreadable: {exc}")
            continue
        if not isinstance(manifest, dict):
            findings.append(f"{pkg_id}: manifest must be an object")
            continue
        ui = manifest.get("ui") or {}
        native = isinstance(ui, dict) and ui.get("mode") == "native"
        if native:
            seen_native.add(pkg_id)
        missing, invalid = _package_findings(pkg_dir, manifest)
        if native and pkg_id in allowlist and missing:
            pass  # known legacy package, still to be migrated by its UI ticket
        else:
            if pkg_id in allowlist:
                findings.append(f"{pkg_id}: stale legacy allowlist entry (package is migrated or no longer native)")
            for item in missing:
                findings.append(f"{pkg_id}: {item}")
        for item in invalid:
            findings.append(f"{pkg_id}: {item}")
    for stale in sorted(allowlist - seen_native):
        if not any(line.startswith(stale + ":") for line in findings):
            findings.append(f"{stale}: stale legacy allowlist entry (not a native package)")
    return findings


def _write_pkg(root: Path, pkg_id: str, manifest: dict, catalogs: dict[str, dict] | None = None) -> None:
    pkg = root / pkg_id
    pkg.mkdir(parents=True)
    files = manifest.setdefault("files", [])
    files.append({"path": "frontend/app.js", "url": "https://example.test/app.js", "sha256": "a" * 64})
    (pkg / "frontend").mkdir()
    (pkg / "frontend" / "app.js").write_text("export {};\n", encoding="utf-8")
    for rel, data in (catalogs or {}).items():
        path = pkg / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        files.append({"path": rel, "url": f"https://example.test/{rel}", "sha256": "b" * 64})
    (pkg / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")


def _valid_manifest(pkg_id: str = "demo-pkg") -> dict:
    return {
        "id": pkg_id,
        "name": "Demo",
        "description": "English demo description",
        "version": "1.0.0",
        "icon": "D",
        "ui": {"mode": "native", "entry": "frontend/app.js"},
        "i18n": {
            "default": "en",
            "metadata": {"pl": {"name": "Demo PL", "description": "Polski opis"}},
            "catalogs": {"en": "frontend/locales/en.json", "pl": "frontend/locales/pl.json"},
        },
    }


def _valid_catalogs() -> dict[str, dict]:
    return {
        "frontend/locales/en.json": {"title": "Demo {count}", "other": "x"},
        "frontend/locales/pl.json": {"title": "Demo {count}", "other": "y"},
    }


def test_guard_accepts_valid_native_package():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _write_pkg(root, "demo-pkg", _valid_manifest(), _valid_catalogs())
        allow = root / "allow.json"
        allow.write_text("[]", encoding="utf-8")
        assert check_repo(root, allow) == []


def test_guard_requires_i18n_for_new_native_package():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        manifest = _valid_manifest()
        manifest.pop("i18n")
        _write_pkg(root, "demo-pkg", manifest)
        allow = root / "allow.json"
        allow.write_text("[]", encoding="utf-8")
        findings = check_repo(root, allow)
        assert any("lacks i18n metadata and catalogs" in item for item in findings), findings


def test_guard_allows_legacy_native_package_and_rejects_stale_entry():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        manifest = _valid_manifest()
        manifest.pop("i18n")
        _write_pkg(root, "legacy-pkg", manifest)
        allow = root / "allow.json"
        allow.write_text(json.dumps(["legacy-pkg"]), encoding="utf-8")
        assert check_repo(root, allow) == []
        # Migrating the package without dropping its allowlist entry must fail.
        cat = _valid_catalogs()
        manifest["i18n"] = _valid_manifest()["i18n"]
        _write_pkg(root, "migrated-pkg", manifest, cat)
        allow.write_text(json.dumps(["legacy-pkg", "migrated-pkg"]), encoding="utf-8")
        findings = check_repo(root, allow)
        assert any("migrated-pkg" in item and "stale" in item for item in findings), findings


def test_guard_rejects_catalog_problems():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        manifest = _valid_manifest()
        _write_pkg(root, "demo-pkg", manifest, _valid_catalogs())
        allow = root / "allow.json"
        allow.write_text("[]", encoding="utf-8")
        # Break placeholder parity and drop a key in the Polish catalog.
        path = root / "demo-pkg" / "frontend" / "locales" / "pl.json"
        path.write_text(json.dumps({"title": "Demo bez parametru"}), encoding="utf-8")
        findings = check_repo(root, allow)
        assert any("keys differ" in item for item in findings), findings
        assert any("placeholder mismatch" in item for item in findings), findings


def test_guard_rejects_unlisted_and_missing_catalog_files():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        manifest = _valid_manifest()
        _write_pkg(root, "demo-pkg", manifest, _valid_catalogs())
        (root / "demo-pkg" / "frontend" / "locales" / "pl.json").unlink()
        allow = root / "allow.json"
        allow.write_text("[]", encoding="utf-8")
        findings = check_repo(root, allow)
        assert any("catalog file missing" in item for item in findings), findings


def test_guard_rejects_metadata_missing_pl():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        manifest = _valid_manifest()
        manifest["i18n"]["metadata"] = {"pl": {"name": "Demo PL"}}
        _write_pkg(root, "demo-pkg", manifest, _valid_catalogs())
        allow = root / "allow.json"
        allow.write_text("[]", encoding="utf-8")
        findings = check_repo(root, allow)
        assert any("metadata.pl must carry name and description" in item for item in findings), findings


def main() -> int:
    fixtures = [
        ("accepts valid native package", test_guard_accepts_valid_native_package),
        ("requires i18n for new native package", test_guard_requires_i18n_for_new_native_package),
        ("allows legacy + rejects stale allowlist", test_guard_allows_legacy_native_package_and_rejects_stale_entry),
        ("rejects key/placeholder problems", test_guard_rejects_catalog_problems),
        ("rejects missing catalog file", test_guard_rejects_unlisted_and_missing_catalog_files),
        ("rejects incomplete pl metadata", test_guard_rejects_metadata_missing_pl),
    ]
    for name, fn in fixtures:
        try:
            fn()
        except AssertionError as exc:
            print(f"  [FAIL] {name}: {exc}")
            return 1
        print(f"  [PASS] {name}")
    repo_findings = check_repo(ROOT, LEGACY_FILE)
    if repo_findings:
        print("Repository i18n findings:")
        for item in repo_findings:
            print(f"  - {item}")
        return 1
    print("  [PASS] live repository satisfies the en/pl package i18n contract")
    print("package i18n guard passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
