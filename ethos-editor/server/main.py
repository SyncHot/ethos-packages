#!/usr/bin/env python3
"""EthOS Code Editor — assistant service (chat with many providers).

Runs inside the package's private virtualenv (`runtime: "venv"`) with no third
party dependencies: a stdlib HTTP server, one JSON file and an HTTPS client from
`urllib`. The core proxies `/api/packages/ethos-editor/proxy/...` to it and
stamps the caller as `X-Ethos-User`, so conversations follow the signed-in
account while API keys never leave this process.

Endpoints (all relative to the proxy root)
    GET    /health                     liveness, version, provider count
    GET    /providers                  providers with the key masked
    POST   /providers                  create or update one provider
    DELETE /providers/<id>             remove a provider
    GET    /models?provider=<id>       model ids (cache, `refresh=1` re-fetches)
    GET    /conversations              history, newest first (no message bodies)
    GET    /conversations/<id>         one conversation
    PUT    /conversations/<id>         rename {title}
    DELETE /conversations/<id>         delete
    POST   /chat                       SSE stream: deltas, then usage + done

Provider kinds: `openai` (any OpenAI-compatible base URL: OpenAI, DeepSeek,
Mistral, Groq, llama.cpp/broker, …), `anthropic`, `google`, `ollama`.

Streaming contract: every frame is `data: {json}\\n\\n`. The first frames carry
`{"delta": "text"}`, the last one `{"done": true, "usage": {...}, "message_id":
...}`; failures arrive as `{"error": "..."}` and never as a broken response, so
the panel can always show what the provider said.
"""

import json
import os
import re
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOOL_VERSION = "1.1.0"
PORT = int(os.environ.get("ETHOS_PACKAGE_PORT", "8107"))
STATE_DIR = os.environ.get("ETHOS_PACKAGE_DATA_DIR") or os.getcwd()
STORE_FILE = os.path.join(STATE_DIR, "assistant.json")
MAX_BODY = 1024 * 1024
HTTP_TIMEOUT = 600
MAX_CONTEXT_CHARS = 200_000

# ThreadingHTTPServer serves every request on its own thread; the store is a
# single JSON file, so every load-modify-save sequence holds this lock (same
# pattern as ethos-sticky-notes/server/main.py). Never hold it across the SSE
# stream in `_chat` — only around the final merge-save.
_LOCK = threading.RLock()

KINDS = ("openai", "anthropic", "google", "ollama")

DEFAULT_PROVIDERS = [
    {
        "id": "qwen4",
        "label": "Qwen4 (EthOS LLM)",
        "kind": "openai",
        # The LLM box's broker: it listens on the LAN and fronts llama-server
        # (which itself only binds 127.0.0.1 on that host).
        "base_url": "http://192.168.50.119:8080/v1",
        "api_key": "",
        "models": ["qwen4-35b-a3b"],
        "default_model": "qwen4-35b-a3b",
    },
    {
        "id": "ollama-local",
        "label": "Ollama (this NAS)",
        "kind": "ollama",
        "base_url": "http://127.0.0.1:11434",
        "api_key": "",
        "models": [],
    },
    {
        "id": "openai",
        "label": "OpenAI",
        "kind": "openai",
        "base_url": "https://api.openai.com/v1",
        "api_key": "",
        "models": ["gpt-5.4", "gpt-5.4-mini", "gpt-4o-mini"],
    },
    {
        "id": "anthropic",
        "label": "Anthropic",
        "kind": "anthropic",
        "base_url": "https://api.anthropic.com",
        "api_key": "",
        "models": ["claude-sonnet-5-5", "claude-haiku-4-5"],
    },
    {
        "id": "google",
        "label": "Google Gemini",
        "kind": "google",
        "base_url": "https://generativelanguage.googleapis.com",
        "api_key": "",
        "models": ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
    },
    {
        "id": "deepseek",
        "label": "DeepSeek",
        "kind": "openai",
        "base_url": "https://api.deepseek.com/v1",
        "api_key": "",
        "models": ["deepseek-chat", "deepseek-reasoner"],
    },
    {
        "id": "mistral",
        "label": "Mistral",
        "kind": "openai",
        "base_url": "https://api.mistral.ai/v1",
        "api_key": "",
        "models": ["mistral-large-latest"],
    },
]

DEFAULT_SYSTEM = (
    "You are the assistant inside the EthOS Code Editor. Answer in the language the "
    "user writes in. When you propose code, put it in a fenced block with the language tag "
    "so the editor can insert it. Be concise; prefer a patch over an essay."
)


# ── Store ───────────────────────────────────────────────────────────────────


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _empty_state() -> dict:
    return {"version": 1, "providers": {}, "conversations": {}, "settings": {"system": DEFAULT_SYSTEM}}


def _seed(state: dict) -> dict:
    for entry in DEFAULT_PROVIDERS:
        if entry["id"] not in state["providers"]:
            state["providers"][entry["id"]] = dict(entry)
    state["settings"].setdefault("system", DEFAULT_SYSTEM)
    return state


def _quarantine_corrupt(reason: str) -> None:
    """Move an unreadable store aside instead of silently discarding its data.

    Pattern: ethos-books/server/main.py:_load, vmm/server/store.py:read — the
    broken file is kept for inspection and the failure is reported, never
    swallowed into a silent reseed.
    """
    broken = f"{STORE_FILE}.corrupt-{int(time.time())}-{uuid.uuid4().hex[:8]}"
    try:
        os.replace(STORE_FILE, broken)
        print(
            f"assistant: {os.path.basename(STORE_FILE)} quarantined as "
            f"{os.path.basename(broken)} ({reason})",
            flush=True,
        )
    except OSError as exc:
        print(f"assistant: cannot quarantine {STORE_FILE} ({reason}): {exc}", flush=True)


def load_state() -> dict:
    try:
        with open(STORE_FILE, encoding="utf-8") as fh:
            state = json.load(fh)
    except FileNotFoundError:
        return _seed(_empty_state())
    except (OSError, ValueError) as exc:
        _quarantine_corrupt(f"unreadable: {exc}")
        return _seed(_empty_state())
    if not isinstance(state, dict):
        _quarantine_corrupt("not a JSON object")
        return _seed(_empty_state())
    state.setdefault("providers", {})
    state.setdefault("conversations", {})
    state.setdefault("settings", {})
    return _seed(state)


def save_state(state: dict) -> None:
    """Atomically persist the store.

    The temp file name is unique per call (mkstemp, 0600) so concurrent writers
    can never interleave into one shared `.tmp`; `os.replace` then swaps it in
    atomically. OSError propagates — handlers turn it into a 500 JSON error.
    """
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=STATE_DIR, prefix=".assistant.json.", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(state, fh, ensure_ascii=False)
            os.replace(tmp, STORE_FILE)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
    except OSError as exc:
        print(f"assistant: cannot write {STORE_FILE}: {exc}", flush=True)
        raise


# ── Providers ───────────────────────────────────────────────────────────────


def mask_provider(provider: dict) -> dict:
    """Never hand the key back: the UI only needs to know whether one is set."""
    key = str(provider.get("api_key") or "")
    return {
        "id": provider.get("id"),
        "label": provider.get("label") or provider.get("id"),
        "kind": provider.get("kind") or "openai",
        "base_url": provider.get("base_url") or "",
        "models": list(provider.get("models") or []),
        "default_model": provider.get("default_model") or "",
        "has_key": bool(key),
        "key_hint": (key[:4] + "…" + key[-4:]) if len(key) >= 12 else ("set" if key else ""),
    }


def upsert_provider(state: dict, payload: dict) -> dict:
    pid = str(payload.get("id") or "").strip()
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{1,48}", pid):
        raise ValueError("provider id must be 2-49 characters: a-z 0-9 . _ -")
    kind = str(payload.get("kind") or "openai").strip()
    if kind not in KINDS:
        raise ValueError(f"unknown provider kind {kind!r}")
    base = str(payload.get("base_url") or "").strip()
    if base and not re.match(r"^https?://", base):
        raise ValueError("base_url must start with http:// or https://")
    current = state["providers"].get(pid) or {}
    provider = {
        "id": pid,
        "label": str(payload.get("label") or current.get("label") or pid)[:80],
        "kind": kind,
        "base_url": base or current.get("base_url", ""),
        "api_key": current.get("api_key", ""),
        "models": [str(m)[:120] for m in (payload.get("models") or current.get("models") or []) if str(m).strip()],
        "default_model": str(payload.get("default_model") or current.get("default_model") or "")[:120],
    }
    if payload.get("clear_key"):
        provider["api_key"] = ""
    elif str(payload.get("api_key") or "").strip():
        provider["api_key"] = str(payload["api_key"]).strip()
    if not provider["default_model"] and provider["models"]:
        provider["default_model"] = provider["models"][0]
    state["providers"][pid] = provider
    return provider


def _headers(provider: dict) -> dict[str, str]:
    key = str(provider.get("api_key") or "")
    kind = provider.get("kind")
    if kind == "anthropic":
        head = {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }
    elif kind == "google":
        head = {"content-type": "application/json"}
    elif kind == "ollama":
        head = {"content-type": "application/json"}
    else:
        head = {"content-type": "application/json"}
        if key:
            head["authorization"] = f"Bearer {key}"
    return {k: v for k, v in head.items() if v or k == "content-type"}


def _base(provider: dict) -> str:
    return str(provider.get("base_url") or "").rstrip("/")


def discover_models(provider: dict) -> list[str]:
    """Ask the provider for its catalogue; fall back to what the user typed."""
    kind = provider.get("kind")
    base = _base(provider)
    try:
        if kind == "openai":
            data = _json_request(f"{base}/models", provider, method="GET")
            items = data.get("data") if isinstance(data, dict) else None
            models = [str(it.get("id")) for it in (items or []) if isinstance(it, dict) and it.get("id")]
        elif kind == "ollama":
            data = _json_request(f"{base}/api/tags", provider, method="GET")
            models = [str(it.get("name")) for it in (data.get("models") or []) if isinstance(it, dict) and it.get("name")]
        elif kind == "google":
            key = urllib.parse.quote(str(provider.get("api_key") or ""), safe="")
            data = _json_request(f"{base}/v1beta/models?key={key}", provider, method="GET")
            models = [
                str(it.get("name", "")).removeprefix("models/")
                for it in (data.get("models") or [])
                if isinstance(it, dict) and "generateContent" in (it.get("supportedGenerationMethods") or [])
            ]
        else:  # anthropic has no public catalogue endpoint
            return list(provider.get("models") or [])
    except (OSError, ValueError, urllib.error.URLError) as exc:
        print(f"assistant: model discovery for {provider.get('id')} failed: {exc}", flush=True)
        return list(provider.get("models") or [])
    cleaned = sorted({m for m in models if m})
    return cleaned or list(provider.get("models") or [])


def _ensure_request(req: urllib.request.Request) -> urllib.request.Request:
    """Refuse anything but http(s) before the socket layer sees it.

    `urllib` happily speaks `file://`, and provider base URLs are user input,
    so the scheme is pinned here instead of relying on form validation alone.
    """
    scheme = urllib.parse.urlparse(req.full_url).scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError(f"refusing to fetch a non-http(s) URL (scheme {scheme!r})")
    return req


def _json_request(url: str, provider: dict, method: str = "GET", payload: dict | None = None) -> dict:
    body = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=body, headers=_headers(provider), method=method)
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
    with urllib.request.urlopen(_ensure_request(req), timeout=60) as resp:
        raw = resp.read(4 * 1024 * 1024)
    try:
        return json.loads(raw or b"{}")
    except ValueError as exc:
        raise ValueError(f"{url} did not answer with JSON: {exc}") from None


# ── Chat streaming ──────────────────────────────────────────────────────────


def _trim(messages: list[dict], limit: int = MAX_CONTEXT_CHARS) -> list[dict]:
    """Keep the newest turns that still fit; the system prompt is separate."""
    kept: list[dict] = []
    used = 0
    for message in reversed(messages):
        size = len(str(message.get("content") or ""))
        if kept and used + size > limit:
            break
        used += size
        kept.append(message)
    kept.reverse()
    return kept


def _openai_stream(provider: dict, model: str, messages: list[dict], system: str, opts: dict):
    payload = {
        "model": model,
        "messages": ([{"role": "system", "content": system}] if system else []) + messages,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    for key, value in opts.items():
        if value not in (None, ""):
            payload[key] = value
    req = urllib.request.Request(
        f"{_base(provider)}/chat/completions",
        data=json.dumps(payload).encode(),
        headers=_headers(provider),
        method="POST",
    )
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
    with urllib.request.urlopen(_ensure_request(req), timeout=HTTP_TIMEOUT) as resp:
        for raw in resp:
            line = raw.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            chunk = line[5:].strip()
            if chunk == "[DONE]":
                return
            try:
                event = json.loads(chunk)
            except ValueError:
                continue
            if isinstance(event.get("usage"), dict):
                yield ("usage", event["usage"])
            for choice in event.get("choices") or []:
                delta = choice.get("delta") or {}
                text = delta.get("content")
                if text:
                    yield ("delta", text)


def _anthropic_stream(provider: dict, model: str, messages: list[dict], system: str, opts: dict):
    payload = {
        "model": model,
        "max_tokens": int(opts.get("max_tokens") or 4096),
        "messages": messages,
        "stream": True,
    }
    if system:
        payload["system"] = system
    if opts.get("temperature") is not None:
        payload["temperature"] = float(opts["temperature"])
    req = urllib.request.Request(
        f"{_base(provider)}/v1/messages",
        data=json.dumps(payload).encode(),
        headers=_headers(provider),
        method="POST",
    )
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
    with urllib.request.urlopen(_ensure_request(req), timeout=HTTP_TIMEOUT) as resp:
        for raw in resp:
            line = raw.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            try:
                event = json.loads(line[5:].strip())
            except ValueError:
                continue
            if event.get("type") == "content_block_delta":
                text = (event.get("delta") or {}).get("text")
                if text:
                    yield ("delta", text)
            elif event.get("type") == "message_delta":
                usage = event.get("usage") or {}
                if usage:
                    yield ("usage", usage)


def _google_stream(provider: dict, model: str, messages: list[dict], system: str, opts: dict):
    key = urllib.parse.quote(str(provider.get("api_key") or ""), safe="")
    contents = [
        {"role": "model" if m.get("role") == "assistant" else "user", "parts": [{"text": str(m.get("content") or "")}]}
        for m in messages
    ]
    payload: dict = {"contents": contents}
    if system:
        payload["systemInstruction"] = {"parts": [{"text": system}]}
    generation: dict = {}
    if opts.get("temperature") is not None:
        generation["temperature"] = float(opts["temperature"])
    if opts.get("max_tokens"):
        generation["maxOutputTokens"] = int(opts["max_tokens"])
    if generation:
        payload["generationConfig"] = generation
    url = f"{_base(provider)}/v1beta/models/{urllib.parse.quote(model, safe='')}:streamGenerateContent?alt=sse&key={key}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=_headers(provider), method="POST")
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
    with urllib.request.urlopen(_ensure_request(req), timeout=HTTP_TIMEOUT) as resp:
        for raw in resp:
            line = raw.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            try:
                event = json.loads(line[5:].strip())
            except ValueError:
                continue
            for candidate in event.get("candidates") or []:
                for part in (candidate.get("content") or {}).get("parts") or []:
                    if part.get("text"):
                        yield ("delta", part["text"])
            meta = event.get("usageMetadata")
            if isinstance(meta, dict):
                yield (
                    "usage",
                    {
                        "input_tokens": meta.get("promptTokenCount"),
                        "output_tokens": meta.get("candidatesTokenCount"),
                    },
                )


def _ollama_stream(provider: dict, model: str, messages: list[dict], system: str, opts: dict):
    payload = {
        "model": model,
        "messages": ([{"role": "system", "content": system}] if system else []) + messages,
        "stream": True,
    }
    if opts.get("temperature") is not None:
        payload["options"] = {"temperature": float(opts["temperature"])}
    req = urllib.request.Request(
        f"{_base(provider)}/api/chat",
        data=json.dumps(payload).encode(),
        headers=_headers(provider),
        method="POST",
    )
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
    with urllib.request.urlopen(_ensure_request(req), timeout=HTTP_TIMEOUT) as resp:
        for raw in resp:
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            try:
                event = json.loads(line)
            except ValueError:
                continue
            text = (event.get("message") or {}).get("content")
            if text:
                yield ("delta", text)
            if event.get("done"):
                yield (
                    "usage",
                    {
                        "input_tokens": event.get("prompt_eval_count"),
                        "output_tokens": event.get("eval_count"),
                    },
                )
                return


STREAMERS = {
    "openai": _openai_stream,
    "anthropic": _anthropic_stream,
    "google": _google_stream,
    "ollama": _ollama_stream,
}


def sse(payload: dict) -> bytes:
    return ("data: " + json.dumps(payload, ensure_ascii=False) + "\n\n").encode()


# ── HTTP ────────────────────────────────────────────────────────────────────


def _title_for(text: str) -> str:
    flat = " ".join(str(text or "").split())
    return (flat[:60] + "…") if len(flat) > 60 else (flat or "New chat")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = f"ethos-editor-assistant/{TOOL_VERSION}"

    def log_message(self, format, *args):  # noqa: A002 - stdlib signature
        sys.stdout.write("%s - %s\n" % (self.address_string(), format % args))

    # -- plumbing ----------------------------------------------------------
    def _save(self, state: dict) -> bool:
        """Persist state; an OSError becomes a 500 JSON error, never a broken
        response (module docstring contract). Returns False when the client was
        already answered with the error."""
        try:
            save_state(state)
        except OSError as exc:
            print(f"assistant: cannot save {STORE_FILE}: {exc}", flush=True)
            self._json(500, {"error": f"cannot save state: {exc}"})
            return False
        return True

    def _json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("content-length") or 0)
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ValueError("request body is too large")
        try:
            data = json.loads(self.rfile.read(length) or b"{}")
        except ValueError as exc:
            raise ValueError(f"invalid JSON body: {exc}") from None
        return data if isinstance(data, dict) else {}

    def _user(self) -> str:
        return str(self.headers.get("X-Ethos-User") or "unknown")[:64]

    def _parts(self) -> list[str]:
        path = urllib.parse.urlparse(self.path)
        return [p for p in path.path.split("/") if p]

    def _query(self) -> dict:
        return dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))

    # -- routes ------------------------------------------------------------
    def do_GET(self):  # noqa: N802 - stdlib
        parts, query = self._parts(), self._query()
        state = load_state()
        if parts == ["health"]:
            self._json(200, {"ok": True, "version": TOOL_VERSION, "providers": len(state["providers"])})
            return
        if parts == ["providers"]:
            self._json(
                200,
                {
                    "providers": [mask_provider(p) for p in state["providers"].values()],
                    "system": state["settings"].get("system", DEFAULT_SYSTEM),
                    "kinds": list(KINDS),
                },
            )
            return
        if parts == ["models"]:
            pid = str(query.get("provider") or "")
            provider = state["providers"].get(pid)
            if not provider:
                self._json(404, {"detail": f"unknown provider {pid!r}"})
                return
            models = discover_models(provider) if query.get("refresh") else list(provider.get("models") or [])
            if models != provider.get("models") and query.get("refresh"):
                with _LOCK:
                    fresh = load_state()
                    fresh_provider = fresh["providers"].get(pid)
                    if fresh_provider is not None:
                        fresh_provider["models"] = models
                        self._save(fresh)
            self._json(200, {"models": models})
            return
        if parts == ["conversations"]:
            items = sorted(state["conversations"].values(), key=lambda c: c.get("updated", ""), reverse=True)
            self._json(
                200,
                {
                    "conversations": [
                        {
                            "id": c.get("id"),
                            "title": c.get("title"),
                            "provider": c.get("provider"),
                            "model": c.get("model"),
                            "updated": c.get("updated"),
                            "messages": len(c.get("messages") or []),
                        }
                        for c in items[:100]
                    ]
                },
            )
            return
        if len(parts) == 2 and parts[0] == "conversations":
            convo = state["conversations"].get(parts[1])
            if not convo:
                self._json(404, {"detail": "conversation not found"})
                return
            self._json(200, convo)
            return
        self._json(404, {"detail": "not found"})

    def do_POST(self):  # noqa: N802 - stdlib
        parts = self._parts()
        try:
            payload = self._read_json()
        except ValueError as exc:
            self._json(400, {"detail": str(exc)})
            return
        if parts == ["providers"]:
            try:
                with _LOCK:
                    state = load_state()
                    provider = upsert_provider(state, payload)
                    saved = self._save(state)
            except ValueError as exc:
                self._json(400, {"detail": str(exc)})
                return
            if not saved:
                return
            self._json(200, {"provider": mask_provider(provider)})
            return
        if parts == ["chat"]:
            self._chat(payload)
            return
        self._json(404, {"detail": "not found"})

    def do_PUT(self):  # noqa: N802 - stdlib
        parts = self._parts()
        try:
            payload = self._read_json()
        except ValueError as exc:
            self._json(400, {"detail": str(exc)})
            return
        with _LOCK:
            state = load_state()
            if parts == ["settings"]:
                settings = state.setdefault("settings", {})
                if isinstance(payload.get("system"), str):
                    settings["system"] = payload["system"][:8000]
                if self._save(state):
                    self._json(200, {"settings": settings})
                return
            if len(parts) == 2 and parts[0] == "conversations":
                convo = state["conversations"].get(parts[1])
                if not convo:
                    self._json(404, {"detail": "conversation not found"})
                    return
                if isinstance(payload.get("title"), str) and payload["title"].strip():
                    convo["title"] = payload["title"].strip()[:120]
                    convo["updated"] = _now()
                    if self._save(state):
                        self._json(200, {"conversation": convo})
                    return
                self._json(200, {"conversation": convo})
                return
        self._json(404, {"detail": "not found"})

    def do_DELETE(self):  # noqa: N802 - stdlib
        parts = self._parts()
        with _LOCK:
            state = load_state()
            if len(parts) == 2 and parts[0] == "providers":
                if parts[1] not in state["providers"]:
                    self._json(404, {"detail": f"unknown provider {parts[1]!r}"})
                    return
                state["providers"].pop(parts[1], None)
                if self._save(state):
                    self._json(200, {"ok": True})
                return
            if len(parts) == 2 and parts[0] == "conversations":
                state["conversations"].pop(parts[1], None)
                if self._save(state):
                    self._json(200, {"ok": True})
                return
        self._json(404, {"detail": "not found"})

    # -- the stream --------------------------------------------------------
    def _chat(self, payload: dict) -> None:
        state = load_state()
        pid = str(payload.get("provider") or "")
        provider = state["providers"].get(pid)
        if not provider:
            self._json(404, {"detail": f"unknown provider {pid!r}"})
            return
        model = str(payload.get("model") or provider.get("default_model") or "")
        if not model:
            self._json(400, {"detail": "no model selected"})
            return
        kinds = STREAMERS.get(str(provider.get("kind")))
        if not kinds:
            self._json(400, {"detail": f"provider kind {provider.get('kind')!r} cannot stream"})
            return
        incoming = payload.get("messages")
        if not isinstance(incoming, list):
            self._json(400, {"detail": "messages must be a list"})
            return
        messages = [
            {"role": str(m.get("role")), "content": str(m.get("content") or "")}
            for m in incoming
            if isinstance(m, dict) and m.get("role") in ("user", "assistant")
        ]
        if not messages:
            self._json(400, {"detail": "empty conversation"})
            return
        messages = _trim(messages)
        system = str(payload.get("system") or state["settings"].get("system") or DEFAULT_SYSTEM)
        opts = {
            "temperature": payload.get("temperature"),
            "max_tokens": payload.get("max_tokens"),
        }

        convo_id = str(payload.get("conversation_id") or "")
        convo = state["conversations"].get(convo_id)
        if convo is None:
            convo_id = uuid.uuid4().hex[:16]
            convo = {
                "id": convo_id,
                "title": _title_for(str(messages[-1].get("content") or "")),
                "provider": pid,
                "model": model,
                "created": _now(),
                "updated": _now(),
                "messages": [],
            }
            state["conversations"][convo_id] = convo

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True

        collected: list[str] = []
        usage: dict = {}
        started = time.time()
        try:
            self.wfile.write(sse({"conversation_id": convo_id, "title": convo["title"]}))
            for kind, value in kinds(provider, model, messages, system, opts):
                if kind == "delta":
                    collected.append(str(value))
                    self.wfile.write(sse({"delta": value}))
                elif kind == "usage":
                    usage = {k: v for k, v in (value or {}).items() if v is not None}
            answer = "".join(collected)
            elapsed = round(time.time() - started, 2)
            # Merge into a fresh snapshot under the lock: the stream above ran
            # without holding it, so concurrent requests may have saved since.
            with _LOCK:
                fresh = load_state()
                target = fresh["conversations"].get(convo_id) or convo
                fresh["conversations"][convo_id] = target
                target["messages"] = (target.get("messages") or []) + [
                    {"role": "user", "content": messages[-1]["content"], "ts": _now()},
                    {
                        "role": "assistant",
                        "content": answer,
                        "ts": _now(),
                        "usage": usage,
                        "seconds": elapsed,
                        "model": model,
                        "provider": pid,
                    },
                ]
                target["provider"] = pid
                target["model"] = model
                target["updated"] = _now()
                save_state(fresh)
            self.wfile.write(
                sse(
                    {
                        "done": True,
                        "conversation_id": convo_id,
                        "usage": usage,
                        "seconds": elapsed,
                        "chars": len(answer),
                    }
                )
            )
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = exc.read(4000).decode("utf-8", "replace")
            except OSError:
                detail = str(exc)
            print(f"assistant: {pid}/{model} HTTP {exc.code}: {detail[:400]}", flush=True)
            self.wfile.write(sse({"error": f"provider answered {exc.code}: {detail[:600] or 'no detail'}"}))
        except (OSError, ValueError, urllib.error.URLError) as exc:
            print(f"assistant: {pid}/{model} failed: {exc}", flush=True)
            self.wfile.write(sse({"error": f"{type(exc).__name__}: {exc}"}))
        finally:
            try:
                self.wfile.flush()
            except OSError:
                pass


def main() -> int:
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
    except OSError as exc:
        print(f"assistant: cannot create state dir {STATE_DIR}: {exc}", flush=True)
        return 1
    if not os.path.exists(STORE_FILE):
        save_state(load_state())  # materialise the seed so the file is 0600 from the start
    else:
        try:
            os.chmod(STORE_FILE, 0o600)
        except OSError as exc:
            print(f"assistant: cannot tighten {STORE_FILE}: {exc}", flush=True)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"ethos-editor assistant {TOOL_VERSION} on 127.0.0.1:{PORT} (state {STORE_FILE})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
