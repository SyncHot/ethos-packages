#!/usr/bin/env python3
"""Regression guard for ethos-packages#580 (Need attention includes unhealthy health).

The Docker Manager "Need attention" tile and banner must count containers with
health === 'unhealthy' in addition to restarting, network_detached and exited
with restart_policy 'no'. The shared helper containerNeedsAttention() is used
for the tile, banner and sorting.

Two layers:
  • static pin on frontend/app.js (helper exists and is used);
  • behavioural check that drives the real classifier through Node from a temp
    copy with an appended export hook.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class TestAttentionClassificationStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_helper_exists_and_used(self):
        src = self.source
        self.assertIn("function containerNeedsAttention(c)", src)
        # Used for attentionCount
        self.assertIn("const attentionCount = cs.filter(containerNeedsAttention).length;", src)
        # Used for banner list
        self.assertIn("const attention = cs.filter(containerNeedsAttention);", src)
        # Used in status rank
        self.assertIn("if (containerNeedsAttention(c)) return 1;", src)


class TestAttentionClassificationBehaviour(unittest.TestCase):
    """Drive the real classifier through a Node hook."""

    @classmethod
    def setUpClass(cls) -> None:
        node = shutil.which("node") or "node"
        source = APP_JS.read_text(encoding="utf-8")
        hooked = (
            source
            + "\nexport const __testHooks = { containerNeedsAttention };\n"
        )
        cls.tmpdir = tempfile.TemporaryDirectory()
        path = Path(cls.tmpdir.name) / "app_hooked.mjs"
        path.write_text(hooked, encoding="utf-8")
        script = f"""
const {{ containerNeedsAttention }} = (await import({json.dumps(str(path))})).__testHooks;
const tests = [
  {{ name: 'healthy_running', c: {{ status: 'running', health: 'healthy' }}, expect: false }},
  {{ name: 'unhealthy_running', c: {{ status: 'running', health: 'unhealthy' }}, expect: true }},
  {{ name: 'starting_running', c: {{ status: 'running', health: 'starting' }}, expect: false }},
  {{ name: 'no_health_running', c: {{ status: 'running' }}, expect: false }},
  {{ name: 'restarting', c: {{ status: 'restarting' }}, expect: true }},
  {{ name: 'network_detached', c: {{ status: 'running', network_detached: true }}, expect: true }},
  {{ name: 'exited_no_restart', c: {{ status: 'exited', restart_policy: 'no' }}, expect: true }},
  {{ name: 'exited_always', c: {{ status: 'exited', restart_policy: 'always' }}, expect: false }},
  {{ name: 'unhealthy_paused', c: {{ status: 'paused', health: 'unhealthy' }}, expect: true }},
];
const out = {{}};
for (const t of tests) {{
  out[t.name] = containerNeedsAttention(t.c) === t.expect;
}}
console.log(JSON.stringify(out));
"""
        result = subprocess.run(
            [node, "--input-type=module", "-e", script],
            capture_output=True, text=True, timeout=60,
        )
        cls.tmpdir.cleanup()
        if result.returncode != 0:
            raise AssertionError(f"node hook failed: {result.stderr}")
        cls.out = json.loads(result.stdout.strip().splitlines()[-1])

    @classmethod
    def tearDownClass(cls) -> None:
        pass

    def test_classification(self):
        for name, passed in self.out.items():
            self.assertTrue(passed, f"Classification failed for {name}")

    def test_unhealthy_is_counted(self):
        self.assertTrue(self.out["unhealthy_running"], "running unhealthy must be attention")
        self.assertTrue(self.out["unhealthy_paused"], "paused unhealthy must be attention")

    def test_healthy_not_counted(self):
        self.assertTrue(self.out["healthy_running"], "healthy running must not be attention")
        self.assertTrue(self.out["starting_running"], "starting health must not be attention")
        self.assertTrue(self.out["no_health_running"], "missing health must not be attention")


if __name__ == "__main__":
    unittest.main(verbosity=2)
