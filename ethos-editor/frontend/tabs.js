// ── Tabs, breadcrumbs and tree reveal (extracted from app.js — #218) ────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/tabs.js`),
// imports it as a blob module and calls createTabsModule(H) with the shared
// host object H: every symbol app.js owns (state, helpers) plus the editor /
// find API from find.js. The function bodies below are a verbatim move of
// app.js lines 3673–4045 as of commit 47265b0 (#218, P3-04c) — no behavior
// change; cross-module calls resolve lazily through H so the two modules can
// be instantiated in either order.

export function createTabsModule(H) {
    const {
        _states, _editorSettings, _el, _fileIconEl, _isImageName, _isMarkdown,
        _nameOf, _decodeBuffer, _refreshOutline, _releaseEditorState,
        _renderImagePreview, _renderReadOnlyView, _setSideView, _showTreeMenu,
        _syncTreeSelection, _toggleDir, _updateStatusBar, _updateStatusBarCursor,
        _updateWindowTitle, _applyDiffMarkers, _askUnsavedChanges,
        apiFetch, addNotification, formatBytes,
        BINARY_SNIFF_BYTES, MAX_EDIT_SIZE, MAX_VIEW_SIZE,
    } = H;
    // Owned by find.js and attached to the host after this module is created.
    const _mountEditor = (...args) => H._mountEditor(...args);
    const _save = (...args) => H._save(...args);
    const _saveAs = (...args) => H._saveAs(...args);
    const _togglePreview = (...args) => H._togglePreview(...args);
    const _toggleWrap = (...args) => H._toggleWrap(...args);

    function _openTab(proj, path, opts = {}) {
        if (!proj.__tabs) proj.__tabs = [];
        const tabs = proj.__tabs;
        const existing = tabs.find(t => t.path === path);
        if (existing) {
            _activateTab(proj, existing);
            if (typeof opts.line === 'number') {
                if (existing.st && existing.st.cm) _revealLine(existing, opts.line, opts.column);
                else { existing.revealLine = opts.line; existing.revealColumn = opts.column; }
            }
            return;
        }

        const tab = { path, el: null, st: null, dirty: false,
            revealLine: typeof opts.line === 'number' ? opts.line : undefined,
            revealColumn: typeof opts.column === 'number' ? opts.column : undefined };
        tab.el = document.createElement('div');
        tab.el.className = 'ed-editor-pane';
        tab.el.dataset.path = path;
        tab.el.replaceChildren(_el('div', 'ed-pane-loading', 'Loading…'));
        const editors = proj.querySelector('[data-testid="ed-editors"]');
        const empty = editors.querySelector('[data-testid="ed-editors-empty"]');
        if (empty) empty.remove();
        editors.appendChild(tab.el);
        tabs.push(tab);
        _renderTabs(proj);
        _activateTab(proj, tab);
        _loadTab(proj, tab);
    }

    /** Move the cursor to a 0-based line/column in an already open tab. */
    function _revealLine(tab, line, column = 0) {
        const cm = tab.st && tab.st.cm;
        if (!cm) return;
        const l = Math.max(0, Math.min(line, cm.lineCount() - 1));
        const ch = Math.max(0, Math.min(column, cm.getLine(l)?.length || 0));
        cm.setCursor({ line: l, ch });
        cm.scrollIntoView({ line: l, ch }, 120);
        try { cm.focus(); } catch {}
    }

    async function _loadTab(proj, tab) {
        const path = tab.path;
        const st = { path, encoding: 'utf-8', eol: 'lf', mtime: null, original: null,
            dirty: false, saving: false, binary: false, sizeBytes: 0, wrap: _editorSettings.wrap };
        _states.set(tab.el, st);
        tab.st = st;
        tab.el.dataset.editorPath = path;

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
                _renderPaneError(tab, '🐘', 'File Too Large',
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
                    _renderImagePreview(tab.el, path, st.sizeBytes, true);
                    return;
                }
                _renderPaneError(tab, '🚫', 'Binary File',
                    `${_nameOf(path)} appears to be a binary file (${formatBytes(st.sizeBytes)}). The Code Editor can only edit plain-text files.`);
                return;
            }

            const decoded = _decodeBuffer(buf);
            st.original = decoded.text;
            st.encoding = decoded.encoding;
            st.eol = decoded.eol;
            // Between the edit limit and the view wall (#57): readable, not editable.
            st.readOnly = st.sizeBytes > MAX_EDIT_SIZE;

            if (st.readOnly) {
                _renderReadOnlyView(tab.el, st);
            } else {
                _mountEditor(tab.el, st, {
                    onDirty: (dirty) => { tab.dirty = dirty; _renderTabs(proj); _updateWindowTitle(proj); },
                    onCursor: () => _updateStatusBarCursor(proj),
                    onSave: () => _save(tab.el),
                    onSaveAs: () => _saveAs(tab.el, st),
                    onWrap: () => _toggleWrap(tab.el, st),
                });
            }
            if (st.cm) {
                let outlineTimer = 0;
                st.__outlineHandler = () => {
                    clearTimeout(outlineTimer);
                    outlineTimer = setTimeout(() => {
                        if (proj.__sideView === 'outline' && proj.__active === tab) _refreshOutline(proj);
                    }, 400);
                };
                st.cm.on('change', st.__outlineHandler);
            }
            // Jump to the requested line (content-search / quick-open result).
            if (typeof tab.revealLine === 'number' && st.cm) {
                const line = Math.max(0, Math.min(tab.revealLine, st.cm.lineCount() - 1));
                const ch = Math.max(0, Math.min(tab.revealColumn || 0, st.cm.getLine(line)?.length || 0));
                st.cm.setCursor({ line, ch });
                st.cm.scrollIntoView({ line, ch }, 120);
                try { st.cm.focus(); } catch {}
                delete tab.revealLine;
                delete tab.revealColumn;
            }
            if (proj.__active === tab) {
                _renderBreadcrumbs(proj, tab);
                _updateStatusBar(proj);
            }
            _refreshOutline(proj);
            _applyDiffMarkers(proj, tab);
        } catch (e) {
            _renderPaneError(tab, '⚠️', 'Could Not Load File', e.message);
        }
    }

    function _renderPaneError(tab, icon, title, msg) {
        const wrap = _el('div', 'ed-pane-error');
        wrap.appendChild(_el('div', 'ed-bin-icon', icon));
        wrap.appendChild(_el('div', 'ed-bin-title', title));
        wrap.appendChild(_el('div', 'ed-bin-msg', msg));
        tab.el.replaceChildren(wrap);
    }

    function _renderTabs(proj) {
        const bar = proj.querySelector('[data-testid="ed-tabs"]');
        if (!bar) return;
        const tabs = proj.__tabs || [];
        bar.replaceChildren();
        for (const t of tabs) {
            const el = _el('div', `ed-tab${proj.__active === t ? ' active' : ''}`);
            el.dataset.path = t.path;
            el.appendChild(_fileIconEl(t.path));
            const nameEl = _el('span', 'ed-tab-name', _nameOf(t.path));
            nameEl.title = t.path;
            el.appendChild(nameEl);
            const dot = _el('span', 'ed-tab-dot');
            if (!t.dirty) dot.hidden = true;
            el.appendChild(dot);
            const close = _el('button', 'ed-tab-close', '×');
            close.title = 'Close';
            el.appendChild(close);
            el.onclick = () => _activateTab(proj, t);
            el.oncontextmenu = (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                _showTreeMenu(ev.clientX, ev.clientY, [
                    { label: 'Save', disabled: !t.dirty, action: () => _save(t.el) },
                    { label: 'Copy Path', action: () => _copyText(t.path) },
                    { label: 'Reveal in Explorer', action: () => _revealInTree(proj, t.path) },
                    { label: 'Compare with HEAD', disabled: !(proj.__git && proj.__git.is_repo), action: () => _compareWithHead(proj, t.path) },
                    { separator: true },
                    { label: 'Close', action: () => _closeTab(proj, t) },
                    { label: 'Close Others', action: () => _closeTabsExcept(proj, t) },
                    { label: 'Close All', action: () => _closeAllTabs(proj) },
                ]);
            };
            el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
            el.addEventListener('auxclick', (e) => {
                if (e.button === 1) { e.preventDefault(); _closeTab(proj, t); }
            });
            close.onclick = (e) => {
                e.stopPropagation();
                _closeTab(proj, t);
            };
            bar.appendChild(el);
        }
        const saveBtn = document.createElement('button');
        saveBtn.className = 'ed-tb-btn ed-tab-save';
        saveBtn.textContent = 'Save';
        saveBtn.title = 'Save active file (Ctrl+S)';
        saveBtn.onclick = () => {
            const t = proj.__active;
            if (t && t.st) _save(t.el);
        };
        const activeSt = proj.__active && proj.__active.st;
        saveBtn.disabled = !!(activeSt && activeSt.readOnly);
        saveBtn.title = saveBtn.disabled ? 'Read-only file' : 'Save active file (Ctrl+S)';
        bar.appendChild(saveBtn);
        // Keep the active tab visible when the tab strip overflows.
        const activeEl = bar.querySelector('.ed-tab.active');
        if (activeEl) {
            const left = activeEl.offsetLeft;
            const right = left + activeEl.offsetWidth;
            if (left < bar.scrollLeft) bar.scrollLeft = left;
            else if (right > bar.scrollLeft + bar.clientWidth - 60) {
                bar.scrollLeft = right - bar.clientWidth + 60;
            }
        }
    }

    function _activateTab(proj, tab) {
        proj.__active = tab;
        for (const t of proj.__tabs) t.el.hidden = (t !== tab);
        _renderTabs(proj);
        _renderBreadcrumbs(proj, tab);
        _updateStatusBar(proj);
        _syncTreeSelection(proj, tab);
        _refreshOutline(proj);
        if (tab.st && tab.st.cm) { try { tab.st.cm.focus(); } catch {} }
    }

    function _closeTab(proj, tab) {
        if (tab.dirty && tab.st && !tab.st.binary) {
            _askUnsavedChanges(tab.el, tab.st, () => _reallyCloseTab(proj, tab));
            return;
        }
        _reallyCloseTab(proj, tab);
    }

    async function _copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            addNotification('Path copied to clipboard', 'success');
        } catch {
            addNotification('Could not copy to clipboard', 'error');
        }
    }

    /** Open the Git Diff app for a project file (worktree vs HEAD). */
    function _compareWithHead(proj, path) {
        if (!proj) return;
        const root = proj.dataset.root.replace(/\/+$/, '');
        if (!path.startsWith(`${root}/`)) {
            addNotification('Not a project file', 'warning');
            return;
        }
        if (typeof window.openGitDiffFor !== 'function') {
            addNotification('Git Diff app is not available', 'warning');
            return;
        }
        window.openGitDiffFor(root, path.slice(root.length + 1), 'changes');
    }

    function _closeTabsExcept(proj, keep) {
        _closeTabsSequential(proj, (proj.__tabs || []).filter(t => t !== keep));
    }

    function _closeAllTabs(proj) {
        _closeTabsSequential(proj, [...(proj.__tabs || [])]);
    }

    function _closeTabsSequential(proj, list) {
        const tab = list.shift();
        if (!tab) return;
        if (tab.dirty && tab.st && !tab.st.binary) {
            _askUnsavedChanges(tab.el, tab.st, () => {
                _reallyCloseTab(proj, tab);
                _closeTabsSequential(proj, list);
            });
            return;
        }
        _reallyCloseTab(proj, tab);
        _closeTabsSequential(proj, list);
    }

    function _reallyCloseTab(proj, tab) {
        const tabs = proj.__tabs || [];
        const idx = tabs.indexOf(tab);
        if (idx === -1) return;
        const st = _states.get(tab.el);
        _releaseEditorState(st);
        _states.delete(tab.el);
        tab.el.remove();
        tabs.splice(idx, 1);
        if (proj.__active === tab) {
            const next = tabs[idx] || tabs[idx - 1] || null;
            if (next) {
                _activateTab(proj, next);
            } else {
                proj.__active = null;
                const editors = proj.querySelector('[data-testid="ed-editors"]');
                const empty = _el('div', 'ed-editors-empty');
                empty.dataset.testid = 'ed-editors-empty';
                empty.appendChild(_el('div', 'ed-editors-empty-icon', '⌨'));
                empty.appendChild(_el('div', null, 'No file active'));
                empty.appendChild(_el('div', 'ed-editors-empty-hint', 'Pick a file from the Explorer to start editing.'));
                editors.appendChild(empty);
                _renderTabs(proj);
                _updateStatusBar(proj);
                _syncTreeSelection(proj, null);
            }
        } else {
            _renderTabs(proj);
        }
    }

    function _renderBreadcrumbs(proj, tab) {
        const bc = proj.querySelector('[data-testid="ed-breadcrumbs"]');
        if (!bc) return;
        if (!tab) { bc.hidden = true; return; }
        bc.hidden = false;
        const root = proj.dataset.root.replace(/\/+$/, '');
        const rel = tab.path.startsWith(`${root}/`) ? tab.path.slice(root.length + 1) : tab.path;
        const parts = rel.split('/').filter(Boolean);
        const rootName = root.split('/').pop() || '/';
        bc.replaceChildren();
        const addCrumb = (label, fullPath, current) => {
            const span = _el('span', `ed-crumb${current ? ' current' : ''}`, label);
            span.title = fullPath;
            if (!current) span.onclick = () => _revealInTree(proj, fullPath);
            bc.appendChild(span);
        };
        let cur = root;
        addCrumb(rootName, root, parts.length === 0);
        for (let i = 0; i < parts.length - 1; i++) {
            bc.appendChild(_el('span', 'ed-crumb-sep', '›'));
            cur = `${cur}/${parts[i]}`;
            addCrumb(parts[i], cur, false);
        }
        if (parts.length) {
            bc.appendChild(_el('span', 'ed-crumb-sep', '›'));
            addCrumb(parts[parts.length - 1], tab.path, true);
        }
        if (tab.st && _isMarkdown(tab.path)) {
            const actions = _el('span', 'ed-crumb-actions');
            const btn = _el('button', 'ed-tb-btn', tab.__preview ? 'Editor' : 'Preview');
            btn.dataset.testid = 'ed-preview';
            btn.onclick = () => _togglePreview(tab.el, tab.st, btn);
            actions.appendChild(btn);
            bc.appendChild(actions);
        }
    }

    /** Expand the Explorer tree down to `targetPath` and flash the row. */
    async function _revealInTree(proj, targetPath) {
        const rootEl = proj.querySelector('[data-testid="ed-tree"]');
        const root = proj.dataset.root.replace(/\/+$/, '');
        if (!rootEl) return;
        if (proj.__sideView !== 'explorer') _setSideView(proj, 'explorer');
        const rel = targetPath === root ? '' : targetPath.slice(root.length).replace(/^\/+/, '');
        let treeEl = rootEl;
        let cur = root;
        if (!rel) { rootEl.scrollTop = 0; return; }
        for (const part of rel.split('/')) {
            cur = `${cur}/${part}`;
            const row = [...treeEl.children].find(el =>
                el.classList.contains('ed-tree-row') && el.dataset.path === cur);
            if (!row) return;
            if (row.dataset.isDir === '1') {
                const kids = row.nextElementSibling;
                if (kids && kids.classList.contains('ed-tree-kids')) {
                    if (kids.hidden) await _toggleDir(row);
                    treeEl = kids;
                }
            } else {
                row.scrollIntoView({ block: 'nearest' });
                row.classList.add('ed-flash');
                setTimeout(() => row.classList.remove('ed-flash'), 900);
                return;
            }
        }
    }


    return {
        _openTab, _revealLine, _loadTab, _renderPaneError, _renderTabs,
        _activateTab, _closeTab, _copyText, _compareWithHead, _closeTabsExcept,
        _closeAllTabs, _closeTabsSequential, _reallyCloseTab, _renderBreadcrumbs,
        _revealInTree,
    };
}
