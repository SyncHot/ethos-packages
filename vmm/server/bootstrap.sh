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
# series, whose SLIRP user-networking inbound path stalls under guest docker
# bridge/veth churn — hostfwd connections are accepted but never delivered into
# the guest (ethos-packages#73 / ethos-nas#332). Backports carries the 10.0
# series on this same image. Rollback: revert this change and recreate the
# container; apt then resolves the 7.2 series from main again.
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

mark ready
exec python3 /app/app.py
