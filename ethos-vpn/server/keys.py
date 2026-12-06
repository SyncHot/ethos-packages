"""WireGuard keys — X25519 in pure Python (stdlib only, no wheels).

The control plane runs in a plain ``python:3.12-alpine`` container, so it cannot
shell out to ``wg genkey`` (that binary lives in the WireGuard container) and
must not pull a crypto wheel through the package wheelhouse. RFC 7748 is short
enough to implement directly; ``tests/test_vpn.py`` pins it to the official test
vectors.

Keys are exchanged in WireGuard's textual form: 32 raw bytes, base64, 44 chars.
"""

import base64
import os
import re

_P = 2**255 - 19
_A24 = 121665
BASE_POINT = (9).to_bytes(32, "little")
KEY_RE = re.compile(r"^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$")


def _clamp(raw: bytes) -> int:
    """RFC 7748 §5 clamping, the same normalisation ``wg`` applies."""
    value = bytearray(raw)
    value[0] &= 248
    value[31] &= 127
    value[31] |= 64
    return int.from_bytes(bytes(value), "little")


def x25519(secret: bytes, public: bytes = BASE_POINT) -> bytes:
    """X25519(secret, u) — the Montgomery ladder from RFC 7748 §5."""
    if len(secret) != 32 or len(public) != 32:
        raise ValueError("X25519 inputs must be 32 bytes")
    k = _clamp(secret)
    x1 = int.from_bytes(public, "little") & ((1 << 255) - 1)
    x2, z2 = 1, 0
    x3, z3 = x1, 1
    swap = 0
    for bit in reversed(range(255)):
        current = (k >> bit) & 1
        swap ^= current
        if swap:
            x2, x3 = x3, x2
            z2, z3 = z3, z2
        swap = current
        a = (x2 + z2) % _P
        aa = a * a % _P
        b = (x2 - z2) % _P
        bb = b * b % _P
        e = (aa - bb) % _P
        c = (x3 + z3) % _P
        d = (x3 - z3) % _P
        da = d * a % _P
        cb = c * b % _P
        x3 = (da + cb) % _P
        x3 = x3 * x3 % _P
        z3 = (da - cb) % _P
        z3 = x1 * (z3 * z3 % _P) % _P
        x2 = aa * bb % _P
        z2 = e * (aa + _A24 * e % _P) % _P
    if swap:
        x2, x3 = x3, x2
        z2, z3 = z3, z2
    return (x2 * pow(z2, _P - 2, _P) % _P).to_bytes(32, "little")


def generate_private_key() -> bytes:
    """A clamped private key, byte-identical in shape to ``wg genkey``."""
    raw = bytearray(os.urandom(32))
    raw[0] &= 248
    raw[31] &= 127
    raw[31] |= 64
    return bytes(raw)


def public_key(private: bytes) -> bytes:
    return x25519(private, BASE_POINT)


def generate_preshared_key() -> bytes:
    return os.urandom(32)


def encode(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def decode(text: str) -> bytes:
    raw = base64.b64decode(str(text or ""), validate=True)
    if len(raw) != 32:
        raise ValueError("a WireGuard key is 32 bytes")
    return raw


def valid(text: str) -> bool:
    """True for a well-formed 44-char WireGuard key."""
    if not KEY_RE.match(str(text or "")):
        return False
    try:
        decode(text)
    except (ValueError, TypeError):
        return False
    return True
