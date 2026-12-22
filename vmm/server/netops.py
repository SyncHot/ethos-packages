"""Tap/bridge guest networking primitives (ethos-packages#73 / ethos-nas#332).

The SLIRP user-mode path in qemu delivers inbound hostfwd connections through
qemu's own state machine, which stalls under guest docker bridge/veth churn —
the QA VM wedge signature documented in ethos-nas docs/vm-testing.md. The tap
path gives the guest a real L2 presence on a Linux bridge inside the engine
container's network namespace instead: qemu only moves frames, and inbound
delivery is plain kernel netfilter/bridging, which does not share that failure
mode.

Everything here is an argument list executed through :func:`run` — nothing is
ever interpolated into a shell. The builders are pure so the whole path can be
unit-tested without NET_ADMIN, /dev/net/tun or even Linux.

Layout inside the container netns (all private to it; the host never sees any
of these interfaces):

    eth0 (docker) ── MASQUERADE/PREROUTING-DNAT ── ethosbr0 10.200.0.1/24
                                                      │
                                              vmtap<vm> (one per VM, qemu)

The guest keeps using DHCP (systemd-networkd/NetworkManager need no change):
dnsmasq serves the bridge with a static MAC→IP lease per VM plus DNS
forwarding. Forwarded ports ("open http://nas:18190") become DNAT rules from
the container port to the guest's bridge address, replacing qemu hostfwd.
"""

import shutil
import subprocess
from pathlib import Path

TUN_DEVICE = Path("/dev/net/tun")

BRIDGE = "ethosbr0"
# Deliberately outside docker's default address pool (172.17.0.0/16 ..
# 172.31.0.0/16): a guest whose docker auto-allocates a compose network from
# that pool would otherwise collide with the bridge subnet or with the host-
# side source IP of DNAT'd inbound traffic, and its replies would be trapped
# by the more specific connected route (QA VM finding, #73: the first package
# install grabbed 172.18.0.0/16 and blackholed the guest's return path).
SUBNET = "10.200.0.0/24"
GATEWAY = "10.200.0.1"
PREFIX_LEN = 24
# Static lease pool for guests; dnsmasq also answers dynamic requests inside
# this range, but the engine pins one address per VM MAC so DNAT rules and the
# UI can rely on it.
POOL_FIRST = 10
POOL_LAST = 42
TAP_PREFIX = "vmtap"
IP_FORWARD = Path("/proc/sys/net/ipv4/ip_forward")

REQUIRED_BINARIES = ("ip", "iptables", "dnsmasq")


def tap_name(vm_id: str) -> str:
    """Interface name for one VM (Linux caps names at 15 characters)."""
    return (TAP_PREFIX + str(vm_id)[3:])[:15] if str(vm_id).startswith("vm-") \
        else (TAP_PREFIX + str(vm_id))[:15]


def guest_ip(slot: int) -> str:
    """Bridge address for 0-based lease-pool slot (octet POOL_FIRST+slot)."""
    if not 0 <= slot <= POOL_LAST - POOL_FIRST:
        raise ValueError(
            f"lease slot {slot} outside 0..{POOL_LAST - POOL_FIRST}")
    return f"{GATEWAY.rsplit('.', 1)[0]}.{POOL_FIRST + slot}"


def in_pool(address: str) -> bool:
    """True when `address` sits inside the current bridge lease pool.

    Guards against stale persisted leases after a bridge-subnet change (the
    tap subnet moved once during #73 development): an off-pool address must
    never be re-pinned into dnsmasq/DNAT, or the guest lands on a subnet the
    bridge does not serve.
    """
    prefix = f"{GATEWAY.rsplit('.', 1)[0]}."
    if not str(address).startswith(prefix):
        return False
    try:
        octet = int(str(address).rsplit(".", 1)[1])
    except ValueError:
        return False
    return POOL_FIRST <= octet <= POOL_LAST


def used_slots(vms: list[dict]) -> set[int]:
    """Lease slots already assigned to machines (0-based pool indices)."""
    slots = set()
    for vm in vms:
        network = (vm.get("config") or {}).get("network") or {}
        ip = str(network.get("ip") or "")
        prefix = f"{GATEWAY.rsplit('.', 1)[0]}."
        if not ip.startswith(prefix):
            continue
        try:
            octet = int(ip.rsplit(".", 1)[1])
        except ValueError:
            continue
        slot = octet - POOL_FIRST
        if 0 <= slot <= POOL_LAST - POOL_FIRST:
            slots.add(slot)
    return slots


# ── pure argv builders ───────────────────────────────────────────────────────
def bridge_add_argv() -> list[str]:
    return ["ip", "link", "add", BRIDGE, "type", "bridge"]


def bridge_addr_argv() -> list[str]:
    return ["ip", "addr", "add", f"{GATEWAY}/{PREFIX_LEN}", "dev", BRIDGE]


def link_up_argv(name: str) -> list[str]:
    return ["ip", "link", "set", name, "up"]


def link_show_argv(name: str) -> list[str]:
    return ["ip", "link", "show", name]


def tun_add_argv(tap: str) -> list[str]:
    # Space-separated `dev <name>`: iproute2 6.1 (Debian 12) parses the
    # `dev=<name>` keyword form as a literal interface name "dev=<name>",
    # which then never matches the qemu ifname (found on the QA VM, #73).
    return ["ip", "tuntap", "add", "dev", tap, "mode", "tap"]


def tun_del_argv(tap: str) -> list[str]:
    return ["ip", "tuntap", "del", "dev", tap, "mode", "tap"]


def bridge_port_argv(tap: str) -> list[str]:
    return ["ip", "link", "set", tap, "master", BRIDGE]


def masquerade_argv(*, check: bool = False) -> list[str]:
    """NAT guests out through the container's eth0 (docker publishes onward)."""
    verb = "-C" if check else "-A"
    return ["iptables", "-t", "nat", verb, "POSTROUTING",
            "-s", SUBNET, "!", "-o", BRIDGE, "-j", "MASQUERADE"]


def snat_bridge_argv(*, check: bool = False) -> list[str]:
    """SNAT everything leaving through the bridge (container → guest).

    Without this, DNAT'd inbound traffic keeps the docker-side source IP
    (172.18.0.x): the guest then replies toward an address that its own docker
    pool may have auto-allocated, blackholing the return path. Masquerading to
    the bridge address keeps the whole conversation inside conntrack and on
    the guest's on-link subnet.
    """
    verb = "-C" if check else "-A"
    return ["iptables", "-t", "nat", verb, "POSTROUTING",
            "-o", BRIDGE, "-j", "MASQUERADE"]


def dnat_argv(host_port: int, address: str, guest_port: int, *,
              delete: bool = False, check: bool = False) -> list[str]:
    """Deliver a published container port into the guest (replaces hostfwd).

    `check=True` builds the iptables `-C` probe form (exit 0 when the rule
    already exists) so setup stays idempotent across restarts.
    """
    verb = "-C" if check else ("-D" if delete else "-A")
    return ["iptables", "-t", "nat", verb, "PREROUTING", "-i", "eth0",
            "-p", "tcp", "--dport", str(int(host_port)), "-j", "DNAT",
            "--to-destination", f"{address}:{int(guest_port)}"]


def dnsmasq_argv(hosts_file: str, upstream: str, pid_file: str,
                 log_file: str) -> list[str]:
    """DHCP+DNS for the bridge. Static MAC→IP leases live in `hosts_file`."""
    first, last = f"{GATEWAY.rsplit('.', 1)[0]}.{POOL_FIRST}", \
        f"{GATEWAY.rsplit('.', 1)[0]}.{POOL_LAST}"
    return [
        "dnsmasq",
        f"--pid-file={pid_file}",
        f"--log-facility={log_file}",
        "--user=root",  # the engine runs as root; dnsmasq must not drop privs
        f"--interface={BRIDGE}",
        "--bind-interfaces",
        f"--dhcp-range={first},{last},255.255.255.0,12h",
        f"--conf-file={hosts_file}",
        "--no-resolv",
        f"--server={upstream}",
    ]


def dhcp_host_line(mac: str, address: str) -> str:
    """One dnsmasq --conf-file record pinning a MAC to its lease."""
    return f"dhcp-host={mac.strip().lower()},{address}\n"


# ── runner / availability ────────────────────────────────────────────────────
def run(argv: list[str], *, timeout: int = 30) -> subprocess.CompletedProcess:
    return subprocess.run(argv, capture_output=True, text=True,
                          timeout=timeout, check=False)


def exists(name: str) -> bool:
    """True when a kernel interface already exists (idempotent setup)."""
    return run(link_show_argv(name)).returncode == 0


def tap_available() -> bool:
    """Everything the tap path needs: tun device, NET_ADMIN-capable helpers.

    The engine still attempts setup when this is true and falls back to SLIRP
    when any command fails — this check only avoids noisy attempts in the
    default (Package Center) deployment, which has neither /dev/net/tun nor
    NET_ADMIN.
    """
    if not TUN_DEVICE.exists():
        return False
    return all(shutil.which(binary) for binary in REQUIRED_BINARIES)


def ip_forwarding() -> bool:
    try:
        return IP_FORWARD.read_text(encoding="utf-8").strip() == "1"
    except OSError:
        return False


def enable_ip_forwarding() -> None:
    IP_FORWARD.write_text("1\n", encoding="utf-8")
