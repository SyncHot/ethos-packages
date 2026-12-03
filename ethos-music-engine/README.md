## File size

Downloads are audio-only: `bestaudio[abr<=160]/bestaudio[acodec!=none]/…` — the old
`bestaudio/best` chain could fall back to a *video* stream, which is how a four-minute song
turned into a 100 MB file. Audio is converted to m4a at **128 kbps** (was 192), and anything
that still lands above **60 MB** is re-encoded to 96 kbps in place, so a long podcast stays a
few dozen MB instead of a hundred.

## Development

Bump `version` together with the `yt-dlp` pin and wheel hashes, prepend `changelog`, then
rebuild/sign with `ethos-pack`.
