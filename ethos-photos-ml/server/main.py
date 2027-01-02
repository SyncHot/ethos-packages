#!/usr/bin/env python3
"""EthOS Photos ML — face clustering engine.

Runs inside the package's private virtualenv (manifest `runtime: "venv"`).
The EthOS core supplies explicit image paths (it enforces privacy exclusions
before calling — this service only ever sees what it is given) and gets back
face clusters with one representative photo per cluster.

Pipeline: YuNet face detection -> SFace embeddings -> deterministic
average-linkage clustering over cosine similarity. Both models are ONNX files
shipped with the package; OpenCV's DNN module runs them, so no onnxruntime is
needed. AI tag suggestions run MobileNetV2 (ImageNet-1k) through the same DNN
runtime. Re-runs are incremental: unchanged images (same mtime+size) reuse the
embeddings and tags cached in ETHOS_PACKAGE_DATA_DIR/state.json.

Endpoints (loopback only, called by the core through package_client.py)
    GET  /health            {"ok": true, ...}
    POST /scan  {paths}     start/refresh the analysis job (202 accepted)
    GET  /status            {"state", "processed", "total", "tags", ...}
    GET  /clusters          {"clusters": [{id, representative, size, members}], ...}
    GET  /tags?path=...     suggested tags for one photo (computed + cached on miss)
    GET  /tags              tag-cache summary
    POST /tag-scan {paths}  incremental batch tagging job (202 accepted)
    GET  /sharpness?path=... Laplacian-variance sharpness of one photo
                             (computed + cached on miss, `blurry` flag included)

Environment
    ETHOS_PACKAGE_PORT      listen port (default 8104)
    ETHOS_PACKAGE_DATA_DIR  private state directory (required by the supervisor)
    PHOTOS_ML_MATCH_THRESHOLD   cosine-similarity merge threshold (default 0.40)
    PHOTOS_ML_MAX_PATHS     max image paths per scan (default 20000)
    PHOTOS_ML_TAG_TOPK      classes kept as tags per photo (default 5)
    PHOTOS_ML_TAG_MIN_SCORE minimum softmax probability for a tag (default 0.05)
    PHOTOS_ML_SHARPNESS_MIN Laplacian-variance floor below which a photo is
                            flagged `blurry` (default 100.0)
"""

import json  # noqa: I001
import os
import shutil
import signal
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

def _resolve_version() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = []
    package_dir = os.environ.get("ETHOS_PACKAGE_DIR") or ""
    if package_dir:
        candidates.append(os.path.join(package_dir, "ethos-package.json"))
        candidates.append(os.path.join(package_dir, "manifest.json"))
    candidates.append(os.path.join(here, os.pardir, "manifest.json"))
    for path in candidates:
        try:
            with open(path, encoding="utf-8") as handle:
                version = str(json.load(handle).get("version") or "").strip()
        except (OSError, ValueError):
            continue
        if version:
            return version
    return "1.3.0"

TOOL_VERSION = _resolve_version()


def _env_number(name: str, default: float) -> float:
    """Read a numeric env var; a malformed value falls back to the default."""
    raw = os.environ.get(name)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError:
        print(f"[photos-ml] warning: {name}={raw!r} is not a number, "
              f"using {default}", file=sys.stderr, flush=True)
        return default


PORT = int(_env_number("ETHOS_PACKAGE_PORT", 8104))
DATA_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..", "data"
)
STATE_PATH = os.path.join(DATA_DIR, "state.json")

MATCH_THRESHOLD = _env_number("PHOTOS_ML_MATCH_THRESHOLD", 0.40)
MAX_PATHS = int(_env_number("PHOTOS_ML_MAX_PATHS", 20000))
MAX_IMAGE_BYTES = 32 * 1024 * 1024
# 0.6 (not 0.9 like the YuNet demo): historical/stylised portraits score lower
# and Photos is full of old family pictures; a stray detection only forms its
# own one-member cluster, which is harmless for people albums.
DETECT_SCORE = _env_number("PHOTOS_ML_DETECT_SCORE", 0.6)
DETECT_NMS = 0.3
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "models")
YUNET_MODEL = os.path.join(MODEL_DIR, "face_detection_yunet_2023mar.onnx")
SFACE_MODEL = os.path.join(MODEL_DIR, "face_recognition_sface_2021dec.onnx")
TAG_MODEL = os.path.join(MODEL_DIR, "mobilenetv2-12.onnx")
TAG_LABELS = os.path.join(MODEL_DIR, "imagenet_classes.txt")
OBJECT_LABELS = os.path.join(MODEL_DIR, "object_labels.txt")
# Tag suggestions: the top-K ImageNet classes above the probability floor
# become per-photo tags; a synset's first synonym is kept ("lakeside,
# lakeshore" -> "lakeside"). Both knobs are env-tunable for the Photos UI.
TAG_TOPK = int(_env_number("PHOTOS_ML_TAG_TOPK", 5))
TAG_MIN_SCORE = _env_number("PHOTOS_ML_TAG_MIN_SCORE", 0.05)
TAG_MAX_STORED = 8
TAG_SAVE_EVERY = 25  # persist tag-scan progress every N computed photos
# Face/sharpness/tag caches are batched to disk: a crash loses at most the
# last batch (~25 entries or ~2 s), and the core re-scores on demand anyway.
STATE_SAVE_EVERY = 25
STATE_SAVE_INTERVAL = 2.0
# Sharpness: Laplacian variance of the downscaled grayscale image. ~100 is a
# common blur floor for phone photos; env-tunable because "blurry" depends on
# the camera and the eventual delete flow should stay conservative.
SHARPNESS_MIN = _env_number("PHOTOS_ML_SHARPNESS_MIN", 100.0)
SHARPNESS_RESIZE = 512  # longest edge used for the sharpness computation

import cv2  # noqa: E402  # type: ignore  (package venv only — host has no cv2)
import numpy as np  # noqa: E402  # type: ignore

_lock = threading.Lock()
# images:    path -> {key, faces: [[emb], ...]}      (face clustering cache)
# tags:      path -> {key, tags: [str], computed_at} (AI tag suggestions)
# sharpness: path -> {key, sharpness, blurry, computed_at} (blur detection)
_state = {"version": 3, "images": {}, "tags": {}, "sharpness": {}}
_job = {"state": "idle", "processed": 0, "total": 0, "last_run_at": None,
        "last_error": None}
_tag_job = {"state": "idle", "processed": 0, "total": 0, "last_run_at": None,
            "last_error": None, "cached": 0, "computed": 0, "evicted": 0}
_detector = None
_recognizer = None
_tag_net = None
_tag_labels = None
_object_labels = None
_state_dirty = 0
_last_state_save = time.monotonic()
_save_lock = threading.Lock()


def _log(level: str, message: str) -> None:
    print(f"[photos-ml] {level} {message}", file=sys.stderr, flush=True)


# ---------------------------------------------------------------------------
# models
# ---------------------------------------------------------------------------

def _ensure_models() -> None:
    global _detector, _recognizer
    if _detector is not None:
        return
    for path in (YUNET_MODEL, SFACE_MODEL):
        if not os.path.isfile(path):
            raise RuntimeError(f"model missing: {path}")
    _detector = cv2.FaceDetectorYN.create(
        YUNET_MODEL, "", (320, 320), DETECT_SCORE, DETECT_NMS, 5000
    )
    _recognizer = cv2.FaceRecognizerSF.create(SFACE_MODEL, "")
    _log("info", f"models loaded (yunet+sface, threshold={MATCH_THRESHOLD})")


def _embed_image(path: str):
    """Return [{box, area, emb}] for every face in one image.

    `path` comes from the core over loopback — the core enforces privacy
    exclusions before calling, this service only reads what it is given.
    """
    detector, recognizer = _detector, _recognizer
    if detector is None or recognizer is None:
        raise RuntimeError("models are not loaded")
    try:
        info = os.stat(path)
        if info.st_size > MAX_IMAGE_BYTES:
            raise ValueError("image larger than 32 MB")
        with open(path, "rb") as handle:
            data = handle.read()
    except OSError as exc:
        raise ValueError(f"unreadable image: {exc}") from exc
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("not a decodable image")
    height, width = image.shape[:2]
    if not height or not width:
        raise ValueError("empty image")
    detector.setInputSize((width, height))
    faces = detector.detect(image)[1]
    out = []
    if faces is None:
        return out
    for row in faces:
        x, y, w, h = (int(v) for v in row[:4])
        aligned = recognizer.alignCrop(image, row[:4].reshape(1, 4))
        feature = recognizer.feature(aligned).flatten().astype(np.float64)
        norm = float(np.linalg.norm(feature))
        if norm > 0:
            feature = feature / norm
        out.append({"box": [x, y, w, h], "area": int(w * h), "emb": feature})
    return out


# ---------------------------------------------------------------------------
# clustering — deterministic average-linkage agglomerative merge
# ---------------------------------------------------------------------------

def _cluster(embeddings: np.ndarray):
    """Cluster unit rows by cosine similarity; returns list of index lists.

    Deterministic: pairs are considered in a fixed order and merges only ever
    raise the minimum inter-cluster similarity, so identical input always
    produces identical clusters.
    """
    count = len(embeddings)
    if count == 0:
        return []
    if count == 1:
        return [[0]]
    sim = embeddings @ embeddings.T
    np.fill_diagonal(sim, -1.0)
    # cluster id -> list of member indices; merge greedily on best average sim
    clusters = {i: [i] for i in range(count)}
    parent = {i: i for i in range(count)}

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    # candidate pairs sorted by similarity desc, ties by (i, j) — deterministic
    order = np.argsort(-sim, axis=None, kind="stable")
    merged = set()
    for flat in order:
        i, j = divmod(int(flat), count)
        if i >= j or sim[i, j] < MATCH_THRESHOLD:
            break
        ri, rj = find(i), find(j)
        if ri == rj:
            continue
        # average linkage over the two clusters
        ci, cj = clusters[ri], clusters[rj]
        block = sim[np.ix_(ci, cj)]
        if float(block.mean()) < MATCH_THRESHOLD:
            continue
        if len(ci) < len(cj):
            ri, rj, ci, cj = rj, ri, cj, ci
        parent[rj] = ri
        ci.extend(cj)
        del clusters[rj]
        merged.add((min(ri, rj), max(ri, rj)))
    groups = {}
    for i in range(count):
        groups.setdefault(find(i), []).append(i)
    return sorted(groups.values(), key=lambda g: min(g))


def _build_clusters(images: dict):
    """Face clusters -> image clusters with a representative per cluster."""
    entries = []  # (path, face_index, area, emb)
    for path in sorted(images):
        for fi, face in enumerate(images[path]["faces"]):
            entries.append((path, fi, face["area"], np.asarray(face["emb"])))
    if not entries:
        return [], 0
    embeddings = np.stack([e[3] for e in entries])
    groups = _cluster(embeddings)
    clusters = []
    for group in groups:
        # representative: member image with the largest face, tie -> path order
        best = max(group, key=lambda gi: (entries[gi][2], [-ord(c) for c in entries[gi][0]]))
        rep_path = entries[best][0]
        members = sorted({entries[gi][0] for gi in group})
        clusters.append({"representative": rep_path, "members": members,
                         "size": len(members), "faces": len(group)})
    clusters.sort(key=lambda c: c["representative"])
    for cid, cluster in enumerate(clusters, start=1):
        cluster["id"] = cid
    return clusters, len(entries)


# ---------------------------------------------------------------------------
# state
# ---------------------------------------------------------------------------

def _quarantine(path: str):
    """Move a corrupt state file aside so the next save never overwrites it (#217).

    Pattern: ethos-books ``_load`` / vmm ``store.read`` — a damaged file is
    kept as ``<name>.corrupt-<stamp>`` instead of being silently replaced.
    The ML cache is rebuildable, but a full rescan + re-embedding is costly.
    """
    if not os.path.exists(path):
        return None
    broken = f"{path}.corrupt-{int(time.time())}"
    try:
        shutil.move(path, broken)
        return os.path.basename(broken)
    except OSError as exc:
        _log("warning", f"could not quarantine {os.path.basename(path)}: {exc}")
        return None


def _load_state() -> None:
    global _state
    loaded = None
    try:
        with open(STATE_PATH, encoding="utf-8") as handle:
            loaded = json.load(handle)
    except FileNotFoundError:
        _log("info", "no state yet, starting fresh")
        return
    except (ValueError, OSError) as exc:
        _log("warning", f"state unreadable: {exc}")
    if not isinstance(loaded, dict) or not isinstance(loaded.get("images"), dict):
        kept = _quarantine(STATE_PATH)
        where = f" (kept as {kept})" if kept else ""
        _log("warning", f"state unusable{where}, starting fresh")
        return
    # v1 state files have no tags, v2 files have no sharpness yet
    tags = loaded.get("tags")
    sharp = loaded.get("sharpness")
    _state = {"version": 3, "images": loaded["images"],
              "tags": tags if isinstance(tags, dict) else {},
              "sharpness": sharp if isinstance(sharp, dict) else {}}
    _log("info", f"state loaded ({len(_state['images'])} images, "
                 f"{len(_state['tags'])} tagged)")


def _save_state() -> bool:
    """Persist state atomically; returns False when the disk is unavailable.

    Serialisation happens under ``_lock`` (consistent snapshot); the temp-file
    write and ``os.replace`` run outside ``_lock`` so readers/workers are not
    blocked by disk I/O. ``_save_lock`` serialises concurrent writers. Callers
    must NOT hold ``_lock``.
    """
    try:
        with _save_lock:
            with _lock:
                payload = json.dumps(_state)
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = STATE_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as handle:
                handle.write(payload)
            os.replace(tmp, STATE_PATH)
        return True
    except OSError as exc:
        _log("error", f"state save failed (continuing in memory): {exc}")
        return False


def _mark_state_dirty(count: int = 1) -> None:
    """Record cache mutations that have not reached state.json yet."""
    global _state_dirty
    with _lock:
        _state_dirty += count


def _maybe_save_state(force: bool = False) -> bool:
    """Flush the batch when ~25 entries or ~2 s accumulated (or force=True)."""
    global _state_dirty, _last_state_save
    with _lock:
        dirty = _state_dirty
        due_time = (time.monotonic() - _last_state_save) >= STATE_SAVE_INTERVAL
    if not force:
        if dirty <= 0 or (dirty < STATE_SAVE_EVERY and not due_time):
            return False
    if not _save_state():
        return False
    with _lock:
        _state_dirty = max(0, _state_dirty - dirty)
        _last_state_save = time.monotonic()
    return True


def _cache_key(info: os.stat_result) -> str:
    return f"{info.st_mtime_ns}:{info.st_size}"


def _run_scan(paths: list) -> None:
    started = time.time()
    try:
        _ensure_models()
        images = _state["images"]
        seen = set()
        kept = 0
        for position, path in enumerate(paths):
            with _lock:
                _job["processed"] = position + 1
            if not os.path.isfile(path):
                continue  # dropped from cache on the sweep below
            seen.add(path)
            try:
                info = os.stat(path)
            except OSError as exc:
                _log("warning", f"skip {path}: {exc}")
                continue
            cached = images.get(path)
            if cached and cached.get("key") == _cache_key(info):
                kept += 1
                continue
            try:
                faces = _embed_image(path)
            except (ValueError, RuntimeError, cv2.error, OSError) as exc:
                _log("warning", f"skip {path}: {exc}")
                with _lock:
                    images.pop(path, None)
                continue
            entry = {
                "key": _cache_key(info),
                "faces": [{"box": f["box"], "area": f["area"],
                           "emb": [round(float(v), 6) for v in f["emb"]]}
                          for f in faces],
            }
            with _lock:
                images[path] = entry
            _mark_state_dirty()
            _maybe_save_state()  # periodic flush: ~25 entries or ~2 s
        # sweep: forget paths that vanished from disk or from the library list,
        # then cluster under the same lock so readers never see a half-updated set
        with _lock:
            for path in list(images):
                if path not in seen or not os.path.isfile(path):
                    images.pop(path, None)
            clusters, face_count = _build_clusters(images)
        with _lock:
            _job.update({
                "state": "idle", "processed": len(paths), "total": len(paths),
                "last_run_at": time.time(), "last_error": None,
                "cached": kept,
            })
        _maybe_save_state(force=True)
        _log("info", f"scan done: {len(images)} images, {face_count} faces, "
                     f"{len(clusters)} clusters in {time.time() - started:.1f}s "
                     f"({kept} cached)")
    except Exception as exc:  # noqa: BLE001 — the core must see the failure
        with _lock:
            _job.update({"state": "idle", "last_error": str(exc)[:300]})
        _maybe_save_state(force=True)
        _log("error", f"scan failed: {exc}")


def _start_scan(paths: list) -> tuple:
    with _lock:
        if _job["state"] == "scanning":
            return 409, {"error": "scan already running"}
        clean = []
        for path in paths:
            if not isinstance(path, str) or not os.path.isabs(path):
                return 400, {"error": f"path must be absolute: {path!r}"}
            if path not in clean:
                clean.append(path)
        if len(clean) > MAX_PATHS:
            return 400, {"error": f"too many paths (max {MAX_PATHS})"}
        _job.update({"state": "scanning", "processed": 0, "total": len(clean),
                     "last_error": None})
        thread = threading.Thread(target=_run_scan, args=(clean,), daemon=True)
        thread.start()
        return 202, {"accepted": len(clean)}


# ---------------------------------------------------------------------------
# AI tag suggestions — MobileNetV2 (ImageNet-1k) over OpenCV DNN
# ---------------------------------------------------------------------------

TAG_MEAN = (0.485, 0.456, 0.406)
TAG_STD = (0.229, 0.224, 0.225)


def _ensure_tagger() -> None:
    global _tag_net, _tag_labels, _object_labels
    if _tag_net is not None:
        return
    if not os.path.isfile(TAG_MODEL) or not os.path.isfile(TAG_LABELS):
        raise RuntimeError("tagging model or labels missing")
    if not os.path.isfile(OBJECT_LABELS):
        _log("warning", "object labels missing, object tagging disabled")
    else:
        try:
            with open(OBJECT_LABELS, encoding="utf-8") as handle:
                _object_labels = list(dict.fromkeys(
                    line.strip().lower() for line in handle if line.strip()
                ))
        except (OSError, UnicodeDecodeError) as exc:
            _log("warning", f"object labels unreadable: {exc}")
            _object_labels = []
    try:
        with open(TAG_LABELS, encoding="utf-8") as handle:
            labels = [line.strip() for line in handle if line.strip()]
    except (OSError, UnicodeDecodeError) as exc:
        raise RuntimeError(f"tag labels unreadable: {exc}") from exc
    if len(labels) != 1000:
        raise RuntimeError(f"expected 1000 ImageNet labels, got {len(labels)}")
    _tag_net = cv2.dnn.readNetFromONNX(TAG_MODEL)
    _tag_labels = labels
    _log("info", "tagging model loaded (mobilenetv2 / imagenet-1k)")


def _tag_image(path: str) -> list:
    """Suggested tags for one image: top-K classes above the score floor.

    `path` comes from the core over loopback — the core enforces privacy
    exclusions before calling, this service only reads what it is given.
    """
    net, labels = _tag_net, _tag_labels
    if net is None or labels is None:
        raise RuntimeError("tagging model is not loaded")
    try:
        info = os.stat(path)
        if info.st_size > MAX_IMAGE_BYTES:
            raise ValueError("image larger than 32 MB")
        with open(path, "rb") as handle:
            data = handle.read()
    except OSError as exc:
        raise ValueError(f"unreadable image: {exc}") from exc
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("not a decodable image")
    rgb = cv2.resize(image[:, :, ::-1], (224, 224), interpolation=cv2.INTER_AREA)
    pixels = rgb.astype(np.float32) / 255.0
    mean = np.asarray(TAG_MEAN, dtype=np.float32)
    std = np.asarray(TAG_STD, dtype=np.float32)
    blob = np.ascontiguousarray(((pixels - mean) / std).transpose(2, 0, 1)[None])
    net.setInput(blob, "input")
    logits = net.forward("output")[0].astype(np.float64)
    exp = np.exp(logits - logits.max())
    probs = exp / exp.sum()
    tags = []
    for index in np.argsort(-probs, kind="stable"):
        if len(tags) >= TAG_TOPK or probs[index] < TAG_MIN_SCORE:
            break
        # ImageNet synsets can list synonyms ("lakeside, lakeshore") — keep the first
        tag = labels[int(index)].split(",")[0].strip().lower()
        if tag and tag not in tags:
            tags.append(tag)
    return tags[:TAG_MAX_STORED]


def _tags_for_path(path: str) -> tuple:
    """Cached or freshly computed tags for one path. Returns (status, payload)."""
    if not os.path.isfile(path):
        return 404, {"error": f"not a file: {path}"}
    try:
        info = os.stat(path)
    except OSError as exc:
        return 404, {"error": f"unreadable: {exc}"}
    key = _cache_key(info)
    with _lock:
        cached = _state["tags"].get(path)
    if cached and cached.get("key") == key:
        return 200, {"path": path, "tags": cached.get("tags", []),
                     "cached": True, "computed_at": cached.get("computed_at")}
    try:
        _ensure_tagger()
    except (RuntimeError, cv2.error) as exc:
        return 503, {"error": f"tagging unavailable: {exc}"}
    try:
        tags = _tag_image(path)
    except (ValueError, RuntimeError, cv2.error, OSError) as exc:
        return 422, {"error": f"cannot tag image: {exc}"}
    entry = {"key": key, "tags": tags, "computed_at": time.time()}
    with _lock:
        _state["tags"][path] = entry
    _mark_state_dirty()
    _maybe_save_state()  # batched with the rest of the cache
    return 200, {"path": path, "tags": tags, "cached": False,
                 "computed_at": entry["computed_at"]}


def _object_tags_for_path(path: str) -> tuple:
    """Object/scene/place tags for one path, filtered to object label whitelist."""
    status, body = _tags_for_path(path)
    if status != 200:
        return status, body
    tags = body.get("tags", [])
    if not _object_labels:
        return 200, {"path": path, "object_tags": [],
                    "cached": body.get("cached"), "computed_at": body.get("computed_at")}
    obj_set = set(_object_labels)
    filtered = [t for t in tags if t in obj_set]
    if not filtered:
        for tag in tags:
            for label in _object_labels:
                if label in tag or tag in label:
                    filtered.append(tag)
                    break
    seen = set()
    unique = []
    for tag in filtered:
        if tag not in seen:
            seen.add(tag)
            unique.append(tag)
    return 200, {"path": path, "object_tags": unique,
                 "cached": body.get("cached"), "computed_at": body.get("computed_at")}


def _sharpness_image(path: str) -> float:
    """Laplacian variance of one image, downscaled to grayscale.

    `path` comes from the core over loopback — the core enforces privacy
    exclusions before calling, this service only reads what it is given.
    """
    try:
        info = os.stat(path)
        if info.st_size > MAX_IMAGE_BYTES:
            raise ValueError("image larger than 32 MB")
        with open(path, "rb") as handle:
            data = handle.read()
    except OSError as exc:
        raise ValueError(f"unreadable image: {exc}") from exc
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("not a decodable image")
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    height, width = gray.shape[:2]
    longest = max(height, width)
    if longest > SHARPNESS_RESIZE:
        scale = SHARPNESS_RESIZE / longest
        gray = cv2.resize(gray, (max(1, int(width * scale)),
                                 max(1, int(height * scale))),
                          interpolation=cv2.INTER_AREA)
    return float(cv2.Laplacian(gray, cv2.CV_64F).var())


def _sharpness_for_path(path: str) -> tuple:
    """Cached or freshly computed sharpness for one path. Returns (status, payload)."""
    if not os.path.isfile(path):
        return 404, {"error": f"not a file: {path}"}
    try:
        info = os.stat(path)
    except OSError as exc:
        return 404, {"error": f"unreadable: {exc}"}
    key = _cache_key(info)
    with _lock:
        cached = _state["sharpness"].get(path)
    if cached and cached.get("key") == key:
        return 200, {"path": path, "sharpness": cached.get("sharpness"),
                     "blurry": cached.get("blurry"), "cached": True,
                     "computed_at": cached.get("computed_at")}
    try:
        sharpness = _sharpness_image(path)
    except (ValueError, cv2.error, OSError) as exc:
        return 422, {"error": f"cannot measure sharpness: {exc}"}
    entry = {"key": key, "sharpness": round(sharpness, 4),
             "blurry": sharpness < SHARPNESS_MIN, "computed_at": time.time()}
    with _lock:
        _state["sharpness"][path] = entry
    _mark_state_dirty()
    _maybe_save_state()  # batched — never one state.json write per photo
    return 200, {"path": path, "sharpness": entry["sharpness"],
                 "blurry": entry["blurry"], "cached": False,
                 "computed_at": entry["computed_at"], "threshold": SHARPNESS_MIN}


_POLISH_TO_EN = {
    "psarz": "dog",
    "pies": "dog",
    "plaży": "beach",
    "plaża": "beach",
    "na": "",
    "w": "",
    "i": "",
}


def _clip_search(query: str, limit: int = 10):
    """Tag-based semantic search proxy with Polish→English translation."""
    if not query:
        return []
    # normalize and translate
    tokens = []
    for raw in query.lower().split():
        tok = raw.strip(".,!?;:")
        if not tok:
            continue
        tok = _POLISH_TO_EN.get(tok, tok)
        if tok:
            tokens.append(tok)
    if not tokens:
        return []
    # score images by tag overlap
    results = []
    with _lock:
        tags_state = dict(_state["tags"])
    for path, entry in tags_state.items():
        tags = entry.get("tags", [])
        if not isinstance(tags, list):
            continue
        score = sum(1 for t in tokens if t in tags)
        if score > 0:
            results.append({"path": path, "score": score})
    # sort by score desc, then path for determinism
    results.sort(key=lambda r: (-r["score"], r["path"]))
    return results[:limit]


def _run_tag_scan(paths: list) -> None:
    started = time.time()
    try:
        _ensure_tagger()
        tags_state = _state["tags"]
        kept = computed = 0
        for position, path in enumerate(paths):
            with _lock:
                _tag_job["processed"] = position + 1
            if not os.path.isfile(path):
                continue
            try:
                info = os.stat(path)
            except OSError as exc:
                _log("warning", f"tag-scan skip {path}: {exc}")
                continue
            cached = tags_state.get(path)
            if cached and cached.get("key") == _cache_key(info):
                kept += 1
                continue
            try:
                tags = _tag_image(path)
            except (ValueError, RuntimeError, cv2.error, OSError) as exc:
                _log("warning", f"tag-scan skip {path}: {exc}")
                with _lock:
                    tags_state.pop(path, None)
                continue
            entry = {"key": _cache_key(info), "tags": tags,
                     "computed_at": time.time()}
            with _lock:
                tags_state[path] = entry
            computed += 1
            _mark_state_dirty()
            if computed % TAG_SAVE_EVERY == 0:
                _maybe_save_state(force=True)  # crash resilience: partial tag progress
            else:
                _maybe_save_state()
        # Bound the cache: forget entries whose file vanished from disk.
        # No library-list sweep here — a partial tag-scan must not wipe other
        # photos' suggestions (the face scan owns that semantic).
        with _lock:
            evicted = 0
            for path in list(tags_state):
                if not os.path.isfile(path):
                    tags_state.pop(path, None)
                    evicted += 1
        with _lock:
            _tag_job.update({
                "state": "idle", "processed": len(paths), "total": len(paths),
                "last_run_at": time.time(), "last_error": None,
                "cached": kept, "computed": computed, "evicted": evicted,
            })
        _maybe_save_state(force=True)  # flush at the end of the tag scan
        _log("info", f"tag-scan done: {len(tags_state)} tagged images, "
                     f"{computed} computed ({kept} cached, {evicted} evicted) "
                     f"in {time.time() - started:.1f}s")
    except Exception as exc:  # noqa: BLE001 — the core must see the failure
        with _lock:
            _tag_job.update({"state": "idle", "last_error": str(exc)[:300]})
        _maybe_save_state(force=True)
        _log("error", f"tag-scan failed: {exc}")


def _start_tag_scan(paths: list) -> tuple:
    with _lock:
        if _tag_job["state"] == "scanning":
            return 409, {"error": "tag scan already running"}
        clean = []
        for path in paths:
            if not isinstance(path, str) or not os.path.isabs(path):
                return 400, {"error": f"path must be absolute: {path!r}"}
            if path not in clean:
                clean.append(path)
        if len(clean) > MAX_PATHS:
            return 400, {"error": f"too many paths (max {MAX_PATHS})"}
        _tag_job.update({"state": "scanning", "processed": 0, "total": len(clean),
                         "last_error": None})
        thread = threading.Thread(target=_run_tag_scan, args=(clean,), daemon=True)
        thread.start()
        return 202, {"accepted": len(clean)}


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = f"EthosPhotosML/{TOOL_VERSION}"

    def _reply(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self, limit: int = 8 * 1024 * 1024):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if length <= 0 or length > limit:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None

    def do_GET(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        if route == "/health":
            self._reply(200, {"ok": True, "version": TOOL_VERSION,
                              "models_loaded": _detector is not None})
        elif route == "/status":
            with _lock:
                snapshot = dict(_job)
                tag_job = dict(_tag_job)
                tagged = len(_state["tags"])
                images = len(_state["images"])
                sharpness_cached = len(_state["sharpness"])
                sharpness_times: list[float] = []
                for entry in _state["sharpness"].values():
                    if not isinstance(entry, dict):
                        continue
                    stamp = entry.get("computed_at")
                    if isinstance(stamp, (int, float)):
                        sharpness_times.append(float(stamp))
            snapshot.update({
                "images": images,
                "threshold": MATCH_THRESHOLD,
                "tags": tag_job,
                "tagged_images": tagged,
                "sharpness_cached": sharpness_cached,
                "last_sharpness_at": max(sharpness_times) if sharpness_times else None,
                "models_loaded": _detector is not None and _recognizer is not None,
                "tagger_loaded": _tag_net is not None,
            })
            self._reply(200, snapshot)
        elif route == "/clusters":
            with _lock:
                clusters, face_count = _build_clusters(_state["images"])
            self._reply(200, {
                "updated_at": _job["last_run_at"],
                "image_count": len(_state["images"]),
                "face_count": face_count,
                "threshold": MATCH_THRESHOLD,
                "clusters": clusters,
            })
        elif route == "/tags":
            params = parse_qs(urlsplit(self.path).query)
            path_values = params.get("path")
            if not path_values:
                with _lock:
                    count = len(_state["tags"])
                self._reply(200, {"count": count, "model": "mobilenetv2",
                                  "topk": TAG_TOPK, "min_score": TAG_MIN_SCORE,
                                  "last_run_at": _tag_job["last_run_at"]})
                return
            path = path_values[0]
            if not os.path.isabs(path):
                self._reply(400, {"error": f"path must be absolute: {path!r}"})
                return
            status, body = _tags_for_path(path)
            self._reply(status, body)
        elif route == "/object-tags":
            params = parse_qs(urlsplit(self.path).query)
            path_values = params.get("path")
            if not path_values:
                self._reply(400, {"error": "path query parameter is required"})
                return
            path = path_values[0]
            if not os.path.isabs(path):
                self._reply(400, {"error": f"path must be absolute: {path!r}"})
                return
            status, body = _object_tags_for_path(path)
            self._reply(status, body)
        elif route == "/sharpness":
            params = parse_qs(urlsplit(self.path).query)
            path_values = params.get("path")
            if not path_values:
                self._reply(400, {"error": "path query parameter is required"})
                return
            path = path_values[0]
            if not os.path.isabs(path):
                self._reply(400, {"error": f"path must be absolute: {path!r}"})
                return
            status, body = _sharpness_for_path(path)
            self._reply(status, body)
        elif route == "/clip/search":
            params = parse_qs(urlsplit(self.path).query)
            q_vals = params.get("q")
            if not q_vals:
                self._reply(400, {"error": "query parameter 'q' is required"})
                return
            query = q_vals[0]
            limit_vals = params.get("limit")
            try:
                limit = int(limit_vals[0]) if limit_vals else 10
                if limit <= 0:
                    limit = 10
            except ValueError:
                limit = 10
            results = _clip_search(query, limit=limit)
            self._reply(200, {"query": query, "count": len(results), "results": results})
        else:
            self._reply(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        route = self.path.split("?", 1)[0]
        if route not in ("/scan", "/tag-scan"):
            self._reply(404, {"error": "not found"})
            return
        payload = self._read_json()
        if not isinstance(payload, dict) or not isinstance(payload.get("paths"), list):
            self._reply(400, {"error": "expected {\"paths\": [...]}"})
            return
        if route == "/scan":
            status, body = _start_scan(payload["paths"])
        else:
            status, body = _start_tag_scan(payload["paths"])
        self._reply(status, body)

    def log_message(self, format: str, *args) -> None:  # noqa: A002 — base signature
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    def _on_term(signum, frame):  # noqa: ARG001 — signal handler signature
        raise KeyboardInterrupt

    try:
        os.makedirs(DATA_DIR, exist_ok=True)
    except OSError as exc:
        # Degraded mode: serve without persistence rather than crash-loop.
        _log("error", f"data dir unavailable ({exc}), running in memory only")
    _load_state()
    signal.signal(signal.SIGTERM, _on_term)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True
    _log("info", f"photos-ml listening on 127.0.0.1:{PORT} "
                 f"(opencv {cv2.__version__}, data={DATA_DIR})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        _log("info", "interrupted, shutting down")
    finally:
        _maybe_save_state(force=True)  # flush any batched cache on shutdown
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
