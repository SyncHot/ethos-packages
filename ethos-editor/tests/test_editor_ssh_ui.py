#!/usr/bin/env python3
"""Static + node-logic checks for the #305 SSH host panel UI: the welcome-screen
host dropdown (fed by /api/editor/ssh/hosts), the «Connect» test banner (server
version or a readable error), the read-only project list with marker badges and
the add/remove-host dialogs on the shared EthOS modal. Secrets must never be
rendered back — the host list only ever shows name/user@host:port."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND = os.path.join(ROOT, "frontend")
# Same concatenation strategy as test_editor_ux.py: anchors are asserted against
# all modules so they keep working no matter which module holds a function.
FRONTEND_MODULES = ("app.js", "tabs.js", "find.js", "terminal.js",
                      "shell-menus.js", "shell-palette.js", "chat.js",
                      "chat-settings.js", "scm.js", "scm-git.js",
                      "editor-status.js", "project-shell.js", "side-views.js")


def _read_app():
    parts = []
    for name in FRONTEND_MODULES:
        with open(os.path.join(FRONTEND, name), encoding="utf-8") as handle:
            parts.append(handle.read())
    return "\n".join(parts)


def _body(source, name):
    # Functions live indented inside the createProjectShellModule factory; the
    # closing brace sits at the same indentation as the declaration.
    match = re.search(rf"^([ \t]*)(?:async )?function {name}\(.*?^\1\}}", source, re.MULTILINE | re.DOTALL)
    if match is None:
        raise AssertionError(f"{name} not found in the frontend modules")
    return match.group(0)


class SshPanelMarkupTests(unittest.TestCase):
    def setUp(self):
        self.source = _read_app()

    def test_welcome_screen_carries_the_ssh_panel(self):
        welcome = _body(self.source, "_renderWelcome")
        self.assertIn('data-testid="ed-ssh-panel"', welcome)
        self.assertIn('data-testid="ed-ssh-host"', welcome)
        self.assertIn('data-testid="ed-ssh-connect"', welcome)
        self.assertIn('data-testid="ed-ssh-add"', welcome)
        self.assertIn('data-testid="ed-ssh-remove"', welcome)
        self.assertIn('data-testid="ed-ssh-banner"', welcome)
        self.assertIn('data-testid="ed-ssh-projects"', welcome)
        # The panel is wired on every welcome render, before the recents fetch
        # (which can return early when there are no recents).
        self.assertIn("_initSshPanel(content);", welcome)

    def test_accessibility_anchors_present(self):
        welcome = _body(self.source, "_renderWelcome")
        # Banner must be live region for error messages
        self.assertIn('aria-live="polite"', welcome)
        # Directory input must have an accessible label
        self.assertIn('aria-label="Project directory"', welcome)
        # Project rows are focusable and keyboard operable
        render = _body(self.source, "_sshRenderProjects")
        self.assertIn('row.tabIndex = 0', render)
        self.assertIn("row.setAttribute('role','button')", render)
        self.assertIn('onkeydown', render)

    def test_host_list_is_fed_by_the_ssh_hosts_endpoint(self):
        body = _body(self.source, "_initSshPanel")
        self.assertIn("apiFetch('/api/editor/ssh/hosts')", body)
        # Options are built through the pure label helper — never raw fields.
        self.assertIn("_sshHostLabel(h)", body)
        self.assertIn("opt.value = h.id", body)

    def test_connect_runs_the_connection_test_and_shows_banner_or_error(self):
        body = _body(self.source, "_initSshPanel")
        self.assertIn("/test`, { method: 'POST' }", body)
        # Success: banner + server version; failure: readable detail, never a crash.
        self.assertIn("data.server_version", body)
        self.assertIn("setBanner('ok'", body)
        self.assertIn("_sshErrorText(e)", body)
        self.assertIn("setBanner('lost'", body)
        self.assertIn("Connection lost — retry", body)
        # The project browser only unlocks after a successful test.
        self.assertIn("projectsBox.hidden = false;", body)

    def test_project_list_is_read_only_with_marker_badges(self):
        browse = _body(self.source, "_initSshPanel")
        self.assertIn("/projects?path=", browse)
        render = _body(self.source, "_sshRenderProjects")
        self.assertIn("_sshProjectBadges(entry)", render)
        self.assertIn('b.dataset.marker = m', render)
        # Selecting a project opens the read-only panel view.
        self.assertIn("_renderRemoteProject(content, host, entry)", render)

    def test_remote_project_view_is_read_only(self):
        body = _body(self.source, "_renderRemoteProject")
        self.assertIn('data-testid="ed-remote-project"', body)
        self.assertIn('data-testid="ed-remote-readonly"', body)
        # Stale read-only note removed; new hint for editing.
        self.assertIn("Kliknij plik, aby edytować; Save / Ctrl+S", body)
        self.assertNotIn("Read-only preview — remote file browsing and editing arrive in a later step (ethos-nas#524).", body)
        # Editing affordances now present for files ≤ MAX_EDIT_SIZE.
        self.assertIn("MAX_EDIT_SIZE", body)
        self.assertIn("_mountEditor", body)
        self.assertIn("dataset.editorDirty", body)
        self.assertIn("method: 'PUT'", body)  # save endpoint
        self.assertIn("/api/editor/ssh/hosts/", body)  # save endpoint
        # Save contract: path in query, expected_mtime in body.
        self.assertIn("?path=${encodeURIComponent(child.path)}", body)
        self.assertIn("expected_mtime: st.mtime", body)
        self.assertIn("File Changed on Remote", body)  # conflict dialog
        self.assertIn("dataset.testid = 'ed-conflict-reload'", body)
        self.assertIn("dataset.testid = 'ed-conflict-overwrite'", body)
        self.assertIn("dataset.testid = 'ed-conflict-cancel'", body)
        # Back returns to the welcome screen (which re-mounts the SSH panel).
        self.assertIn('data-testid="ed-remote-back"', body)
        self.assertIn("_renderWelcome(content)", body)

    def test_add_and_remove_reuse_the_shared_ethos_modal(self):
        body = _body(self.source, "_initSshPanel")
        # Add: shared form modal with inline errors; the secret fields post once.
        self.assertIn("showFormModal({", body)
        self.assertIn('name="private_key"', body)
        self.assertIn('name="password"', body)
        self.assertIn('type="password"', body)
        self.assertIn("apiFetch('/api/editor/ssh/hosts', {", body)
        self.assertIn("method: 'POST'", body)
        # Remove: unified confirm dialog + DELETE; the confirm names user@host:port (#306).
        self.assertIn("showConfirmModal('Remove SSH host'", body)
        self.assertIn("_sshHostTarget(host)", body)
        self.assertIn("{ method: 'DELETE' }", body)
        # No bespoke dialogs anywhere in the SSH panel.
        self.assertNotIn("window.confirm", body)
        self.assertNotIn("window.prompt", body)
        self.assertNotIn("<dialog", body)

    def test_secrets_are_never_rendered_back(self):
        # The secret inputs carry no prefilled value (add-only flow, no edit).
        body = _body(self.source, "_initSshPanel")
        for field in ("private_key", "password"):
            for m in re.finditer(rf'<(?:input|textarea)[^>]*name="{field}"[^>]*>', body):
                self.assertNotIn("value=", m.group(0), f"{field} input must not be prefilled")
        # The host list/labels never touch secret fields.
        label = _body(self.source, "_sshHostLabel")
        self.assertNotIn("password", label)
        self.assertNotIn("private_key", label)
        self.assertNotIn("secret", label)


class SshNodeLogicTests(unittest.TestCase):
    """The pure helpers run under node with no DOM — same pattern as the
    multi-cursor logic tests in test_editor_ux.py."""

    def setUp(self):
        self.source = _read_app()

    def _script(self, assertions):
        parts = [_body(self.source, name)
                 for name in ("_sshHostLabel", "_sshHostTarget", "_sshErrorText", "_sshProjectBadges")]
        return "\n".join(parts) + "\n" + assertions

    def _run_node(self, assertions):
        if not shutil.which("node"):
            self.skipTest("node not available")
        script = self._script(assertions)
        with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False, encoding="utf-8") as handle:
            handle.write(script)
            path = handle.name
        try:
            result = subprocess.run(["node", path], capture_output=True, text=True, timeout=30)
        finally:
            os.unlink(path)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("OK", result.stdout)

    def test_host_label_shows_name_user_and_port_but_no_secrets(self):
        self._run_node("""
function assert(cond, msg) { if (!cond) { console.error(msg); process.exit(1); } }
// Full label: name · user@hostname:port.
const pwLeak = 'pw' + '-' + 'leakvalue';
const keyLeak = 'key' + '-' + 'leakvalue';
const h = { id: 'x1', name: 'build box', user: 'marcin', hostname: '192.168.50.9', port: 2222,
            password: pwLeak, private_key: keyLeak };
const label = _sshHostLabel(h);
assert(label === 'build box · marcin@192.168.50.9:2222', 'label mismatch: ' + label);
// Even if a secret ever leaked into the record, the label must not contain it.
assert(!label.includes(pwLeak), 'label must never contain the password');
assert(!label.includes(keyLeak), 'label must never contain the private key');
// Default port omitted; missing user/host falls back to the bare name.
assert(_sshHostLabel({ name: 'n', user: 'u', hostname: 'h' }) === 'n · u@h', 'no-port label');
assert(_sshHostLabel({ name: 'solo' }) === 'solo', 'name-only label');
assert(_sshHostLabel(null).includes('(unnamed)'), 'null host must not crash');

// #306: the remove confirm shows the full user@host:port target.
assert(_sshHostTarget({ user: 'marcin', hostname: '192.168.50.9', port: 2222 }) === 'marcin@192.168.50.9:2222', 'target with port');
assert(_sshHostTarget({ user: 'qa', hostname: 'localhost' }) === 'qa@localhost', 'target without port');
assert(typeof _sshHostTarget(null) === 'string', 'null host must not crash');
console.log('OK');
""")

    def test_error_text_maps_backend_details_and_failures(self):
        self._run_node("""
function assert(cond, msg) { if (!cond) { console.error(msg); process.exit(1); } }
// The backend maps SSH failures to readable 400 details — pass them through.
const refused = Object.assign(new Error('HTTP 400'), { detail: 'Connection refused — check the host and port' });
assert(_sshErrorText(refused) === 'Connection refused — check the host and port', 'refused detail');
const auth = { detail: 'Authentication failed (key or password rejected)' };
assert(_sshErrorText(auth) === 'Authentication failed (key or password rejected)', 'auth detail');
// Plain Error / string / null all yield readable text, never undefined.
assert(_sshErrorText(new Error('boom')) === 'boom', 'error message');
assert(_sshErrorText('timeout') === 'timeout', 'string error');
assert(_sshErrorText(null) === 'Connection failed', 'null fallback');
assert(_sshErrorText({}) === 'Connection failed', 'empty fallback');
console.log('OK');
""")

    def test_project_badges_come_from_markers_and_tolerate_missing(self):
        self._run_node("""
function assert(cond, msg) { if (!cond) { console.error(msg); process.exit(1); } }
const entry = { name: 'api', path: '/srv/projects/api', markers: ['.git', 'package.json'] };
const badges = _sshProjectBadges(entry);
assert(Array.isArray(badges) && badges.length === 2, 'two badges expected');
assert(badges[0] === '.git' && badges[1] === 'package.json', 'badge order preserved');
// Markers are strings even if the backend ever sends odd values.
assert(_sshProjectBadges({ markers: ['pyproject.toml'] })[0] === 'pyproject.toml', 'single badge');
// Missing/invalid markers degrade to an empty list — the view says so.
assert(_sshProjectBadges({}).length === 0, 'no markers key');
assert(_sshProjectBadges({ markers: null }).length === 0, 'null markers');
assert(_sshProjectBadges(null).length === 0, 'null entry');
console.log('OK');
""")


class SshTerminalTargetTests(unittest.TestCase):
    """#314 — saved SSH hosts as bottom-terminal targets. Static anchors keep
    the menu group, the dedicated WS route and the token-only styles honest;
    node-logic checks cover the target label shape."""

    def setUp(self):
        self.source = _read_app()

    def _script(self, assertions):
        parts = [_body(self.source, name)
                 for name in ("_termSshLabel", "_termTargetLabel")]
        return "\n".join(parts) + "\n" + assertions

    def _run_node(self, assertions):
        if not shutil.which("node"):
            self.skipTest("node not available")
        script = self._script(assertions)
        with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False, encoding="utf-8") as handle:
            handle.write(script)
            path = handle.name
        try:
            result = subprocess.run(["node", path], capture_output=True, text=True, timeout=30)
        finally:
            os.unlink(path)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("OK", result.stdout)

    def test_target_menu_offers_the_ssh_hosts_group(self):
        # The target menu carries an «SSH hosts» head plus one item per saved
        # host; the empty state and head use the shared token-only classes.
        self.assertIn("SSH hosts", self.source)
        self.assertIn("ed-tree-menu-head", self.source)
        self.assertIn("ed-tree-menu-empty", self.source)
        # Items are addressed as ssh:<id> so routing never collides with the
        # local target kinds (host/sudo/container:/user:).
        self.assertIn("ssh:", self.source)

    def test_ssh_targets_route_to_the_dedicated_ws_endpoint(self):
        # ssh:<id> opens /ws/terminal-ssh/<id> — never the local PTY endpoint.
        connect = _body(self.source, "_termConnectWs")
        self.assertIn("terminal-ssh/", connect)
        self.assertIn("st.target.slice(4)", connect)

    def test_menu_styles_use_only_ed_tokens(self):
        # The injected stylesheet for the new menu classes may only reference
        # --ed-* design tokens (app-ui rule: no hardcoded colours).
        with open(os.path.join(FRONTEND, "app.js"), encoding="utf-8") as handle:
            app_src = handle.read()
        for cls in ("ed-tree-menu-head", "ed-tree-menu-empty"):
            self.assertIn(cls, app_src)
        # No raw hex colours anywhere in the new style rules.
        hex_re = re.compile(r"#[0-9a-fA-F]{3,8}\b")
        for cls in ("ed-tree-menu-head", "ed-tree-menu-empty"):
            for match in re.finditer(re.escape(cls) + r"[^{]*\{[^}]*\}", app_src):
                self.assertIsNone(
                    hex_re.search(match.group(0)),
                    f"hardcoded colour in .{cls} style: {match.group(0)[:80]!r}",
                )

    def test_ssh_target_label_shape(self):
        self._run_node("""
function assert(cond, msg) { if (!cond) { console.error(msg); process.exit(1); } }
const hosts = {
  h1: { name: 'build box', user: 'marcin', hostname: '10.0.0.5' },
  h2: { user: 'qa', hostname: 'vm.local' }
};
// Named host: the name wins.
assert(_termSshLabel('h1', hosts) === 'build box', 'named host label');
// Unnamed host: user@hostname.
assert(_termSshLabel('h2', hosts) === 'qa@vm.local', 'user@host fallback');
// Unknown host id: readable placeholder, never undefined.
assert(_termSshLabel('gone', hosts) === 'ssh gone', 'unknown host fallback');
assert(_termSshLabel('gone', null) === 'ssh gone', 'null host map');
// Target label appends the (SSH) marker for menu/pane display.
const label = _termTargetLabel('ssh:h1', 'root', hosts);
assert(label === 'build box (SSH)', 'target label mismatch: ' + label);
// Local targets keep their existing labels.
assert(_termTargetLabel('host', 'qa', hosts) === 'qa (server)', 'host target');
assert(_termTargetLabel('sudo', 'qa', hosts) === 'sudo terminal', 'sudo target');
console.log('OK');
""")


if __name__ == "__main__":
    unittest.main()
