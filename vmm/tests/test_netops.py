#!/usr/bin/env python3
"""Tap/bridge network primitives — pure argv builders, no NET_ADMIN needed."""
import sys
from pathlib import Path
import subprocess
import unittest

HERE = Path(__file__).resolve().parent
SERVER = HERE.parent / "server"
sys.path.insert(0, str(SERVER))

import netops  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))


def _run_checks():
    print("Lease pool")
    check("tap name derives from the vm id", netops.tap_name("vm-abc123") == "vmtapabc123")
    check("tap name stays within 15 chars", len(netops.tap_name("vm-" + "x" * 20)) <= 15)
    check("guest ips cover the pool",
          netops.guest_ip(0) == "10.200.0.10" and netops.guest_ip(32) == "10.200.0.42")
    try:
        netops.guest_ip(99)
        ok = False
    except ValueError:
        ok = True
    check("guest ip refuses an out-of-pool slot", ok)

    vms = [
        {"config": {"network": {"ip": "10.200.0.11"}}},
        {"config": {"network": {"ip": "10.0.2.15"}}},
        {"config": {}},
    ]
    check("used_slots reads assigned leases only", netops.used_slots(vms) == {1})

    print("Interface argv")
    check("bridge add argv",
          netops.bridge_add_argv() == ["ip", "link", "add", "ethosbr0", "type", "bridge"])
    check("bridge address argv",
          netops.bridge_addr_argv() == ["ip", "addr", "add", "10.200.0.1/24", "dev", "ethosbr0"])
    check("tun add argv uses the space-separated dev form",
          netops.tun_add_argv("vmtapabc123") == ["ip", "tuntap", "add", "dev", "vmtapabc123", "mode", "tap"])
    check("tun del argv", "del" in netops.tun_del_argv("vmtapabc123"))
    check("bridge port argv enslaves the tap",
          netops.bridge_port_argv("vmtapabc123")[-2:] == ["master", "ethosbr0"])

    print("Netfilter argv")
    check("masquerade probes with -C before appending with -A",
          netops.masquerade_argv(check=True)[3] == "-C" and netops.masquerade_argv()[3] == "-A")
    check("in_pool accepts current-pool leases and rejects stale/off-subnet ones (#73)",
          netops.in_pool(netops.guest_ip(0)) and netops.in_pool(netops.guest_ip(32))
          and not netops.in_pool("172.30.0.10") and not netops.in_pool("10.200.1.5")
          and not netops.in_pool("10.200.0.9") and not netops.in_pool("garbage"))
    check("bridge SNAT masquerades container→guest traffic (return-path fix, #73)",
          netops.snat_bridge_argv() == ["iptables", "-t", "nat", "-A", "POSTROUTING",
                                        "-o", "ethosbr0", "-j", "MASQUERADE"]
          and netops.snat_bridge_argv(check=True)[3] == "-C")
    dnat = netops.dnat_argv(18190, "10.200.0.11", 9000)
    check("dnat argv targets the eth0 published port",
          dnat[:6] == ["iptables", "-t", "nat", "-A", "PREROUTING", "-i"] and "eth0" in dnat)
    check("dnat argv rewrites to the guest lease", dnat[-1] == "10.200.0.11:9000")
    check("dnat delete form uses -D",
          netops.dnat_argv(18190, "10.200.0.11", 9000, delete=True)[3] == "-D")
    check("dnat check form uses -C",
          netops.dnat_argv(18190, "10.200.0.11", 9000, check=True)[3] == "-C")

    print("dnsmasq argv")
    args = netops.dnsmasq_argv("/data/run/dnsmasq.hosts", "127.0.0.11",
                               "/data/run/dnsmasq.pid", "/data/run/dnsmasq.log")
    check("dnsmasq binds the bridge only",
          "--interface=ethosbr0" in args and "--bind-interfaces" in args)
    check("dnsmasq serves the static lease pool",
          any(item.startswith("--dhcp-range=10.200.0.10,10.200.0.42") for item in args))
    check("dnsmasq reads the generated lease file",
          "--conf-file=/data/run/dnsmasq.hosts" in args)
    check("dnsmasq does not read the container resolv.conf", "--no-resolv" in args)
    check("dnsmasq forwards to the configured upstream", "--server=127.0.0.11" in args)
    check("dhcp host line pins mac to lease",
          netops.dhcp_host_line("52:54:00:AA:BB:CC", "10.200.0.11")
          == "dhcp-host=52:54:00:aa:bb:cc,10.200.0.11\n")

    print("Availability gate")
    check("tap_available is a bool", isinstance(netops.tap_available(), bool))
    joined = " ".join(sum((netops.bridge_add_argv(), netops.tun_add_argv("t"), dnat, args), []))
    check("no shell metacharacters anywhere", not any(ch in joined for ch in ";&|`$"))

    failed = [name for name, ok, _ in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    return failed


class TestNetops(unittest.TestCase):
    """#215 — script-style checks wrapped for ``unittest discover``.

    The body runs in a subprocess: each file sets its own data-dir env
    and imports the server modules once at import time, so discovery
    (one process, alphabetical imports) must not share that state
    between files. Direct execution keeps the old rc=0/rc=1 behavior.
    """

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
