"""Trusted-source allowlist for index.json verification (#227).

`validate_repo.py` must reject an index.json whose source is not listed in
`trusted_sources.json` (AC1) and a known source whose signature does not
verify with the public key registered for it (AC2). Both rejection paths are
covered here with throwaway Ed25519 keypairs — no repository secret is read.
"""
from __future__ import annotations

import base64
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

ROOT = Path(__file__).resolve().parent.parent


def _load_validate_repo():
    path = ROOT / ".github" / "scripts" / "validate_repo.py"
    spec = importlib.util.spec_from_file_location("validate_repo", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


vr = _load_validate_repo()

CANONICAL_URL = f"{vr.BASE_URL}/index.json"


class TrustedSourcesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.sources_path = Path(tmp.name) / "trusted_sources.json"
        self.key_a = Ed25519PrivateKey.generate()
        self.key_b = Ed25519PrivateKey.generate()
        self.pub_a = base64.b64encode(self.key_a.public_key().public_bytes_raw()).decode()
        self.payload = b'{"schema": 2, "name": "test", "packages": []}'

    def _write_list(self, entries):
        self.sources_path.write_text(
            json.dumps({"schema": 1, "sources": entries}), encoding="utf-8")

    def test_unknown_source_rejected(self):
        # AC1: a source outside the allowlist is rejected even when its own
        # signature is valid — trust comes from the list, not the signature.
        self._write_list([{"url": CANONICAL_URL, "pubkey": self.pub_a}])
        error = vr.check_trusted_source(
            "https://evil.example.com/index.json",
            self.payload, self.key_a.sign(self.payload),
            sources_path=self.sources_path)
        self.assertIsNotNone(error)
        self.assertIn("not listed", error)

    def test_known_source_wrong_key_rejected(self):
        # AC2: known source, but the signature was made with a different key
        # than the one registered in the list -> rejected.
        self._write_list([{"url": CANONICAL_URL, "pubkey": self.pub_a}])
        forged = self.key_b.sign(self.payload)
        error = vr.check_trusted_source(
            CANONICAL_URL, self.payload, forged, sources_path=self.sources_path)
        self.assertIsNotNone(error)
        self.assertIn("does not match", error)

    def test_missing_list_rejects_everything(self):
        # No trusted_sources.json at all -> nothing is trusted.
        error = vr.check_trusted_source(
            CANONICAL_URL, self.payload, self.key_a.sign(self.payload),
            sources_path=self.sources_path)
        self.assertIsNotNone(error)
        self.assertIn("not listed", error)

    def test_trusted_source_with_matching_key_passes(self):
        # Happy path: listed source + signature from the listed key -> None.
        self._write_list([{"url": CANONICAL_URL, "pubkey": self.pub_a}])
        good = self.key_a.sign(self.payload)
        self.assertIsNone(vr.check_trusted_source(
            CANONICAL_URL, self.payload, good, sources_path=self.sources_path))

    def test_committed_list_matches_repo(self):
        # The committed allowlist must contain the canonical source and pin
        # the same key clients verify with via repo.pub.
        entry = vr.trusted_entry(CANONICAL_URL)
        self.assertIsNotNone(entry, "canonical source missing from trusted_sources.json")
        repo_pub = (ROOT / "repo.pub").read_text(encoding="utf-8").strip()
        self.assertEqual(str(entry.get("pubkey", "")).strip(), repo_pub)


if __name__ == "__main__":
    unittest.main()