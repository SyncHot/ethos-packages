# Media Enhancements

Engine package (no window): face-aware video thumbnails for File Station. Picks the frame with the
largest face and crops around it instead of using a random shot.

- **Package id:** `ethos-media-enhance` · **Runtime:** venv · **UI:** none (engine)
- **Service:** `server/main.py` on `127.0.0.1:8108` (+ `/health`), with OpenCV installed from the
  pinned offline wheelhouse into the package's private venv.
- **Fallback:** without this package File Station still produces thumbnails from the first valid
  frame, so install/remove is lossless.

## Development

Nothing in the EthOS core imports OpenCV. Bump `version` and the wheel hashes together, prepend
`changelog`, then rebuild/sign with `ethos-pack`.

**Version sync (#126):** when bumping `manifest.json` `version`, also bump `TOOL_VERSION` in
`server/main.py` — it feeds the HTTP `Server: EthosMediaEnhance/<ver>` header that diagnostics read.
The installed package ships only `files[]` (no manifest), so the constant cannot read the manifest
at runtime; `tests/test_media_enhance_version_sync.py` fails the build if the two drift apart.
