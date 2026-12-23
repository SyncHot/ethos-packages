## File size

Downloads are audio-only: `bestaudio[abr<=160]/bestaudio[acodec!=none]/…` — the old
`bestaudio/best` chain could fall back to a *video* stream, which is how a four-minute song
turned into a 100 MB file. Audio is converted to m4a at **128 kbps** (was 192), and anything
that still lands above **60 MB** is re-encoded to 96 kbps in place, so a long podcast stays a
few dozen MB instead of a hundred.

## Dependency

- `yt-dlp==2026.12.12` and `yt-dlp-ejs==0.9.0` (challenge solver) from a hash-pinned
  offline wheelhouse; the engine uses Node (`js_runtimes`) and the
  `web_music` → `web_embedded` client order so YouTube does not answer
  `LOGIN_REQUIRED` (“Sign in to confirm you’re not a bot”). Both engines must
  pin the same versions and wheel hashes — guard:
  `tests/test_ytdlp_version_sync.py`, runbook: `AGENTS.md` → “yt-dlp pin”.

## Development

Bump `version` together with the `yt-dlp` pin and wheel hashes, prepend `changelog`, then
rebuild/sign with `ethos-pack`. When YouTube starts answering
“Sign in to confirm you’re not a bot”, follow the yt-dlp update runbook in
`AGENTS.md` — there is no auto-updater in the core.
