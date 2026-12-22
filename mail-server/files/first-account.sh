#!/bin/bash
# EthOS Mail Server — one-shot first-account provisioning (ethos-packages#89).
#
# docker-mailserver v17 refuses to start Dovecot with zero accounts and shuts
# down after a 120 s wait, so a fresh install crash-loops until the first
# mailbox exists. This script runs as a one-shot compose service (`mail-init`)
# BEFORE the `mail` service starts and provisions that first account:
#
#   * MAIL_ADMIN_EMAIL + MAIL_ADMIN_PASSWORD set in the package .env → use them;
#   * otherwise generate admin@<MAIL_DOMAIN> with a random password and store
#     both in <config volume>/ethos-first-account.txt (mode 600) so the EthOS
#     window can surface the credentials once (read-only directory API).
#
# Idempotent: skips when the account already exists in the config volume, so
# stack restarts and upgrades never touch existing accounts.

set -euo pipefail

CONFIG_DIR="${MAIL_CONFIG_DIR:-/tmp/docker-mailserver}"
DOMAIN="${MAIL_DOMAIN:-ethos.lan}"
EMAIL="${MAIL_ADMIN_EMAIL:-}"
PASS="${MAIL_ADMIN_PASSWORD:-}"
GENERATED=0

if [ -z "$EMAIL" ] || [ -z "$PASS" ]; then
    EMAIL="admin@${DOMAIN}"
    # openssl rand (no tr|head pipeline: `set -o pipefail` would turn head's
    # early exit into SIGPIPE/141). Fallback stays pipefail-safe via || true.
    if command -v openssl >/dev/null 2>&1; then
        PASS="***"  # 24 chars, ~143 bits of entropy
    else
        PASS="***" || true
    fi
    GENERATED=1
fi

# Idempotency: v17 stores accounts as `address|{hash}` (older layouts used
# `address:secret`) — match either separator. Test the OUTPUT, not the exit
# status: with no *.cf files at all, `find -exec grep {} +` never runs grep
# and still exits 0, which would fake "already provisioned" on a fresh volume.
if [ -n "$(find "$CONFIG_DIR" -name '*.cf' -type f -exec grep -l "^${EMAIL}[|:]" {} + 2>/dev/null)" ]; then
    echo "first-account: ${EMAIL} already provisioned — nothing to do"
    exit 0
fi

if [ "$GENERATED" -eq 1 ]; then
    echo "first-account: no MAIL_ADMIN_EMAIL/MAIL_ADMIN_PASSWORD set — generating ${EMAIL}"
else
    echo "first-account: provisioning configured account ${EMAIL}"
fi

setup email add "$EMAIL" "$PASS"

if [ "$GENERATED" -eq 1 ]; then
    ( umask 077; printf 'address=%s\npassword=%s\n' "$EMAIL" "$PASS" > "${CONFIG_DIR}/ethos-first-account.txt" )
    echo "first-account: generated credentials stored in ${CONFIG_DIR}/ethos-first-account.txt"
fi

echo "first-account: done — Dovecot can start with at least one account"
