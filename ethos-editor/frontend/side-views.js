// ── Side views: activity bar wiring, file tree, search, outline (#224, P3-04d-5) ──
// Extracted from app.js with the same blob-module pattern as its siblings:
// app.js fetches this file through the package UI asset endpoint
// (`/api/packages/<id>/ui/frontend/side-views.js`), imports it as a blob
// module and calls createSideViewsModule(H) with the shared host object H.
// The function bodies below are a verbatim move of app.js lines 1369–2047 as
// of commit eccad46 (#223) — no behavior change. The native `confirm(` in
// _treeDelete was converted to an EthOS confirm modal in #225 (P3-04d-6).
//
// Cross-module notes (#224): this module is created first, so it only
// destructures symbols app.js owns. Everything from shell-menus.js / tabs.js /
// find.js / scm*.js / editor-status.js resolves lazily through H at call time.

export function createSideViewsModule(H) {
    const {
        _states, _el, _frag, apiFetch, addNotification, _nameOf, _fileIconEl,
        _detectMode, LANG_BY_EXT, SIDEBAR_WIDTH_KEY, SIDEBAR_MIN_W,
        _shellOnDispose, showConfirmModal,
    } = H;
    // Owned by later modules and attached to the host after this module is
    // created — resolve lazily through H so instantiation order is free.
    const _showTreeMenu = (...args) => H._showTreeMenu(...args);
    const _openTab = (...args) => H._openTab(...args);
    const _refreshGit = (...args) => H._refreshGit(...args);
    const _renderTabs = (...args) => H._renderTabs(...args);
    const _renderBreadcrumbs = (...args) => H._renderBreadcrumbs(...args);
    const _updateStatusBar = (...args) => H._updateStatusBar(...args);
    const _reallyCloseTab = (...args) => H._reallyCloseTab(...args);
    const _revealLine = (...args) => H._revealLine(...args);
    const _scmPollStart = (...args) => H._scmPollStart(...args);
    const _scmPollStop = (...args) => H._scmPollStop(...args);

function _setSideView(proj, view) {
    const bar = proj.querySelector('.ed-activitybar');
    const sidebar = proj.querySelector('[data-testid="ed-sidebar"]');
    if (proj.__sideView === view) {
        sidebar.classList.toggle('collapsed');
        // A collapsed sidebar hides the SCM view — stop/resume its auto-refresh.
        if (view === 'scm') {
            if (sidebar.classList.contains('collapsed')) _scmPollStop(proj);
            else _scmPollStart(proj);
        }
        return;
    }
    proj.__sideView = view;
    sidebar.classList.remove('collapsed');
    for (const b of bar.querySelectorAll('.ed-ab-item')) b.classList.toggle('active', b.dataset.view === view);
    for (const v of sidebar.querySelectorAll('.ed-side-view')) v.hidden = (v.dataset.view !== view);
    _scmPollStop(proj);
    if (view === 'scm') { _refreshGit(proj); _scmPollStart(proj); }
    if (view === 'outline') _refreshOutline(proj);
    if (view === 'search') {
        const i = sidebar.querySelector('[data-testid="ed-search-input"]');
        if (i) setTimeout(() => i.focus(), 30);
    }
}

/** Drag-to-resize grip between the sidebar and the editor column. */
function _initSideResize(proj) {
    const sidebar = proj.querySelector('[data-testid="ed-sidebar"]');
    const grip = proj.querySelector('[data-testid="ed-side-resize"]');
    const workbench = proj.querySelector('.ed-workbench');
    if (!sidebar || !grip || !workbench) return;

    const maxW = () => Math.max(SIDEBAR_MIN_W + 40, Math.floor(workbench.getBoundingClientRect().width * 0.5));
    const applyWidth = (w) => { sidebar.style.width = `${Math.round(w)}px`; };
    const refreshEditors = () => {
        for (const t of proj.__tabs || []) { try { t.st?.cm?.refresh(); } catch {} }
    };

    try {
        const v = parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY) || '', 10);
        if (v >= SIDEBAR_MIN_W) applyWidth(Math.min(v, maxW()));
    } catch {}

    // Keep the sidebar within bounds when the window itself is resized.
    const onWinResize = () => {
        if (sidebar.classList.contains('collapsed')) return;
        const w = sidebar.getBoundingClientRect().width;
        if (w > maxW()) applyWidth(maxW());
    };
    window.addEventListener('resize', onWinResize);
    _shellOnDispose(proj.closest('.ed-shell'), () => window.removeEventListener('resize', onWinResize));

    grip.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const startW = sidebar.getBoundingClientRect().width;
        document.body.classList.add('ed-side-dragging');
        grip.classList.add('active');
        const onMove = (ev) => {
            applyWidth(Math.max(SIDEBAR_MIN_W, Math.min(maxW(), startW + (ev.clientX - e.clientX))));
            requestAnimationFrame(refreshEditors);
        };
        const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            document.body.classList.remove('ed-side-dragging');
            grip.classList.remove('active');
            refreshEditors();
            try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(sidebar.getBoundingClientRect().width))); } catch {}
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    });
}

// ── File tree (Explorer) ───────────────────────────────────────────────────
const _treeDirs = new WeakMap();

async function _renderTreeInto(treeEl, dir) {
    treeEl.dataset.dir = dir;
    treeEl.replaceChildren(_el('div', 'ed-tree-empty', 'Loading…'));
    let entries;
    try {
        const resp = await apiFetch(`/api/files?path=${encodeURIComponent(dir)}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        entries = (await resp.json()).files || [];
    } catch (e) {
        treeEl.replaceChildren(_el('div', 'ed-tree-error', `Could not load: ${e.message}`));
        return;
    }
    entries = entries.filter(e => !e.name.startsWith('.git'));
    entries.sort((a, b) => (b.is_dir - a.is_dir) || a.name.localeCompare(b.name, undefined, { numeric: true }));

    treeEl.replaceChildren();
    // Arbitrary nesting: indent by the number of ancestor `.ed-tree-kids`
    // containers (the CSS cascade only covers three levels).
    let depth = 0;
    for (let p = treeEl; p; p = p.parentElement) {
        if (p.classList && p.classList.contains('ed-tree-kids')) depth++;
    }
    const indent = `${14 + depth * 16}px`;
    if (!entries.length) {
        treeEl.replaceChildren(_el('div', 'ed-tree-empty', 'Empty folder'));
        _treeDirs.set(treeEl, []);
        return;
    }
    const dirs = [];
    for (const e of entries) {
        const row = _el('div', 'ed-tree-row');
        row.dataset.path = e.path;
        row.dataset.name = e.name;
        row.style.paddingLeft = indent;
        if (e.is_dir) {
            row.dataset.isDir = '1';
            row.appendChild(_el('span', 'ed-tree-caret', '▸'));
            const icon = _el('span', 'ed-tree-icon dir');
            icon.replaceChildren(_frag(_treeIconSvg(true, false)));
            row.appendChild(icon);
            row.appendChild(_el('span', 'ed-tree-name', e.name));
            const kids = document.createElement('div');
            kids.className = 'ed-tree-kids';
            kids.hidden = true;
            row.onclick = () => _toggleDir(row);
            row.oncontextmenu = (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                _showTreeMenu(ev.clientX, ev.clientY, [
                    { label: 'New File', action: () => _treeNewItem(row.closest('.ed-proj'), e.path, 'file') },
                    { label: 'New Folder', action: () => _treeNewItem(row.closest('.ed-proj'), e.path, 'folder') },
                    { label: 'Rename…', action: () => _treeRename(row, e.path) },
                    { label: 'Delete', danger: true, action: () => _treeDelete(row, e.path) },
                ]);
            };
            treeEl.appendChild(row);
            treeEl.appendChild(kids);
            dirs.push({ row, kids, dir: e.path });
        } else {
            row.appendChild(_el('span', 'ed-tree-caret'));
            row.appendChild(_fileIconEl(e.path));
            row.appendChild(_el('span', 'ed-tree-name', e.name));
            row.onclick = () => {
                const proj = treeEl.closest('.ed-proj');
                if (proj) _openTab(proj, e.path);
            };
            row.oncontextmenu = (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                _showTreeMenu(ev.clientX, ev.clientY, [
                    { label: 'Open', action: () => { const p = treeEl.closest('.ed-proj'); if (p) _openTab(p, e.path); } },
                    { label: 'Rename…', action: () => _treeRename(row, e.path) },
                    { label: 'Delete', danger: true, action: () => _treeDelete(row, e.path) },
                ]);
            };
            treeEl.appendChild(row);
        }
    }
    _treeDirs.set(treeEl, dirs);
    const proj = treeEl.closest('.ed-proj');
    if (proj && proj.__active) _syncTreeSelection(proj, proj.__active);
}

/** Highlight the Explorer row that belongs to the active tab. */
function _syncTreeSelection(proj, tab) {
    if (!proj) return;
    for (const r of proj.querySelectorAll('.ed-tree-row.selected')) r.classList.remove('selected');
    if (!tab) return;
    const row = [...proj.querySelectorAll('.ed-tree-row')].find(r => r.dataset.path === tab.path);
    if (!row) return;
    row.classList.add('selected');
    row.scrollIntoView({ block: 'nearest' });
}

/** Unsaved indicator: the EthOS host owns the window title and taskbar label,
 *  so the editor reports dirty state in its own status bar instead. */
function _updateWindowTitle(ref) {
    const winEl = ref && ref.closest ? ref.closest('.app-window') : null;
    if (!winEl) return;
    const content = winEl.querySelector('.ed-content');
    if (!content) return;
    const proj = content.querySelector('.ed-proj');
    const single = _states.get(content);
    const dirty = proj
        ? (proj.__tabs || []).some(t => t.dirty)
        : !!(single && single.dirty);
    const bar = content.querySelector('[data-testid="ed-statusbar"] .ed-sb-left');
    if (!bar) return;
    let dot = bar.querySelector('[data-testid="ed-dirty"]');
    if (!dirty) {
        if (dot) dot.remove();
        return;
    }
    if (!dot) {
        dot = document.createElement('span');
        dot.className = 'ed-sb-item';
        dot.setAttribute('data-testid', 'ed-dirty');
        dot.title = 'Unsaved changes';
        bar.appendChild(dot);
    }
    dot.textContent = '● Unsaved';
}

/** Language choices for the status-bar picker. */
function _languageChoices() {
    const seen = new Map();
    for (const v of Object.values(LANG_BY_EXT)) {
        if (v && !seen.has(v.label)) seen.set(v.label, v);
    }
    const list = [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
    return [{ mode: null, label: 'Plain Text' }, ...list];
}

function _showLanguageMenu(st, anchor, sync) {
    if (!st) return;
    const current = st.langOverride || _detectMode(st.path);
    const items = _languageChoices().map(l => ({
        label: (current && current.label === l.label ? '✓ ' : '') + l.label,
        action: () => {
            st.langOverride = l;
            if (st.cm) {
                try { st.cm.setOption('mode', l.mode || 'text/plain'); st.cm.refresh(); } catch {}
            }
            sync();
        },
    }));
    const r = anchor.getBoundingClientRect();
    _showTreeMenu(r.left, r.top - 4, items, { up: true });
}

function _renderTree(treeEl, dir) { _renderTreeInto(treeEl, dir); }

function _treeIconSvg(isDir, open) {
    if (isDir) {
        return open
            ? '<svg viewBox="0 0 16 16"><path d="M1.5 3h4.2l1.3 1.5h7.5v2H1.5V3Zm0 3.5h13l-1.8 6H3.3L1.5 6.5Z"/></svg>'
            : '<svg viewBox="0 0 16 16"><path d="M1.5 3h4.2l1.3 1.5h7.5v8H1.5V3Z"/></svg>';
    }
    return '<svg viewBox="0 0 16 16"><path d="M4 1.5h5.2L12.5 5v9.5h-8.5V1.5Zm5 .9v2.8H11L9 2.4Z"/></svg>';
}

async function _toggleDir(row) {
    const treeEl = row.parentElement;
    const dirs = _treeDirs.get(treeEl) || [];
    const entry = dirs.find(d => d.row === row);
    if (!entry) return;
    const caret = row.querySelector('.ed-tree-caret');
    if (entry.kids.hidden) {
        entry.kids.hidden = false;
        caret.textContent = '▾';
        row.querySelector('.ed-tree-icon').replaceChildren(_frag(_treeIconSvg(true, true)));
        if (!entry.kids.dataset.loaded) {
            entry.kids.dataset.loaded = '1';
            await _renderTreeInto(entry.kids, entry.dir);
        }
    } else {
        entry.kids.hidden = true;
        caret.textContent = '▸';
        row.querySelector('.ed-tree-icon').replaceChildren(_frag(_treeIconSvg(true, false)));
    }
}

/** A file/folder name that is safe to append to a directory path. */
function _validEntryName(name) {
    return !!name && name !== '.' && name !== '..' && !/[/\\\x00]/.test(name);
}

/**
 * VS Code-style inline input at the top of a tree container.
 * Resolves the trimmed name, or null when cancelled.
 */
function _inlineTreeInput(container, { value = '', placeholder = 'Name', isDir = false } = {}) {
    return new Promise((resolve) => {
        const row = _el('div', 'ed-tree-row ed-tree-inline');
        row.appendChild(_el('span', 'ed-tree-caret', isDir ? '▸' : ''));
        const icon = _el('span', 'ed-tree-icon');
        icon.replaceChildren(_frag(_treeIconSvg(isDir, false)));
        row.appendChild(icon);
        const input = document.createElement('input');
        input.className = 'ed-tree-input';
        input.value = value;
        input.placeholder = placeholder;
        input.spellcheck = false;
        row.appendChild(input);
        container.prepend(row);
        let done = false;
        const finish = (val) => {
            if (done) return;
            done = true;
            const name = (val ?? '').trim();
            row.remove();
            resolve(name || null);
        };
        for (const ev of ['click', 'mousedown', 'dblclick']) {
            input.addEventListener(ev, (e) => e.stopPropagation());
        }
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(input.value); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
            e.stopPropagation();
        });
        input.addEventListener('blur', () => finish(input.value));
        setTimeout(() => { input.focus(); input.select(); }, 0);
    });
}

async function _treeNewItem(proj, dirPath, kind) {
    if (!proj) return;
    const root = proj.dataset.root.replace(/\/+$/, '') || '/';
    const dir = (dirPath || root).replace(/\/+$/, '') || '/';
    let container = null;
    if (dir === root) {
        container = proj.querySelector('[data-testid="ed-tree"]');
    } else {
        const row = [...proj.querySelectorAll('.ed-tree-row')].find(
            r => r.dataset.path === dir && r.dataset.isDir === '1');
        if (!row) { addNotification('Folder is not visible in the Explorer', 'warning'); return; }
        const kids = row.nextElementSibling;
        if (kids && kids.classList.contains('ed-tree-kids')) {
            if (kids.hidden) await _toggleDir(row);
            container = kids;
        }
    }
    if (!container) return;
    const name = await _inlineTreeInput(container, {
        value: kind === 'folder' ? 'new-folder' : 'untitled',
        placeholder: kind === 'folder' ? 'Folder name' : 'File name',
        isDir: kind === 'folder',
    });
    if (!name) return;
    if (!_validEntryName(name)) { addNotification('Invalid name', 'error'); return; }
    const full = `${dir.replace(/\/+$/, '')}/${name}`;
    try {
        const endpoint = kind === 'folder' ? '/api/files/mkdir' : '/api/files/touch';
        const resp = await apiFetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: full }),
        });
        if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
        await _renderTreeInto(container, dir);
        if (kind === 'file') _openTab(proj, full);
        await _refreshGit(proj);
    } catch (e) {
        addNotification(e.message || 'Could not create', 'error');
    }
}

/** Point open tabs at their new path after a rename (file or folder). */
function _retargetTabs(proj, oldPath, newPath) {
    if (!newPath) return;
    const setPath = (tab, p) => {
        tab.path = p;
        tab.el.dataset.path = p;
        tab.el.dataset.editorPath = p;
        if (tab.st) tab.st.path = p;
    };
    for (const tab of proj.__tabs || []) {
        if (tab.path === oldPath) setPath(tab, newPath);
        else if (tab.path.startsWith(`${oldPath}/`)) setPath(tab, newPath + tab.path.slice(oldPath.length));
    }
    _renderTabs(proj);
    if (proj.__active) _renderBreadcrumbs(proj, proj.__active);
    _updateStatusBar(proj);
}

async function _treeRename(row, path) {
    const proj = row.closest('.ed-proj');
    const treeEl = row.closest('.ed-tree-kids') || row.closest('.ed-tree');
    const nameEl = row.querySelector('.ed-tree-name');
    if (!nameEl) return;
    const current = _nameOf(path);
    const input = document.createElement('input');
    input.className = 'ed-tree-input';
    input.value = current;
    input.spellcheck = false;
    nameEl.replaceWith(input);
    row.classList.add('ed-tree-inline');
    setTimeout(() => { input.focus(); input.select(); }, 0);

    let done = false;
    const finish = async (commit) => {
        if (done) return;
        done = true;
        const name = input.value.trim();
        if (commit && name && name !== current) {
            if (!_validEntryName(name)) {
                addNotification('Invalid name', 'error');
            } else {
                try {
                    const resp = await apiFetch('/api/files/rename', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ path, new_name: name }),
                    });
                    if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
                    const r = await resp.json().catch(() => ({}));
                    if (proj) _retargetTabs(proj, path, r.path || path.replace(/[^/]+$/, name));
                } catch (e) {
                    addNotification(e.message, 'error');
                }
            }
        }
        if (treeEl && treeEl.dataset.dir) await _renderTreeInto(treeEl, treeEl.dataset.dir);
        if (proj) await _refreshGit(proj);
    };
    for (const ev of ['click', 'mousedown', 'dblclick']) {
        input.addEventListener(ev, (e) => e.stopPropagation());
    }
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
}

async function _treeDelete(row, path) {
    // #225: EthOS confirm modal instead of the native dialog.
    if (!(await showConfirmModal('Delete', `Delete ${_nameOf(path)}?`, { danger: true }))) return;
    try {
        const resp = await apiFetch('/api/files/delete', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths: [path] }),
        });
        if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
        const { op_id } = await resp.json();
        // Hard delete runs in a background op — wait for it to finish before
        // re-rendering the tree (single file/dir: well under 10 s).
        for (let i = 0; i < 50; i++) {
            await new Promise(r => setTimeout(r, 200));
            try {
                const opResp = await apiFetch(`/api/files/ops/${op_id}`);
                if (!opResp.ok) break;
                if ((await opResp.json()).status !== 'running') break;
            } catch { break; }
        }
    } catch (e) {
        addNotification(e.message, 'error');
        return;
    }
    const treeEl = row.closest('.ed-tree-kids') || row.closest('.ed-tree');
    if (treeEl && treeEl.dataset.dir) _renderTreeInto(treeEl, treeEl.dataset.dir);
    const proj = row.closest('.ed-proj');
    if (proj) {
        for (const t of [...(proj.__tabs || [])]) {
            if (t.path === path || t.path.startsWith(`${path}/`)) _reallyCloseTab(proj, t);
        }
        await _refreshGit(proj);
    }
}

// ── Search view ────────────────────────────────────────────────────────────
function _initSearchView(proj) {
    const input = proj.querySelector('[data-testid="ed-search-input"]');
    const caseCb = proj.querySelector('[data-testid="ed-search-case"]');
    const regexCb = proj.querySelector('[data-testid="ed-search-regex"]');
    proj.__searchMode = 'content';
    let timer = 0;
    const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(() => _runSearch(proj, input.value.trim()), 280);
    };
    input.addEventListener('input', schedule);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); _runSearch(proj, input.value.trim()); }
    });
    for (const cb of [caseCb, regexCb]) cb.addEventListener('change', schedule);
    for (const btn of proj.querySelectorAll('.ed-search-mode')) {
        btn.onclick = () => {
            proj.__searchMode = btn.dataset.mode;
            for (const b of proj.querySelectorAll('.ed-search-mode')) b.classList.toggle('active', b === btn);
            schedule();
        };
    }
}

function _searchOpts(proj) {
    return {
        caseSensitive: !!proj.querySelector('[data-testid="ed-search-case"]')?.checked,
        regex: !!proj.querySelector('[data-testid="ed-search-regex"]')?.checked,
    };
}

async function _runSearch(proj, q) {
    const box = proj.querySelector('[data-testid="ed-search-results"]');
    proj.__searchSeq = (proj.__searchSeq || 0) + 1;
    const my = proj.__searchSeq;
    if (!q) {
        box.replaceChildren(_el('div', 'ed-out-empty', 'Type to search the project.'));
        return;
    }
    box.replaceChildren(_el('div', 'ed-pane-loading', 'Searching…'));
    const mode = proj.__searchMode || 'content';
    const root = proj.dataset.root;
    try {
        if (mode === 'name') {
            const resp = await apiFetch(
                `/api/files/search?q=${encodeURIComponent(q)}&path=${encodeURIComponent(root)}&limit=300`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const d = await resp.json();
            if (my !== proj.__searchSeq) return;
            const results = (d.results || []).filter(r => !r.is_dir);
            box.replaceChildren();
            box.appendChild(_el('div', 'ed-search-count',
                `${results.length} file${results.length === 1 ? '' : 's'}${d.truncated ? ' (more…)' : ''} matching “${q}”`));
            if (!results.length) box.appendChild(_el('div', 'ed-out-empty', 'No files found.'));
            for (const r of results) {
                const row = _el('div', 'ed-search-row');
                row.appendChild(_fileIconEl(r.path));
                const dir = r.path.slice(0, r.path.length - r.name.length).replace(/\/$/, '');
                const nameEl = _el('span', 'ed-search-name', r.name);
                nameEl.title = r.name;
                row.appendChild(nameEl);
                const dirEl = _el('span', 'ed-search-dir', dir);
                dirEl.title = dir;
                row.appendChild(dirEl);
                row.onclick = () => _openTab(proj, r.path);
                box.appendChild(row);
            }
            return;
        }

        const opts = _searchOpts(proj);
        const resp = await apiFetch(
            `/api/editor/search?repo=${encodeURIComponent(root)}&q=${encodeURIComponent(q)}`
            + `&regex=${opts.regex}&case_sensitive=${opts.caseSensitive}&max_results=300`);
        if (!resp.ok) {
            let detail = `HTTP ${resp.status}`;
            try { detail = (await resp.json()).detail || detail; } catch {}
            throw new Error(detail);
        }
        const d = await resp.json();
        if (my !== proj.__searchSeq) return;
        const results = d.results || [];
        const files = new Set(results.map(r => r.path)).size;
        box.replaceChildren();
        box.appendChild(_el('div', 'ed-search-count',
            `${results.length} match${results.length === 1 ? '' : 'es'} in ${files} file${files === 1 ? '' : 's'}`
            + `${d.truncated ? ' (more…)' : ''} · ${d.files_scanned ?? 0} scanned`));
        if (!results.length) box.appendChild(_el('div', 'ed-out-empty', 'No matches found.'));

        const groups = new Map();
        for (const r of results) {
            if (!groups.has(r.path)) groups.set(r.path, []);
            groups.get(r.path).push(r);
        }
        for (const [p, rows] of groups) {
            const dir = p.slice(0, p.length - _nameOf(p).length).replace(/\/$/, '');
            const head = _el('div', 'ed-search-file');
            head.title = p;
            head.appendChild(_fileIconEl(p));
            head.appendChild(_el('span', 'ed-search-name', _nameOf(p)));
            if (dir) head.appendChild(_el('span', 'ed-search-dir', dir));
            head.onclick = () => _openTab(proj, `${root.replace(/\/+$/, '')}/${p}`,
                { line: rows[0].line - 1, column: rows[0].column - 1 });
            box.appendChild(head);
            for (const r of rows) {
                const lineRow = _el('div', 'ed-search-line');
                lineRow.appendChild(_el('span', 'ed-search-ln', String(r.line)));
                lineRow.appendChild(_el('span', 'ed-search-text', (r.text || '').trim()));
                lineRow.onclick = () => _openTab(proj, `${root.replace(/\/+$/, '')}/${p}`,
                    { line: r.line - 1, column: r.column - 1 });
                box.appendChild(lineRow);
            }
        }
    } catch (e) {
        if (my !== proj.__searchSeq) return;
        box.replaceChildren(_el('div', 'ed-out-empty', e.message));
    }
}

// ── Outline view (symbols of the active file) ──────────────────────────────
const OUTLINE_GLYPHS = {
    function: 'ƒ', method: 'ƒ', class: '◆', type: 'T',
    heading: '#', property: '{}',
};

function _outlineDepth(indent, divisor = 2) {
    return Math.min(8, Math.floor(indent.replace(/\t/g, '    ').length / divisor));
}

/** Lightweight per-language symbol extraction (no parser/dependency). */
function _outlineSymbols(path, text) {
    const base = _nameOf(path).toLowerCase();
    const ext = base.includes('.') ? base.split('.').pop() : base;
    const lines = text.split('\n');
    const out = [];
    const add = (line, kind, name, depth = 0) => {
        if (!name) return;
        out.push({ line, kind, name: name.trim(), depth: Math.max(0, Math.min(8, depth)) });
    };

    if (ext === 'md' || ext === 'markdown') {
        for (let i = 0; i < lines.length; i++) {
            const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
            if (m) add(i, 'heading', m[2], m[1].length - 1);
        }
        return out;
    }
    if (ext === 'json' || ext === 'jsonc') {
        for (let i = 0; i < lines.length; i++) {
            const m = lines[i].match(/^\s{2}"([^"]+)"\s*:/) || lines[i].match(/^\s{2}'([^']+)'\s*:/);
            if (m) add(i, 'property', m[1], 0);
        }
        return out;
    }

    const jsLike = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue', 'svelte']);
    const pyLike = new Set(['py', 'pyw']);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) continue;
        let m;
        if (pyLike.has(ext)) {
            if ((m = line.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/))) { add(i, 'function', m[2], _outlineDepth(m[1], 4)); continue; }
            if ((m = line.match(/^(\s*)class\s+([A-Za-z_]\w*)/))) { add(i, 'class', m[2], _outlineDepth(m[1], 4)); continue; }
        } else if (jsLike.has(ext)) {
            if ((m = line.match(/^(\s*)(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/))) { add(i, 'function', m[2], _outlineDepth(m[1])); continue; }
            if ((m = line.match(/^(\s*)(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/))) { add(i, 'class', m[2], _outlineDepth(m[1])); continue; }
            if ((m = line.match(/^(\s*)(?:export\s+)?(?:declare\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/))) { add(i, 'type', m[2], _outlineDepth(m[1])); continue; }
            if ((m = line.match(/^(\s*)(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/))) { add(i, 'function', m[2], _outlineDepth(m[1])); continue; }
        } else if (ext === 'go') {
            if ((m = line.match(/^(\s*)(func|type)\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/))) {
                add(i, m[2] === 'type' ? 'type' : 'function', m[3], _outlineDepth(m[1], 4));
                continue;
            }
        } else if (ext === 'rs') {
            if ((m = line.match(/^(\s*)(?:pub\s+)?(?:async\s+)?(fn|struct|enum|trait|impl)\s+([A-Za-z_]\w*)/))) {
                add(i, m[2] === 'fn' ? 'function' : 'class', m[3], _outlineDepth(m[1], 4));
                continue;
            }
        } else if (['java', 'kt', 'kts', 'cs', 'swift', 'dart', 'php'].includes(ext)) {
            if ((m = line.match(/^(\s*)(?:(?:public|private|protected|internal|static|final|abstract|open|data|sealed|export)\s+)*(?:class|interface|enum|struct)\s+([A-Za-z_]\w*)/))) {
                add(i, 'class', m[2], _outlineDepth(m[1], 4));
                continue;
            }
            if ((m = line.match(/^(\s*)(?:(?:public|private|protected|internal|static|final|async|override|suspend)\s+)*(?:fun|void|[A-Za-z_]\w*(?:<[^>]*>)?)\s+([A-Za-z_]\w*)\s*\(/))) {
                add(i, 'method', m[2], _outlineDepth(m[1], 4));
                continue;
            }
        } else if (ext === 'css' || ext === 'scss' || ext === 'less') {
            if ((m = line.match(/^(\s*)([.#][\w-][^{,]*)\s*\{/))) { add(i, 'class', m[2], 0); continue; }
        } else if ((m = line.match(/^(\s*)(?:def|function|class|struct|func|fn|interface)\s+([A-Za-z_]\w*)/))) {
            add(i, /class|struct|interface/.test(m[0]) ? 'class' : 'function', m[2], _outlineDepth(m[1], 4));
            continue;
        }
    }
    return out;
}

function _initOutlineView(proj) {
    _refreshOutline(proj);
}

function _refreshOutline(proj) {
    if (!proj || !proj.dataset) return;
    const box = proj.querySelector('[data-testid="ed-outline"]');
    if (!box) return;
    const tab = proj.__active;
    if (!tab || !tab.st || typeof tab.st.getValue !== 'function') {
        box.replaceChildren(_el('div', 'ed-outline-empty', 'Open a file to see its symbols.'));
        return;
    }
    let symbols = [];
    try { symbols = _outlineSymbols(tab.path, tab.st.getValue() || ''); } catch { symbols = []; }
    if (!symbols.length) {
        box.replaceChildren(_el('div', 'ed-outline-empty', 'No symbols found.'));
        return;
    }
    box.replaceChildren();
    for (const s of symbols) {
        const row = _el('div', 'ed-outline-row');
        row.style.paddingLeft = `${10 + s.depth * 13}px`;
        row.title = `Line ${s.line + 1} — ${s.name}`;
        row.appendChild(_el('span', `ed-outline-kind k-${s.kind}`, OUTLINE_GLYPHS[s.kind] || '•'));
        row.appendChild(_el('span', 'ed-outline-name', s.name));
        row.onclick = () => _revealLine(tab, s.line, 0);
        box.appendChild(row);
    }
}

    return {
        _setSideView, _initSideResize, _syncTreeSelection, _updateWindowTitle,
        _languageChoices, _showLanguageMenu, _renderTree, _treeIconSvg,
        _toggleDir, _treeNewItem, _initSearchView, _initOutlineView,
        _refreshOutline,
    };
}
