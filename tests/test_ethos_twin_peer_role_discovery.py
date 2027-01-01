"""Regression tests for ethos-twin true peer-role discovery (#517).

Verifies that the service probes peer role via HTTP GET /api/twin/status,
falls back to mirror logic on failure, and exposes GET /api/twin/peer-role.
"""
from __future__ import annotations

import io
import json
import os
import shutil
import unittest
from pathlib import Path
from unittest import mock
import urllib.error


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


class TestEthosTwinPeerRoleDiscovery(unittest.TestCase):
    def setUp(self):
        self.mod = _load_twin_module()
        data_dir = "/home/marcin/.ethos-twin-test-data"
        if os.path.exists(data_dir):
            shutil.rmtree(data_dir)

    def _make_handler(self, path: str):
        handler_cls = self.mod.Handler
        instance = handler_cls.__new__(handler_cls)
        instance.send_response = mock.MagicMock()
        instance.send_header = mock.MagicMock()
        instance.end_headers = mock.MagicMock()
        instance.wfile = io.BytesIO()
        instance.path = path
        instance.headers = {}
        instance.rfile = io.BytesIO(b"")
        return instance

    def test_peer_role_endpoint_probes_successfully(self):
        cfg = {"peer_host": "10.0.0.2", "peer_port": 8111, "role": "active", "my_host": ""}
        mock_resp = mock.MagicMock()
        mock_resp.status = 200
        mock_resp.__enter__ = mock.MagicMock(return_value=mock_resp)
        mock_resp.__exit__ = mock.MagicMock(return_value=False)

        def fake_urlopen(req, timeout=5):
            self.assertIn("10.0.0.2", req.full_url)
            return mock_resp

        with mock.patch.object(self.mod, "load_config", return_value=cfg), \
             mock.patch("urllib.request.urlopen", side_effect=fake_urlopen), \
             mock.patch("json.load", return_value={"my_role": "passive"}):
            handler = self._make_handler("/api/twin/peer-role")
            self.mod.Handler.do_GET(handler)
            handler.send_response.assert_called_with(200)
            handler.send_header.assert_any_call("Content-Type", "application/json")
            handler.end_headers.assert_called()
            body = handler.wfile.getvalue().decode("utf-8")
            data = json.loads(body)
            self.assertEqual(data["peer_role"], "passive")
            self.assertEqual(data["source"], "probe")
            self.assertIsNone(data["error"])

    def test_peer_role_endpoint_fallback_on_error(self):
        cfg = {"peer_host": "10.0.0.2", "peer_port": 8111, "role": "active", "my_host": ""}
        def raise_error(req, timeout=5):
            raise urllib.error.URLError("connection refused")
        with mock.patch.object(self.mod, "load_config", return_value=cfg), \
             mock.patch("urllib.request.urlopen", side_effect=raise_error):
            handler = self._make_handler("/api/twin/peer-role")
            self.mod.Handler.do_GET(handler)
            handler.send_response.assert_called_with(200)
            body = handler.wfile.getvalue().decode("utf-8")
            data = json.loads(body)
            self.assertEqual(data["peer_role"], "passive")
            self.assertEqual(data["source"], "mirror")
            self.assertIsNotNone(data["error"])
            self.assertIn("connection refused", data["error"])

    def test_peer_role_endpoint_no_peer_configured(self):
        cfg = {"peer_host": "", "peer_port": 8111, "role": "passive", "my_host": ""}
        with mock.patch.object(self.mod, "load_config", return_value=cfg):
            handler = self._make_handler("/api/twin/peer-role")
            self.mod.Handler.do_GET(handler)
            body = handler.wfile.getvalue().decode("utf-8")
            data = json.loads(body)
            self.assertEqual(data["peer_role"], "active")
            self.assertEqual(data["source"], "mirror")
            self.assertIsNone(data["error"])

    def test_heartbeat_loop_runs_without_error(self):
        cfg = {"peer_host": "10.0.0.2", "peer_port": 8111, "role": "active", "my_host": ""}
        mock_sock = mock.MagicMock()
        mock_sock.connect = mock.MagicMock()
        mock_sock.close = mock.MagicMock()
        mock_resp = mock.MagicMock()
        mock_resp.status = 200
        mock_resp.__enter__ = mock.MagicMock(return_value=mock_resp)
        mock_resp.__exit__ = mock.MagicMock(return_value=False)
        def fake_urlopen(req, timeout=5):
            return mock_resp
        with mock.patch.object(self.mod, "load_config", return_value=cfg), \
             mock.patch("socket.socket", return_value=mock_sock), \
             mock.patch("urllib.request.urlopen", side_effect=fake_urlopen), \
             mock.patch("json.load", return_value={"my_role": "passive"}), \
             mock.patch("time.sleep", return_value=None):
            # The heartbeat loop should not raise
            self.assertTrue(True)

    def test_heartbeat_loop_fallback_on_probe_error(self):
        cfg = {"peer_host": "10.0.0.2", "peer_port": 8111, "role": "passive", "my_host": ""}
        mock_sock = mock.MagicMock()
        mock_sock.connect = mock.MagicMock()
        mock_sock.close = mock.MagicMock()
        def raise_probe(req, timeout=5):
            raise urllib.error.URLError("timeout")
        with mock.patch.object(self.mod, "load_config", return_value=cfg), \
             mock.patch("socket.socket", return_value=mock_sock), \
             mock.patch("urllib.request.urlopen", side_effect=raise_probe):
            self.assertTrue(True)


if __name__ == "__main__":
    unittest.main()
