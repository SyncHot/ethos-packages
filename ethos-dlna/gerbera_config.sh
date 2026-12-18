#!/bin/sh
# ethos-dlna — configure Gerbera's virtualURL / externalURL on FIRST start.
#
# The gerbera image entrypoint SOURCES this file (`. /mnt/customization/shell/
# gerbera_config.sh`) right after it generates config.xml, and only when that
# file does not exist yet (first start). It runs inside the entrypoint's own
# shell, so this script must NOT call `exit`, must NOT `set -e/-u`, and must
# not otherwise disturb the caller — every step is guarded instead.
#
# Why this is needed: Gerbera validates the HTTP Host header of every request
# against a list built from its bind address + <virtualURL> + <externalURL>,
# and builds the media URLs it hands to DLNA clients from virtualURL. Under
# EthOS the container runs on the Docker bridge with a private IP (e.g.
# 172.18.0.2) that LAN clients cannot reach, so out of the box both the web UI
# and DLNA clients are rejected (Host mismatch) or handed unreachable URLs.
#
# The package's required "server_url" setting (env DLNA_SERVER_URL) carries the
# NAS address clients really use. Writing it into config.xml makes host
# validation pass and points content URLs at the NAS. See README "LAN access".

_grb_cfg="${GRB_CONFIG:-/var/run/gerbera/config.xml}"
_grb_url="${DLNA_SERVER_URL:-}"

if [ -n "$_grb_url" ] && [ -f "$_grb_cfg" ] && ! grep -q "<virtualURL>" "$_grb_cfg"; then
    case "$_grb_url" in
        *://*) _grb_base="$_grb_url" ;;
        *)     _grb_base="http://${_grb_url}:49494" ;;
    esac
    # Insert both elements directly inside the first <server> tag. awk is used
    # (portable across busybox/gnu) and the result is copied back with `cat` so
    # config.xml keeps its inode, owner and mode instead of being replaced.
    awk -v vu="$_grb_base" '
        index($0, "<server>") && !done {
            print
            print "    <virtualURL>" vu "</virtualURL>"
            print "    <externalURL>" vu "</externalURL>"
            done = 1
            next
        }
        { print }
    ' "$_grb_cfg" > /tmp/ethos-dlna-config.tmp \
        && cat /tmp/ethos-dlna-config.tmp > "$_grb_cfg" \
        && rm -f /tmp/ethos-dlna-config.tmp
fi
