# EthOS Download Manager (package)

Native Package Center window for the EthOS Download Station engine.

- Live queue with drag-and-drop ordering, pause/resume/reset/delete and details.
- Add downloads from an HTTP(S) URL, a magnet link, uploaded `.torrent` files or uploaded `.nzb` files (#260).
- Usenet / NZB support (#260): `.nzb` uploads are parsed on the NAS (nzb 1.0, stdlib XML — no external tooling) into `kind="nzb"` queue tasks carrying their file/segment metadata; queue rows show an **NZB** kind tag plus the category tag. Per-file parse errors are reported individually (a batch never fails silently). The NNTP segment downloader is not implemented yet — a queued task surfaces that readable status until it lands.
- Archives (`.zip`, `.tar.*`, `.rar`, `.7z`, …) unpack themselves into a folder next to the download and the source volumes are removed after a successful extraction — both switches are on by default and can be turned off in Settings.
- Categories with their own destination, daily start window, global/per-task speed limits.
- Seeding management for torrents (#252): per-task and per-category max share ratio / max seeding time with a pause-or-remove action when a limit is reached; queue rows show the live seeding ratio and uploaded bytes.
- Per-category name pattern (#254): the categories editor takes an optional rename pattern (e.g. `{name}_[{category}]`, placeholders `{name}` `{ext}` `{category}` `{date}`); the core renames a completed download with it inside its destination folder — changing the pattern later never touches finished tasks (needs EthOS 2.63.0).
- Debrid provider setup (AllDebrid / Real-Debrid / TorBox) with key verification.
- Two independent provider slots — a torrent debrid **and** a hoster-link multihoster (AllDebrid / tb7.pl) can be active together.
- tb7.pl username/password login with account status (premium until, transfer left) and its supported-hoster list.
- qBittorrent API key for Sonarr/Radarr (copy + rotate; admins only).
- RSS rules (include/exclude) and watch folders.

The window talks to the core Download Station API (`/api/downloads/*`); no container
is shipped and no port is exposed. Sign-in and permissions are EthOS's own.

## Web API — queue control (parity: QTS/DSM CGI API)

The same endpoints the window uses are a documented integration surface for scripts
and other packages. There is no separate `/api/jobs` route — the Download Station
task API below **is** the queue-control API.

All routes live under `/api/downloads`, require an EthOS JWT
(`Authorization: Bearer <token>`, obtained from `POST /api/auth/login`; a missing or
expired token answers **401**), and every non-admin account only sees its own tasks.

### List tasks — `GET /api/downloads/tasks`

Query params: `status` (exact match, e.g. `downloading`, `paused`, `waiting`, `error`,
`completed`), `limit` (0–5000, 0 = all), `offset`. Most recent first.

```json
{
  "tasks": [
    {
      "id": "t-123", "name": "ubuntu.iso", "url": "https://…",
      "status": "downloading", "kind": "http", "source": "auto",
      "size": 1073741824, "downloaded": 268435456, "speed": 5242880,
      "progress": 0.25, "queue_position": 2, "priority": 0,
      "category": "linux", "path": "/srv/downloads/ubuntu.iso",
      "error": "", "created_at": 1735075200, "started_at": 1735075260,
      "finished_at": 0
    }
  ],
  "total": 42, "limit": 0, "offset": 0,
  "active": 2, "max_concurrent": 3
}
```

`GET /api/downloads/tasks/{id}` returns a single task object (same shape) or **404**.

### NZB upload — `POST /api/downloads/tasks/nzb`

Multipart upload of one or more `.nzb` files (field `files`), or queue an `.nzb`
already on the NAS via the `path` query parameter. Optional `folder` / `category`
query parameters pick the destination (same precedence as `POST /api/downloads/tasks`).
Each file is parsed locally (nzb 1.0) into a `kind="nzb"` task:

```json
{
  "queued": [{"id": "t-77", "name": "ethos-sample", "kind": "nzb",
              "nzb": {"file_count": 1, "segment_count": 2, "total_bytes": 858704,
                      "files": [{"name": "…", "groups": ["…"], "size": 858704, "segment_count": 2}]}}],
  "errors": [{"file": "broken.nzb", "error": "not valid XML: …"}]
}
```

Files that fail to parse are listed in `errors` without aborting the rest of the
batch; if nothing could be queued the endpoint answers **400** with the per-file
details folded into `detail`. The window renders both paths — see the *NZB files*
step of the add form.

Torrent/debrid tasks additionally carry the seeding fields (#252): `uploaded` (bytes),
`ratio` (uploaded/downloaded), `max_ratio`, `max_seed_minutes` and `seed_action`
(`pause` | `remove`; 0/empty = unlimited). `POST /api/downloads/tasks` accepts
`max_ratio` (0–1000), `max_seed_minutes` (0–43200) and `seed_action` per task — blank
falls back to the category defaults, which `POST /api/downloads/config` stores per
category under the same keys.

### Control actions (per task id)

| Action | Route | Notes |
|---|---|---|
| Pause | `POST /api/downloads/tasks/{id}/pause` | no-op (200, current state) unless downloading/waiting/debrid |
| Resume | `POST /api/downloads/tasks/{id}/resume` | re-queues a paused/errored task |
| Reset | `POST /api/downloads/tasks/{id}/reset` | restarts from byte 0 |
| Cancel/remove | `POST /api/downloads/tasks/{id}/cancel?delete_file=true` or `DELETE /api/downloads/tasks/{id}` | removes the record; `delete_file=true` also deletes the downloaded file |

Bulk: `POST …/tasks/pause-all`, `…/resume-all`, `…/clear-completed`, `…/clear-failed`,
`…/retry-failed`. State changes are persisted and visible in the window immediately
(it polls the same endpoints).

### Error format

Every failure is non-2xx with a human-readable string:

```json
{"detail": "Task not found"}
```

| Status | Meaning |
|---|---|
| 401 | missing/expired JWT |
| 403 | not allowed (e.g. admin-only routes for non-admins) |
| 404 | unknown task id |
| 422 | invalid query/body (`detail` is FastAPI's field-error list) |
