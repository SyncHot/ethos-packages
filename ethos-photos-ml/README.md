# Photos ML — face clustering + AI tag suggestions + blur detection

EthOS **engine package** (no window): the Photos app calls it over loopback to group
photos by person and to suggest searchable tags per photo. Heavy ML dependencies never
enter the EthOS core — they live in this package's private virtualenv, built offline
from a pinned wheelhouse (`opencv-python-headless` + `numpy`, the same pins as
`ethos-media-enhance`).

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
4. **Tagging** — MobileNetV2 (`mobilenetv2-12.onnx`, ImageNet-1k) run through the same
   OpenCV DNN runtime proposes up to 5 tags per photo (top classes with softmax
   probability ≥ `0.05`; env `PHOTOS_ML_TAG_TOPK` / `PHOTOS_ML_TAG_MIN_SCORE`). The
   class list ships as `models/imagenet_classes.txt`; a synset's first synonym is kept
   (`"lakeside, lakeshore"` → `lakeside`).

Re-runs are **incremental**: unchanged images (same mtime+size) reuse the embeddings
and tags cached in `ETHOS_PACKAGE_DATA_DIR/state.json` (version 3; 1.0.0/1.1.0 state files
load and migrate); only new/changed paths are recomputed, identical input always
produces identical clusters, and tag re-runs never duplicate tags. A `tag-scan`
evicts entries whose file vanished from disk but never sweeps other photos' suggestions
(a partial batch must not wipe the rest of the library).

**Blur detection** — `GET /sharpness?path=...` computes the variance of the Laplacian
of a downscaled (512 px longest edge) grayscale image: high values mean crisp detail,
near-zero means blurry. Photos below `PHOTOS_ML_SHARPNESS_MIN` (default `100.0`)
are flagged `blurry: true`; results are cached per photo in the same state file so
the core can filter unclear photos without recomputing.

**State batching** — cache mutations (face scan, tag scan, sharpness) are flushed
to state.json in batches: every ~25 new/changed entries or ~2 s, with a forced flush
at the end of each scan/tag-scan and on SIGTERM shutdown. Writes are atomic
(`tmp` + `os.replace`) and the disk I/O runs outside the in-memory state lock, so a
large library is not rewritten once per photo.

## API (loopback only — the core reaches it through `package_client.py`)

| Endpoint | Payload | Returns |
|---|---|---|
| `GET /health` | — | `{"ok": true, …}` |
| `POST /scan` | `{"paths": ["/abs/path.jpg", …]}` | `202 {"accepted": N}` (409 while a scan runs) |
| `GET /status` | — | `{"state", "processed", "total", "last_run_at", "last_error", "images", "tags", "tagged_images", "sharpness_cached", "last_sharpness_at", "models_loaded", "tagger_loaded", …}` |
| `GET /clusters` | — | `{"clusters": [{"id", "representative", "size", "members", "faces"}], …}` |
| `GET /tags?path=<abs>` | — | `{"path", "tags": […], "cached", "computed_at"}` (computes + caches on miss; 404 missing file, 422 undecodable) |
| `GET /tags` | — | `{"count", "model", "topk", "min_score", "last_run_at"}` |
| `POST /tag-scan` | `{"paths": ["/abs/path.jpg", …]}` | `202 {"accepted": N}` (409 while a tag scan runs) |
| `GET /sharpness?path=<abs>` | — | `{"path", "sharpness", "blurry", "computed_at"}` (Laplacian variance of the downscaled grayscale image; 404 missing file, 422 undecodable; cached on repeat calls) |

Privacy boundary: the core enforces exclusions (private/encrypted items are never
passed) **before** calling; this service only ever reads the explicit paths it is given.

## Development

Bump `version`, prepend `changelog`, then rebuild/sign with `ethos-pack`
(`build → readme → lint → sign → verify`). Model files live in `models/` and are
hash-pinned into the signed index by the build.
