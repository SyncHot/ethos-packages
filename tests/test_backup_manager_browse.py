#!/usr/bin/env python3
"""Unit tests for the backup-manager snapshot browser (ethos-packages#242).

DSM File Station style snapshot browsing: list the files of one dated
generation (read-only, paginated) and restore a single file back to the live
backup source without touching any other generation.

Covers ``backup-manager/server/main.py`` (#242 endpoints):
  • list_generation_files — entries carry name/size/mtime/is_dir, folders sort
    first, offset/limit pagination with total + has_more, traversal and
    symlink-escape rejection, protected roots rejected;
  • restore_snapshot_file — atomic copy to <source_root>/<rel> preserving mode
    and mtime (a real copy, never a hardlink), confirmation payload carries the
    target path, symlinks/directories/missing files rejected, docker-compose
    (projects) payloads rejected for single-file restore;
  • AC3 — the operation never modifies other generations: sha256 of every file
    in all other generation folders is identical before and after;
  • static UI guards — the Restore view wires Browse…/restore-file through the
    package proxy, README documents the feature, manifest carries the 1.2.0
    version bump with the #242 changelog entry.

Run from the repo root:

    python3 -m unittest tests.test_backup_manager_browse -v
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import tempfile
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SERVICE = REPO / "backup-manager" / "server" / "main.py"
APP_JS = REPO / "backup-manager" / "frontend" / "app.js"
README = REPO / "backup-manager" / "README.md"
MANIFEST = json.loads((REPO / "backup-manager" / "manifest.json").read_text(encoding="utf-8"))

GEN_A = "2026-12-24T02-00-00"
GEN_B = "2026-12-25T02-00-00"


def load_module(data_dir: str):
    """Load a fresh copy of the service module bound to an isolated data dir."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    spec = importlib.util.spec_from_file_location("bm_browse_main", SERVICE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write(path: Path, content: str = "x") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return path


def tree_hashes(root: Path) -> dict[str, str]:
    """sha256 of every file under root, keyed by relative path (AC3 evidence)."""
    out: dict[str, str] = {}
    for path in sorted(root.rglob("*")):
        if path.is_file() and not path.is_symlink():
            out[str(path.relative_to(root))] = hashlib.sha256(path.read_bytes()).hexdigest()
    return out


class Fixture(unittest.TestCase):
    """A backup target with two folder generations and a live source folder."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        base = Path(self._tmp.name)
        self.target = base / "backup-target"
        self.source = base / "live-source"
        # Generation A — the one we browse/restore from.
        write(self.target / "snapshots" / GEN_A / "data" / "a.txt", "alpha")
        write(self.target / "snapshots" / GEN_A / "data" / "sub" / "b.txt", "beta")
        write(self.target / "snapshots" / GEN_A / "data" / "sub" / "deep" / "c.txt", "gamma")
        write(self.target / "snapshots" / GEN_A / "manifest.json", json.dumps({"type": "folder"}))
        # Generation B — must never be touched by a restore.
        write(self.target / "snapshots" / GEN_B / "data" / "other.txt", "delta")
        write(self.target / "snapshots" / GEN_B / "manifest.json", json.dumps({"type": "folder"}))
        # Live source: a.txt exists (will be overwritten), other.txt stays.
        write(self.source / "a.txt", "OLD-alpha")
        write(self.source / "other.txt", "keep-me")
        self.mod = load_module(str(base / "data"))

    # -- helpers -------------------------------------------------------------

    def list_files(self, path: str = "", offset=0, limit=None) -> dict:
        return self.mod.list_generation_files(str(self.target), GEN_A, path, offset, limit)

    def restore(self, rel: str, source_root: str | None = None) -> dict:
        return self.mod.restore_snapshot_file(
            str(self.target), GEN_A, rel,
            str(source_root) if source_root is not None else str(self.source),
        )


class ListGenerationFilesTest(Fixture):
    def test_root_listing_has_size_mtime_and_dirs_first(self):
        result = self.list_files()
        self.assertEqual(result["payload"], "data")
        self.assertEqual(result["path"], "")
        names = [entry["name"] for entry in result["entries"]]
        # Folders first, then files alphabetically.
        self.assertEqual(names, ["sub", "a.txt"])
        sub, a_txt = result["entries"]
        self.assertTrue(sub["is_dir"])
        self.assertFalse(a_txt["is_dir"])
        self.assertEqual(a_txt["size"], 5)  # len("alpha")
        self.assertEqual(a_txt["path"], "a.txt")
        self.assertRegex(a_txt["mtime"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$")

    def test_subdirectory_listing(self):
        result = self.list_files("sub")
        self.assertEqual(result["path"], "sub")
        self.assertEqual([entry["name"] for entry in result["entries"]], ["deep", "b.txt"])

    def test_pagination_offset_limit_total_has_more(self):
        page1 = self.list_files(limit=1)
        self.assertEqual(page1["total"], 2)
        self.assertEqual([entry["name"] for entry in page1["entries"]], ["sub"])
        self.assertTrue(page1["has_more"])
        page2 = self.list_files(offset=1, limit=1)
        self.assertEqual([entry["name"] for entry in page2["entries"]], ["a.txt"])
        self.assertFalse(page2["has_more"])

    def test_limit_is_capped(self):
        result = self.list_files(limit=10_000)
        self.assertLessEqual(result["limit"], self.mod.SNAPSHOT_FILES_LIMIT_MAX)

    def test_traversal_and_absolute_paths_rejected(self):
        for bad in ("../x", "sub/../../etc", "/etc/passwd", "sub//b.txt", "./a.txt"):
            with self.subTest(path=bad), self.assertRaises(self.mod.ValidationError):
                self.list_files(bad)

    def test_symlink_escape_rejected(self):
        outside = Path(self._tmp.name) / "outside"
        write(outside / "secret.txt", "secret")
        os.symlink(outside, self.target / "snapshots" / GEN_A / "data" / "out")
        # The symlink itself is listed (as a symlink), but resolving through it
        # must not escape the payload.
        result = self.list_files()
        link = next(entry for entry in result["entries"] if entry["name"] == "out")
        self.assertTrue(link["is_symlink"])
        with self.assertRaises(self.mod.ValidationError):
            self.mod._resolve_payload_path(
                str(self.target / "snapshots" / GEN_A / "data"), "out/secret.txt")
        # And the browser refuses to list through it.
        with self.assertRaises(self.mod.ValidationError):
            self.list_files("out")

    def test_missing_generation_and_bad_target_rejected(self):
        with self.assertRaises(self.mod.ValidationError):
            self.mod.list_generation_files(str(self.target), "2099-01-01T00-00-00")
        for bad_target in ("/etc", "relative/path", str(Path(self._tmp.name) / "nope")):
            with self.subTest(target=bad_target), self.assertRaises(self.mod.ValidationError):
                self.mod.list_generation_files(bad_target, GEN_A)

    def test_projects_payload_is_browsable(self):
        gen = "2026-12-26T02-00-00"
        write(self.target / "snapshots" / gen / "projects" / "proj" / "config.yml", "v: 1")
        result = self.mod.list_generation_files(str(self.target), gen)
        self.assertEqual(result["payload"], "projects")


class RestoreSnapshotFileTest(Fixture):
    def test_restores_file_and_returns_target_path(self):
        before_other = tree_hashes(self.target / "snapshots" / GEN_B)
        result = self.restore("a.txt")
        self.assertEqual(result["status"], "restored")
        self.assertEqual(result["path"], "a.txt")
        self.assertEqual(result["target"], str(self.source / "a.txt"))
        self.assertEqual(result["bytes"], 5)
        self.assertEqual((self.source / "a.txt").read_text(encoding="utf-8"), "alpha")
        # AC3: the other generation is byte-identical after the operation.
        self.assertEqual(tree_hashes(self.target / "snapshots" / GEN_B), before_other)

    def test_restore_is_a_copy_not_a_hardlink(self):
        self.restore("a.txt")
        src = self.target / "snapshots" / GEN_A / "data" / "a.txt"
        dest = self.source / "a.txt"
        self.assertNotEqual(src.stat().st_ino, dest.stat().st_ino)
        # Editing the restored file must not touch the snapshot.
        dest.write_text("changed", encoding="utf-8")
        self.assertEqual(src.read_text(encoding="utf-8"), "alpha")

    def test_preserves_mtime_and_creates_missing_dirs(self):
        src = self.target / "snapshots" / GEN_A / "data" / "sub" / "deep" / "c.txt"
        old = time.time() - 86_400
        os.utime(src, (old, old))
        result = self.restore("sub/deep/c.txt")
        dest = Path(result["target"])
        self.assertTrue(dest.is_file())
        self.assertAlmostEqual(dest.stat().st_mtime, old, delta=2)
        self.assertEqual((self.source / "other.txt").read_text(encoding="utf-8"), "keep-me")

    def test_symlink_directory_and_missing_rejected(self):
        data = self.target / "snapshots" / GEN_A / "data"
        os.symlink(str(self.source / "a.txt"), data / "link.txt")
        with self.assertRaises(self.mod.ValidationError):
            self.restore("link.txt")
        with self.assertRaises(self.mod.ValidationError):
            self.restore("sub")  # a directory
        with self.assertRaises(self.mod.ValidationError):
            self.restore("nope.txt")  # missing

    def test_docker_projects_payload_rejected(self):
        gen = "2026-12-26T02-00-00"
        write(self.target / "snapshots" / gen / "projects" / "proj" / "config.yml", "v: 1")
        with self.assertRaises(self.mod.ValidationError):
            self.mod.restore_snapshot_file(str(self.target), gen, "proj/config.yml", str(self.source))

    def test_source_root_validation(self):
        for bad in ("/etc", "", "relative", str(Path(self._tmp.name) / "missing")):
            with self.subTest(source_root=bad), self.assertRaises(self.mod.ValidationError):
                self.restore("a.txt", source_root=bad)


class StaticUiGuardsTest(unittest.TestCase):
    """The frontend/README/manifest wiring is pinned statically (offline)."""

    def setUp(self) -> None:
        self.app_js = APP_JS.read_text(encoding="utf-8")
        self.readme = README.read_text(encoding="utf-8")

    def test_restore_view_wires_browse_and_restore_file(self):
        self.assertIn("data-action=\"browse-gen\"", self.app_js)
        self.assertIn("data-action=\"restore-file\"", self.app_js)
        self.assertIn("loadSnapshotFiles", self.app_js)
        self.assertIn("renderSnapshotBrowser", self.app_js)
        # The browser reaches the loopback service through the package proxy.
        self.assertIn("/api/snapshots", self.app_js)
        self.assertIn("snapshotApi", self.app_js)

    def test_restore_confirmation_shows_target_path(self):
        self.assertIn("Restore this file?", self.app_js)
        self.assertIn("Other generations are not touched", self.app_js)

    def test_readme_documents_the_browser(self):
        self.assertIn("snapshot browser", self.readme.lower())
        self.assertIn("/api/snapshots/files", self.readme)
        self.assertIn("/api/snapshots/restore-file", self.readme)

    def test_manifest_version_bumped_with_changelog(self):
        # Guard for the #425 browse feature: the manifest must be at least the
        # version that shipped it. A tuple comparison (not an exact pin) keeps
        # this green across later bumps — an exact pin went stale at 1.2.4 when
        # #446/#447 moved the package to 1.2.6 and repo-level discover was not
        # re-run (surfaced while wiring #439).
        version = tuple(int(p) for p in MANIFEST["version"].split("."))
        self.assertGreaterEqual(version, (1, 2, 4))
        self.assertIn("1.2.2:", MANIFEST["changelog"])
        # the newest entry (#425 SSH key isolation) sits above 1.2.3
        self.assertIn("SSH keys isolated outside backup scope",
                      MANIFEST["changelog"].split("1.2.3:")[0])


if __name__ == "__main__":
    unittest.main()
