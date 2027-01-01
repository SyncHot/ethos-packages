"""Regression tests for ethos-twin Test connection button (#523).

Verifies that the service exposes POST /api/twin/test-connection and returns
reachable/unreachable status based on socket connect.
"""
from __future__ import annotations

import io
import json
import os
import shutil
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
TWIN_SERVICE = ROOT / "ethos-twin" / "service" / "twin.py"


def _load_twin_module(env_port: str | None = None):
    env = os.environ.copy()
    if env_port is not None:
        env["ETHOS_PACKAGE_PORT"] = env_port
    else:
        env.pop("ETHOS_PACKAGE_PORT", None)
    env["ETHOS_PACKAGE_DATA_DIR"] = "/home/marcin/.ethos-twin-test-data"
    import importlib.util
    spec = importlib.util.spec_from_file_location("_twin_test", str(TWIN_SERVICE))
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    with mock.patch.dict(os.environ, env, clear=True):
        spec.loader.exec_module(mod)
    return mod


class TestEthosTwinTestConnection(unittest.TestCase):
    def setUp(self):
        self.mod = _load_twin_module()
        data_dir = "/home/marcin/.ethos-twin-test-data"
        if os.path.exists(data_dir):
            shutil.rmtree(data_dir)

    def _make_handler(self, path: str, body: bytes = b""):
        handler_cls = self.mod.Handler
        instance = handler_cls.__new__(handler_cls)
        instance.send_response = mock.MagicMock()
        instance.send_header = mock.MagicMock()
        instance.end_headers = mock.MagicMock()
        instance.wfile = io.BytesIO()
        instance.path = path
        instance.headers = {"Content-Length": str(len(body))}
        instance.rfile = io.BytesIO(body)
        return instance

    def test_test_connection_endpoint_unreachable(self):
        payload = json.dumps({"peer_host": "10.0.0.2", "peer_port": 8111}).encode("utf-8")
        handler = self._make_handler("/api/twin/test-connection", payload)

        mock_sock = mock.MagicMock()
        mock_sock.connect.side_effect = ConnectionRefusedError("refused")

        with mock.patch("socket.socket", return_value=mock_sock):
            self.mod.Handler.do_POST(handler)
            handler.send_response.assert_called_with(200)
            body = handler.wfile.getvalue().decode("utf-8")
            data = json.loads(body)
            self.assertFalse(data["ok"])
            self.assertIn("Peer unreachable", data["detail"])

    def test_test_connection_endpoint_reachable(self):
        payload = json.dumps({"peer_host": "10.0.0.2", "peer_port": 8111}).encode("utf-8")
        handler = self._make_handler("/api/twin/test-connection", payload)

        mock_sock = mock.MagicMock()
        mock_sock.connect.return_value = None

        with mock.patch("socket.socket", return_value=mock_sock):
            self.mod.Handler.do_POST(handler)
            handler.send_response.assert_called_with(200)
            body = handler.wfile.getvalue().decode("utf-8")
            data = json.loads(body)
            self.assertTrue(data["ok"])
            self.assertEqual(data["detail"], "Peer reachable")

    def test_test_connection_endpoint_missing_host(self):
        payload = json.dumps({"peer_port": 8111}).encode("utf-8")
        handler = self._make_handler("/api/twin/test-connection", payload)
        self.mod.Handler.do_POST(handler)
        handler.send_response.assert_called_with(400)
        body = handler.wfile.getvalue().decode("utf-8")
        data = json.loads(body)
        self.assertFalse(data["ok"])
        self.assertIn("peer_host is required", data["error"])


if __name__ == "__main__":
    unittest.main()
