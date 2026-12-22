#!/usr/bin/env python3
"""Engine provisioning tests — bootstrap.sh wiring, no Docker, no network."""
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
BOOTSTRAP = HERE.parent / "server" / "bootstrap.sh"

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))


text = BOOTSTRAP.read_text(encoding="utf-8")

# ethos-packages#73: the SLIRP inbound stall lives in the Debian 12 mainline
# QEMU 7.2 series; the engine must provision QEMU from bookworm-backports
# (10.0 series) on the same image, with an offline-cache-safe wiring.
check("backports suite declared", "BACKPORTS_SUITE=bookworm-backports" in text)
check("backports source written before any apt call",
      text.index("ethos-vmm-backports.list") < text.index("apt-get"))
check("qemu packages split from the rest",
      'QEMU_PKGS="qemu-system-x86 qemu-utils"' in text and
      'OTHER_PKGS="python3 novnc ovmf"' in text)
check("offline cache install targets backports for qemu",
      "--no-download -t \"$BACKPORTS_SUITE\" install $QEMU_PKGS" in text)
check("network install targets backports for qemu",
      '-t "$BACKPORTS_SUITE" install $QEMU_PKGS' in text and
      "apt-get $APT_OPTS install $OTHER_PKGS" in text)

# The script stays a valid POSIX shell (set -eu semantics unchanged).
proc = subprocess.run(["sh", "-n", str(BOOTSTRAP)], capture_output=True, text=True)
check("sh -n syntax check", proc.returncode == 0, proc.stderr.strip())

failed = [name for name, ok, _ in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
raise SystemExit(1 if failed else 0)
