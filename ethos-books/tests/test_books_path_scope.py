#!/usr/bin/env python3
"""Regression tests for ethos-packages#657 path_scope validation.

Non-admin users must only be able to store folders/shared_roots under their own
home, /mnt or /media. Admin may store any existing directory. Symlinks that
escape the allowed roots must be rejected via realpath.
"""
from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path


def _load_books_main():
    import importlib.util
    server_path = Path(__file__).resolve().parent.parent / "server" / "main.py"
    spec = importlib.util.spec_from_file_location("books_main", str(server_path))
    if spec is None or spec.loader is None:
        raise ImportError("cannot load books main")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PathScopeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        (self.base / "home" / "alice").mkdir(parents=True)
        (self.base / "home" / "bob").mkdir(parents=True)
        (self.base / "mnt").mkdir(parents=True)
        (self.base / "media").mkdir(parents=True)
        self.escape_target = self.base / "etc"
        self.escape_target.mkdir()
        (self.escape_target / "secret").write_text("x")
        self.symlink_path = self.base / "mnt" / "evil_link"
        os.symlink(str(self.escape_target), str(self.symlink_path))
        self.books_main = _load_books_main()

    def tearDown(self):
        self.tmp.cleanup()

    def _clean(self, path, user, role):
        return self.books_main._clean_path(path, user=user, role=role)

    def test_admin_can_use_any_existing_path(self):
        path = str(self.base / "home" / "alice")
        cleaned = self._clean(path, user="alice", role="admin")
        self.assertTrue(os.path.isabs(cleaned))

    def test_user_can_use_own_home(self):
        path = str(self.base / "home" / "alice")
        cleaned = self._clean(path, user="alice", role="user")
        self.assertTrue(cleaned.startswith(str(self.base / "home" / "alice")))

    def test_user_cannot_use_other_home(self):
        path = str(self.base / "home" / "bob")
        with self.assertRaises(self.books_main.ApiError) as ctx:
            self._clean(path, user="alice", role="user")
        self.assertEqual(ctx.exception.status, 403)

    def test_user_can_use_mnt(self):
        path = str(self.base / "mnt")
        cleaned = self._clean(path, user="alice", role="user")
        self.assertTrue(cleaned.startswith(str(self.base / "mnt")))

    def test_user_can_use_media(self):
        path = str(self.base / "media")
        cleaned = self._clean(path, user="alice", role="user")
        self.assertTrue(cleaned.startswith(str(self.base / "media")))

    def test_user_symlink_escape_is_rejected(self):
        path = str(self.symlink_path)
        with self.assertRaises(self.books_main.ApiError) as ctx:
            self._clean(path, user="alice", role="user")
        self.assertEqual(ctx.exception.status, 403)


if __name__ == "__main__":
    unittest.main()
