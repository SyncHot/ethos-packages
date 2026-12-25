# EthOS Torrent Engine

Local torrent downloads for EthOS — **no debrid**. A private `aria2c` engine
supervised over JSON-RPC on loopback, exposed to the EthOS core as a small
HTTP API. Part of the local download stack (EthOS EPIC #164, etap 5); the
core validates target paths through `path_scope` before calling this package.

- **Runtime:** `venv`, stdlib-only Python (no wheels), entry `server/engine.py`
- **Port:** `8102` (loopback; the core is the only client)
- **Healthcheck:** `GET /health`
- **Bundled binary:** static `aria2c` 1.37.0 for `x86_64` and `aarch64`
  (`bin/aria2c-<arch>`, built by `tools/build-aria2c.sh` from the official
  release tarball, sha256-pinned)

## Spike decision — aria2c vs libtorrent (AC #1)

The ticket allowed either `aria2c` or `libtorrent` in a private venv. Criteria
and outcome:

| Criterion | aria2c 1.37.0 | libtorrent (PyPI) |
|---|---|---|
| start/stop/pause/resume | RPC `pause`/`unpause`/`forcePause`/`removeDownloadResult` ✓ | full API, but… |
| progress per file | `tellStatus` → `files[]` with `completedLength` ✓ | ✓ |
| file selection | `select-file` option at add time ✓ | ✓ |
| speed limits | global `changeGlobalOption` + per-download options ✓ | ✓ |
| **installability** | static binary, zero runtime deps ✓/✓ | **dead end**: PyPI wheels only up to cp313; the core enforces exact Python version match (3.14, `package_runtime.build` → 409) and offline `pip --only-binary :all:` — no cp314 wheel = no install |

**Decision: aria2c**, distributed as a package-vendored **static binary**
(Alpine 3.20 / musl build, fully static → runs on any Linux distro/glibc the
NAS may use; x86_64 + aarch64). The EthOS `system_requires` registry only knows
`docker`/`samba`/`archive-tools`; adding an `aria2` id would be an EthOS core
release (separate surface), so the package vendors the binary instead — same
precedent as `ethos-photos-ml/models`. Source: official aria2 release tarball,
sha256-pinned in `tools/build-aria2c.sh`; distributed through this signed
repository only.

**OpenSSL is deliberately disabled** (`--without-openssl`). aria2 1.37.0
hard-requires the OpenSSL 3 *legacy* provider at startup (for RC4), but a
fully static link cannot load it as a module — verified on Alpine 3.20:
`OSSL_PROVIDER_load("legacy")` fails while `"default"` succeeds, so aria2
aborts on every run. Without OpenSSL, aria2 still performs full BitTorrent
P2P through its own built-in crypto (SHA1/SHA256 in `crypto_hash.cc`,
internal ARC4 + DH bignum for the MSE/PE handshake, `getentropy` for RNG).
The only loss is TLS — `https://` URIs — which is outside this engine's
documented contract (magnet/.torrent/http/ftp). Revisit with a gnutls build
or a patched static OpenSSL only if https seeds ever become a requirement.

**License note:** aria2 is GPL-2.0. The binary is built from the official
source tarball (sha256-pinned) plus exactly one documented build-fix patch,
`tools/aria2-1.37.0-no-tls-build.patch` — an upstream bug that stops aria2
1.37.0 from compiling without TLS (`Platform::tearDown()` calls TLS-context
setters without the `ENABLE_SSL` guard `SocketCore.h` uses). No upstream fix
exists as of aria2 master. The tarball itself is never modified; the patch
header explains everything. The package manifest itself is MIT like the rest
of this repository. Rebuild with `./tools/build-aria2c.sh all` to reproduce
`bin/aria2c-<arch>`.

## Architecture

```text
EthOS core (path_scope validation, job queue)
   │  HTTP 127.0.0.1:8102
   ▼
server/engine.py  (stdlib-only supervisor, ThreadingHTTPServer)
   │  JSON-RPC 127.0.0.1:<random> + per-startup secret
   ▼
bin/aria2c-<arch>  (static binary; --enable-rpc, session file in the package data dir)
```

- The RPC port is random per start and the secret is generated per start; both
  stay on loopback (`--rpc-listen-all=false`).
- `--save-session`/`--input-file` give resume across engine/host restarts.
- Uploaded `.torrent` metadata is stored sha1-named in the data dir so
  `addTorrent` downloads survive session reloads.
- The engine never deletes downloaded files on `/cancel` — it reports honestly
  what aria2 kept (`{"removed": true|false}`).
- A finished torrent stays `active` in aria2 while it seeds; the engine maps
  it to `status: "complete"` once every selected byte is present (the
  `seeding: true` flag still reports the ongoing upload phase).
- Speed limits are bytes/sec (aria2 semantics); `0`/empty means unlimited.
- `/add` accepts optional `seed_ratio` and `seed_time` (minutes, aria2
  `--seed-time` semantics); `/status` entries report `upload_length` (bytes
  uploaded so far) for share-ratio tracking.

## API

| Endpoint | Method | Body / query | Returns |
|---|---|---|---|
| `/health` | GET | — | `{ok, version, aria2, torrents:{active,waiting,stopped}}` |
| `/add` | POST | `{uri \| torrent_b64, dir, out?, select_file?, seed_ratio?, seed_time?, max_download_limit?, max_upload_limit?}` | `{gid}` |
| `/status` | GET | `?gid=&include_stopped=1` | `{downloads:[…], global:{…}}` |
| `/files` | GET | `?gid=` | `{gid, info_hash?, files:[{index,path,length,completed_length,selected}]}` |
| `/pause` / `/resume` / `/cancel` | POST | `{gid}` | `{}` / `{removed}` |
| `/limits` | GET / PUT | PUT `{max_overall_download_limit?, max_overall_upload_limit?}` | `{max_overall_download_limit, max_overall_upload_limit}` |

`dir` on `/add` must be an absolute path without `..` — the EthOS core
validates it through `path_scope` before calling; the engine only enforces
"absolute, no `..`". Errors come back as the matching HTTP status with
`{"error": "…"}`.

## Tests

```bash
python3 -m unittest discover -s ethos-torrent-engine/tests -v
```

The suite runs the engine against a fake aria2 JSON-RPC server (API contract,
validation, error mapping) and, when `bin/aria2c-<arch>` exists for the host,
end-to-end downloads through the real binary via BitTorrent web seeding from a
local HTTP server (no external network needed).
