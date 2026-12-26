"""Regression guard for ethos-packages#279 (quarantine size formatting).

The quarantine Size column used to render every value as
``Math.max(1, Math.round(size/1024)) KB`` — a 50 MB file showed "51200 KB"
and anything under 1 KB was rounded up to "1 KB". The cell now goes through an
adaptive ``formatBytes`` helper (B / KB / MB / GB / TB).

Two layers, matching the repo's package-guard pattern:
  • static pins on ``frontend/app.js`` (size cell calls ``formatBytes``, the
    old KB-rounding expression is gone), and
  • behavioural checks that drive the real ``formatBytes`` through Node from a
    temp copy with an appended export hook (production source is not modified).
"""
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "frontend" / "app.js"


class StaticSizePins(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = APP_JS.read_text(encoding="utf-8")

    def test_size_cell_uses_adaptive_formatter(self):
        self.assertIn("formatBytes(item.size || 0)", self.source)

    def test_old_kb_rounding_expression_removed(self):
        # The inaccurate Math.max(1, Math.round(size/1024)) KB rendering is gone.
        self.assertNotIn("/ 1024))} KB", self.source)

    def test_sort_comparator_untouched(self):
        # Sorting by size must keep using the raw comparator (AC: unchanged).
        self.assertIn("sortQuarantine(all, state.quarantineSort)", self.source)


class FormatBytesBehaviour(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = Path(tempfile.mkdtemp(prefix="av-size-fmt-"))
        shutil.copy(APP_JS, cls.tmp / "app.js")
        hook = cls.tmp / "app.js"
        hook.write_text(
            hook.read_text(encoding="utf-8") + "\nexport { formatBytes };\n",
            encoding="utf-8",
        )
        script = cls.tmp / "probe.mjs"
        script.write_text(
            "import { formatBytes } from './app.js';\n"
            "console.log(JSON.stringify({\n"
            "  bytes68: formatBytes(68),\n"
            "  zero: formatBytes(0),\n"
            "  kb15: formatBytes(1536),\n"
            "  mb50: formatBytes(50 * 1024 * 1024),\n"
            "  gb2: formatBytes(2 * 1024 ** 3),\n"
            "  bad: formatBytes(null),\n"
            "}));\n",
            encoding="utf-8",
        )
        proc = subprocess.run(
            ["node", str(script)], capture_output=True, text=True, timeout=60,
            cwd=str(cls.tmp),
        )
        if proc.returncode != 0:
            raise RuntimeError(f"node probe failed: {proc.stderr}")
        import json
        cls.out = json.loads(proc.stdout)

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_sub_kb_not_rounded_up(self):
        self.assertEqual(self.out["bytes68"], "68 B")
        self.assertEqual(self.out["zero"], "0 B")

    def test_adaptive_units(self):
        self.assertEqual(self.out["kb15"], "1.5 KB")
        self.assertEqual(self.out["mb50"], "50 MB")
        self.assertEqual(self.out["gb2"], "2 GB")

    def test_invalid_renders_dash(self):
        self.assertEqual(self.out["bad"], "—")


if __name__ == "__main__":
    unittest.main()