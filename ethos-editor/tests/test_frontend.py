#!/usr/bin/env python3
"""Static checks for the Editor package UI — the AI chat dock."""

import json
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "frontend", "app.js")
MANIFEST = os.path.join(ROOT, "manifest.json")
SERVICE = os.path.join(ROOT, "server", "main.py")


class EditorChatFrontendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(APP, encoding="utf-8") as handle:
            cls.source = handle.read()
        with open(MANIFEST, encoding="utf-8") as handle:
            cls.manifest = json.load(handle)
        with open(SERVICE, encoding="utf-8") as handle:
            cls.service = handle.read()
        cls.chat = "\n".join(cls._chat_bodies())

    @classmethod
    def _chat_bodies(cls):
        """Every `_chat*`/`_initChat` function body, without the rest of the app."""
        bodies = []
        for match in re.finditer(r"^(?:async )?function (_chat\w+|_initChat)\(.*?^\}", cls.source, re.MULTILINE | re.DOTALL):
            bodies.append(match.group(0))
        return bodies

    def test_chat_dock_is_mounted_in_the_workbench(self):
        for needle in (
            'data-testid="ed-chat"',
            'data-testid="ed-chat-msgs"',
            'data-testid="ed-chat-input"',
            'data-testid="ed-chat-settings"',
            'data-chat="send"',
            'data-chat="stop"',
            'data-chat-provider',
            'data-chat-model',
        ):
            self.assertIn(needle, self.source, f"missing {needle}")

    def test_activity_bar_button_toggles_the_dock(self):
        self.assertIn('data-view="chat"', self.source)
        self.assertIn("if (btn.dataset.view === 'chat')", self.source)
        self.assertIn("_chatToggle(proj)", self.source)
        self.assertIn("_initChat(proj)", self.source)

    def test_chat_sends_automatic_project_context(self):
        for needle in ('data-chat="ctx-auto"', "CHAT_AUTO_SKIP", "_chatAutoContext(proj)", "/api/files?path="):
            self.assertIn(needle, self.source, f"missing {needle}")
        self.assertIn("_chatPrompt(proj, auto)", self.source)
        self.assertIn("const auto = st.auto ? await _chatAutoContext(proj)", self.source)
        self.assertIn("[tree]", self.chat)

    def test_project_root_comes_from_the_dom_not_a_missing_field(self):
        # regression: the workbench keeps the folder in data-root; proj.__root never existed
        self.assertNotIn("proj.__root", self.source)
        self.assertIn("proj.dataset.root", self.source)

    def test_chat_hands_the_prompt_to_pi_in_the_project_terminal(self):
        for needle in ('data-chat="pi"', "_chatToPi(proj)", "sess.pendingCommand", "_termFlushPendingCommand(sess)"):
            self.assertIn(needle, self.source, f"missing {needle}")
        self.assertIn("_chatShellQuote", self.source)

    def test_chat_never_uses_innerHTML(self):
        self.assertIn("_chatRenderBody", self.chat)
        self.assertNotIn("innerHTML", self.chat)

    def test_chat_streams_through_the_package_proxy_with_a_bearer_token(self):
        self.assertIn("/api/packages/ethos-editor/proxy", self.source)
        self.assertIn("text/event-stream", self.chat)
        self.assertIn("localStorage.getItem('token')", self.source)
        self.assertIn("AbortController", self.chat)

    def test_code_blocks_can_be_copied_and_inserted(self):
        self.assertIn("navigator.clipboard.writeText", self.chat)
        self.assertIn("_chatInsert(proj, code)", self.chat)
        self.assertIn("replaceSelection", self.source)

    def test_manifest_declares_the_chat_service(self):
        self.assertEqual(self.manifest["runtime"], "venv")
        self.assertEqual(self.manifest["ui"]["port"], self.manifest["python"]["port"])
        self.assertEqual(self.manifest["python"]["entry"], "server/main.py")
        paths = {f["path"] for f in self.manifest["files"]}
        self.assertIn("server/main.py", paths)
        self.assertIn("frontend/app.js", paths)
        self.assertEqual(self.manifest["healthcheck"]["path"], "/health")

    def test_service_is_stdlib_only(self):
        imports = set(re.findall(r"^import ([a-zA-Z_.]+)", self.service, re.MULTILINE))
        self.assertFalse(
            {name for name in imports if name.split(".")[0] in {"requests", "fastapi", "httpx", "aiohttp"}},
            "the assistant service must keep to the standard library",
        )
        self.assertIn('"http://', self.service, "a local provider entry is expected")


if __name__ == "__main__":
    unittest.main()
