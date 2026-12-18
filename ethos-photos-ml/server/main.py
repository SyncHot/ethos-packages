#!/usr/bin/env python3
"""EthOS Photos ML — face clustering engine.

Runs inside the package's private virtualenv (manifest `runtime: "venv"`).
The EthOS core supplies explicit image paths (it enforces privacy exclusions
before calling — this service only ever sees what it is given) and gets back
face clusters with one representative photo per cluster.

Pipeline: YuNet face detection -> SFace embeddings -> deterministic
average-linkage clustering over cosine similarity. Both models are ONNX files
shipped with the package; OpenCV's DNN module runs them, so no onnxruntime is
needed. Re-runs are incremental: unchanged images (same mtime+size) reuse the
embeddings cached in ETHOS_PACKAGE_DATA_DIR/state.json.

Endpoints (loopback only, called by the core through package_client.py)
    GET  /health            {"ok": true, ...}
    POST /scan  {paths}     start/refresh the analysis job (202 accepted)
    GET  /status            {"state", "processed", "total", ...}
    GET  /clusters          {"clusters": [{id, representative, size, members}], ...}

Environment
    ETHOS_PACKAGE_PORT      listen port (default 8101)
    ETHOS_PACKAGE_DATA_DIR  private state directory (required by the supervisor)
    PHOTOS_ML_MATCH_THRESHOLD   cosine-similarity merge threshold (default 0.40)
    PHOTOS_ML_MAX_PATHS     max image paths per scan (default 20000)
"""

import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOOL_VERSION = "1.0.0"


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


PORT = int(_env_number("ETHOS_PACKAGE_PORT", 8101))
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

import cv2  # noqa: E402  # type: ignore  (package venv only — host has no cv2)
import numpy as np  # noqa: E402

_lock = threading.Lock()
_state = {"version": 1, "images": {}}  # path -> {mtime, size, faces: [[emb], ...]}
_job = {"state": "idle", "processed": 0, "total": 0, "last_run_at": None,
        "last_error": None}
_detector = None
_recognizer = None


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

def _load_state() -> None:
    global _state
    try:
        with open(STATE_PATH, encoding="utf-8") as handle:
            loaded = json.load(handle)
        if isinstance(loaded, dict) and isinstance(loaded.get("images"), dict):
            _state = {"version": 1, "images": loaded["images"]}
            _log("info", f"state loaded ({len(_state['images'])} images)")
    except FileNotFoundError:
        _log("info", "no state yet, starting fresh")
    except (ValueError, OSError) as exc:
        _log("warning", f"state unreadable, starting fresh: {exc}")


def _save_state() -> bool:
    """Persist state atomically; returns False when the disk is unavailable."""
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = STATE_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(_state, handle)
        os.replace(tmp, STATE_PATH)
        return True
    except OSError as exc:
        _log("error", f"state save failed (continuing in memory): {exc}")
        return False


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
        # sweep: forget paths that vanished from disk or from the library list,
        # then cluster under the same lock so readers never see a half-updated set
        with _lock:
            for path in list(images):
                if path not in seen or not os.path.isfile(path):
                    images.pop(path, None)
            clusters, face_count = _build_clusters(images)
        _save_state()
        with _lock:
            _job.update({
                "state": "idle", "processed": len(paths), "total": len(paths),
                "last_run_at": time.time(), "last_error": None,
                "cached": kept,
            })
        _log("info", f"scan done: {len(images)} images, {face_count} faces, "
                     f"{len(clusters)} clusters in {time.time() - started:.1f}s "
                     f"({kept} cached)")
    except Exception as exc:  # noqa: BLE001 — the core must see the failure
        with _lock:
            _job.update({"state": "idle", "last_error": str(exc)[:300]})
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
            snapshot.update({
                "images": len(_state["images"]),
                "threshold": MATCH_THRESHOLD,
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
        else:
            self._reply(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802 — BaseHTTPRequestHandler API
        if self.path.split("?", 1)[0] != "/scan":
            self._reply(404, {"error": "not found"})
            return
        payload = self._read_json()
        if not isinstance(payload, dict) or not isinstance(payload.get("paths"), list):
            self._reply(400, {"error": "expected {\"paths\": [...]}"})
            return
        status, body = _start_scan(payload["paths"])
        self._reply(status, body)

    def log_message(self, format: str, *args) -> None:  # noqa: A002 — base signature
        print(f"{self.address_string()} {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
    except OSError as exc:
        # Degraded mode: serve without persistence rather than crash-loop.
        _log("error", f"data dir unavailable ({exc}), running in memory only")
    _load_state()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True
    _log("info", f"photos-ml listening on 127.0.0.1:{PORT} "
                 f"(opencv {cv2.__version__}, data={DATA_DIR})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        _log("info", "interrupted, shutting down")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
