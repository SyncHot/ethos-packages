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
        self.assertIn("setBanner('err', _sshErrorText(e))", body)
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
        self.assertIn("Read-only preview", body)
        # No editing affordances: no save button, no editor mount, no wrap toggle.
        self.assertNotIn("ed-save", body)
        self.assertNotIn("_mountEditor", body)
        self.assertNotIn("ed-wrap", body)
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


if __name__ == "__main__":
    unittest.main()