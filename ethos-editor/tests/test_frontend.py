#!/usr/bin/env python3
"""Static checks for the Editor package UI — the AI chat dock and the
#57 read-only wall / image preview gating."""

import json
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "frontend", "app.js")
MANIFEST = os.path.join(ROOT, "manifest.json")
SERVICE = os.path.join(ROOT, "server", "main.py")
# #218 (P3-04c) split the editor frontend into app.js + tabs.js + find.js;
# anchors that moved with the split are asserted against all modules. #222
# (P3-04d-3) moved the AI chat dock to chat.js / chat-settings.js and
# `_termFlushPendingCommand` to terminal.js; #223 (P3-04d-4) moved the SCM
# view + auto-refresh + pro-git to scm.js / scm-git.js and the status bar /
# diff markers to editor-status.js; #224 (P3-04d-5) moved the shell/single-file
# rendering to project-shell.js and the side views to side-views.js — same
# combined-source pattern.
FRONTEND_MODULES = ("app.js", "tabs.js", "find.js", "terminal.js",
                      "shell-menus.js", "shell-palette.js", "chat.js",
                      "chat-settings.js", "scm.js", "scm-git.js",
                      "editor-status.js", "project-shell.js", "side-views.js")


def _read_frontend():
    parts = []
    for name in FRONTEND_MODULES:
        with open(os.path.join(ROOT, "frontend", name), encoding="utf-8") as handle:
            parts.append(handle.read())
    return "\n".join(parts)


class EditorChatFrontendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # #222: the chat dock lives in chat.js / chat-settings.js (and
        # `_termFlushPendingCommand` in terminal.js) — anchors are asserted
        # against all frontend modules, not app.js alone.
        cls.source = _read_frontend()
        with open(MANIFEST, encoding="utf-8") as handle:
            cls.manifest = json.load(handle)
        with open(SERVICE, encoding="utf-8") as handle:
            cls.service = handle.read()
        cls.chat = "\n".join(cls._chat_bodies())

    @classmethod
    def _chat_bodies(cls):
        """Every `_chat*`/`_initChat` function body, without the rest of the app.

        The functions sit at column 0 in app.js or indented inside the
        createChatModule/createChatSettingsModule factories (#222); the closing
        brace sits at the same indentation as the declaration (backreference).
        """
        bodies = []
        for match in re.finditer(r"^([ \t]*)(?:async )?function (_chat\w+|_initChat)\(.*?^\1\}", cls.source, re.MULTILINE | re.DOTALL):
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


class EditorLargeFileAndImagePreviewTests(unittest.TestCase):
    """#57 — read-only wall up to 20 MB and image previews for binaries."""

    @classmethod
    def setUpClass(cls):
        cls.source = _read_frontend()

    def test_two_size_limits_exist(self):
        self.assertIn("const MAX_EDIT_SIZE = 5 * 1024 * 1024;", self.source)
        self.assertIn("const MAX_VIEW_SIZE = 20 * 1024 * 1024;", self.source)

    def test_both_loaders_gate_on_the_view_wall(self):
        # Single-file mode and project tabs must both refuse above MAX_VIEW_SIZE
        # (and only there — the read-only band opens between the two limits).
        self.assertEqual(self.source.count("st.sizeBytes > MAX_VIEW_SIZE"), 2)
        self.assertNotIn("st.sizeBytes > MAX_EDIT_SIZE\n            _renderSingleError", self.source)
        self.assertEqual(self.source.count("st.readOnly = st.sizeBytes > MAX_EDIT_SIZE;"), 2)

    def test_read_only_view_and_image_preview_renderers_exist(self):
        for needle in (
            "function _isImageName(path)",
            "function _mediaUrl(path)",
            "function _renderReadOnlyView(hostEl, st)",
            "function _renderImagePreview(hostEl, path, sizeBytes, paneMode)",
        ):
            self.assertIn(needle, self.source, f"missing {needle}")

    def test_image_extensions_cover_the_ticket_list(self):
        match = re.search(r"const IMAGE_EXTS = \[([^\]]+)\];", self.source)
        if not match:
            self.fail("IMAGE_EXTS not found")
        exts = {part.strip().strip("'") for part in match.group(1).split(",")}
        self.assertLessEqual({"png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"}, exts)

    def test_media_url_uses_the_raw_endpoint_with_a_token(self):
        match = re.search(r"^function _mediaUrl\(.*?^\}", self.source, re.MULTILINE | re.DOTALL)
        if not match:
            self.fail("_mediaUrl not found")
        body = match.group(0)
        self.assertIn("/api/files/raw", body)
        self.assertIn("localStorage.getItem('token')", body)

    def test_read_only_indicator_is_in_both_status_bars(self):
        # Single-file template and the project workbench template each carry it
        # (plus one querySelector per mode toggling its visibility).
        self.assertEqual(self.source.count('data-testid="ed-readonly" hidden>'), 2)
        self.assertIn("roEl.hidden = !st.readOnly", self.source)

    def test_saving_is_impossible_in_read_only_mode(self):
        # _save lives in find.js inside createFindModule (#218) — allow the
        # factory indentation and close at the same indent (backreference).
        match = re.search(r"^([ \t]*)async function _save\(.*?^\1\}", self.source, re.MULTILINE | re.DOTALL)
        if not match:
            self.fail("_save not found")
        self.assertIn("st.readOnly", match.group(0)[:400])

    def test_binary_images_preview_and_other_binaries_keep_the_block_screen(self):
        # Both loaders: sniff → binary → image extension gets a preview, the
        # rest keep the "Binary File" screen.
        self.assertEqual(self.source.count("_renderImagePreview(content, path, st.sizeBytes, false)"), 1)
        self.assertEqual(self.source.count("_renderImagePreview(tab.el, path, st.sizeBytes, true)"), 1)
        self.assertIn('if (_isImageName(path)) {', self.source)


@unittest.skipUnless(shutil.which("node"), "node not available")
class ImageNameNodeTests(unittest.TestCase):
    def test_is_image_name_fixtures(self):
        # #224: _isImageName lives in project-shell.js now (indented inside
        # the factory) — read all modules and allow the indentation.
        source = _read_frontend()
        match = re.search(r"^([ \t]*)function _isImageName\(.*?^\1\}", source, re.MULTILINE | re.DOTALL)
        if not match:
            self.fail("_isImageName not found")
        exts = re.search(r"const IMAGE_EXTS = \[([^\]]+)\];", source)
        if not exts:
            self.fail("IMAGE_EXTS not found")
        script = (
            f"const IMAGE_EXTS = [{exts.group(1)}];\n"
            f"{match.group(0)}\n"
            "const cases = [['a.png',true],['A.JPG',true],['x.jpeg',true],['y.gif',true],"
            "['z.webp',true],['b.bmp',true],['c.svg',true],['d.txt',false],['e.py',false],"
            "['noext',false],['dir.png/file',false],['.png',false]];\n"
            "let bad = 0;\n"
            "for (const [p, want] of cases) { const got = _isImageName(p); "
            "if (got !== want) { console.error(p, got, want); bad++; } }\n"
            "process.exit(bad ? 1 : 0);\n"
        )
        result = subprocess.run(
            ["node", "-e", script], capture_output=True, text=True, timeout=30
        )
        self.assertEqual(result.returncode, 0, result.stderr)


class NativeDialogsSweepTests(unittest.TestCase):
    """#225 (P3-04d-6): no native confirm()/prompt() anywhere in the frontend.

    Every dialog goes through the EthOS modal helpers (`showConfirmModal`,
    `promptModal`, `showFormModal` — app.js, on top of `ctx.modal`). The only
    allowed occurrences of the words are the helper definitions/wrappers and
    comments.
    """

    def test_no_native_confirm_or_prompt_calls(self):
        offenders = []
        for name in FRONTEND_MODULES:
            with open(os.path.join(ROOT, "frontend", name), encoding="utf-8") as handle:
                for lineno, line in enumerate(handle, 1):
                    stripped = line.strip()
                    if stripped.startswith("//") or stripped.startswith("*"):
                        continue
                    # window.confirm/window.prompt and bare confirm(/prompt( —
                    # but not the modal wrappers (showConfirmModal/promptModal/
                    # showConfirm/showPrompt) or property names (.confirm:).
                    for match in re.finditer(r"(?<![\w.])(?:window\.)?(confirm|prompt)\s*\(", line):
                        offenders.append(f"{name}:{lineno}: {stripped[:100]}")
        self.assertEqual(offenders, [], "native dialogs remain:\n" + "\n".join(offenders))

    def test_project_shell_exports_underscored_host_names(self):
        """#225: app.js destructures _renderEditor/_openEditorForPath from the
        host after the modules join it — the #224 extraction exported them
        without the underscores and broke the whole workbench render."""
        with open(os.path.join(ROOT, "frontend", "project-shell.js"), encoding="utf-8") as handle:
            source = handle.read()
        ret = source.rsplit("return {", 1)[-1]
        self.assertIn("_renderEditor:", ret)
        self.assertIn("_openEditorForPath:", ret)

    def test_modal_helpers_exist_on_the_host(self):
        # The helpers the modules destructure must be defined in app.js and
        # joined onto the host object.
        with open(os.path.join(ROOT, "frontend", "app.js"), encoding="utf-8") as handle:
            source = handle.read()
        self.assertIn("const showConfirmModal =", source)
        self.assertIn("async function promptModal(", source)
        self.assertIn("showConfirmModal, promptModal,", source)


if __name__ == "__main__":
    unittest.main()
