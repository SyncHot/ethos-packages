#!/usr/bin/env python3
"""EthOS VM Manager engine tests — no QEMU, no Docker, no network."""
import os
import sys
import tempfile
from pathlib import Path
import subprocess
import unittest

HERE = Path(__file__).resolve().parent
SERVER = HERE.parent / "server"
sys.path.insert(0, str(SERVER))


results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))


# ── qemu.build_argv ─────────────────────────────────────────────────────────
import qemu  # noqa: E402

# ── image classification ───────────────────────────────────────────────────
def _run_checks():
    CASES = [
        ("win11.iso", "iso"),
        ("ethos-os-0.1.0-amd64-nas.img", "disk"),
        ("ethos-os-0.1.0-amd64-nas.img.xz", "disk"),
        ("ethos-os-0.1.0-amd64-nas.img.gz", "disk"),
        ("ubuntu.qcow2", "disk"),
        ("disk.raw", "disk"),
        ("notes.txt", ""),
        ("README", ""),
    ]
    for name, expected in CASES:
        check(f"image_kind({name}) == {expected!r}", qemu.image_kind(name) == expected,
              qemu.image_kind(name))

    convert = qemu.convert_argv(Path("/vmhost/mnt/os.img"), Path("/vmhost/mnt/disk0.qcow2"))
    check("convert argv keeps qcow2 output",
          convert[:4] == ["qemu-img", "convert", "-f", "raw"]
          and "qcow2" in convert and str(convert[-2]).endswith("os.img")
          and str(convert[-1]).endswith("disk0.qcow2"), convert)


    VM = {
        "id": "vm-abc123",
        "name": "Windows 11",
        "config": {
            "vcpu": 4,
            "memory_mb": 4096,
            "firmware": "bios",
            "disks": [{"id": "disk0", "path": "/vmhost/mnt/nas/ethos-vm/vm-abc123/disk0.qcow2",
                       "format": "qcow2", "bus": "virtio", "size_gb": 64}],
            "media": [{"path": "/vmhost/mnt/nas/iso/win11.iso", "bus": "sata"}],
            "nics": [{"model": "virtio", "mac": "52:54:00:aa:bb:cc", "forwards": []}],
            "display": {"type": "vnc", "port": 5903},
            "boot_order": ["disk", "cdrom"],
        },
    }

    argv = qemu.build_argv(VM, accel="kvm", qmp_path="/data/run/vm-abc123.qmp",
                           pid_path="/data/run/vm-abc123.pid", vnc_port=5903)

    print("QEMU argv")
    check("binary is qemu-system-x86_64", "qemu-system-x86_64" in argv[0], argv[0])
    check("kvm accelerator", "q35,accel=kvm" in argv)
    check("host cpu with kvm", "host" in argv)
    check("vcpu rendered", argv[argv.index("-smp") + 1] == "4")
    check("memory rendered", argv[argv.index("-m") + 1] == "4096")
    check("vnc on loopback", "127.0.0.1:3" in argv)
    check("qmp unix socket", any(item.startswith("unix:/data/run/vm-abc123.qmp") for item in argv))
    check("disk drive present", any("file=/vmhost/mnt/nas/ethos-vm/vm-abc123/disk0.qcow2" in item for item in argv))
    # cache=writeback let guest writes pile up in the host page cache charged to
    # qemu and wedged the guest under sustained write load (ethos-packages#68).
    disk_drives = [item for item in argv if item.startswith("file=")]
    check("no cache=writeback anywhere", not any("cache=writeback" in item for item in argv))
    check("disk uses cache=none + aio=native",
          any("cache=none" in item and "aio=native" in item and "if=none" in item
              for item in disk_drives), str(disk_drives))
    check("disk keeps discard=unmap", any("discard=unmap" in item for item in disk_drives))
    check("dedicated iothread object", "-object" in argv and "iothread,id=iothread0" in argv)
    check("virtio-blk device bound to the iothread",
          "virtio-blk-pci,drive=hostdisk0,iothread=iothread0" in argv)
    check("iso attached", any("media=cdrom" in item for item in argv))
    check("boots cdrom first with media", "order=dc" in argv)
    check("mac passed through", any("mac=52:54:00:aa:bb:cc" in item for item in argv))
    check("daemonized", "-daemonize" in argv)
    check("no shell metacharacters", not any(ch in " ".join(argv) for ch in ";&|`$"))

    tcg = qemu.build_argv(VM, accel="tcg", qmp_path="/data/x.qmp", pid_path="/data/x.pid", vnc_port=5901)
    check("tcg accelerator", "q35,accel=tcg" in tcg)
    check("tcg uses cpu max", "max" in tcg)

    plain = {**VM, "config": {**VM["config"], "media": []}}
    check("disk-only boot order", "order=c" in qemu.build_argv(
        plain, accel="kvm", qmp_path="/d/q", pid_path="/d/p", vnc_port=5901))

    # ── tap/bridge guest networking (ethos-packages#73) ────────────────────────
    # SLIRP hostfwd inbound delivery stalls under guest docker churn; the tap path
    # puts the first NIC on a pre-created tap device and drops hostfwd entirely.
    TAP_VM = {**VM, "config": {**VM["config"], "nics": [
        {"model": "virtio", "mac": "52:54:00:aa:bb:cc",
         "forwards": [{"host": 18190, "guest": 9000}]}]}}
    tap_argv = qemu.build_argv(TAP_VM, accel="kvm", qmp_path="/d/q", pid_path="/d/p",
                               vnc_port=5901, net_mode="tap", tap_name="vmtapabc123")
    check("tap netdev on the first NIC",
          "tap,id=net0,ifname=vmtapabc123,script=no,downscript=no" in tap_argv)
    check("no hostfwd in tap mode", not any("hostfwd" in item for item in tap_argv))
    check("mac still passed through in tap mode",
          any("mac=52:54:00:aa:bb:cc" in item for item in tap_argv))
    slirp_argv = qemu.build_argv(TAP_VM, accel="kvm", qmp_path="/d/q",
                                 pid_path="/d/p", vnc_port=5901)
    check("slirp default keeps the hostfwd forward",
          any("hostfwd=tcp:0.0.0.0:18190-:9000" in item for item in slirp_argv))
    fallback = qemu.build_argv(TAP_VM, accel="kvm", qmp_path="/d/q", pid_path="/d/p",
                               vnc_port=5901, net_mode="tap", tap_name="")
    check("tap mode without a device falls back to user netdev",
          any(item.startswith("user,id=net0") and "hostfwd" in item
              for item in fallback))
    check("unknown net mode falls back to slirp",
          any("hostfwd=tcp:0.0.0.0:18190-:9000" in item for item in qemu.build_argv(
              TAP_VM, accel="kvm", qmp_path="/d/q", pid_path="/d/p", vnc_port=5901,
              net_mode="bridge", tap_name="vmtapabc123")))


    # ── engine path validation ──────────────────────────────────────────────────
    TMP = Path(tempfile.mkdtemp(prefix="vmm-test-"))
    (TMP / "mnt").mkdir()
    (TMP / "mnt" / "share").mkdir()
    os.environ["VMM_HOST_ROOT"] = str(TMP)
    os.environ["VMM_DATA"] = str(TMP / "data")
    os.environ.pop("VMM_API_PORT", None)
    import engine as engine_module  # noqa: E402

    print("Path scope")

    check("path inside a root accepted",
          str(engine_module.safe_path(str(TMP / "mnt" / "share"))) == str(TMP / "mnt" / "share"))
    for bad in ("/etc", "/root", "/vmhost/mnt", "relative/path"):
        try:
            engine_module.safe_path(bad)
            ok = False
        except engine_module.EngineError:
            ok = True
        check(f"path rejected: {bad}", ok)
    try:
        engine_module.safe_path(str(TMP / "mnt" / "missing"))
        traversal_blocked = False
    except engine_module.EngineError:
        traversal_blocked = True
    check("missing path rejected", traversal_blocked)

    symlink_target = TMP / "outside"
    symlink_target.mkdir()
    (TMP / "mnt" / "escape").symlink_to(symlink_target)
    try:
        engine_module.safe_path(str(TMP / "mnt" / "escape"))
        symlink_ok = False
    except engine_module.EngineError:
        symlink_ok = True
    check("symlink out of root resolved and rejected", symlink_ok)


    # ── tickets ────────────────────────────────────────────────────────────────
    sys.modules["engine"] = engine_module
    import app as app_module  # noqa: E402  (imports engine + console, binds nothing)

    check("engine module reused", app_module.ENGINE.__class__ is engine_module.Engine)
    ticket = app_module.sign_ticket("vm-abc123")["ticket"]
    check("fresh ticket verifies", app_module.verify_ticket("vm-abc123", ticket))
    check("ticket is bound to the VM", not app_module.verify_ticket("vm-other", ticket))
    check("garbage ticket rejected", not app_module.verify_ticket("vm-abc123", "nope"))
    expired = f"{1}.{'a' * 40}"
    check("expired ticket rejected", not app_module.verify_ticket("vm-abc123", expired))

    print("QMP screendump (wedge diagnostics)")
    import json as _json  # noqa: E402
    import socket as _socket  # noqa: E402
    import threading as _threading  # noqa: E402

    SCR_VM = {
        "id": "vm-scr",
        "name": "screendump",
        "autostart": True,
        "created_at": "2026-12-22T00:00:00+00:00",
        "updated_at": "2026-12-22T00:00:00+00:00",
        "config": {
            "vcpu": 1, "memory_mb": 512, "firmware": "bios",
            "disks": [{"id": "disk0", "path": "/vmhost/mnt/share/d.qcow2",
                       "format": "qcow2", "bus": "virtio", "size_gb": 8}],
            "media": [],
            "nics": [{"model": "virtio", "mac": "52:54:00:00:00:09", "forwards": []}],
            "display": {"type": "vnc", "port": 5901},
            "boot_order": ["disk", "cdrom"],
        },
    }
    engine_module.VMS_FILE.write_text(
        _json.dumps({"schema": 1, "vms": [SCR_VM]}), encoding="utf-8")


    def fake_qmp_server(socket_path: str, ppm: bytes) -> None:
        """Minimal QMP peer: greeting, caps ack, then answer screendump by writing
        the image file itself — exactly what real QEMU does."""
        server = _socket.socket(_socket.AF_UNIX, _socket.SOCK_STREAM)
        server.bind(socket_path)
        server.listen(1)

        def serve() -> None:
            conn, _ = server.accept()
            with conn, conn.makefile("rwb") as handle:
                # Mirror the real QEMU handshake: greeting → capabilities ack →
                # answer to our command (the engine reads exactly this order).
                handle.write((_json.dumps({"event": "GREETING"}) + "\n").encode())
                handle.flush()
                caps = _json.loads(handle.readline().decode("utf-8"))
                assert caps["execute"] == "qmp_capabilities", caps
                handle.write((_json.dumps({"return": {}}) + "\n").encode())
                handle.flush()
                command = _json.loads(handle.readline().decode("utf-8"))
                assert command["execute"] == "screendump", command
                Path(command["arguments"]["filename"]).write_bytes(ppm)
                handle.write((_json.dumps({"return": {}}) + "\n").encode())
                handle.flush()

        _threading.Thread(target=serve, daemon=True).start()


    PPM = b"P6\n2 1\n255\n" + bytes([255, 0, 0, 0, 255, 0])
    PNG = b"\x89PNG\r\n\x1a\n" + b"fake-png-body"
    SCR_VM["id"] = "vm-scr"
    fake_qmp_server(str(engine_module.RUN_DIR / "vm-scr.qmp"), PPM)
    # Second machine proves the PNG detection path without touching the first.
    SCR_PNG = {**SCR_VM, "id": "vm-scr-png"}
    engine_module.VMS_FILE.write_text(
        _json.dumps({"schema": 1, "vms": [SCR_VM, SCR_PNG]}), encoding="utf-8")
    fake_qmp_server(str(engine_module.RUN_DIR / "vm-scr-png.qmp"), PNG)

    scr_engine = engine_module.Engine()
    data, content_type = scr_engine.screendump("vm-scr")
    check("screendump returns the guest framebuffer", data == PPM, str(data[:20]))
    check("screendump content type is PPM",
          content_type == "image/x-portable-pixmap", content_type)
    check("screendump leaves no stale capture file",
          not (engine_module.RUN_DIR / "vm-scr-console.ppm").exists())
    png_data, png_type = scr_engine.screendump("vm-scr-png")
    check("PNG captures are detected as image/png",
          png_data == PNG and png_type == "image/png", png_type)
    try:
        scr_engine.screendump("vm-missing")
        ok = False
    except engine_module.EngineError as exc:
        ok = exc.status == 404
    check("screendump of an unknown VM is a 404", ok)

    print("WebSocket framing")
    import console as console_module  # noqa: E402

    check("handshake key matches RFC example",
          console_module.accept_key("dGhlIHNhbXBsZSBub25jZQ==") == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
    check("ping frame encodes", console_module.frame(0x9, b"hi") == b"\x89\x02hi")

    failed = [name for name, ok, _ in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    return failed


class TestQemu(unittest.TestCase):
    """#215 — script-style checks wrapped for ``unittest discover``.

    The body runs in a subprocess: the file sets VMM_HOST_ROOT/VMM_DATA
    and imports engine/app/console mid-script, so discovery (one process,
    alphabetical imports) must not share that state between files. Direct
    execution keeps the old rc=0/rc=1 behavior.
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
