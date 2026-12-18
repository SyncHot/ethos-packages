# Photos ML — face clustering engine

EthOS **engine package** (no window): the Photos app calls it over loopback to group
photos by person. Heavy ML dependencies never enter the EthOS core — they live in this
package's private virtualenv, built offline from a pinned wheelhouse
(`opencv-python-headless` + `numpy`, the same pins as `ethos-media-enhance`).

## Pipeline

1. **Detection** — YuNet (`face_detection_yunet_2023mar.onnx`) finds face boxes
   (confidence floor `0.6`, env `PHOTOS_ML_DETECT_SCORE` — low enough for old,
   stylised family portraits).
2. **Recognition** — SFace (`face_recognition_sface_2021dec.onnx`) produces a 128-d
   embedding per face; both models are ONNX files shipped with the package and run
   through OpenCV's DNN module (no onnxruntime needed).
3. **Clustering** — deterministic average-linkage agglomerative clustering over cosine
   similarity (default threshold `0.40`, env `PHOTOS_ML_MATCH_THRESHOLD`); each cluster
   gets one representative photo (the member with the largest face).

Re-runs are **incremental**: unchanged images (same mtime+size) reuse the embeddings
cached in `ETHOS_PACKAGE_DATA_DIR/state.json`; only new/changed paths are re-embedded,
and identical input always produces identical clusters.

## API (loopback only — the core reaches it through `package_client.py`)

| Endpoint | Payload | Returns |
|---|---|---|
| `GET /health` | — | `{"ok": true, …}` |
| `POST /scan` | `{"paths": ["/abs/path.jpg", …]}` | `202 {"accepted": N}` (409 while a scan runs) |
| `GET /status` | — | `{"state", "processed", "total", "last_run_at", "last_error", …}` |
| `GET /clusters` | — | `{"clusters": [{"id", "representative", "size", "members", "faces"}], …}` |

Privacy boundary: the core enforces exclusions (private/encrypted items are never
passed) **before** calling; this service only ever reads the explicit paths it is given.

## Development

Bump `version`, prepend `changelog`, then rebuild/sign with `ethos-pack`
(`build → readme → lint → sign → verify`). Model files live in `models/` and are
hash-pinned into the signed index by the build.
