"""Regression guard for ethos-packages#282 (pollHealth erases transient status).

``pollHealth()`` runs every 5 s; before the fix it unconditionally called
``setStatus('Ready.')`` whenever ``!state.scanning``, wiping scan-completion,
"Settings applied." and "Virus definitions reloaded." messages within 5 s.
The idle status line is now refreshed only on an actual health transition
(first observation, ready ↔ starting/offline), tracked via ``state.health``
and the pure helper ``shouldRefreshIdleStatus``.

Two layers, matching the repo's package-guard pattern:
  • static pins on ``frontend/app.js`` (transition-gated setStatus calls,
    health tracking in state), and
  • behavioural checks that drive ``shouldRefreshIdleStatus`` through Node
    from a temp copy with an appended export hook (production source is not
    modified).
"""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class StaticStatusPersistencePins(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_transition_helper_exists(self):
        self.assertIn("function shouldRefreshIdleStatus(prevHealth, nextHealth)", self.source)
        self.assertRegex(
            self.source,
            r"function shouldRefreshIdleStatus\(prevHealth, nextHealth\)\s*\{\s*return prevHealth !== nextHealth;\s*\}",
        )

    def test_state_tracks_last_health(self):
        # state must carry the last observed health so pollHealth can compare.
        self.assertRegex(self.source, r"health:\s*null,")

    def test_ready_status_is_transition_gated(self):
        # The old unconditional reset must be gone …
        self.assertNotIn("if (!state.scanning) setStatus('Ready.');", self.source)
        # … replaced by a transition-gated refresh in the success path.
        self.assertIn(
            "const healthChanged = shouldRefreshIdleStatus(state.health, 'ready');",
            self.source,
        )
        self.assertIn("if (!state.scanning && healthChanged) setStatus('Ready.');", self.source)

    def test_error_status_is_transition_gated(self):
        # The offline/starting branch must also refresh only on a transition.
        self.assertIn(
            "const nextHealth = starting ? 'starting' : 'offline';",
            self.source,
        )
        self.assertIn(
            "const healthChanged = shouldRefreshIdleStatus(state.health, nextHealth);",
            self.source,
        )
        self.assertIn("if (!state.scanning && healthChanged) {", self.source)

    def test_health_state_is_recorded_in_both_paths(self):
        # Success path records 'ready'; error path records starting/offline.
        self.assertRegex(
            self.source,
            r"shouldRefreshIdleStatus\(state\.health, 'ready'\);\s*\n\s*state\.health = 'ready';",
        )
        self.assertRegex(
            self.source,
            r"shouldRefreshIdleStatus\(state\.health, nextHealth\);\s*\n\s*state\.health = nextHealth;",
        )


@unittest.skipIf(shutil.which("node") is None, "node is not installed")
class IdleStatusTransitionBehaviour(unittest.TestCase):
    """Drive shouldRefreshIdleStatus through Node."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmpdir = tempfile.TemporaryDirectory()
        target = Path(cls.tmpdir.name) / "app.mjs"
        hook = "\nexport const __test = { shouldRefreshIdleStatus };\n"
        target.write_text(APP_JS.read_text(encoding="utf-8") + hook, encoding="utf-8")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmpdir.cleanup()

    def _run(self, expression: str):
        node = shutil.which("node") or "node"  # skipIf guarantees presence
        script = (
            f"import {{ __test }} from {json.dumps(str(Path(self.tmpdir.name) / 'app.mjs'))};\n"
            f"const out = ({expression});\n"
            "console.log(JSON.stringify(out));\n"
        )
        result = subprocess.run(
            [node, "--input-type=module", "-e", script],
            capture_output=True, text=True, timeout=30)
        if result.returncode != 0:
            raise AssertionError(f"node hook failed: {result.stderr}")
        return json.loads(result.stdout.strip().splitlines()[-1])

    def test_first_observation_refreshes(self):
        # null → ready: the initial 'Ready.' must still be shown.
        self.assertTrue(self._run("__test.shouldRefreshIdleStatus(null, 'ready')"))

    def test_repeated_identical_health_does_not_refresh(self):
        # The 5 s poll against an unchanged health must NOT touch the status
        # line — this is what erased scan completions and "Settings applied.".
        for health in ("ready", "starting", "offline"):
            with self.subTest(health=health):
                self.assertFalse(
                    self._run(f"__test.shouldRefreshIdleStatus({json.dumps(health)}, {json.dumps(health)})"))

    def test_real_transitions_refresh(self):
        cases = [
            ("ready", "offline"),
            ("offline", "ready"),
            ("ready", "starting"),
            ("starting", "ready"),
            ("offline", "starting"),
            ("starting", "offline"),
        ]
        for prev, nxt in cases:
            with self.subTest(prev=prev, next=nxt):
                self.assertTrue(
                    self._run(f"__test.shouldRefreshIdleStatus({json.dumps(prev)}, {json.dumps(nxt)})"))


if __name__ == "__main__":
    unittest.main()