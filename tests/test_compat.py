#!/usr/bin/env python3
"""Tests for the legacy-epoch compatibility archives (compat/<epoch>/).

These lock in the guarantees old EthOS cores rely on:

  * every epoch archive is signed and validates under the VENDORED old-core
    validator (byte-faithful copy of that core's package_schema.py),
  * every repo-based URL inside an archive points at the immutable pin ref —
    never at the mutable ``main`` branch,
  * the archive regenerates byte-for-byte from its recorded source ref
    (reproducibility => the pinned tag cannot silently diverge),
  * packages the old core cannot honour are excluded, not downgraded.
"""

from __future__ import annotations

import hashlib
import json
import sys
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))

import compat_gen  # noqa: E402  # type: ignore[import-not-found]
import old_core_v200_validator as validator  # noqa: E402  # type: ignore[import-not-found]


def epoch_dirs() -> list[Path]:
    compat = REPO / "compat"
    if not compat.is_dir():
        return []
    return sorted(p for p in compat.iterdir() if (p / "index.json").is_file())


def collect_urls(node, out: list[str]) -> None:
    if isinstance(node, dict):
        for value in node.values():
            collect_urls(value, out)
    elif isinstance(node, list):
        for value in node:
            collect_urls(value, out)
    elif isinstance(node, str) and "raw.githubusercontent.com" in node:
        out.append(node)


class TestEpochArchives(unittest.TestCase):
    """Properties of every committed compat/<epoch>/ archive."""

    def test_archives_exist(self):
        self.assertTrue(
            epoch_dirs(), "no compat/<epoch>/ archives found — run scripts/compat_gen.py"
        )

    def test_index_signed_and_valid_under_old_validator(self):
        for epoch_dir in epoch_dirs():
            with self.subTest(epoch=epoch_dir.name):
                index_bytes = (epoch_dir / "index.json").read_bytes()
                sig_path = epoch_dir / "index.json.sig"
                self.assertTrue(sig_path.is_file(), "missing index.json.sig")
                self.assertTrue(
                    compat_gen.verify_signature(
                        index_bytes, sig_path.read_bytes(), REPO / "repo.pub"
                    ),
                    "index.json.sig does not verify against repo.pub",
                )
                index = json.loads(index_bytes)
                normalized = validator.validate_index(index)  # raises PackageError
                self.assertEqual(
                    len(normalized["packages"]), len(index["packages"])
                )

    def test_every_entry_manifest_present_valid_and_pinned(self):
        for epoch_dir in epoch_dirs():
            index = json.loads((epoch_dir / "index.json").read_bytes())
            meta = index.get("compat") or {}
            pin_ref = meta.get("pin_ref")
            self.assertTrue(pin_ref, "index has no compat.pin_ref")
            self.assertNotIn(
                pin_ref, compat_gen.MUTABLE_REFS,
                f"pin ref '{pin_ref}' must be immutable",
            )
            epoch = meta.get("epoch") or epoch_dir.name
            for entry in index["packages"]:
                with self.subTest(package=entry["id"]):
                    url = entry["manifest_url"]
                    self.assertIn(f"/compat/{epoch}/", url)
                    rel = url.split(f"/compat/{epoch}/", 1)[1]
                    manifest_path = epoch_dir / rel
                    self.assertTrue(
                        manifest_path.is_file(), f"missing archive {manifest_path}"
                    )
                    manifest_bytes = manifest_path.read_bytes()
                    self.assertEqual(
                        hashlib.sha256(manifest_bytes).hexdigest(),
                        entry["manifest_sha256"],
                        "index manifest_sha256 does not match the archive",
                    )
                    validator.validate_manifest(json.loads(manifest_bytes))

    def test_no_mutable_urls_anywhere(self):
        for epoch_dir in epoch_dirs():
            with self.subTest(epoch=epoch_dir.name):
                documents = [
                    json.loads((epoch_dir / "index.json").read_bytes())
                ] + [
                    json.loads(p.read_bytes())
                    for p in sorted(epoch_dir.glob("*/manifest.json"))
                ]
                for doc in documents:
                    urls: list[str] = []
                    collect_urls(doc, urls)
                    for url in urls:
                        self.assertNotIn(
                            "/ethos-packages/main/", url,
                            f"archive must not reference mutable main: {url}",
                        )

    def test_reproducible_from_recorded_refs(self):
        """Regeneration from the index's own compat metadata is byte-identical."""
        for epoch_dir in epoch_dirs():
            with self.subTest(epoch=epoch_dir.name):
                self.assertEqual(
                    compat_gen.check(REPO, epoch_dir.name, None, None), 0,
                    f"compat/{epoch_dir.name} drifted from its source ref",
                )

    def test_source_sha_resolves(self):
        for epoch_dir in epoch_dirs():
            index = json.loads((epoch_dir / "index.json").read_bytes())
            sha = (index.get("compat") or {}).get("source_sha")
            self.assertTrue(sha, "index has no compat.source_sha")
            resolved = compat_gen.resolve_ref(REPO, sha)
            self.assertEqual(resolved, sha)


class TestGeneratorGuards(unittest.TestCase):
    """Unit-level guarantees of scripts/compat_gen.py."""

    def test_mutable_pin_ref_rejected(self):
        for bad in ("main", "master", "HEAD", "latest"):
            with self.subTest(pin_ref=bad), self.assertRaises(compat_gen.CompatError):
                compat_gen.generate(REPO, "2.0", "HEAD", bad)

    def test_unknown_epoch_rejected(self):
        with self.assertRaises(compat_gen.CompatError):
            compat_gen.generate(REPO, "9.9", "HEAD", "compat-9.9-r1")

    def test_exclusion_of_unknown_capabilities_and_sysreqs(self):
        profile = compat_gen.EPOCH_PROFILES["2.0"]
        base = {"id": "x", "version": "1.0.0"}
        self.assertIsNone(compat_gen.package_exclusion(dict(base), profile, "2.0"))
        self.assertIsNone(
            compat_gen.package_exclusion(
                {**base, "capabilities": ["compose"], "system_requires": ["docker"]},
                profile, "2.0",
            )
        )
        reason = compat_gen.package_exclusion(
            {**base, "capabilities": ["net_admin"]}, profile, "2.0"
        )
        self.assertIsNotNone(reason)
        self.assertIn("net_admin", reason)
        reason = compat_gen.package_exclusion(
            {**base, "system_requires": ["archive-tools"]}, profile, "2.0"
        )
        self.assertIsNotNone(reason)
        self.assertIn("archive-tools", reason)

    def test_rewrite_urls_pins_main_and_rejects_other_branches(self):
        pin_base = "https://raw.githubusercontent.com/SyncHot/ethos-packages/compat-x-r1"
        node = {
            "a": f"{compat_gen.MAIN_BASE}/pkg/icon.svg",
            "list": [f"{compat_gen.MAIN_BASE}/pkg/f.yml"],
            "external": "https://files.pythonhosted.org/x.whl",
        }
        out = compat_gen.rewrite_urls(node, pin_base)
        self.assertEqual(out["a"], f"{pin_base}/pkg/icon.svg")
        self.assertEqual(out["list"][0], f"{pin_base}/pkg/f.yml")
        self.assertEqual(out["external"], node["external"])
        with self.assertRaises(compat_gen.CompatError):
            compat_gen.rewrite_urls(
                {"u": "https://raw.githubusercontent.com/SyncHot/ethos-packages/master/pkg/f"},
                pin_base,
            )

    def test_asset_sha_mismatch_is_fatal(self):
        source_sha = compat_gen.resolve_ref(REPO, "HEAD")
        self.assertTrue(source_sha)
        pin_base = "https://raw.githubusercontent.com/SyncHot/ethos-packages/compat-x-r1"
        manifest = {
            "compose": {
                "url": f"{pin_base}/aurral/docker-compose.yml",
                "sha256": "0" * 64,
            }
        }
        with self.assertRaises(compat_gen.CompatError) as ctx:
            compat_gen.verify_assets(REPO, source_sha, manifest, pin_base)
        self.assertIn("sha256 mismatch", str(ctx.exception))

    def test_missing_asset_is_fatal(self):
        source_sha = compat_gen.resolve_ref(REPO, "HEAD")
        self.assertTrue(source_sha)
        pin_base = "https://raw.githubusercontent.com/SyncHot/ethos-packages/compat-x-r1"
        manifest = {
            "files": [{"url": f"{pin_base}/no-such-pkg/no-such-file", "sha256": "0" * 64}]
        }
        with self.assertRaises(compat_gen.CompatError) as ctx:
            compat_gen.verify_assets(REPO, source_sha, manifest, pin_base)
        self.assertIn("asset missing", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
