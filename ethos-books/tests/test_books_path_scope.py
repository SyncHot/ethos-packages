#!/usr/bin/env python3
"""Regression tests for ethos-packages#657 path_scope validation.

Non-admin users must only be able to store folders/shared_roots under their own
home, /mnt or /media. Admin may store any existing directory. Symlinks that
escape the allowed roots must be rejected via realpath.
"""
from __future__ import annotations

import os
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
        self.books_main = _load_books_main()
        self._orig_realpath = os.path.realpath

        def fake_realpath(p, *args, **kwargs):
            s = str(p)
            # Map test paths to realistic realpaths
            if s.startswith("/home/alice"):
                return s
            if s.startswith("/home/bob"):
                return s
            if s.startswith("/mnt"):
                if s == "/mnt/evil_link":
                    return "/etc/secret"
                return s
            if s.startswith("/media"):
                return s
            return self._orig_realpath(p)

        os.path.realpath = fake_realpath

    def tearDown(self):
        os.path.realpath = self._orig_realpath

    def _clean(self, path, user, role):
        return self.books_main._clean_path(path, user=user, role=role)

    def test_admin_can_use_any_existing_path(self):
        # Use a real existing path for admin
        path = str(Path(__file__).resolve().parent)
        cleaned = self._clean(path, user="alice", role="admin")
        self.assertTrue(os.path.isabs(cleaned))

    def test_user_can_use_own_home(self):
        cleaned = self._clean("/home/alice", user="alice", role="user")
        self.assertTrue(cleaned.startswith("/home/alice"))

    def test_user_cannot_use_other_home(self):
        with self.assertRaises(self.books_main.ApiError) as ctx:
            self._clean("/home/bob", user="alice", role="user")
        self.assertEqual(ctx.exception.status, 403)

    def test_user_can_use_mnt(self):
        cleaned = self._clean("/mnt/test", user="alice", role="user")
        self.assertTrue(cleaned.startswith("/mnt"))

    def test_user_can_use_media(self):
        cleaned = self._clean("/media/test", user="alice", role="user")
        self.assertTrue(cleaned.startswith("/media"))

    def test_user_symlink_escape_is_rejected(self):
        with self.assertRaises(self.books_main.ApiError) as ctx:
            self._clean("/mnt/evil_link", user="alice", role="user")
        self.assertEqual(ctx.exception.status, 403)


if __name__ == "__main__":
    unittest.main()
