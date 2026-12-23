#!/usr/bin/env python3
"""Regression guard for ethos-packages#128 (audit #18 F-02).

``ethos-kanban/server/main.py`` ``update_column()`` used to reorder a column
with a bare ``int(position)`` — a non-numeric ``position`` (e.g. ``"abc"``)
raised ``ValueError``, which the generic handler turned into a 500
``{"detail": "internal error"}`` instead of a 400 with a message.

The fix: a strict ``_position()`` validator (pattern of ``_wip()``) raises
``ApiError("position must be a number", 400)``; valid positions keep flowing
through ``_clamp()``, so out-of-range and negative values still reorder
safely.

Behavioural test: boots the real stdlib HTTP server on an ephemeral port with
a temp data dir and drives it over HTTP (no third-party deps needed).

Run from the repo root:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
MAIN_PY = REPO / "ethos-kanban" / "server" / "main.py"


def _load_module(data_dir: str):
    """Import the kanban server module with an isolated data dir."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    os.environ.pop("ETHOS_CORE_DATA_DIR", None)
    spec = importlib.util.spec_from_file_location("kanban_server_main", MAIN_PY)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class KanbanColumnPositionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory(prefix="kanban-test-")
        cls.module = _load_module(cls._tmp.name)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), cls.module.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        # A fresh board with three known columns.
        cls.board, status = cls._request("POST", "/api/kanban", {"name": "T"})
        assert status == 201, f"board creation failed: {status}"
        cls.col_ids = [c["id"] for c in cls.board["columns"]]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls._tmp.cleanup()

    @classmethod
    def _request(cls, method: str, path: str, payload: dict | None = None):
        body = json.dumps(payload).encode() if payload is not None else None
        request = urllib.request.Request(
            cls.base + path, data=body, method=method,
            headers={"Content-Type": "application/json", "X-Ethos-User": "test"},
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return json.loads(response.read().decode()), response.status
        except urllib.error.HTTPError as exc:
            return json.loads(exc.read().decode() or "{}"), exc.code

    def test_non_numeric_position_is_400_not_500(self) -> None:
        # The audit repro (#128): {"position": "abc"} must be a 400.
        body, status = self._request(
            "PUT", f"/api/kanban/{self.board['id']}/columns/{self.col_ids[0]}",
            {"position": "abc"},
        )
        self.assertEqual(status, 400, f"expected 400, got {status}: {body}")
        self.assertIn("position", body.get("detail", "").lower())

    def test_object_position_is_400(self) -> None:
        body, status = self._request(
            "PUT", f"/api/kanban/{self.board['id']}/columns/{self.col_ids[0]}",
            {"position": {"nope": 1}},
        )
        self.assertEqual(status, 400, f"expected 400, got {status}: {body}")

    def test_valid_reorder_still_works(self) -> None:
        # Move the first column to position 2 (last).
        body, status = self._request(
            "PUT", f"/api/kanban/{self.board['id']}/columns/{self.col_ids[0]}",
            {"position": 2},
        )
        self.assertEqual(status, 200, f"expected 200, got {status}: {body}")
        board, status = self._request("GET", f"/api/kanban/{self.board['id']}")
        self.assertEqual(status, 200)
        self.assertEqual([c["id"] for c in board["columns"]][-1], self.col_ids[0])

    def test_out_of_range_and_negative_clamp(self) -> None:
        # Out-of-range → clamped to the end; negative → clamped to the front.
        _, status = self._request(
            "PUT", f"/api/kanban/{self.board['id']}/columns/{self.col_ids[0]}",
            {"position": 99},
        )
        self.assertEqual(status, 200)
        board, _ = self._request("GET", f"/api/kanban/{self.board['id']}")
        self.assertEqual([c["id"] for c in board["columns"]][-1], self.col_ids[0])

        _, status = self._request(
            "PUT", f"/api/kanban/{self.board['id']}/columns/{self.col_ids[0]}",
            {"position": -5},
        )
        self.assertEqual(status, 200)
        board, _ = self._request("GET", f"/api/kanban/{self.board['id']}")
        self.assertEqual([c["id"] for c in board["columns"]][0], self.col_ids[0])

    def test_numeric_string_position_accepted(self) -> None:
        # "1" is a valid position (int() accepts it) — must not 400.
        _, status = self._request(
            "PUT", f"/api/kanban/{self.board['id']}/columns/{self.col_ids[0]}",
            {"position": "1"},
        )
        self.assertEqual(status, 200)


if __name__ == "__main__":
    unittest.main()
