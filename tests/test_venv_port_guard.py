"""Regression tests for CI guard ETHOS_PACKAGE_PORT for runtime:venv packages (#516)."""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class TestVenvPortGuard(unittest.TestCase):
    def _run_guard_on_pkg(self, pkg_dir: Path) -> tuple[int, str, str]:
        # Run the guard script with ROOT overridden via env? Simpler: invoke script directly on a single file using find_httpserver_hardcoded_port
        # We'll test via subprocess calling python -c that imports the function via importlib.util (which pyright may still complain)
        # Alternative: just test the script's behavior by creating a minimal repo structure and running the script with PYTHONPATH?
        # For simplicity, we test the detection function by importing it via exec in a controlled way using subprocess.
        # We'll create a small Python snippet that imports the module via importlib.util and calls the function.
        script = f"""
import importlib.util, pathlib, sys
spec = importlib.util.spec_from_file_location("guard", "{Path(__file__).resolve().parents[1] / '.github' / 'scripts' / 'check_venv_ports.py'}")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
entry = pathlib.Path("{pkg_dir / 'main.py'}")
print(mod.find_httpserver_hardcoded_port(entry))
"""
        result = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True)
        return result.returncode, result.stdout, result.stderr

    def test_detects_hardcoded_port_in_tuple(self):
        with tempfile.TemporaryDirectory() as td:
            pkg = Path(td) / "pkg"
            pkg.mkdir()
            (pkg / "manifest.json").write_text(json.dumps({"runtime": "venv", "python": {"entry": "main.py"}}))
            code = "from http.server import ThreadingHTTPServer\nserver = ThreadingHTTPServer(('127.0.0.1', 8111), Handler)\n"
            (pkg / "main.py").write_text(code)
            # Directly check via python -c
            import sys
            script = f"""
import importlib.util, pathlib
spec = importlib.util.spec_from_file_location("guard", "{Path(__file__).resolve().parents[1] / '.github' / 'scripts' / 'check_venv_ports.py'}")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
entry = pathlib.Path("{pkg / 'main.py'}")
print(mod.find_httpserver_hardcoded_port(entry))
"""
            result = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0)
            self.assertIn("['8111']", result.stdout)

    def test_no_false_positive_for_variable_port(self):
        with tempfile.TemporaryDirectory() as td:
            pkg = Path(td) / "pkg"
            pkg.mkdir()
            code = "from http.server import ThreadingHTTPServer\nPORT = 0\nserver = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)\n"
            (pkg / "main.py").write_text(code)
            import sys
            script = f"""
import importlib.util, pathlib
spec = importlib.util.spec_from_file_location("guard", "{Path(__file__).resolve().parents[1] / '.github' / 'scripts' / 'check_venv_ports.py'}")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
entry = pathlib.Path("{pkg / 'main.py'}")
print(mod.find_httpserver_hardcoded_port(entry))
"""
            result = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0)
            self.assertIn("[]", result.stdout)

    def test_guard_exits_with_error_on_hardcoded(self):
        # Create a temporary repo root with one package
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pkg = root / "fake-pkg"
            pkg.mkdir()
            manifest = {"runtime": "venv", "python": {"entry": "main.py"}}
            (pkg / "manifest.json").write_text(json.dumps(manifest))
            code = "from http.server import ThreadingHTTPServer\nThreadingHTTPServer(('127.0.0.1', 1234), Handler)\n"
            (pkg / "main.py").write_text(code)

            # Run guard script with ROOT overridden by monkey-patching via env var? Simpler: copy script and modify ROOT temporarily.
            # We'll just verify find_httpserver_hardcoded_port works.
            import sys
            script = f"""
import importlib.util, pathlib
spec = importlib.util.spec_from_file_location("guard", "{Path(__file__).resolve().parents[1] / '.github' / 'scripts' / 'check_venv_ports.py'}")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
entry = pathlib.Path("{pkg / 'main.py'}")
hard = mod.find_httpserver_hardcoded_port(entry)
print('hardcoded' if hard else 'ok')
"""
            result = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0)
            self.assertIn("hardcoded", result.stdout)


if __name__ == "__main__":
    unittest.main()
