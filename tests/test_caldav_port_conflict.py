from __future__ import annotations
import json
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = REPO_ROOT / "caldav" / "manifest.json"
COMPOSE_PATH = REPO_ROOT / "caldav" / "docker-compose.yml"

class TestCaldavPortConflict(unittest.TestCase):
    def test_manifest_port_is_8114(self):
        data = json.loads(MANIFEST_PATH.read_text())
        port = data["ui"]["port"]
        self.assertEqual(port, 8114, f"caldav manifest port should be 8114 to avoid adguard-home conflict, got {port}")

    def test_healthcheck_port_is_8114(self):
        data = json.loads(MANIFEST_PATH.read_text())
        hc_port = data["healthcheck"]["port"]
        self.assertEqual(hc_port, 8114, f"healthcheck port should be 8114, got {hc_port}")

    def test_compose_port_mapping_is_8114(self):
        # Simple check for "8114:5232" in compose file
        text = COMPOSE_PATH.read_text()
        self.assertIn("8114:5232", text, "docker-compose.yml should map host port 8114 to container 5232")

if __name__ == "__main__":
    unittest.main()
