#!/usr/bin/env python3
"""Editor assistant service tests — stdlib only, no network.

Run from the packages repo root:
    python -m unittest discover -s ethos-editor/tests -v
"""

import importlib.util
import json
import os
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVICE = os.path.join(ROOT, "server", "main.py")


def load_service(data_dir: str):
    """Import server/main.py with the state directory pointed at `data_dir`."""
    os.environ["ETHOS_PACKAGE_DATA_DIR"] = data_dir
    os.environ["ETHOS_PACKAGE_PORT"] = "0"
    spec = importlib.util.spec_from_file_location("ethos_editor_service", SERVICE)
    module = importlib.util.module_from_spec(spec)
    sys.modules["ethos_editor_service"] = module
    spec.loader.exec_module(module)
    return module


class AssistantServiceTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="ethos-editor-test-")
        self.svc = load_service(self.dir)
        self.state = self.svc.load_state()

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_seeded_providers_include_a_local_model(self):
        self.assertIn("openai", self.state["providers"])
        self.assertIn("qwen4-local", self.state["providers"])
        local = self.state["providers"]["qwen4-local"]
        self.assertTrue(local["base_url"].startswith("http://127.0.0.1:"))
        self.assertIn("kind", local)
        self.assertIn(local["kind"], self.svc.KINDS)

    def test_state_file_is_private(self):
        self.svc.save_state(self.state)
        mode = os.stat(os.path.join(self.dir, "assistant.json")).st_mode & 0o777
        self.assertEqual(mode, 0o600)

    def test_api_keys_are_masked_and_never_returned(self):
        provider = self.svc.upsert_provider(self.state, {
            "id": "custom", "label": "Custom", "kind": "openai",
            "base_url": "https://api.example.com/v1", "api_key": "sk-secret-value",
            "models": ["m1"], "default_model": "m1",
        })
        masked = self.svc.mask_provider(provider)
        self.assertTrue(masked["has_key"])
        self.assertNotIn("api_key", masked)
        self.assertNotIn("sk-secret-value", json.dumps(masked))
        self.assertTrue(masked["key_hint"].endswith("alue"))
        self.assertEqual(provider["api_key"], "sk-secret-value")

    def test_provider_validation_rejects_bad_ids_and_schemes(self):
        for payload in (
            {"id": "Bad ID", "kind": "openai", "base_url": "https://x.dev/v1"},
            {"id": "ok", "kind": "nope", "base_url": "https://x.dev/v1"},
            {"id": "ok", "kind": "openai", "base_url": "file:///etc/passwd"},
            {"id": "ok", "kind": "openai", "base_url": "not a url"},
        ):
            with self.assertRaises(ValueError):
                self.svc.upsert_provider(self.state, dict(payload))

    def test_upsert_keeps_the_stored_key_when_the_field_is_blank(self):
        self.svc.upsert_provider(self.state, {
            "id": "keep", "kind": "openai", "base_url": "https://api.example.com/v1",
            "api_key": "sk-1", "models": [], "default_model": "",
        })
        self.svc.upsert_provider(self.state, {
            "id": "keep", "kind": "openai", "base_url": "https://api.example.com/v1",
            "api_key": "", "models": ["m"], "default_model": "m",
        })
        stored = self.state["providers"]["keep"]
        self.assertEqual(stored["api_key"], "sk-1")
        self.assertEqual(stored["models"], ["m"])

    def test_scheme_guard_refuses_non_http_targets(self):
        request = self.svc.urllib.request.Request("file:///etc/passwd")
        with self.assertRaises(ValueError):
            self.svc._ensure_request(request)

    def test_stream_request_bodies_target_the_right_endpoint(self):
        """Each streamer builds its provider-specific URL and auth header."""
        seen = {}

        def fake_open(request, timeout=None):
            seen["url"] = request.full_url
            seen["auth"] = request.get_header("Authorization") or request.get_header("X-api-key")
            seen["body"] = json.loads(request.data or b"{}")
            raise OSError("stop here")

        self.svc.urllib.request.urlopen = fake_open
        provider = {
            "id": "stub", "kind": "openai", "base_url": "https://api.example.com/v1",
            "api_key": "sk-1", "models": ["m"], "default_model": "m",
        }
        opts = {"temperature": 0.2, "max_tokens": 64}
        messages = [{"role": "user", "content": "hi"}]
        cases = [
            (self.svc._openai_stream, "chat/completions"),
            (self.svc._anthropic_stream, "/v1/messages"),
            (self.svc._google_stream, ":streamGenerateContent"),
            (self.svc._ollama_stream, "/api/chat"),
        ]
        for streamer, needle in cases:
            with self.assertRaises(OSError):
                list(streamer(provider, "m", messages, "sys", opts))
            self.assertIn(needle, seen["url"], f"{streamer.__name__} hit {seen['url']}")
            self.assertTrue(seen["body"], f"{streamer.__name__} sent no body")

        seen.clear()
        with self.assertRaises(OSError):
            list(self.svc._openai_stream(provider, "m", messages, "sys", opts))
        self.assertEqual(seen["auth"], "Bearer sk-1")
        self.assertEqual(seen["body"]["stream"], True)
        self.assertEqual(seen["body"]["max_tokens"], 64)

    def test_sse_frames_are_bytes_of_json(self):
        frame = self.svc.sse({"delta": "hi"})
        self.assertTrue(frame.startswith(b"data: "))
        self.assertTrue(frame.endswith(b"\n\n"))
        self.assertEqual(json.loads(frame[6:].strip()), {"delta": "hi"})

    def test_trim_keeps_the_newest_messages(self):
        messages = [{"role": "user", "content": "x" * 1000} for _ in range(10)]
        trimmed = self.svc._trim(messages, limit=2500)
        self.assertLessEqual(len(trimmed), 10)
        self.assertIs(trimmed[-1], messages[-1])
        self.assertGreaterEqual(len(trimmed), 2)

    def test_title_is_derived_from_the_first_message(self):
        self.assertEqual(self.svc._title_for("  napisz\nprint  "), "napisz print")
        self.assertEqual(len(self.svc._title_for("x" * 200)), 61)  # 60 chars + ellipsis
        self.assertEqual(self.svc._title_for("   "), "New chat")


if __name__ == "__main__":
    unittest.main()
