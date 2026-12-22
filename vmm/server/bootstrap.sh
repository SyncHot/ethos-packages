#!/bin/sh
# Provision the QEMU engine, then start the service.
#
# The image is a bare Debian: QEMU, noVNC and Python arrive at first start.
# Both the apt lists and the .deb archives are kept in the /data volume, so a
# container recreated by a package update re-installs everything offline in a
# few seconds. If the cache is incomplete the script falls back to the network.
set -eu

CACHE=/data/.engine/apt
LISTS=/data/.engine/lists
STATE=/data/.engine/state
# QEMU comes from bookworm-backports: Debian 12 mainline ships the frozen 7.2
# series. NOTE (refuted 2026-12-22, ethos-packages#73 / ethos-nas#332): the 10.0
# series did NOT fix the SLIRP inbound stall — a controlled reproduction wedged
# identically on 10.0.2 (docs/vm-testing.md). The upgrade stays deployed as a
# harmless version bump; the actual fix is the tap/bridge guest network path
# (VMM_NET_MODE=tap, see netops.py). Rollback: revert this change and recreate
# the container; apt then resolves the 7.2 series from main again.
QEMU_PKGS="qemu-system-x86 qemu-utils"
OTHER_PKGS="python3 novnc ovmf"
BACKPORTS_SUITE=bookworm-backports
BACKPORTS_LIST=/etc/apt/sources.list.d/ethos-vmm-backports.list

mkdir -p "$CACHE" "$LISTS/partial" /data/run /data/.engine
export DEBIAN_FRONTEND=noninteractive

mark() { printf '%s\n' "$1" > "$STATE"; }

ready() {
    command -v qemu-system-x86_64 >/dev/null 2>&1 &&
        command -v qemu-img >/dev/null 2>&1 &&
        command -v python3 >/dev/null 2>&1 &&
        [ -f /usr/share/novnc/core/rfb.js ]
}

APT_OPTS="-y --no-install-recommends -o Dir::State::lists=$LISTS -o Dir::Cache::archives=$CACHE"

# Recreated on every start so the persisted list dir in $LISTS always knows the
# backports suite — offline reinstalls from the cache resolve against it too.
echo "deb http://deb.debian.org/debian ${BACKPORTS_SUITE} main" > "$BACKPORTS_LIST"

if ! ready; then
    mark apt-cache
    if ls "$CACHE"/*.deb >/dev/null 2>&1; then
        echo "reinstalling the engine from the cached packages"
        apt-get $APT_OPTS --no-download -t "$BACKPORTS_SUITE" install $QEMU_PKGS ||
            echo "the cache is incomplete, falling back to the network"
        apt-get $APT_OPTS --no-download install $OTHER_PKGS ||
            echo "the cache is incomplete, falling back to the network"
    fi
fi

if ! ready; then
    mark apt-download
    echo "downloading the engine packages (first start only)"
    apt-get -o Dir::State::lists="$LISTS" update -qq
    apt-get $APT_OPTS -t "$BACKPORTS_SUITE" install $QEMU_PKGS
    apt-get $APT_OPTS install $OTHER_PKGS
fi

if ! ready; then
    mark engine-install-failed
    echo "engine provisioning failed: QEMU, noVNC or python3 is still missing" >&2
    exit 1
fi

# Optional tap-mode prerequisites (ethos-packages#73): iproute2 + iptables for
# the bridge/DNAT plumbing and dnsmasq for guest DHCP/DNS. Best effort — when
# these are missing the engine falls back to SLIRP user networking, so a failed
# install here must never keep the service from starting. Plain apt (default
# list dirs): these are small main-suite packages and tap mode is opt-in.
TAP_PKGS="iproute2 iptables dnsmasq"
# A fresh container has empty default list dirs (the engine provisioning above
# uses its own $LISTS), so refresh before installing — best effort, offline or
# mirror failures just keep the SLIRP fallback.
apt-get update -qq 2>/dev/null || true
if ! apt-get -y --no-install-recommends install $TAP_PKGS 2>/dev/null; then
    echo "WARNING: tap prerequisites unavailable; guest networking stays on SLIRP" >&2
fi

mark ready
exec python3 /app/app.py
