# EthOS VM Manager

KVM virtual machines with qcow2 disks on your shares, a browser console and autostart.

- **Package id:** `vmm` · **Runtime:** compose · **UI:** native (window, port 8095)
- **Capability:** `capabilities: ["compose", "kvm"]` — the only allowed `devices:` entry is
  `/dev/kvm`. Without it the engine falls back to QEMU's TCG (slow) and the UI says so.
- **Service:** control plane on `127.0.0.1:8095`, reached through the authenticated package proxy.
- **Console:** the container listens on 8094; Docker publishes it on a **free host port** (no fixed
  port to collide with other services) and the VM window discovers the mapping through the core
  container list. Every connection needs a short-lived HMAC ticket bound to the VM and issued by an
  authenticated admin call. Do not expose that port beyond your LAN.

State (disk metadata, autostart flags) lives in the `vmm-data` volume; disks live on the NAS shares.

## Resource guard

The container is capped at **3 CPU cores** and **512 processes**, with `json-file` logs rotated at
10 MB × 3. There is deliberately **no memory limit**: QEMU allocates guest RAM inside this
container, so a hard cap would make VMs fail to start. Keep the sum of VM memory below the NAS's
free RAM (the VM form shows the host total); the CPU and PID caps still stop a runaway guest from
monopolising the host.

## Disk I/O mode

VM disks run with `cache=none` + `aio=native` on a dedicated QEMU iothread. The old
`cache=writeback` let guest writes accumulate in the host page cache charged to qemu
(RSS grew toward two thirds of guest RAM); under host swap pressure the virtio-blk path
then stalled with idle vCPUs and wedged the guest during sustained write load. O_DIRECT
keeps qemu out of that accounting, and the iothread keeps block I/O off the QEMU main
loop so a slow disk cannot stall the VNC/QMP control path either.

## Capture a wedged guest (screendump)

When a guest stops responding, the framebuffer can still be captured through QMP — the
capture runs in the QEMU main loop, not in the guest:

```bash
curl -s -o /tmp/console.ppm \
  http://127.0.0.1:8095/api/vms/<vm-id>/screendump
```

The API is loopback-only (no auth by design — only the NAS itself can reach it). The
image is a PPM (convert with ImageMagick/`ffmpeg` for viewing); the temporary capture
file inside the container is removed right after reading. A QMP error here means even
the QEMU main loop is stuck — record that as evidence too.

## Development

`frontend/app.js` exports `render(container, ctx)`; the server is stdlib Python. Bump `version`,
prepend `changelog`, then rebuild/sign with `ethos-pack`.

## Boot a ready-made image (EthOS OS, cloud images)

An installer ISO is attached as a CD-ROM. A **system image** is different: it
already contains an installed OS, so it replaces the VM's empty disk instead.

| File | How it is used |
|---|---|
| `*.iso` | CD-ROM (install into the empty disk) |
| `*.img`, `*.raw`, `*.qcow2` | becomes `disk0.qcow2` (converted) |
| `*.img.xz`, `*.img.gz` | decompressed, then converted |

That means the image produced by the EthOS OS release
(`ethos-os-<version>-<arch>-<variant>.img.xz`) can be booted directly: copy it to
a share under `/mnt` or `/media`, pick it in **Installer ISO or system image**,
choose **UEFI** firmware (the image boots through GRUB EFI) and start the VM.
The first boot runs the EthOS OS first-boot wizard and grows the partition.

## Reach the guest (port forwarding)

Every VM sits behind its own QEMU user-mode NAT — deliberately, so a guest cannot
talk to the NAS or the LAN on its own. The catch is that nothing can reach *into*
it either, so a guest with a web UI is console-only until you forward a port.

Put the guest's port in **Forward guest ports** when you create the machine (up
to three, comma separated). The engine pairs it with a published host port and
the machine card gets a link:

```
guest 9000  →  http://this-nas:18190/
```

| Guest port | Typical use |
|---|---|
| `9000` | EthOS OS — the whole NAS UI, including the first-run setup wizard |
| `80`, `443` | a web appliance or a WordPress VM |
| `22` | SSH into the guest |

Ports come from the range `18190-18194` (docker-compose publishes it 1:1, keep it
in sync with `FORWARD_HOST_RANGE` in `server/qemu.py`). A forward is bound when
the machine starts — change it by recreating the VM.

