// ── Project shell & single-file rendering (extracted from app.js — #224, P3-04d-5) ──
/* global restoreWindowWin, _termSshLabel */
const restoreWindowWin = window.restoreWindowWin || function(){};
const _termSshLabel = window._termSshLabel || function(){ return ''; };
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/project-shell.js`),
// imports it as a blob module and calls createProjectShellModule(H) with the
// shared host object H: every symbol app.js owns (state, helpers, constants)
// plus the sibling modules. The function bodies below are a verbatim move of
// app.js lines 606–1367 as of commit eccad46 (#223), plus the `_tbIcon`,
// `_loading` and `escapeAttr` helpers whose only callers moved with them —
// no behavior change.
//
// Cross-module notes (#224): side-views.js is created before this module, so
// its symbols (_setSideView, _renderTree, _treeIconSvg, _treeNewItem,
// _initSearchView/_initOutlineView/_initSideResize, _updateWindowTitle,
// _showLanguageMenu) are destructured at factory creation. Everything owned by
// terminal.js / shell-menus.js / tabs.js / find.js / scm*.js / chat.js is
// created later and resolves lazily through H at call time (tabs.js pattern).
// The one value reference — `_termStates` in _openProject — reads through
// H._termStates for the same reason.

export function createProjectShellModule(H) {
    const {
        _states, _el, _frag, apiFetch, addNotification, showFormModal, showConfirmModal,
        pickFile, pickFolder, formatBytes, escapeHtml, _nameOf, _detectMode,
        _decodeBuffer, _editorSettings, _parkPanel, _teardownProject,
        openWindows, _windowId, focusWindow,
        MAX_EDIT_SIZE, MAX_VIEW_SIZE, BINARY_SNIFF_BYTES, IMAGE_EXTS,
        // side-views.js (#224) — created before this module.
        _setSideView, _updateWindowTitle, _renderTree, _treeIconSvg,
        _treeNewItem, _initSearchView, _initOutlineView, _initSideResize,
        _showLanguageMenu,
    } = H;
    // Owned by later modules and attached to the host after this module is
    // created — resolve lazily through H so instantiation order is free.
    const _initTermPanel = (...args) => H._initTermPanel(...args);
    const _termSyncCwd = (...args) => H._termSyncCwd(...args);
    const _termSetView = (...args) => H._termSetView(...args);
    const _initMenubar = (...args) => H._initMenubar(...args);
    const _initEditorShortcuts = (...args) => H._initEditorShortcuts(...args);
    const _activateTab = (...args) => H._activateTab(...args);
    const _revealInTree = (...args) => H._revealInTree(...args);
    const _mountEditor = (...args) => H._mountEditor(...args);
    const _toggleWrap = (...args) => H._toggleWrap(...args);
    const _togglePreview = (...args) => H._togglePreview(...args);
    const _saveAs = (...args) => H._saveAs(...args);
    const _save = (...args) => H._save(...args);
    const _showIndentMenu = (...args) => H._showIndentMenu(...args);
    const _indentLabel = (...args) => H._indentLabel(...args);
    const _chatToggle = (...args) => H._chatToggle(...args);
    const _initChat = (...args) => H._initChat(...args);
    const _initScmView = (...args) => H._initScmView(...args);
    const _refreshGit = (...args) => H._refreshGit(...args);

    const escapeAttr = (value) => H._ctx.escape.attr(value);

    function _loading(el, msg) { el.replaceChildren(_el('div', 'ed-loading', msg)); }

    // ── Toolbar SVG icons ──────────────────────────────────────────────────────
    function _tbIcon(kind) {
        const icons = {
            newFile: '<svg viewBox="0 0 16 16"><path d="M9 1.5H4.5A1.5 1.5 0 0 0 3 3v10a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 13V5.5L9 1.5Zm-.5 1.7L11.8 5H8.5V3.2ZM7 8v1.5H5.5v1H7V12h1v-1.5h1.5v-1H8V8H7Z"/></svg>',
            newFolder: '<svg viewBox="0 0 16 16"><path d="M1.5 3h4.2l1.3 1.5h7.5v8.2H1.5V3Zm6.3 1.7H2.5v7h11v-6.2H7.8V4.7ZM7 6.5h1v1.6h1.6v1H8v1.6H7V8.9H5.4v-1H7V6.5Z"/></svg>',
            refresh: '<svg viewBox="0 0 16 16"><path d="M8 2.2a5.8 5.8 0 0 1 5.6 4.3h-1.6A4.3 4.3 0 1 0 12 10.5l1.3 1A5.8 5.8 0 1 1 8 2.2Zm4.4.6h1.2v3.2H10.4l2-2.1V2.8Z"/></svg>',
            collapseAll: '<svg viewBox="0 0 16 16"><path d="M8 1.5 4.4 5.1l.9.9L8 3.3l2.7 2.7.9-.9L8 1.5Zm0 13-3.6-3.6.9-.9L8 12.7l2.7-2.7.9.9L8 14.5Z"/></svg>',
            reveal: '<svg viewBox="0 0 16 16"><path d="M8 1.5a6.5 6.5 0 1 0 3.9 11.7l2.3 2.3 1-1-2.3-2.3A6.5 6.5 0 0 0 8 1.5ZM8 3a5 5 0 1 1 0 10A5 5 0 0 1 8 3Zm0 2.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z"/></svg>',
        };
        return icons[kind] || '';
    }

// ── Entry point ────────────────────────────────────────────────────────────
/**
 * Focus an existing editor window that already has this exact path open and
 * unmodified; otherwise open a new one in single-file mode.
 */
function openEditorForPath(path) {
    if (!path) return;
    for (const [, v] of openWindows.entries()) {
        if (v.appId !== _windowId() || !v.element) continue;
        const body = v.element.querySelector('.ed-content');
        if (!body) continue;
        if (body.dataset.editorPath === path) {
            const st = _states.get(body);
            if (st && !st.dirty && !st.binary) { _focusEditorWindow(v.element); return; }
        }
        const proj = body.querySelector('.ed-proj');
        if (proj) {
            const tab = (proj.__tabs || []).find(t => t.path === path);
            if (tab && !tab.dirty) {
                _focusEditorWindow(v.element);
                _activateTab(proj, tab);
                return;
            }
        }
    }
    window.__fmEditorCtx = { path };
    window.openApp('editor');
}

function _focusEditorWindow(el) {
    if (el.classList.contains('minimized')) restoreWindowWin(el);
    else focusWindow(el);
}

// ── Render entry ───────────────────────────────────────────────────────────
function renderEditor(winBody) {
    winBody.replaceChildren(_frag(`
        <div class="ed-shell">
            <div class="ed-menubar" data-testid="ed-menubar">
                <button class="ed-menu-btn" data-menu="file">File</button>
                <button class="ed-menu-btn" data-menu="edit">Edit</button>
                <button class="ed-menu-btn" data-menu="view">View</button>
                <button class="ed-menu-btn" data-menu="terminal">Terminal</button>
                <button class="ed-menu-btn" data-menu="help">Help</button>
            </div>
            <div class="ed-content" data-testid="ed-content"></div>
            <div class="ed-panel" data-testid="ed-panel">
                <div class="ed-panel-resize" data-testid="ed-panel-resize"></div>
                <div class="ed-panel-tabs" data-testid="ed-panel-tabs">
                    <button class="ed-panel-tab active" data-view="terminal" data-testid="ed-panel-view-terminal">TERMINAL<span class="ed-panel-tab-dot" data-kind="disconnected"></span></button>
                    <button class="ed-panel-tab" data-view="problems" data-testid="ed-panel-view-problems">PROBLEMS</button>
                    <button class="ed-panel-tab" data-view="output" data-testid="ed-panel-view-output">OUTPUT</button>
                    <span class="ed-panel-status" data-testid="ed-panel-status"></span>
                    <span class="ed-panel-cwd" data-testid="ed-panel-cwd"></span>
                    <button class="ed-tb-btn" data-testid="ed-term-new" title="New terminal pane (split)">＋</button>
                    <button class="ed-tb-btn" data-testid="ed-term-restart" title="Restart all terminals">⟳</button>
                    <button class="ed-tb-btn" data-testid="ed-term-target" title="Shell target">host</button>
                    <button class="ed-tb-btn" data-testid="ed-panel-toggle" title="Hide panel (Ctrl+\`)">✕</button>
                </div>
                <div class="ed-panel-body" data-testid="ed-panel-body">
                    <div class="ed-panel-view" data-view="terminal" data-testid="ed-term-body" style="display:block">
                        <div class="ed-term-splits" data-testid="ed-term-splits"></div>
                    </div>
                    <div class="ed-panel-view" data-view="problems" data-testid="ed-problems-body" hidden></div>
                    <div class="ed-panel-view" data-view="output" data-testid="ed-out-body" hidden></div>
                </div>
            </div>
        </div>`));

    _initTermPanel(winBody);
    const shell = winBody.querySelector('.ed-shell');
    _initMenubar(shell);
    _initEditorShortcuts(shell);

    const ctx = window.__fmEditorCtx || null;
    window.__fmEditorCtx = null;
    const pctx = window.__fmProjectCtx || null;
    window.__fmProjectCtx = null;
    const content = winBody.querySelector('.ed-content');
    if (ctx?.path) _loadFile(content, ctx.path);
    else if (pctx?.path) _openProject(content, pctx.path);
    else _renderWelcome(content);
}

// ── Welcome screen ─────────────────────────────────────────────────────────
/** "New Project" dialog — shared by the welcome screen and the File menu. */
async function _newProjectModal(content) {
    // showFormModal renders synchronously — wire the Browse button before awaiting.
    const pending = showFormModal({
        title: 'New Project',
        confirmLabel: 'Create & Open',
        bodyHtml: `
            <div class="ed-np-form">
                <label>Project name</label>
                <input class="ethos-modal-input" name="name" placeholder="my-project" spellcheck="false" autocomplete="off">
                <label>Parent folder</label>
                <div class="ed-np-parent-row">
                    <input class="ethos-modal-input" name="parent" value="/home" spellcheck="false" autocomplete="off">
                    <button type="button" class="ethos-modal-btn ethos-modal-btn-ghost" data-testid="ed-np-browse">Browse…</button>
                </div>
                <label class="ed-np-check"><input type="checkbox" name="git_init" checked> Initialize git repository</label>
            </div>`,
    });
    const browseBtn = document.querySelector('[data-testid="ed-np-browse"]');
    if (browseBtn) {
        browseBtn.onclick = async () => {
            const p = await pickFolder({ title: 'Select parent folder' });
            if (p) { const inp = document.querySelector('.ethos-modal-input[name="parent"]'); if (inp) inp.value = p; };
        };
    }
    const values = await pending;
    if (!values) return;
    const name = (values.name || '').trim();
    const parent = (values.parent || '/home').trim() || '/';
    if (!name) { addNotification('Project name is required', 'warning'); return; }
    if (name.includes('/') || name === '.' || name === '..') { addNotification('Invalid project name', 'error'); return; }
    const path = `${parent.replace(/\/+$/, '')}/${name}`;
    try {
        const resp = await apiFetch('/api/editor/projects/new', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path, git_init: !!values.git_init }),
        });
        if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
        const r = await resp.json();
        addNotification(`Project created at ${r.path}`, 'success');
        _openProject(content, r.path);
    } catch (e) { addNotification(e.message, 'error'); }
}

/** "Clone Repository" dialog — shared by the welcome screen and the File menu. */
async function _cloneRepoModal(content) {
    const pending = showFormModal({
        title: 'Clone Repository',
        confirmLabel: 'Clone',
        bodyHtml: `
            <div class="ed-np-form">
                <label>Repository URL</label>
                <input class="ethos-modal-input" name="url" placeholder="https://github.com/user/repo.git or /path/to/repo.git" spellcheck="false" autocomplete="off">
                <label>Clone into folder</label>
                <div class="ed-np-parent-row">
                    <input class="ethos-modal-input" name="parent" value="/home" spellcheck="false" autocomplete="off">
                    <button type="button" class="ethos-modal-btn ethos-modal-btn-ghost" data-testid="ed-clone-browse">Browse…</button>
                </div>
                <label>Branch (optional)</label>
                <input class="ethos-modal-input" name="branch" placeholder="main" spellcheck="false" autocomplete="off">
            </div>`,
    });
    const browseBtn = document.querySelector('[data-testid="ed-clone-browse"]');
    if (browseBtn) {
        browseBtn.onclick = async () => {
            const p = await pickFolder({ title: 'Select parent folder' });
            if (p) { const inp = document.querySelector('.ethos-modal-input[name="parent"]'); if (inp) inp.value = p; };
        };
    }
    const values = await pending;
    if (!values) return;
    const url = (values.url || '').trim();
    const parent = (values.parent || '/home').trim() || '/';
    const branch = (values.branch || '').trim();
    if (!url) { addNotification('Repository URL is required', 'warning'); return; }
    const name = url.replace(/\.git$/i, '').split('/').pop().replace(/[?#:].*$/, '') || 'clone';
    const path = `${parent.replace(/\/+$/, '')}/${name}`;
    addNotification(`Cloning ${url} → ${path}…`, 'info');
    try {
        const resp = await apiFetch('/api/editor/git/clone', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, path, branch }),
        });
        const r = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(r.detail || `HTTP ${resp.status}`);
        if (!r.ok) throw new Error(r.detail || 'clone failed');
        addNotification(`Cloned ${r.path}`, 'success');
        _openProject(content, r.path);
    } catch (e) { addNotification(e.message, 'error'); }
}

async function _renderWelcome(content) {
    _parkPanel(content.closest('.ed-shell'));
    _teardownProject(content);
    content.replaceChildren(_frag(`
        <div class="ed-root ed-welcome" data-testid="editor-welcome">
            <div class="ed-prompt-icon">⌨</div>
            <div class="ed-prompt-title">Code Editor</div>
            <div class="ed-welcome-actions">
                <button class="btn-primary" data-testid="ed-open-file">Open File…</button>
                <button class="btn-ghost" data-testid="ed-open-folder">Open Folder…</button>
                <button class="btn-ghost" data-testid="ed-new-project">✦ New Project…</button>
                <button class="btn-ghost" data-testid="ed-clone">⧉ Clone Repository…</button>
            </div>
            <div class="ed-welcome-divider">or pick a recent project</div>
            <div class="ed-recents" data-testid="ed-recents">
                <div class="ed-recents-title">RECENT</div>
                <div class="ed-recent-list" data-testid="ed-recent-list"><div class="ed-recent-empty">Loading…</div></div>
            </div>
            <div class="ed-welcome-divider">or connect to a remote host</div>
            <div class="ed-ssh" data-testid="ed-ssh-panel">
                <div class="ed-ssh-row">
                    <select class="ed-ssh-select" data-testid="ed-ssh-host" aria-label="SSH host"></select>
                    <button class="btn-ghost" data-testid="ed-ssh-connect" title="Test the connection">Connect</button>
                    <button class="btn-ghost" data-testid="ed-ssh-add">Add host…</button>
                    <button class="btn-ghost" data-testid="ed-ssh-remove">Remove</button>
                    <button class="btn-ghost" data-testid="ed-ssh-open-terminal" title="Open terminal on this host">Open terminal</button>
                </div>
                <div class="ed-ssh-banner" data-testid="ed-ssh-banner" aria-live="polite" hidden></div>
                <div class="ed-ssh-projects" data-testid="ed-ssh-projects" hidden>
                    <div class="ed-ssh-dir-row">
                        <input class="ethos-modal-input ed-ssh-dir" data-testid="ed-ssh-dir" aria-label="Project directory"
                               placeholder="/home/user/projects" spellcheck="false" autocomplete="off">
                        <button class="btn-ghost" data-testid="ed-ssh-browse">List projects</button>
                    </div>
                    <div class="ed-ssh-list" data-testid="ed-ssh-list"></div>
                </div>
                <div class="ed-ssh-forwards" data-testid="ed-ssh-forwards" hidden>
                    <div class="ed-ssh-forwards-row">
                        <button class="btn-ghost" data-testid="ed-ssh-forward-add" title="Add port forward">Add forward…</button>
                    </div>
                    <div class="ed-ssh-forwards-list" data-testid="ed-ssh-forwards-list"></div>
                </div>
            </div>
        </div>`));

    content.querySelector('[data-testid="ed-open-file"]').onclick = async () => {
        const p = await pickFile();
        if (p) _loadFile(content, p);
    };
    content.querySelector('[data-testid="ed-open-folder"]').onclick = async () => {
        const p = await pickFolder();
        if (p) _openProject(content, p);
    };

    content.querySelector('[data-testid="ed-new-project"]').onclick = () => _newProjectModal(content);

    content.querySelector('[data-testid="ed-clone"]').onclick = () => _cloneRepoModal(content);
    _initSshPanel(content);
    _updateWindowTitle(content);

    try {
        const resp = await apiFetch('/api/editor/projects/recent');
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const recents = (await resp.json()).recents || [];
        const list = content.querySelector('[data-testid="ed-recent-list"]');
        if (!recents.length) {
            list.replaceChildren(_el('div', 'ed-recent-empty', 'No recent projects yet.'));
            return;
        }
        list.replaceChildren();
        for (const p of recents.slice(0, 8)) {
            const row = _el('div', 'ed-recent-row');
            row.dataset.path = p.path;
            const name = p.path.replace(/\/+$/, '').split('/').pop() || p.path;
            row.appendChild(_el('span', 'ed-recent-name', name));
            const pathEl = _el('span', 'ed-recent-path', p.path);
            pathEl.title = p.path;
            row.appendChild(pathEl);
            const x = _el('button', 'ed-recent-x', '×');
            x.title = 'Forget';
            row.appendChild(x);
            row.onclick = () => _openProject(content, p.path);
            x.onclick = async (e) => {
                e.stopPropagation();
                try {
                    await apiFetch(`/api/editor/projects/recent?path=${encodeURIComponent(p.path)}`, { method: 'DELETE' });
                } catch {}
                _renderWelcome(content);
            };
            list.appendChild(row);
        }
    } catch (e) {
        content.querySelector('[data-testid="ed-recent-list"]').replaceChildren(
            _el('div', 'ed-recent-empty', `Could not load recents (${e.message}).`));
    }
}

// ── Remote SSH hosts (#305, step 1: read-only) ─────────────────────────────
// Host manager on the welcome screen: pick a saved host, run the connection
// test (banner / server version or a readable error), browse its project
// directories read-only and open one as a read-only panel view. Secrets are
// entered once in the add dialog and never rendered back — GET /hosts answers
// the public view without key/password (ethos-nas#525).

/** Pure: dropdown label for a saved host — secret fields never appear. */
function _sshHostLabel(host) {
    const h = host || {};
    const name = String(h.name || '').trim() || '(unnamed)';
    const user = String(h.user || '');
    const hostname = String(h.hostname || '');
    const port = h.port ? `:${h.port}` : '';
    return user && hostname ? `${name} · ${user}@${hostname}${port}` : name;
}

/** Pure: user@hostname[:port] target — shown in the remove-host dialog (#306). */
function _sshHostTarget(host) {
    const h = host || {};
    const port = h.port ? `:${h.port}` : '';
    return `${h.user || ''}@${h.hostname || ''}${port}`;
}

/** Pure: readable message for a failed SSH call (400 detail / network error). */
function _sshErrorText(err) {
    if (!err) return 'Connection failed';
    const raw = err.detail || err.message || (typeof err === 'string' ? err : '');
    const detail = String(raw || '').trim();
    return detail || 'Connection failed';
}

/** Pure: marker badges for a project entry (.git / package.json / …). */
function _sshProjectBadges(entry) {
    const markers = entry && Array.isArray(entry.markers) ? entry.markers : [];
    return markers.map((m) => String(m));
}

/** Remote-project read-only view — replaces the welcome screen in `.ed-content`. */
function _renderRemoteProject(content, host, entry) {
    const badges = _sshProjectBadges(entry)
        .map((m) => `<span class="ed-ssh-badge" data-marker="${escapeAttr(m)}">${escapeHtml(m)}</span>`)
        .join('');
    content.replaceChildren(_frag(`
        <div class="ed-root ed-remote-proj" data-testid="ed-remote-project">
            <div class="ed-breadcrumbs" data-testid="ed-breadcrumbs">
                <span class="ed-crumb">${escapeHtml(host.name)}</span>
                <span class="ed-crumb-sep">›</span>
                <span class="ed-crumb current">${escapeHtml(entry.name)}</span>
                <span class="ed-crumb-actions">
                    <button class="ed-tb-btn" data-testid="ed-remote-back" title="Back to the welcome screen">← Back</button>
                </span>
            </div>
            <div class="ed-main ed-remote-main">
                <div class="ed-remote-card">
                    <div class="ed-remote-title">🔒 ${escapeHtml(entry.name)}</div>
                    <div class="ed-remote-path" data-testid="ed-remote-path">${escapeHtml(entry.path)}</div>
                    <div class="ed-ssh-badges" data-testid="ed-remote-badges">${badges || '<span class="ed-ssh-empty">No project markers</span>'}</div>
                    <div class="ed-remote-meta">Host: ${escapeHtml(host.user)}@${escapeHtml(host.hostname)}${host.port ? `:${escapeAttr(String(host.port))}` : ''}</div>
                    <div class="ed-ssh-ro-note" data-testid="ed-remote-readonly">Read-only preview — remote file browsing and editing arrive in a later step (ethos-nas#524).</div>
                </div>
            </div>
        </div>`));
    content.querySelector('[data-testid="ed-remote-back"]').onclick = () => _renderWelcome(content);
    // drill-in: load children asynchronously
    (async () => {
        try {
            const resp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/tree?path=${encodeURIComponent(entry.path)}`);
            if (!resp.ok) return;
            const data = await resp.json();
            const entries = data.entries || [];
            if (!entries.length) return;
            const main = content.querySelector('.ed-remote-main');
            const listDiv = _el('div', 'ed-remote-list');
            for (const child of entries) {
                const row = _el('div', 'ed-remote-row');
                row.dataset.testid = 'ed-remote-row';
                row.tabIndex = 0;
                row.setAttribute('role', 'button');
                row.appendChild(_el('span', 'ed-remote-row-name', escapeHtml(child.name)));
                const open = async () => {
                    // try file preview first
                    try {
                        const fileResp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/file?path=${encodeURIComponent(child.path)}`);
                        if (fileResp.ok) {
                            const fileData = await fileResp.json();
                            const size = fileData.size ?? fileData.content?.length ?? 0;
                            const contentStr = fileData.content ?? '';
                            const isBinary = contentStr.slice(0, BINARY_SNIFF_BYTES).includes('\u0000');
                            if (size <= MAX_EDIT_SIZE && !isBinary) {
                                const st = {
                                    path: child.path,
                                    hostId: host.id,
                                    mtime: fileData.mtime ?? null,
                                    original: contentStr,
                                    dirty: false,
                                    sizeBytes: size,
                                    binary: false,
                                    readOnly: false,
                                    encoding: 'utf-8',
                                    eol: 'lf',
                                    wrap: _editorSettings.wrap,
                                };
                                _states.set(content, st);
                                content.replaceChildren(_frag(`
                                    <div class="ed-root ed-remote-file" data-testid="ed-remote-file">
                                        <div class="ed-breadcrumbs" data-testid="ed-breadcrumbs">
                                            <span class="ed-crumb">${escapeHtml(host.name)}</span>
                                            <span class="ed-crumb-sep">›</span>
                                            <span class="ed-crumb current">${escapeHtml(entry.name)}</span>
                                            <span class="ed-crumb-sep">›</span>
                                            <span class="ed-crumb current">${escapeHtml(child.name)}</span>
                                            <span class="ed-crumb-actions">
                                                <button class="ed-tb-btn" data-testid="ed-remote-back">← Back</button>
                                            </span>
                                        </div>
                                        <div class="ed-main ed-remote-main">
                                            <div class="ed-remote-editor" data-testid="ed-remote-editor"></div>
                                            <div class="ed-ssh-ro-note" data-testid="ed-remote-readonly" hidden>Read-only preview</div>
                                        </div>
                                    </div>`));
                                const backBtn = content.querySelector('[data-testid="ed-remote-back"]');
                                if (backBtn) backBtn.onclick = () => _renderRemoteProject(content, host, entry);
                                const editorEl = content.querySelector('[data-testid="ed-remote-editor"]');
                                if (editorEl) {
                                    const onDirty = (dirty) => {
                                        if (dirty) content.dataset.editorDirty = '1';
                                        else delete content.dataset.editorDirty;
                                        _updateWindowTitle(content);
                                    };
                                    const onSaveRemote = async () => {
                                        if (!st || st.saving) return;
                                        st.saving = true;
                                        try {
                                            const payload = { content: st.getValue(), mtime: st.mtime };
                                            const putResp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/file`, {
                                                method: 'PUT',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({ path: child.path, ...payload }),
                                            });
                                            if (putResp.status === 409) {
                                                const overlay = _el('div', 'ed-unsaved-overlay ed-conflict-overlay');
                                                const box = _el('div', 'ed-unsaved-box');
                                                box.appendChild(_el('div', 'ed-unsaved-title', 'File Changed on Remote'));
                                                box.appendChild(_el('div', 'ed-unsaved-msg', `${_nameOf(child.path)} was modified on the remote host after it was opened.`));
                                                const actions = _el('div', 'ed-unsaved-actions');
                                                const reloadBtn = _el('button', 'ed-ask-saveclose', 'Reload');
                                                reloadBtn.dataset.testid = 'ed-conflict-reload';
                                                const overwriteBtn = _el('button', 'ed-ask-discard', 'Overwrite');
                                                overwriteBtn.dataset.testid = 'ed-conflict-overwrite';
                                                const cancelBtn = _el('button', 'ed-ask-cancel', 'Cancel');
                                                cancelBtn.dataset.testid = 'ed-conflict-cancel';
                                                actions.append(reloadBtn, overwriteBtn, cancelBtn);
                                                box.appendChild(actions);
                                                overlay.appendChild(box);
                                                document.body.appendChild(overlay);
                                                reloadBtn.onclick = async () => {
                                                    overlay.remove();
                                                    const freshResp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/file?path=${encodeURIComponent(child.path)}`);
                                                    if (freshResp.ok) {
                                                        const freshData = await freshResp.json();
                                                        st.original = freshData.content;
                                                        st.mtime = freshData.mtime ?? st.mtime;
                                                        st.dirty = false;
                                                        delete content.dataset.editorDirty;
                                                        _updateWindowTitle(content);
                                                        _mountEditor(editorEl, st, { onDirty, onSave: onSaveRemote });
                                                    }
                                                };
                                                overwriteBtn.onclick = async () => {
                                                    overlay.remove();
                                                    const putResp2 = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/file`, {
                                                        method: 'PUT',
                                                        headers: { 'Content-Type': 'application/json' },
                                                        body: JSON.stringify({ path: child.path, content: st.getValue(), mtime: st.mtime, force: true }),
                                                    });
                                                    if (putResp2.ok) {
                                                        const r = await putResp2.json().catch(() => ({}));
                                                        if (typeof r.mtime === 'number') st.mtime = r.mtime;
                                                        st.original = st.getValue();
                                                        st.dirty = false;
                                                        delete content.dataset.editorDirty;
                                                        _updateWindowTitle(content);
                                                        addNotification('Saved remote file', 'success');
                                                    } else {
                                                        addNotification('Save failed', 'error');
                                                    }
                                                };
                                                cancelBtn.onclick = () => overlay.remove();
                                                return;
                                            }
                                            if (!putResp.ok) {
                                                let d; try { d = await putResp.json(); } catch {}
                                                throw new Error(d?.detail || `HTTP ${putResp.status}`);
                                            }
                                            const r = await putResp.json().catch(() => ({}));
                                            if (typeof r.mtime === 'number') st.mtime = r.mtime;
                                            st.original = st.getValue();
                                            st.dirty = false;
                                            delete content.dataset.editorDirty;
                                            _updateWindowTitle(content);
                                            addNotification('Saved remote file', 'success');
                                        } catch (e) {
                                            addNotification(e.message || 'Save failed', 'error');
                                        } finally {
                                            st.saving = false;
                                        }
                                    };
                                    _mountEditor(editorEl, st, {
                                        onDirty,
                                        onCursor: () => {},
                                        onSave: onSaveRemote,
                                        onSaveAs: () => {},
                                        onWrap: () => {},
                                    });
                                }
                                return;
                            } else {
                                content.replaceChildren(_frag(`
                                    <div class="ed-root ed-remote-file" data-testid="ed-remote-file">
                                        <div class="ed-breadcrumbs" data-testid="ed-breadcrumbs">
                                            <span class="ed-crumb">${escapeHtml(host.name)}</span>
                                            <span class="ed-crumb-sep">›</span>
                                            <span class="ed-crumb current">${escapeHtml(entry.name)}</span>
                                            <span class="ed-crumb-sep">›</span>
                                            <span class="ed-crumb current">${escapeHtml(child.name)}</span>
                                            <span class="ed-crumb-actions">
                                                <button class="ed-tb-btn" data-testid="ed-remote-back">← Back</button>
                                            </span>
                                        </div>
                                        <div class="ed-main ed-remote-main">
                                            <pre class="ed-remote-file-content">${escapeHtml(contentStr)}</pre>
                                            <div class="ed-ssh-ro-note" data-testid="ed-remote-readonly">Read-only preview</div>
                                        </div>
                                    </div>`));
                                content.querySelector('[data-testid="ed-remote-back"]').onclick = () => _renderRemoteProject(content, host, entry);
                                return;
                            }
                        }
                    } catch {}
                    // treat as directory
                    _renderRemoteProject(content, host, child);
                };
                row.onclick = open;
                row.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } };
                listDiv.appendChild(row);
            }
            main.appendChild(listDiv);
        } catch {}
    })();
}

/** Wires the welcome-screen SSH panel; called on every `_renderWelcome`. */
function _initSshPanel(content) {
    const panel = content.querySelector('[data-testid="ed-ssh-panel"]');
    if (!panel) return;
    const select = panel.querySelector('[data-testid="ed-ssh-host"]');
    const banner = panel.querySelector('[data-testid="ed-ssh-banner"]');
    const connectBtn = panel.querySelector('[data-testid="ed-ssh-connect"]');
    const addBtn = panel.querySelector('[data-testid="ed-ssh-add"]');
    const removeBtn = panel.querySelector('[data-testid="ed-ssh-remove"]');
    const openTerminalBtn = panel.querySelector('[data-testid="ed-ssh-open-terminal"]');
    const projectsBox = panel.querySelector('[data-testid="ed-ssh-projects"]');
    const dirInput = panel.querySelector('[data-testid="ed-ssh-dir"]');
    const browseBtn = panel.querySelector('[data-testid="ed-ssh-browse"]');
    const listEl = panel.querySelector('[data-testid="ed-ssh-list"]');
    const forwardsBox = panel.querySelector('[data-testid="ed-ssh-forwards"]');
    const forwardsAddBtn = panel.querySelector('[data-testid="ed-ssh-forward-add"]');
    const forwardsList = panel.querySelector('[data-testid="ed-ssh-forwards-list"]');

    let hosts = [];
    let attemptCount = 0;

    const selectedHost = () => hosts.find((h) => h.id === select.value) || null;

    function setBanner(kind, text, opts={}) {
        banner.hidden = false;
        banner.className = `ed-ssh-banner ${kind}`.trim();
        banner.dataset.status = kind || 'info';
        if (!banner.getAttribute('aria-live')) banner.setAttribute('aria-live','polite');
        banner.replaceChildren();
        const txtSpan = _el('span', 'ed-ssh-banner-text', text);
        banner.appendChild(txtSpan);
        if (kind === 'lost') {
            const btn = _el('button', 'btn-ghost ed-ssh-retry', 'Retry');
            btn.dataset.testid = 'ed-ssh-retry';
            btn.onclick = opts.onRetry || (()=>{});
            banner.appendChild(btn);
        }
    }

    async function loadForwards() {
        const host = selectedHost();
        if (!host || !forwardsBox || !forwardsList) return;
        forwardsBox.hidden = false;
        forwardsList.replaceChildren(_el('div', 'ed-ssh-empty', 'Loading…'));
        try {
            const resp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/forwards`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            const forwards = data.forwards || [];
            forwardsList.replaceChildren();
            if (!forwards.length) {
                forwardsList.appendChild(_el('div', 'ed-ssh-empty', 'No forwards configured.'));
                return;
            }
            let hasError = false;
            for (const f of forwards) {
                const row = _el('div', 'ed-ssh-forward-row');
                row.dataset.testid = 'ed-ssh-forward-row';
                if (f.status === 'error' || f.status === 'stale') {
                    row.classList.add('ed-ssh-forward-error');
                    hasError = true;
                }
                const label = _el('span', 'ed-ssh-forward-label', `${f.remote_port} → ${f.local_port}`);
                row.appendChild(label);
                const status = _el('span', 'ed-ssh-forward-status', f.status);
                row.appendChild(status);
                if (f.status !== 'running') {
                    const startBtn = _el('button', 'btn-ghost', 'Start');
                    startBtn.dataset.testid = 'ed-ssh-forward-start';
                    startBtn.onclick = async () => {
                        try {
                            const r = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/forwards/${encodeURIComponent(f.id)}/start`, { method: 'POST' });
                            if (!r.ok) throw new Error(`HTTP ${r.status}`);
                            addNotification('Forward started', 'success');
                        } catch (e) {
                            addNotification(_sshErrorText(e), 'error');
                        }
                        await loadForwards();
                    };
                    row.appendChild(startBtn);
                } else {
                    const stopBtn = _el('button', 'btn-ghost', 'Stop');
                    stopBtn.dataset.testid = 'ed-ssh-forward-stop';
                    stopBtn.onclick = async () => {
                        try {
                            const r = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/forwards/${encodeURIComponent(f.id)}/stop`, { method: 'POST' });
                            if (!r.ok) throw new Error(`HTTP ${r.status}`);
                            addNotification('Forward stopped', 'success');
                        } catch (e) {
                            addNotification(_sshErrorText(e), 'error');
                        }
                        await loadForwards();
                    };
                    row.appendChild(stopBtn);
                }
                const copyBtn = _el('button', 'btn-ghost', 'Copy URL');
                copyBtn.dataset.testid = 'ed-ssh-forward-copy';
                copyBtn.onclick = async () => {
                    try {
                        await navigator.clipboard.writeText(`http://localhost:${f.local_port}`);
                        addNotification('URL copied', 'success');
                    } catch {}
                };
                row.appendChild(copyBtn);
                forwardsList.appendChild(row);
            }
            if (hasError) {
                setBanner('err', 'Some forwards are in error/stale state.');
            }
        } catch (e) {
            forwardsList.replaceChildren(_el('div', 'ed-ssh-empty', _sshErrorText(e)));
        }
    }

    async function loadHosts() {
        const prev = select.value;
        try {
            const resp = await apiFetch('/api/editor/ssh/hosts');
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            hosts = (await resp.json()).hosts || [];
            banner.hidden = true;
        } catch (e) {
            hosts = [];
            setBanner('err', `Could not load SSH hosts (${_sshErrorText(e)}).`);
        }
        select.replaceChildren();
        if (!hosts.length) {
            const opt = _el('option', '', 'No SSH hosts — add one below');
            opt.value = '';
            select.appendChild(opt);
            select.disabled = true;
        } else {
            select.disabled = false;
            for (const h of hosts) {
                const opt = _el('option', '', _sshHostLabel(h));
                opt.value = h.id;
                select.appendChild(opt);
            }
            if (prev && hosts.some(h => h.id === prev)) {
                select.value = prev;
            }
        }
        connectBtn.disabled = !hosts.length;
        removeBtn.disabled = !hosts.length;
        if (openTerminalBtn) openTerminalBtn.disabled = !hosts.length;
        projectsBox.hidden = true;
        if (forwardsBox) forwardsBox.hidden = true;
    }

    // A different host invalidates the previous connection + project list.
    select.onchange = () => {
        banner.hidden = true;
        projectsBox.hidden = true;
        if (forwardsBox) forwardsBox.hidden = true;
        const host = selectedHost();
        if (host && host.allow_sudo) {
            setBanner('warn', 'Sudo elevation is enabled for this host — commands will run with elevated privileges.');
        }
    };

    connectBtn.onclick = async () => {
        const host = selectedHost();
        if (!host) return;
        connectBtn.disabled = true;
        attemptCount = 0;
        const doTry = async (silent=false) => {
            if (!silent) setBanner('', `Testing connection to ${host.name}…`);
            try {
                const resp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/test`, { method: 'POST' });
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok) throw Object.assign(new Error(data.detail || `HTTP ${resp.status}`), { detail: data.detail });
                const version = data.server_version ? ` · ${data.server_version}` : '';
                let msg = `Connected to ${host.name}${version}${data.banner ? ` (${data.banner})` : ''}.`;
                if (host.allow_sudo) {
                    msg += ' Sudo elevation is enabled for this host — commands will run with elevated privileges.';
                }
                setBanner('ok', msg);
                dirInput.placeholder = `/home/${host.user || 'user'}`;
                projectsBox.hidden = false;
                if (forwardsBox) {
                    forwardsBox.hidden = false;
                    await loadForwards();
                }
                connectBtn.disabled = false;
            } catch (e) {
                projectsBox.hidden = true;
                if (forwardsBox) forwardsBox.hidden = true;
                const errText = _sshErrorText(e);
                let kind = 'err';
                let msg = errText;
                if (errText.includes('Authentication')) {
                    kind = 'err';
                    msg = `${errText} — Sprawdź klucz/hasło i użytkownika`;
                } else if (/refused|timeout|unreachable|resolved/i.test(errText)) {
                    kind = 'warn';
                }
                if (kind === 'warn' && attemptCount < 1) {
                    attemptCount++;
                    setTimeout(() => doTry(true), 800);
                    return;
                }
                const onRetry = async () => {
                    attemptCount = 0;
                    await doTry(false);
                };
                setBanner('lost', 'Connection lost — retry', { onRetry });
                connectBtn.disabled = false;
            }
        };
        await doTry(false);
    };

    if (forwardsAddBtn) {
        forwardsAddBtn.onclick = async () => {
            const host = selectedHost();
            if (!host) return;
            const values = await showFormModal({
                title: 'Add Port Forward',
                confirmLabel: 'Add',
                bodyHtml: `
                    <div class="ed-np-form">
                        <label>Remote port</label>
                        <input class="ethos-modal-input" name="remote_port" placeholder="8080" inputmode="numeric" spellcheck="false" autocomplete="off">
                    </div>`,
                onSubmit: async (vals, { setError }) => {
                    const port = parseInt(vals.remote_port, 10);
                    if (!port || port < 1 || port > 65535) { setError('Port must be between 1 and 65535'); return false; }
                    try {
                        const resp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/forwards`, {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ remote_port: port }),
                        });
                        if (!resp.ok) {
                            const data = await resp.json().catch(() => ({}));
                            setError(data.detail || `HTTP ${resp.status}`);
                            return false;
                        }
                        return true;
                    } catch (e) {
                        setError(_sshErrorText(e));
                        return false;
                    }
                },
            });
            if (!values) return;
            addNotification('Forward added', 'success');
            await loadForwards();
        };
    }

    browseBtn.onclick = async () => {
        const host = selectedHost();
        if (!host) return;
        const path = (dirInput.value || '').trim();
        if (!path.startsWith('/')) {
            setBanner('err', 'Project directory must be an absolute path (e.g. /home/user/projects).');
            return;
        }
        browseBtn.disabled = true;
        listEl.replaceChildren(_el('div', 'ed-ssh-empty', 'Loading…'));
        try {
            const resp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}/projects?path=${encodeURIComponent(path)}`);
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok) throw Object.assign(new Error(data.detail || `HTTP ${resp.status}`), { detail: data.detail });
            _sshRenderProjects(content, host, listEl, path, data.entries || []);
        } catch (e) {
            listEl.replaceChildren(_el('div', 'ed-ssh-empty', _sshErrorText(e)));
        } finally {
            browseBtn.disabled = false;
        }
    };

    addBtn.onclick = async () => {
        const values = await showFormModal({
            title: 'Add SSH Host',
            confirmLabel: 'Add host',
            bodyHtml: `
                <div class="ed-np-form">
                    <label>Name</label>
                    <input class="ethos-modal-input" name="name" data-testid="ed-ssh-add-name" placeholder="my-server" spellcheck="false" autocomplete="off">
                    <label>Hostname</label>
                    <input class="ethos-modal-input" name="hostname" data-testid="ed-ssh-add-hostname" placeholder="192.168.1.10" spellcheck="false" autocomplete="off">
                    <label>Port</label>
                    <input class="ethos-modal-input" name="port" data-testid="ed-ssh-add-port" value="22" inputmode="numeric" spellcheck="false" autocomplete="off">
                    <label>User</label>
                    <input class="ethos-modal-input" name="user" data-testid="ed-ssh-add-user" placeholder="root" spellcheck="false" autocomplete="off">
                    <label>Authentication</label>
                    <select class="ethos-modal-input" name="auth_type" data-testid="ed-ssh-add-authtype">
                        <option value="key">Private key</option>
                        <option value="password">Password</option>
                    </select>
                    <textarea class="ethos-modal-input" name="private_key" data-testid="ed-ssh-add-key" rows="4"
                              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" spellcheck="false"></textarea>
                    <input class="ethos-modal-input" name="password" data-testid="ed-ssh-add-password" type="password"
                           placeholder="Password (stored encrypted, never shown again)" autocomplete="new-password">
                    <label class="ed-np-check" style="margin-top:12px">Allow sudo elevation
                        <input type="checkbox" name="allow_sudo" data-testid="ed-ssh-add-sudo" title="Enabling sudo allows commands to run with elevated privileges on this host. Use only on trusted hosts.">
                    </label>
                    <div class="ed-ssh-sudo-warning" style="font-size:11px;color:var(--ed-text-dim);margin-top:4px">Warning: enabling sudo allows commands to run with elevated privileges. Use only on trusted hosts. No password is stored.</div>
                </div>`,
            onReady: (body) => {
                const sel = body.querySelector('[name="auth_type"]');
                const keyTa = body.querySelector('[name="private_key"]');
                const pwIn = body.querySelector('[name="password"]');
                const sync = () => {
                    const isPw = sel.value === 'password';
                    keyTa.hidden = isPw;
                    pwIn.hidden = !isPw;
                };
                sel.onchange = sync;
                sync();
            },
            onSubmit: async (vals, { setError }) => {
                const authType = vals.auth_type === 'password' ? 'password' : 'key';
                const body = {
                    name: (vals.name || '').trim(),
                    hostname: (vals.hostname || '').trim(),
                    port: parseInt(vals.port, 10) || 22,
                    user: (vals.user || '').trim(),
                    auth_type: authType,
                    allow_sudo: !!vals.allow_sudo,
                };
                if (!body.name || !body.hostname || !body.user) { setError('Name, hostname and user are required'); return false; }
                if (authType === 'key') {
                    body.private_key = vals.private_key || '';
                    if (!body.private_key.trim()) { setError('Private key is required for key authentication'); return false; }
                } else {
                    body.password = vals.password || '';
                    if (!body.password) { setError('Password is required for password authentication'); return false; }
                }
                try {
                    const resp = await apiFetch('/api/editor/ssh/hosts', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body),
                    });
                    if (!resp.ok) {
                        const data = await resp.json().catch(() => ({}));
                        setError(data.detail || `HTTP ${resp.status}`);
                        return false;
                    }
                    return true;
                } catch (e) {
                    setError(_sshErrorText(e));
                    return false;
                }
            },
        });
        if (!values) return; // cancelled
        addNotification(`SSH host "${(values.name || '').trim()}" added`, 'success');
        await loadHosts();
    };

    removeBtn.onclick = async () => {
        const host = selectedHost();
        if (!host) return;
        const ok = await showConfirmModal('Remove SSH host',
            `Remove "${host.name}" (${_sshHostTarget(host)})? The stored key/password is deleted too.`);
        if (!ok) return;
        try {
            const resp = await apiFetch(`/api/editor/ssh/hosts/${encodeURIComponent(host.id)}`, { method: 'DELETE' });
            if (!resp.ok && resp.status !== 204) throw new Error(`HTTP ${resp.status}`);
            addNotification(`SSH host "${host.name}" removed`, 'success');
        } catch (e) {
            addNotification(_sshErrorText(e), 'error');
        }
        await loadHosts();
    };

    if (openTerminalBtn) {
        openTerminalBtn.onclick = () => {
            const host = selectedHost();
            if (!host) return;
            const shell = content.closest('.ed-shell');
            const termStates = H._termStates;
            let st = null;
            if (termStates && shell) st = termStates.get(shell);
            if (!st) {
                // Open terminal panel first
                const toggle = shell.querySelector('[data-testid="ed-panel-toggle"]');
                if (toggle) toggle.click();
                // Re-query after toggle
                st = termStates && termStates.get(shell);
            }
            if (st) {
                const target = `ssh:${host.id}`;
                try { localStorage.setItem(H.TERM_TARGET_KEY, target); } catch {}
                st.target = target;
                // Sync button label
                const btn = st.panel.querySelector('[data-testid="ed-term-target"]');
                if (btn) {
                    const label = _termSshLabel(host.id, st.sshHosts);
                    btn.textContent = label;
                    btn.title = `Shell target: ${st.target} — click to change`;
                }
                // Reconnect sessions
                for (const sess of st.sessions) {
                    if (sess.ws) { try { sess.ws.close(); } catch {} sess.ws = null; }
                    if (sess.reconnectTimer) { clearTimeout(sess.reconnectTimer); sess.reconnectTimer = 0; }
                    // _termConnectWs is defined in terminal module, call via H
                    if (H._termConnectWs) H._termConnectWs(sess);
                }
            }
            addNotification(`Terminal opened on ${host.name}`, 'success');
            if (host.allow_sudo) {
                setBanner('warn', 'Sudo elevation is enabled for this host — commands will run with elevated privileges.');
            }
        };
    }

    loadHosts();
}

/** Renders the read-only project rows (marker badges) under the dir input. */
function _sshRenderProjects(content, host, listEl, path, entries) {
    listEl.replaceChildren();
    if (!entries.length) {
        listEl.appendChild(_el('div', 'ed-ssh-empty', `No project directories under ${path}.`));
        return;
    }
    for (const entry of entries) {
        const row = _el('div', 'ed-ssh-proj');
        row.dataset.testid = 'ed-ssh-proj-row';
        row.title = entry.path;
        row.tabIndex = 0;
        row.setAttribute('role','button');
        row.appendChild(_el('span', 'ed-ssh-proj-name', entry.name));
        const badges = _el('span', 'ed-ssh-badges');
        for (const m of _sshProjectBadges(entry)) {
            const b = _el('span', 'ed-ssh-badge', m);
            b.dataset.marker = m;
            badges.appendChild(b);
        }
        row.appendChild(badges);
        const open = () => _renderRemoteProject(content, host, entry);
        row.onclick = open;
        row.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } };
        listEl.appendChild(row);
    }
}

// ── Single-file mode ───────────────────────────────────────────────────────
async function _loadFile(content, path) {
    const st = { path, encoding: 'utf-8', eol: 'lf', mtime: null, original: null,
        dirty: false, saving: false, binary: false, sizeBytes: 0, wrap: _editorSettings.wrap };
    _states.set(content, st);
    content.dataset.editorPath = path;
    _loading(content, `Loading ${_nameOf(path)}…`);

    try {
        const statResp = await apiFetch(`/api/files/stat?path=${encodeURIComponent(path)}`);
        if (!statResp.ok) {
            let d; try { d = await statResp.json(); } catch {}
            throw new Error(d?.detail || `HTTP ${statResp.status}`);
        }
        const info = await statResp.json();
        st.sizeBytes = info.size || 0;
        st.mtime = typeof info.modified === 'number' ? info.modified : null;
        if (st.sizeBytes > MAX_VIEW_SIZE) {
            _renderSingleError(content, '🐘', 'File Too Large',
                `${_nameOf(path)} is ${formatBytes(st.sizeBytes)} — larger than the ${formatBytes(MAX_VIEW_SIZE)} view limit. Files up to ${formatBytes(MAX_VIEW_SIZE)} open read-only.`);
            return;
        }

        const resp = await apiFetch(`/api/files/raw?path=${encodeURIComponent(path)}`);
        if (!resp.ok) {
            let d; try { d = await resp.json(); } catch {}
            throw new Error(d?.detail || `HTTP ${resp.status}`);
        }
        const buf = await resp.arrayBuffer();

        let isBinary = false;
        for (const b of new Uint8Array(buf.slice(0, BINARY_SNIFF_BYTES))) {
            if (b === 0) { isBinary = true; break; }
        }
        if (isBinary) {
            st.binary = true;
            if (_isImageName(path)) {
                _renderImagePreview(content, path, st.sizeBytes, false);
                return;
            }
            _renderSingleError(content, '🚫', 'Binary File',
                `${_nameOf(path)} appears to be a binary file (${formatBytes(st.sizeBytes)}). The Code Editor can only edit plain-text files.`);
            return;
        }

        const decoded = _decodeBuffer(buf);
        st.original = decoded.text;
        st.encoding = decoded.encoding;
        st.eol = decoded.eol;
        // Between the edit limit and the view wall (#57): readable, not editable.
        st.readOnly = st.sizeBytes > MAX_EDIT_SIZE;

        _renderSingle(content, st);
        _updateWindowTitle(content);
        _termSyncCwd(content);
    } catch (e) {
        _renderSingleError(content, '⚠️', 'Could Not Load File', e.message);
    }
}

function _renderSingle(content, st) {
    const name = _nameOf(st.path);
    const lang = _detectMode(st.path);
    const isMd = _isMarkdown(st.path);
    const parts = st.path.replace(/\/+$/, '').split('/').filter(Boolean);
    const crumbs = parts.slice(0, -1).map(p =>
        `<span class="ed-crumb">${escapeHtml(p)}</span><span class="ed-crumb-sep">›</span>`).join('');

    content.replaceChildren(_frag(`
        <div class="ed-root ed-single" data-testid="editor-root">
            <div class="ed-breadcrumbs" data-testid="ed-breadcrumbs">
                ${crumbs}<span class="ed-crumb current">${escapeHtml(name)}</span>
                <span class="ed-crumb-actions">
                    ${isMd ? '<button class="ed-tb-btn" data-testid="ed-preview">Preview</button>' : ''}
                    <button class="ed-tb-btn" data-testid="ed-wrap">Wrap: ${st.wrap ? 'On' : 'Off'}</button>
                    <button class="ed-tb-btn" data-testid="ed-save" title="Save (Ctrl+S)">Save</button>
                </span>
            </div>
            <div class="ed-main"></div>
            <div class="ed-statusbar" data-testid="ed-statusbar">
                <span class="ed-sb-left">
                    <span class="ed-sb-item" data-testid="ed-sb-problems">⊘ 0  ⚠ 0</span>
                </span>
                <span class="ed-sb-right">
                    <span class="ed-sb-item" data-testid="ed-pos">Ln 1, Col 1</span>
                    <span class="ed-sb-item" data-testid="ed-sel" hidden></span>
                    <span class="ed-sb-item clickable" data-testid="ed-spaces" title="Indentation">${_indentLabel()}</span>
                    <span class="ed-sb-item" data-testid="ed-enc">${st.encoding === 'utf-8' ? 'UTF-8' : 'Latin-1'}</span>
                    <span class="ed-sb-item" data-testid="ed-eol">${st.eol === 'crlf' ? 'CRLF' : 'LF'}</span>
                    <span class="ed-sb-item" data-testid="ed-lang">${lang ? escapeHtml(lang.label) : 'Plain Text'}</span>
                    <span class="ed-sb-item" data-testid="ed-readonly" hidden>🔒 Read-only</span>
                </span>
            </div>
        </div>`));

    const main = content.querySelector('.ed-main');
    if (st.readOnly) {
        // Read-only wall (#57): no editor mount, save disabled, status bar says so.
        const saveBtn = content.querySelector('[data-testid="ed-save"]');
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.title = `Read-only — larger than the ${formatBytes(MAX_EDIT_SIZE)} edit limit`;
        }
        const wrapBtn = content.querySelector('[data-testid="ed-wrap"]');
        if (wrapBtn) wrapBtn.hidden = true;
        const roEl = content.querySelector('[data-testid="ed-readonly"]');
        if (roEl) roEl.hidden = false;
        _renderReadOnlyView(main, st);
    } else {
        _mountEditor(main, st, {
            onDirty: (dirty) => {
                if (dirty) content.dataset.editorDirty = '1';
                else delete content.dataset.editorDirty;
                _updateWindowTitle(content);
            },
            onCursor: () => _updateSingleStatusBar(content),
            onSave: () => _save(content),
            onSaveAs: () => _saveAs(content, st),
            onWrap: () => {
                _toggleWrap(main, st);
                const b = content.querySelector('[data-testid="ed-wrap"]');
                if (b) b.textContent = `Wrap: ${st.wrap ? 'On' : 'Off'}`;
            },
        });
        content.querySelector('[data-testid="ed-wrap"]').onclick = () => {
            _toggleWrap(main, st);
            content.querySelector('[data-testid="ed-wrap"]').textContent = `Wrap: ${st.wrap ? 'On' : 'Off'}`;
        };
        content.querySelector('[data-testid="ed-save"]').onclick = () => _save(content);
        const previewBtn = content.querySelector('[data-testid="ed-preview"]');
        if (previewBtn) previewBtn.onclick = () => _togglePreview(main, st, previewBtn);
        const langEl = content.querySelector('[data-testid="ed-lang"]');
        if (langEl) {
            langEl.classList.add('clickable');
            langEl.title = 'Change language mode';
            langEl.onclick = () => _showLanguageMenu(st, langEl, () => _updateSingleStatusBar(content));
        }
        const spacesEl = content.querySelector('[data-testid="ed-spaces"]');
        if (spacesEl) {
            spacesEl.classList.add('clickable');
            spacesEl.title = 'Indentation';
            spacesEl.onclick = () => _showIndentMenu(spacesEl);
        }
    }
    _updateSingleStatusBar(content);
}

function _isMarkdown(path) {
    const base = path.split('/').pop().toLowerCase();
    return base.endsWith('.md') || base.endsWith('.markdown');
}

function _isImageName(path) {
    const base = path.split('/').pop().toLowerCase();
    const dot = base.lastIndexOf('.');
    return dot > 0 && IMAGE_EXTS.includes(base.slice(dot + 1));
}

/** Inline file URL for previews — <img> cannot send the bearer header, so the
 *  token rides in the query string (same pattern as ethos-books/ethos-photos).
 *  /api/files/raw answers nosniff + sandbox CSP, so the preview is inert. */
function _mediaUrl(path) {
    const token = localStorage.getItem('token') || '';
    return `/api/files/raw?path=${encodeURIComponent(path)}&token=${encodeURIComponent(token)}`;
}

/** Read-only view for files between MAX_EDIT_SIZE and MAX_VIEW_SIZE (#57): no
 *  CodeMirror mount (a ~20 MB buffer would be slow), just the decoded text. */
function _renderReadOnlyView(hostEl, st) {
    const pre = _el('pre', 'ed-readonly-view');
    pre.dataset.testid = 'ed-readonly-view';
    pre.textContent = st.original || '';
    hostEl.replaceChildren(pre);
}

/** Image preview replacing the "Binary File" screen for known image types (#57). */
function _renderImagePreview(hostEl, path, sizeBytes, paneMode) {
    const wrap = _el('div', paneMode ? 'ed-pane-image' : 'ed-root ed-image-preview');
    if (!paneMode) wrap.dataset.testid = 'editor-image';
    const img = document.createElement('img');
    img.className = 'ed-image-preview-img';
    img.alt = _nameOf(path);
    img.src = _mediaUrl(path);
    img.addEventListener('error', () => {
        wrap.replaceChildren(
            _el('div', 'ed-bin-icon', '🖼️'),
            _el('div', 'ed-bin-title', 'Image Failed to Load'),
            _el('div', 'ed-bin-msg', `Could not render ${_nameOf(path)} (${formatBytes(sizeBytes)}).`));
    });
    wrap.appendChild(img);
    wrap.appendChild(_el('div', 'ed-bin-msg', `${_nameOf(path)} · ${formatBytes(sizeBytes)} — read-only preview`));
    hostEl.replaceChildren(wrap);
}

function _renderSingleError(content, icon, title, msg) {
    const root = _el('div', 'ed-root');
    root.dataset.testid = 'editor-error';
    root.appendChild(_el('div', 'ed-bin-icon', icon));
    root.appendChild(_el('div', 'ed-bin-title', title));
    root.appendChild(_el('div', 'ed-bin-msg', msg));
    content.replaceChildren(root);
}

function _updateSingleStatusBar(content) {
    const st = _states.get(content);
    if (!st) return;
    const posEl = content.querySelector('[data-testid="ed-pos"]');
    const selEl = content.querySelector('[data-testid="ed-sel"]');
    if (!posEl) return;
    if (st.cm) {
        const cur = st.cm.getCursor();
        const sel = st.cm.getSelection();
        posEl.textContent = `Ln ${cur.line + 1}, Col ${cur.ch + 1}`;
        if (sel) {
            selEl.hidden = false;
            selEl.textContent = `Sel ${sel.length}`;
        } else selEl.hidden = true;
    }
    const langEl = content.querySelector('[data-testid="ed-lang"]');
    if (langEl) {
        const l = st.langOverride || _detectMode(st.path);
        langEl.textContent = l ? l.label : 'Plain Text';
    }
}

// ── Project workbench ──────────────────────────────────────────────────────
async function _openProject(content, root) {
    const shell = content.closest('.ed-shell');
    // Keep the bottom panel alive across project switches: it lives under the
    // project DOM while a project is open, so re-parent it first.
    _parkPanel(shell);
    _teardownProject(content);
    _loading(content, `Opening ${root}…`);

    // A recent entry can point at a folder that no longer exists — say so
    // instead of rendering a half-broken workbench.
    try {
        const statResp = await apiFetch(`/api/files/stat?path=${encodeURIComponent(root)}`);
        if (!statResp.ok) {
            addNotification(`Folder not found: ${root}`, 'error');
            try {
                await apiFetch(`/api/editor/projects/recent?path=${encodeURIComponent(root)}`, { method: 'DELETE' });
            } catch {}
            _renderWelcome(content);
            return;
        }
        const info = await statResp.json();
        if (!info.is_dir) {
            addNotification(`Not a folder: ${root}`, 'error');
            _renderWelcome(content);
            return;
        }
    } catch {
        _renderWelcome(content);
        return;
    }

    try {
        await apiFetch('/api/editor/projects/recent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: root }),
        });
    } catch {}

    const name = root.replace(/\/+$/, '').split('/').pop() || '/';
    content.replaceChildren(_frag(`
        <div class="ed-root ed-proj" data-testid="ed-project" data-root="${escapeAttr(root)}">
            <div class="ed-workbench">
                <div class="ed-activitybar" data-testid="ed-activitybar">
                    <button class="ed-ab-item active" data-view="explorer" data-testid="ed-ab-explorer" title="Explorer">${_abIcon('explorer')}</button>
                    <button class="ed-ab-item" data-view="search" data-testid="ed-ab-search" title="Search">${_abIcon('search')}</button>
                    <button class="ed-ab-item" data-view="outline" data-testid="ed-ab-outline" title="Outline">${_abIcon('outline')}</button>
                    <button class="ed-ab-item" data-view="scm" data-testid="ed-ab-scm" title="Source Control">${_abIcon('scm')}<span class="ed-ab-badge" data-testid="ed-scm-badge" hidden>0</span></button>
                    <button class="ed-ab-item ed-chat-ab" data-view="chat" data-testid="ed-ab-chat" title="Chat (Ctrl+Alt+I)">${_abIcon('chat')}</button>
                </div>
                <div class="ed-sidebar" data-testid="ed-sidebar">
                    <div class="ed-side-view" data-view="explorer" data-testid="ed-side-explorer">
                        <div class="ed-side-header">
                            <span>EXPLORER</span>
                            <span class="ed-explorer-actions">
                                <button class="ed-tb-btn ed-icon-btn" data-testid="ed-new-file" title="New File">${_tbIcon('newFile')}</button>
                                <button class="ed-tb-btn ed-icon-btn" data-testid="ed-new-folder" title="New Folder">${_tbIcon('newFolder')}</button>
                                <button class="ed-tb-btn ed-icon-btn" data-testid="ed-tree-refresh" title="Refresh">${_tbIcon('refresh')}</button>
                                <button class="ed-tb-btn ed-icon-btn" data-testid="ed-collapse-all" title="Collapse All Folders">${_tbIcon('collapseAll')}</button>
                                <button class="ed-tb-btn ed-icon-btn" data-testid="ed-reveal-active" title="Reveal Active File">${_tbIcon('reveal')}</button>
                            </span>
                        </div>
                        <div class="ed-explorer-section" data-testid="ed-explorer-section">
                            <span class="ed-tree-caret">▾</span>
                            <span class="ed-tree-icon dir">${_treeIconSvg(true, true)}</span>
                            <span class="ed-explorer-name" data-testid="ed-explorer-name">${escapeHtml(name)}</span>
                        </div>
                        <div class="ed-tree" data-testid="ed-tree" data-dir="${escapeAttr(root)}"></div>
                    </div>
                    <div class="ed-side-view" data-view="search" data-testid="ed-side-search" hidden>
                        <div class="ed-side-header"><span>SEARCH</span></div>
                        <div class="ed-search-wrap">
                            <input class="ed-search-input" data-testid="ed-search-input" type="text"
                                placeholder="Search in project" spellcheck="false" autocomplete="off">
                            <div class="ed-search-opts">
                                <button class="ed-tb-btn ed-search-mode active" data-mode="content" data-testid="ed-search-mode-content" title="Search file contents">Content</button>
                                <button class="ed-tb-btn ed-search-mode" data-mode="name" data-testid="ed-search-mode-name" title="Search file names">Names</button>
                                <label class="ed-search-opt" title="Case sensitive"><input type="checkbox" data-testid="ed-search-case"> Aa</label>
                                <label class="ed-search-opt" title="Use regular expression"><input type="checkbox" data-testid="ed-search-regex"> .*</label>
                            </div>
                        </div>
                        <div class="ed-search-results" data-testid="ed-search-results">
                            <div class="ed-out-empty">Type to search the project.</div>
                        </div>
                    </div>
                    <div class="ed-side-view" data-view="outline" data-testid="ed-side-outline" hidden>
                        <div class="ed-side-header"><span>OUTLINE</span></div>
                        <div class="ed-outline" data-testid="ed-outline">
                            <div class="ed-outline-empty">Open a file to see its symbols.</div>
                        </div>
                    </div>
                    <div class="ed-side-view" data-view="scm" data-testid="ed-side-scm" hidden>
                        <div class="ed-side-header">
                            <span>SOURCE CONTROL</span>
                            <span class="ed-explorer-actions">
                                <button class="ed-tb-btn" data-testid="ed-stage-all" title="Stage all changes">⊞</button>
                                <button class="ed-tb-btn" data-testid="ed-pull" title="Pull">↓</button>
                                <button class="ed-tb-btn" data-testid="ed-push" title="Push">↑</button>
                                <button class="ed-tb-btn" data-testid="ed-fetch" title="Fetch all remotes">⤓</button>
                                <button class="ed-tb-btn" data-testid="ed-scm-refresh" title="Refresh">⟳</button>
                                <button class="ed-tb-btn" data-testid="ed-scm-more" title="More">⋯</button>
                            </span>
                        </div>
                        <div class="ed-scm-commit">
                            <textarea class="ed-scm-msg" data-testid="ed-commit-msg" rows="2"
                                placeholder="Message (Ctrl+Enter to commit)" spellcheck="false"></textarea>
                            <label class="ed-scm-amend" data-testid="ed-commit-amend-label"
                                title="Amend the previous commit instead of creating a new one">
                                <input type="checkbox" data-testid="ed-commit-amend"> Amend last commit
                            </label>
                            <button class="ed-scm-commit-btn" data-testid="ed-commit" disabled>✓ Commit</button>
                        </div>
                        <div class="ed-scm-body">
                            <div class="ed-scm-merge-warn" data-testid="ed-scm-merge-warn" hidden></div>
                            <div class="ed-scm-merge-warn" data-testid="ed-scm-rebase-warn" hidden></div>
                            <div class="ed-scm-files ed-scm-conflicts" data-testid="ed-scm-conflicts" hidden></div>
                            <div class="ed-scm-section">STAGED <span class="ed-scm-count" data-testid="ed-scm-staged-count"></span></div>
                            <div class="ed-scm-files" data-testid="ed-scm-staged"></div>
                            <div class="ed-scm-section">CHANGES <span class="ed-scm-count" data-testid="ed-scm-changes-count"></span></div>
                            <div class="ed-scm-files" data-testid="ed-scm-changes"></div>
                            <div class="ed-scm-section ed-scm-sec" data-sec="branches" data-testid="ed-scm-branches-head">
                                <span class="ed-scm-caret">▸</span>BRANCHES <span class="ed-scm-count" data-testid="ed-scm-branches-count"></span>
                                <span class="ed-scm-sec-actions"><button class="ed-tb-btn" data-testid="ed-branch-new" title="Create new branch">＋</button></span>
                            </div>
                            <div class="ed-scm-files ed-scm-sec-body" data-testid="ed-scm-branches" hidden></div>
                            <div class="ed-scm-section ed-scm-sec" data-sec="remotes" data-testid="ed-scm-remotes-head">
                                <span class="ed-scm-caret">▸</span>REMOTES <span class="ed-scm-count" data-testid="ed-scm-remotes-count"></span>
                                <span class="ed-scm-sec-actions"><button class="ed-tb-btn" data-testid="ed-remote-add" title="Add remote">＋</button></span>
                            </div>
                            <div class="ed-scm-files ed-scm-sec-body" data-testid="ed-scm-remotes" hidden></div>
                            <div class="ed-scm-section ed-scm-sec" data-sec="stash" data-testid="ed-scm-stash-head">
                                <span class="ed-scm-caret">▸</span>STASH <span class="ed-scm-count" data-testid="ed-scm-stash-count"></span>
                                <span class="ed-scm-sec-actions"><button class="ed-tb-btn" data-testid="ed-stash-save" title="Stash current changes">Save</button></span>
                            </div>
                            <div class="ed-scm-files ed-scm-sec-body" data-testid="ed-scm-stash" hidden></div>
                            <div class="ed-scm-section">HISTORY</div>
                            <div class="ed-scm-history" data-testid="ed-scm-history"></div>
                        </div>
                    </div>
                </div>
                <div class="ed-side-resize" data-testid="ed-side-resize" title="Drag to resize the sidebar"></div>
                <div class="ed-maincol" data-testid="ed-maincol">
                    <div class="ed-tabs" data-testid="ed-tabs"></div>
                    <div class="ed-breadcrumbs" data-testid="ed-breadcrumbs" hidden></div>
                    <div class="ed-editors" data-testid="ed-editors">
                        <div class="ed-editors-empty" data-testid="ed-editors-empty">
                            <div class="ed-editors-empty-icon">⌨</div>
                            <div>No file active</div>
                            <div class="ed-editors-empty-hint">Pick a file from the Explorer to start editing.</div>
                            <div class="ed-editors-empty-keys">
                                <span><kbd>Ctrl+P</kbd> Quick Open</span>
                                <span><kbd>Ctrl+F</kbd> Find</span>
                                <span><kbd>Ctrl+\`</kbd> Terminal</span>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="ed-chat-resize" data-testid="ed-chat-resize" title="Drag to resize the chat" hidden></div>
                <aside class="ed-chat" data-testid="ed-chat" hidden>
                    <div class="ed-chat-head">
                        <span>CHAT <span class="ed-chat-conn" data-chat-conn title="Provider reachable"></span></span>
                        <span class="ed-chat-head-actions">
                            <button class="ed-tb-btn" data-chat="new" title="New chat">＋</button>
                            <button class="ed-tb-btn" data-chat="history" title="History">☰</button>
                            <button class="ed-tb-btn" data-chat="pi" title="Hand this prompt to pi, the local coding agent, in this project">⚡pi</button>
                            <button class="ed-tb-btn" data-chat="settings" title="Providers and API keys">⚙</button>
                            <button class="ed-tb-btn" data-chat="close" title="Close (Ctrl+Alt+I)">✕</button>
                        </span>
                    </div>
                    <div class="ed-chat-pickers">
                        <select class="ed-chat-select" data-chat-provider title="Provider"></select>
                        <select class="ed-chat-select" data-chat-model title="Model"></select>
                        <button class="ed-tb-btn" data-chat="models" title="Refresh the model list">⟳</button>
                    </div>
                    <div class="ed-chat-ctx" data-chat-ctx hidden></div>
                    <div class="ed-chat-msgs" data-testid="ed-chat-msgs">
                        <div class="ed-chat-empty">Ask about this project. With <b>⚡ auto</b> on, every message carries
                            the project tree, the open tabs and the active file; ＋ file / ＋ selection add more.
                            <kbd>Ctrl+Alt+I</kbd> toggles this panel.</div>
                    </div>
                    <div class="ed-chat-set" data-testid="ed-chat-settings" hidden></div>
                    <div class="ed-chat-composer">
                        <div class="ed-chat-tools">
                            <button class="ed-tb-btn ed-chat-auto" data-chat="ctx-auto"
                                title="Send the project tree, the open tabs and the active file with every message">⚡ auto</button>
                            <button class="ed-tb-btn" data-chat="ctx-file" title="Attach the active file">＋ file</button>
                            <button class="ed-tb-btn" data-chat="ctx-sel" title="Attach the current selection">＋ selection</button>
                            <button class="ed-tb-btn" data-chat="ctx-clear" title="Clear the attachments">✕ context</button>
                        </div>
                        <textarea class="ed-chat-input" data-testid="ed-chat-input" rows="3" spellcheck="false"
                            placeholder="Ask about the code — Enter sends, Shift+Enter adds a line"></textarea>
                        <div class="ed-chat-actions">
                            <span class="ed-chat-hint" data-chat-hint></span>
                            <button class="ed-chat-send" data-chat="send">Send</button>
                            <button class="ed-chat-stop" data-chat="stop" hidden>Stop</button>
                        </div>
                    </div>
                </aside>
            </div>
            <div class="ed-statusbar" data-testid="ed-statusbar">
                <span class="ed-sb-left">
                    <span class="ed-sb-item ed-sb-branch" data-testid="ed-sb-branch" hidden></span>
                    <span class="ed-sb-item" data-testid="ed-sb-problems">⊘ 0  ⚠ 0</span>
                </span>
                <span class="ed-sb-right">
                    <span class="ed-sb-item" data-testid="ed-pos">Ln 1, Col 1</span>
                    <span class="ed-sb-item" data-testid="ed-sel" hidden></span>
                    <span class="ed-sb-item clickable" data-testid="ed-spaces" title="Indentation">${_indentLabel()}</span>
                    <span class="ed-sb-item" data-testid="ed-enc">UTF-8</span>
                    <span class="ed-sb-item" data-testid="ed-eol">LF</span>
                    <span class="ed-sb-item" data-testid="ed-lang">Plain Text</span>
                    <span class="ed-sb-item" data-testid="ed-readonly" hidden>🔒 Read-only</span>
                </span>
            </div>
        </div>`));

    const proj = content.querySelector('.ed-proj');
    proj.__tabs = [];
    proj.__active = null;
    proj.__git = null;
    proj.__sideView = 'explorer';

    // Move the shell-level terminal panel into the editor column (VS Code layout).
    const panel = shell ? shell.querySelector('[data-testid="ed-panel"]') : null;
    if (panel) proj.querySelector('[data-testid="ed-maincol"]').appendChild(panel);

    const treeEl = proj.querySelector('[data-testid="ed-tree"]');
    treeEl.dataset.dir = root;
    _renderTree(treeEl, root);
    proj.querySelector('[data-testid="ed-new-file"]').onclick = () => _treeNewItem(proj, root, 'file');
    proj.querySelector('[data-testid="ed-new-folder"]').onclick = () => _treeNewItem(proj, root, 'folder');
    proj.querySelector('[data-testid="ed-tree-refresh"]').onclick = () => {
        const dir = treeEl.dataset.dir;
        if (dir) _renderTree(treeEl, dir);
    };
    proj.querySelector('[data-testid="ed-collapse-all"]').onclick = () => {
        const dir = treeEl.dataset.dir;
        if (dir) _renderTree(treeEl, dir);
    };
    proj.querySelector('[data-testid="ed-reveal-active"]').onclick = () => {
        const active = proj.__active;
        if (active) _revealInTree(proj, active.path);
    };
    const rootSection = proj.querySelector('[data-testid="ed-explorer-section"]');
    if (rootSection) {
        rootSection.onclick = () => {
            const collapsed = treeEl.hidden;
            treeEl.hidden = !collapsed;
            rootSection.querySelector('.ed-tree-caret').textContent = collapsed ? '▾' : '▸';
        };
    }

    _initSearchView(proj);
    _initOutlineView(proj);
    _initSideResize(proj);
    for (const btn of proj.querySelectorAll('.ed-ab-item')) {
        if (btn.dataset.view === 'chat') { btn.onclick = () => _chatToggle(proj); continue; }
        btn.onclick = () => _setSideView(proj, btn.dataset.view);
    }
    _initChat(proj);
    _initScmView(proj);

    const problemsEl = proj.querySelector('[data-testid="ed-sb-problems"]');
    if (problemsEl) {
        problemsEl.classList.add('clickable');
        problemsEl.title = 'Show Problems panel';
        problemsEl.onclick = () => {
            const ts = H._termStates.get(shell);
            if (ts) _termSetView(ts, 'problems');
        };
    }

    await _refreshGit(proj);
    _termSyncCwd(content);
    _updateWindowTitle(proj);
}

function _abIcon(kind) {
    const icons = {
        explorer: '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9h-9v8H6V5h8V3Zm1 1.4 5 5V3h-5v1.4Z"/></svg>',
        search: '<svg viewBox="0 0 24 24"><path d="M10.5 2a8.5 8.5 0 1 0 5.2 15.2l5 5 1.4-1.4-5-5A8.5 8.5 0 0 0 10.5 2Zm0 2a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Z"/></svg>',
        outline: '<svg viewBox="0 0 24 24"><path d="M4 4h3v2H4V4Zm5 0h11v2H9V4ZM4 11h3v2H4v-2Zm5 0h11v2H9v-2ZM4 18h3v2H4v-2Zm5 0h11v2H9v-2Z"/></svg>',
        scm: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.6"/><circle cx="6" cy="18" r="2.6"/><circle cx="18" cy="8" r="2.6"/><path d="M6 8.6v6.8M15.6 9.4c-.4 3.4-7 3.2-8.9 5.6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
        debug: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
        extensions: '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 3.5h7V24h-7v-7.5Z"/></svg>',
        chat: '<svg viewBox="0 0 24 24"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Zm2 2v10.9L9.1 15H19V6H6Zm2 2h9v2H8V8Zm0 4h6v2H8v-2Z"/></svg>',
    };
    return icons[kind] || '';
}

    return {
        // #225: the host symbols keep their underscore names (the convention
        // every sibling module follows — terminal.js et al.); app.js destructures
        // `_renderEditor`/`_openEditorForPath`, so the #224 extraction dropping
        // the underscores here broke the whole workbench render.
        _renderEditor: renderEditor, _openEditorForPath: openEditorForPath,
        _loadFile, _renderWelcome,
        _newProjectModal, _cloneRepoModal, _openProject, _isMarkdown,
        _isImageName, _renderReadOnlyView, _renderImagePreview,
    };
}
