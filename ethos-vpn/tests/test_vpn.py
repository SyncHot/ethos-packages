"""EthOS VPN package checks — pure Python, no Docker, no network.

Run from the package directory:

    python3 tests/test_vpn.py

Covers the three things that must never be wrong: key derivation (pinned to the
RFC 7748 vectors, so a generated client config is decryptable by WireGuard), the
rendered configuration text (what the phone actually imports), and the input
validation that keeps a bad payload away from the tunnel.
"""

import calendar
import importlib.util
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER = ROOT / "server"

os.environ.setdefault("VPN_DATA_DIR", tempfile.mkdtemp(prefix="vpn-test-"))
os.environ.setdefault("VPN_WG_DIR", tempfile.mkdtemp(prefix="vpn-test-wg-"))
sys.path.insert(0, str(SERVER))


def _load(name: str):
    """Load a sibling module by path (the package ships plain .py files)."""
    spec = importlib.util.spec_from_file_location(name, SERVER / f"{name}.py")
    if spec is None or spec.loader is None:  # pragma: no cover - defensive
        raise SystemExit(f"cannot load {name}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


keys = _load("keys")
peers = _load("peers")

FAILED: list[str] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    if condition:
        print(f"  [PASS] {name}")
        return
    FAILED.append(name)
    print(f"  [FAIL] {name}{f' — {detail}' if detail else ''}")


def expect_error(name: str, func, *args, **kwargs) -> None:
    try:
        func(*args, **kwargs)
    except peers.ValidationError:
        print(f"  [PASS] {name}")
        return
    except Exception as exc:  # noqa: BLE001 - a wrong exception type is a failure too
        FAILED.append(name)
        print(f"  [FAIL] {name} — raised {type(exc).__name__}: {exc}")
        return
    FAILED.append(name)
    print(f"  [FAIL] {name} — no error raised")


print("X25519 (RFC 7748 §6.1 test vectors)")

ALICE_PRIV = bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
ALICE_PUB = bytes.fromhex("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a")
BOB_PRIV = bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")
BOB_PUB = bytes.fromhex("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f")
SHARED = bytes.fromhex("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742")

check("alice public key matches the RFC", keys.public_key(ALICE_PRIV) == ALICE_PUB)
check("bob public key matches the RFC", keys.public_key(BOB_PRIV) == BOB_PUB)
check("shared secret matches the RFC", keys.x25519(ALICE_PRIV, BOB_PUB) == SHARED)
check("shared secret is symmetric", keys.x25519(BOB_PRIV, ALICE_PUB) == SHARED)

generated = keys.generate_private_key()
check("generated private key is 32 bytes", len(generated) == 32)
check("generated private key is clamped", generated[0] & 7 == 0 and generated[31] & 128 == 0 and generated[31] & 64 == 64)
check("encoded key is 44 base64 chars", len(keys.encode(generated)) == 44)
check("encoded key round-trips", keys.decode(keys.encode(generated)) == generated)
check("valid() accepts a real key", keys.valid(keys.encode(keys.public_key(generated))))
check("valid() rejects the wrong length", not keys.valid("not-a-key"))
check("valid() rejects a 43-char string", not keys.valid(keys.encode(generated)[:-1]))
check("public keys are deterministic", keys.public_key(generated) == keys.public_key(generated))
check("distinct keys give distinct publics", keys.public_key(keys.generate_private_key()) != keys.public_key(generated))


print("Settings validation")

settings = dict(peers.DEFAULT_SETTINGS)
check("defaults are the documented ones", settings["endpoint_host"] == "vpn.myserver.pl" and settings["wg_port"] == 51820)
merged = peers.normalize_settings({"endpoint_host": "VPN.Example.ORG", "wg_port": "51900"}, settings)
check("a host is lowercased", merged["endpoint_host"] == "vpn.example.org")
check("a port is coerced to int", merged["wg_port"] == 51900)
check("untouched fields survive", merged["lan_subnet"] == settings["lan_subnet"])
check("DNS parses a comma string", peers.normalize_dns("1.1.1.1, 9.9.9.9") == ["1.1.1.1", "9.9.9.9"])
check("empty DNS means no servers", peers.normalize_dns("") == [])
expect_error("a scheme in the host is rejected", peers.normalize_settings, {"endpoint_host": "https://vpn.example.org"})
expect_error("a host with a port is rejected", peers.normalize_settings, {"endpoint_host": "vpn.example.org:51820"})
expect_error("a bad port is rejected", peers.normalize_settings, {"wg_port": "70000"})
expect_error("a bad CIDR is rejected", peers.normalize_settings, {"lan_subnet": "192.168.0.0/33"})
expect_error("an IPv6 subnet is rejected", peers.normalize_settings, {"lan_subnet": "fd00::/8"})
expect_error("an IPv6 resolver is rejected", peers.normalize_dns, "2606:4700:4700::1111")
expect_error("a bad resolver is rejected", peers.normalize_dns, "dns.example.org")
expect_error("more than three resolvers are rejected", peers.normalize_dns, "1.1.1.1,9.9.9.9,8.8.8.8,8.8.4.4")
expect_error("a wild MTU is rejected", peers.normalize_settings, {"mtu": "9000"})
expect_error("a wild keepalive is rejected", peers.normalize_settings, {"keepalive": "600"})


print("Peer lifecycle")

store = peers._empty()
store["settings"] = peers.normalize_settings({}, peers.DEFAULT_SETTINGS)

check("the first peer gets .2 (the server keeps .1)", peers.allocate_address("10.8.0.0/24", []) == "10.8.0.2")
first = peers.create_peer(store, {"name": "Pixel 9", "mode": "split"})
check("a peer gets an id", bool(first["id"].startswith("p_")))
check("a peer gets its own keypair", keys.valid(first["public_key"]) and keys.valid(first["private_key"]))
check("the public key belongs to the private key", keys.encode(keys.public_key(keys.decode(first["private_key"]))) == first["public_key"])
check("the peer carries a preshared key by default", keys.valid(first["psk"]))
check("the stored record is not the public view", "private_key" in first and "private_key" not in peers.public_view(first))

second = peers.create_peer(store, {"name": "Laptop", "mode": "full", "psk": False})
check("the second peer gets the next address", second["address"] == "10.8.0.3")
check("psk:false leaves the peer without one", second["psk"] == "")
check("modes are kept", second["mode"] == "full")

expect_error("duplicate names are rejected", peers.create_peer, store, {"name": "pixel 9", "mode": "split"})
expect_error("an empty name is rejected", peers.create_peer, store, {"name": "   ", "mode": "split"})
expect_error("a name with a slash is rejected", peers.create_peer, store, {"name": "a/b", "mode": "split"})
expect_error("a bad mode is rejected", peers.create_peer, store, {"name": "Tablet", "mode": "sideways"})
expect_error("a taken address is rejected", peers.create_peer, store, {"name": "Tablet", "address": "10.8.0.2"})
expect_error("the server address is rejected", peers.create_peer, store, {"name": "Tablet", "address": "10.8.0.1"})
expect_error("an out-of-subnet address is rejected", peers.create_peer, store, {"name": "Tablet", "address": "10.9.0.5"})

peers.update_peer(store, {"id": second["id"], "mode": "split"})
check("a mode can be switched", second["mode"] == "split")
before = second["psk"]
peers.update_peer(store, {"id": second["id"], "rotate_psk": True})
check("a preshared key can be rotated", second["psk"] and second["psk"] != before)
peers.delete_peer(store, first["id"])
check("a deleted peer is gone", [peer["id"] for peer in store["peers"]] == [second["id"]])
check("a freed address is reused", peers.create_peer(store, {"name": "Tablet", "mode": "split"})["address"] == "10.8.0.2")
expect_error("an unknown peer id is rejected", peers.update_peer, store, {"id": "p_nope", "mode": "full"})

store["peers"] = []
for index in range(peers.MAX_PEERS):
    peers.create_peer(store, {"name": f"device {index}", "mode": "split"})
expect_error("the peer cap is enforced", peers.create_peer, store, {"name": "one too many", "mode": "split"})


print("Rendered configuration")

store = peers._empty()
store["settings"] = peers.normalize_settings({}, peers.DEFAULT_SETTINGS)
peer = peers.create_peer(store, {"name": "Phone", "mode": "full"})
server_pub = keys.encode(keys.public_key(keys.generate_private_key()))
config = peers.render_client_config(peer, store["settings"], server_pub)

check("the client config has an Interface section", "[Interface]" in config)
check("the client config has a Peer section", "[Peer]" in config)
check("the client address is a /32", f"Address = {peer['address']}/32" in config)
check("full tunnel routes everything", "AllowedIPs = 0.0.0.0/0" in config)
check("the endpoint is host:port", "Endpoint = vpn.myserver.pl:51820" in config)
check("the server public key is embedded", f"PublicKey = {server_pub}" in config)
check("the preshared key is embedded", f"PresharedKey = {peer['psk']}" in config)
check("keepalive is set", "PersistentKeepalive = 25" in config)
check("full-tunnel DNS defaults apply", "DNS = 1.1.1.1, 9.9.9.9" in config)

split = peers.create_peer(store, {"name": "Tablet", "mode": "split"})
split_config = peers.render_client_config(split, store["settings"], server_pub)
check("split tunnel routes the WG subnet", "10.8.0.0/24" in split_config)
check("split tunnel routes the LAN", "192.168.0.0/16" in split_config)
check("split tunnel does not route everything", "0.0.0.0/0" not in split_config)

with_dns = peers.create_peer(store, {"name": "TV", "mode": "split", "dns": "192.168.1.1"})
check("a per-peer DNS override wins", "DNS = 192.168.1.1" in peers.render_client_config(with_dns, store["settings"], server_pub))

server_priv = keys.generate_private_key()
server_private = keys.encode(server_priv)
rendered = peers.render_peers_file(store["peers"], server_private, 51820)
check("the applied file restates the interface key", f"PrivateKey = {server_private}" in rendered)
check("the applied file restates the listen port", "ListenPort = 51820" in rendered)
check("every peer is present", rendered.count("[Peer]") == len(store["peers"]))
check("peers are sorted by address", rendered.index("10.8.0.2/32") < rendered.index("10.8.0.4/32"))
check("a psk-free peer has no PresharedKey line", rendered.count("PresharedKey") == sum(1 for p in store["peers"] if p["psk"]))
check(
    "the file ends with a newline",
    rendered.endswith("\n"),
)
check("an empty peer list still restates the interface", "[Interface]" in peers.render_peers_file([], server_private, 51820))

bad = dict(peer, public_key="not-a-key")
check("a malformed peer is skipped, not written", "not-a-key" not in peers.render_peers_file([bad], server_private, 51820))


print("Store")

state = peers._empty()
peers.create_peer(state, {"name": "Phone", "mode": "split"})
peers.save(state)
check("the state file exists", peers.STATE_FILE.is_file())
check("the state file is 0600", oct(peers.STATE_FILE.stat().st_mode & 0o777) == "0o600")
reloaded = peers.load()
check("the state round-trips", len(reloaded["peers"]) == 1 and reloaded["peers"][0]["name"] == "Phone")
payload = peers.state_payload(reloaded)
check("the public payload has no private key", "private_key" not in payload["peers"][0])
check("the public payload has no preshared key", "psk" not in payload["peers"][0])
check("the public payload flags the preshared key", payload["peers"][0]["preshared"] is True)
check("the public payload keeps the settings", payload["settings"]["endpoint_host"] == "vpn.myserver.pl")

peers.STATE_FILE.write_text("{not json", encoding="utf-8")
check("a corrupt store degrades to empty", peers.load()["peers"] == [])

store["peers"] = []
for index in range(3):
    peers.create_peer(state, {"name": f"d{index}", "mode": "split"})
usage = peers.usage(state["peers"])
check("usage counts peers", usage["peers"] == 4)
check("usage counts modes", usage["full"] == 0 and usage["split"] == 4)


print("Timestamps")
check("peer records carry a UTC timestamp", state["peers"][0]["created_at"].endswith("Z"))
check(
    "timestamps parse as a recent instant",
    abs(time.time() - calendar.timegm(time.strptime(state["peers"][0]["created_at"], "%Y-%m-%dT%H:%M:%SZ"))) < 120,
)

print("Watcher loop (ethos-packages#98)")

# The watcher is bash; exercise the real script against stubbed wg/ip so a
# fresh install (empty peers.conf) cannot spam apply.log with refusals.
stub_dir = Path(tempfile.mkdtemp(prefix="vpn-watcher-stub-"))
(stub_dir / "wg").write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
(stub_dir / "ip").write_text("#!/bin/sh\necho '10.8.0.0/24 dev wg0'\n", encoding="utf-8")
for _stub in ("wg", "ip"):
    (stub_dir / _stub).chmod(0o755)

watch_dir = Path(tempfile.mkdtemp(prefix="vpn-watcher-data-"))
watch_env = dict(os.environ, PATH=f"{stub_dir}:{os.environ['PATH']}", ETHOS_VPN_DIR=str(watch_dir))
proc = subprocess.Popen(
    ["bash", str(SERVER / "apply-peers")],
    env=watch_env,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
)
try:
    time.sleep(8)  # two watcher cycles at ~5 s each
    apply_log = watch_dir / "apply.log"
    log_text = apply_log.read_text(encoding="utf-8") if apply_log.exists() else ""
    check("the watcher starts and logs once", "watcher started" in log_text)
    check(
        "an empty peers.conf is not refused every cycle",
        "refusing to apply" not in log_text,
        log_text,
    )

    (watch_dir / "peers.conf").write_text(
        "[Interface]\nPrivateKey = srv\nListenPort = 51820\n\n[Peer]\nPublicKey = cli\n",
        encoding="utf-8",
    )
    time.sleep(7)  # one more cycle picks the save up
    log_text = apply_log.read_text(encoding="utf-8")
    check("the first peer applies normally", "applied 1 peer(s)" in log_text, log_text)
    check("a valid file is never refused", "refusing to apply" not in log_text, log_text)
finally:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()

print()
if FAILED:
    print(f"{len(FAILED)} check(s) failed:")
    for name in FAILED:
        print(f"  - {name}")
    sys.exit(1)
print("all checks passed")
