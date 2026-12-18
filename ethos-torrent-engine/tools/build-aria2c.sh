#!/bin/sh
# Build the static aria2c binaries shipped in ethos-torrent-engine/bin/.
#
# Source: official aria2 release tarball (HTTPS, sha256-pinned below).
# Toolchain: Alpine 3.20 (musl) in Docker — fully static binaries, so they run
# on any Linux distro/glibc the EthOS NAS may use. bittorrent + zlib stay
# enabled; everything optional (sqlite3, libxml2, c-ares, nettle, gnutls,
# metalink/expat, NLS) is disabled to keep the binary small and dependency-free.
#
# OpenSSL is deliberately OFF: aria2 1.37.0 hard-requires the OpenSSL 3
# "legacy" provider at startup (for RC4), but a *fully static* link cannot
# load it as a module (verified: legacy=FAIL, default=OK in a static build),
# so aria2 aborts on every run. Without OpenSSL aria2 still does full
# BitTorrent P2P via its own built-in crypto (SHA1/SHA256 in crypto_hash.cc,
# internal ARC4 + DH bignum for the MSE/PE handshake, getentropy for RNG).
# The only loss is TLS — i.e. https:// URIs — which is outside this engine's
# documented contract (magnet/.torrent/http/ftp). See README.
#
# Usage:  ./build-aria2c.sh x86_64|aarch64|all
# Output: ../bin/aria2c-<arch>
set -eu

VERSION=1.37.0
SHA256=60a420ad7085eb616cb6e2bdf0a7206d68ff3d37fb5a956dc44242eb2f79b66b
URL="https://github.com/aria2/aria2/releases/download/release-${VERSION}/aria2-${VERSION}.tar.xz"

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT_DIR="$HERE/../bin"
CACHE_DIR="${ARIA2_SRC_CACHE:-/tmp/aria2-src}"
TARBALL="$CACHE_DIR/aria2-$VERSION.tar.xz"

mkdir -p "$OUT_DIR" "$CACHE_DIR"

if [ ! -f "$TARBALL" ]; then
    echo "fetching $URL"
    curl -sL -o "$TARBALL.part" "$URL"
    mv "$TARBALL.part" "$TARBALL"
fi

# Pin the source before anything else touches it.
EXPECTED="$SHA256  $TARBALL"
echo "$EXPECTED" | sha256sum -c - >/dev/null 2>&1 || {
    # sha256sum on macOS/Linux differ in filename handling; fall back to hash-only check
    ACTUAL="$(sha256sum "$TARBALL" | cut -d' ' -f1)"
    [ "$ACTUAL" = "$SHA256" ] || { echo "aria2 source sha256 mismatch: $ACTUAL" >&2; exit 1; }
}

build_one() {
    ARCH="$1"
    case "$ARCH" in x86_64) PLAT=linux/amd64 ;; aarch64) PLAT=linux/arm64 ;; *) echo "unknown arch $ARCH" >&2; exit 2 ;; esac
    echo "==> building aria2c $VERSION for $ARCH ($PLAT)"
    docker run --rm --platform "$PLAT" \
        -v "$CACHE_DIR:/src:ro" -v "$OUT_DIR:/out" -v "$HERE:/patch:ro" \
        alpine:3.20 sh -eu -c "
            apk add --no-cache build-base autoconf automake libtool pkgconf \\
                zlib-dev zlib-static xz file patch >/dev/null
            cd /tmp
            tar xf /src/aria2-$VERSION.tar.xz
            cd aria2-$VERSION
            # Upstream build fix so --without-openssl compiles (see the patch
            # header); the pinned tarball itself is never modified.
            patch -p1 < /patch/aria2-$VERSION-no-tls-build.patch
            ARIA2_STATIC=yes ./configure --prefix=/usr \\
                --disable-nls --disable-shared --enable-static \\
                --without-openssl --without-libxml2 --without-sqlite3 \\
                --without-libcares --without-libgcrypt --without-libnettle \\
                --without-libexpat --disable-metalink >/tmp/configure.log 2>&1 \\
                || { tail -30 /tmp/configure.log; exit 1; }
            make -j\"\$(nproc)\" >/tmp/make.log 2>&1 || { tail -30 /tmp/make.log; exit 1; }
            file src/aria2c
            # Strip debug symbols: an unstripped static binary is ~100 MB,
            # a stripped one ~5 MB — same code, repo-friendly.
            strip src/aria2c
            file src/aria2c
            cp src/aria2c /out/aria2c-$ARCH
            chmod 755 /out/aria2c-$ARCH
        "
    echo "==> done: $OUT_DIR/aria2c-$ARCH"
}

case "${1:-all}" in
    x86_64) build_one x86_64 ;;
    aarch64) build_one aarch64 ;;
    all) build_one x86_64; build_one aarch64 ;;
    *) echo "usage: $0 x86_64|aarch64|all" >&2; exit 2 ;;
esac
