#!/usr/bin/env python3
"""#221 — a failed create() must not leave an orphan disk directory behind.

Engine.create() prepares the qcow2 *before* it checks host forward ports and
saves the store record. If a later step fails (exhausted FORWARD_HOST_RANGE,
a save error) the ``<root>/ethos-vm/<vm_id>/`` directory would stay on disk
with no store record, so delete() could never clean it up — for an imported
system image that is gigabytes of leaked space (audit #151 F-3).

The checks drive create() with a stubbed qemu-img (no QEMU needed, mirroring
test_qemu.py) and assert the directory is removed on every failure path.
"""
import os
import sys
import tempfile
from pathlib import Path
import subprocess
import unittest

HERE = Path(__file__).resolve().parent
SERVER = HERE.parent / "server"
sys.path.insert(0, str(SERVER))

# engine reads VMM_DATA / VMM_HOST_ROOT at import time — set them first.
_TMP = tempfile.mkdtemp(prefix="vmm-cleanup-")
os.environ["VMM_DATA"] = str(Path(_TMP) / "data")
os.environ["VMM_HOST_ROOT"] = str(Path(_TMP) / "host")
for _sub in ("home", "mnt", "media"):
    Path(os.environ["VMM_HOST_ROOT"], _sub).mkdir(parents=True, exist_ok=True)

import engine as engine_module  # noqa: E402
import qemu  # noqa: E402
import store  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))


def _fake_create_disk(path: Path, size_gb: int) -> None:
    """Stand-in for qemu-img create: an empty file is enough for the paths."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"")


def _vm_dirs() -> list[str]:
    root = Path(os.environ["VMM_HOST_ROOT"], "mnt", "ethos-vm")
    return sorted(p.name for p in root.iterdir()) if root.exists() else []


def _run_checks():
    real_create_disk = qemu.create_disk
    qemu.create_disk = _fake_create_disk
    eng = engine_module.Engine()
    root = str(Path(os.environ["VMM_HOST_ROOT"], "mnt"))
    try:
        print("port exhaustion cleans up")
        first, last = qemu.FORWARD_HOST_RANGE
        # Claim three of the five host ports with a successful create.
        eng.create({"name": "first", "root": root,
                    "guest_ports": f"{first},{first + 1},{first + 2}"})
        dirs_after_first = _vm_dirs()
        check("one VM directory exists after success", len(dirs_after_first) == 1,
              str(dirs_after_first))

        # Only two host ports are left — three more forwards cannot fit.
        try:
            eng.create({"name": "second", "root": root,
                        "guest_ports": f"{first + 2},{last - 1},{last}"})
            check("409 raised on exhausted ports", False, "no EngineError")
        except engine_module.EngineError as exc:
            check("409 raised on exhausted ports", exc.status == 409, str(exc))
        check("no orphan directory after 409", _vm_dirs() == dirs_after_first,
              str(_vm_dirs()))
        check("store still holds exactly one VM",
              len(store.load_vms(engine_module.VMS_FILE)) == 1)

        print("save failure cleans up")
        real_save = eng._save

        def _boom(_vms):
            raise OSError("disk full")

        eng._save = _boom
        try:
            eng.create({"name": "third", "root": root, "guest_ports": str(last - 1)})
            check("save error propagates", False, "no OSError")
        except OSError:
            check("save error propagates", True)
        finally:
            eng._save = real_save
        check("no orphan directory after save failure", _vm_dirs() == dirs_after_first,
              str(_vm_dirs()))
    finally:
        qemu.create_disk = real_create_disk

    failed = [name for name, ok, _ in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    return failed


class TestCreateCleanup(unittest.TestCase):
    """#221 — script-style checks wrapped for ``unittest discover`` (#215)."""

    def test_script(self):
        proc = subprocess.run(
            [sys.executable, str(Path(__file__).resolve())],
            capture_output=True, text=True, timeout=300,
        )
        self.assertEqual(
            proc.returncode, 0,
            f"script-style checks failed (rc={proc.returncode}):\n"
            f"{proc.stdout}\n{proc.stderr}",
        )


if __name__ == "__main__":
    sys.exit(1 if _run_checks() else 0)