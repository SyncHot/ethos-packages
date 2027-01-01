#!/usr/bin/env python3
"""
CI guard for ETHOS_PACKAGE_PORT usage in runtime:venv packages.

Scans all packages with runtime == "venv" and a python entrypoint.
Fails if HTTPServer is instantiated with a literal port number.
Warns if ETHOS_PACKAGE_PORT env var is not read.

Usage: python .github/scripts/check_venv_ports.py
Exit code 0 = OK, 1 = failure.
"""

from __future__ import annotations

import ast
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

errors: list[str] = []
warnings: list[str] = []


class PortVisitor(ast.NodeVisitor):
    def __init__(self, source: str):
        self.source = source
        self.uses_env = False
        self.port_name_assignments: dict[str, bool] = {}
        self.hardcoded_ports: list[str] = []

    def visit_Call(self, node: ast.Call):
        # Detect HTTPServer(...) calls
        func = node.func
        is_httpserver = False
        if isinstance(func, ast.Name) and func.id == "HTTPServer":
            is_httpserver = True
        elif isinstance(func, ast.Attribute) and func.attr == "HTTPServer":
            is_httpserver = True

        if is_httpserver:
            if len(node.args) >= 2:
                port_node = node.args[1]
                if isinstance(port_node, ast.Constant) and isinstance(port_node.value, int):
                    self.hardcoded_ports.append(str(port_node.value))
                elif isinstance(port_node, ast.Name):
                    # check if this name originates from ETHOS_PACKAGE_PORT
                    if self.port_name_assignments.get(port_node.id):
                        pass
                    else:
                        # unknown origin, assume may be hard-coded variable
                        pass
        self.generic_visit(node)

    def visit_Name(self, node: ast.Name):
        if node.id == "ETHOS_PACKAGE_PORT":
            # Name usage will be detected via Load context in Call/Attribute?
            pass
        self.generic_visit(node)

    def visit_Attribute(self, node: ast.Attribute):
        # look for os.environ.get('ETHOS_PACKAGE_PORT', ...)
        if isinstance(node.value, ast.Attribute):
            # chain
            pass
        self.generic_visit(node)


def file_uses_env_var(path: Path) -> bool:
    try:
        text = path.read_text(encoding="utf-8")
    except Exception:
        return False
    return "ETHOS_PACKAGE_PORT" in text


def find_httpserver_hardcoded_port(path: Path) -> list[str]:
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    except Exception:
        return []
    hardcoded = []

    class Visitor(ast.NodeVisitor):
        def visit_Call(self, node: ast.Call):
            func = node.func
            is_httpserver = False
            if (isinstance(func, ast.Name) and func.id in ("HTTPServer", "ThreadingHTTPServer")) or (isinstance(func, ast.Attribute) and func.attr in ("HTTPServer", "ThreadingHTTPServer")):
                is_httpserver = True
            if is_httpserver and len(node.args) >= 1:
                addr_node = node.args[0]
                # Standard usage: HTTPServer((host, port), Handler)
                if isinstance(addr_node, ast.Tuple) and len(addr_node.elts) >= 2:
                    port_node = addr_node.elts[1]
                    if isinstance(port_node, ast.Constant) and isinstance(port_node.value, int):
                        hardcoded.append(str(port_node.value))
                    elif isinstance(port_node, ast.UnaryOp) and isinstance(port_node.op, ast.UAdd):
                        inner = port_node.operand
                        if isinstance(inner, ast.Constant) and isinstance(inner.value, int):
                            hardcoded.append(str(inner.value))
                # Fallback for legacy pattern where port is second arg
                elif len(node.args) >= 2:
                    port_node = node.args[1]
                    if isinstance(port_node, ast.Constant) and isinstance(port_node.value, int):
                        hardcoded.append(str(port_node.value))
                    elif isinstance(port_node, ast.UnaryOp) and isinstance(port_node.op, ast.UAdd):
                        inner = port_node.operand
                        if isinstance(inner, ast.Constant) and isinstance(inner.value, int):
                            hardcoded.append(str(inner.value))
            self.generic_visit(node)

    Visitor().visit(tree)
    return hardcoded


def scan_package(pkg_dir: Path) -> None:
    manifest_path = pkg_dir / "manifest.json"
    if not manifest_path.is_file():
        return
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception:
        return

    if manifest.get("runtime") != "venv":
        return

    python_cfg = manifest.get("python") or {}
    entry_rel = python_cfg.get("entry")
    if not entry_rel:
        return

    entry_path = pkg_dir / entry_rel
    if not entry_path.is_file():
        # Some packages may have different layout; skip
        return

    pkg_name = pkg_dir.name
    uses_env = file_uses_env_var(entry_path)
    if not uses_env:
        warnings.append(f"{pkg_name}: ETHOS_PACKAGE_PORT not referenced in {entry_rel}")

    hardcoded = find_httpserver_hardcoded_port(entry_path)
    if hardcoded:
        errors.append(f"{pkg_name}: hard-coded HTTPServer port(s) {', '.join(hardcoded)} in {entry_rel} (must use ETHOS_PACKAGE_PORT variable)")
    else:
        # Additional heuristic: check for literal port in source near HTTPServer
        # Already covered by AST; keep quiet.
        pass


def main() -> int:
    # Scan top-level package directories only (skip compat, .github, scripts, tests)
    skip_names = {".git", ".github", "scripts", "tests", "compat", "docs"}
    for pkg_dir in sorted(ROOT.iterdir()):
        if not pkg_dir.is_dir():
            continue
        if pkg_dir.name in skip_names:
            continue
        if pkg_dir.name.startswith("."):
            continue
        # Ensure manifest exists
        if not (pkg_dir / "manifest.json").is_file():
            continue
        scan_package(pkg_dir)

    if warnings:
        print("Warnings (ETHOS_PACKAGE_PORT not read):", file=sys.stderr)
        for w in warnings:
            print(f"  - {w}", file=sys.stderr)

    if errors:
        print("CI guard ETHOS_PACKAGE_PORT failed:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print(f"OK: scanned runtime:venv packages, no hard-coded ports found ({len(warnings)} warning(s))")
    return 0


if __name__ == "__main__":
    sys.exit(main())