# EthOS Download Engine

Private **yt-dlp** engine for the EthOS Download Manager — streaming and
direct downloads (YouTube, HLS/DASH, generic media pages) that the core cannot
carry itself (`check_core_deps` keeps heavy extractors out of
`requirements.txt`). Same split as [`ethos-music-engine`](../ethos-music-engine):
the package owns a private virtualenv, the EthOS core talks to it over
loopback via `package_client`.

- **Runtime:** `venv` (Python 3.14), entry `server/engine.py`, port **8103**
- **Dependency:** `yt-dlp==2026.12.12` + `yt-dlp-ejs==0.9.0` (EJS challenge solver, Node runtime)
  from a hash-pinned offline wheelhouse (shared pin with `ethos-music-engine`; guard
  `tests/test_ytdlp_version_sync.py`, runbook `AGENTS.md` → “yt-dlp pin”); YouTube extraction uses
  the `web_music` → `web_embedded` client order so the player API does not return `LOGIN_REQUIRED`
- **ffmpeg:** optional host binary — used for stream merging when present,
  reported by `/health`; without it the engine selects single-file formats
- **Loopback only:** binds `127.0.0.1`, runs as the `ethos-nas` service user;
  the core is the only caller and owns URL/SSRF validation and destination
  scope (`download_dir` / `path_scope`)

## API contract

All endpoints are JSON on `127.0.0.1:8103`. Client errors (bad params,
unknown ids) answer **400/404**; engine failures answer **500** with
`{"error": "…"}` and are logged to the package supervisor log.

### `GET /health`

```json
{"ok": true, "version": "1.0.1", "yt_dlp": "2026.12.12", "ffmpeg": true, "active": 0}
```

`ffmpeg: false` means merges/post-processing are unavailable — degrade
visibly (the core may still delegate downloads; single-file formats work).

### `POST /resolve`

`{"url": "https://…"}` → metadata plus everything the core needs to decide
between a plain `http` task and a delegated download:

```json
{
  "id": "dQw4…", "title": "…", "extractor": "YouTube", "duration": 212,
  "is_live": false, "thumbnail": "https://…",
  "direct": true, "url": "https://…/clen/…", "ext": "mp4",
  "filename": "Title [dQw4….mp4]", "filesize": 12345678,
  "formats": [{"format_id": "18", "ext": "mp4", "width": 640, "height": 360,
               "fps": 30, "vcodec": "vp9", "acodec": "opus", "tbr": 500,
               "filesize": null, "protocol": "https"}]
}
```

- `direct: true` + `url` — a single downloadable HTTP(S) URL (progressive
  format, or the file URL for generic direct downloads): the core can create
  a normal `http` task without delegating.
- `direct: false` — the core should delegate via `/download`.
- `formats` is capped at 30 entries; playlist URLs collapse to their first
  item (`noplaylist`).

### `POST /download`

`{"url": "https://…", "dir": "/abs/path", "stem": "optional-name"}` →
**202** `{"id": "<hex>", "status": "queued"}`. The download runs in a
background thread; poll `/status`.

- `dir` must be an **existing absolute directory**. The core validates the
  scope (`download_dir`, `path_scope.sanitize`) before calling; the engine
  additionally refuses any final file that escapes `dir` (realpath
  containment).
- `stem` is optional, sanitized to a basename (no `%`, ≤150 chars); without
  it the file is named `%(title).180B-[%(id)s].<ext>`.
- With ffmpeg the engine merges separate video+audio streams; without it only
  single-file formats are selected.

### `GET /status?id=<id>`

```json
{"id": "…", "url": "https://…", "status": "downloading", "created": 1766080000.0,
 "downloaded_bytes": 1048576, "total_bytes": 52428800, "speed": 2097152.0,
 "eta": 24, "path": null, "filename": null, "size": null, "error": null}
```

`status`: `queued` → `downloading` → `finished` | `error` | `cancelled`.
On `finished`, `path`/`filename`/`size` describe the produced file; on
`error`, `error` carries a truncated message.

### `GET /downloads`

`{"downloads": [ …snapshots, newest first… ]}` — bounded in-memory registry
(last 200 records); engine restarts drop it (the core owns task state).

### `POST /cancel`

`{"id": "<hex>"}` → snapshot. Best effort: the running progress hook raises
on its next tick and the record ends as `cancelled`; already-finished
downloads are left untouched. Unknown id → 404.

## Security notes

- The engine is **loopback-only** and stateless about auth — like the other
  EthOS engines it trusts the service-user boundary. URL validation,
  private-address/SSRF guards and destination scope live in the core
  (`docs/download-sources.md`, Download Manager routing `source=engine:<id>`).
- Progress/error payloads never contain credentials; error strings are
  truncated to 300 chars.

## Development

```bash
# contract tests (fake yt-dlp injected — no network, no yt-dlp needed)
python3 -m unittest discover -s ethos-download-engine/tests -v

# end-to-end test runs automatically when a real yt-dlp is importable
# (downloads from a local HTTP server; skipped otherwise)
```

Release ritual: bump `version` + prepend `changelog`, then
`ethos-pack build|readme|lint|sign|verify` (see the repo `AGENTS.md`). When YouTube
answers “Sign in to confirm you’re not a bot” / extraction fails, bump `yt-dlp` in
**both** engines following the runbook in `AGENTS.md` → “yt-dlp pin” — there is no
auto-updater in the core.
