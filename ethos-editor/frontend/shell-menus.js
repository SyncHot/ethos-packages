// ── Shell menus: tree context menu, unsaved-changes dialog, menu bar,
// editor settings, indent picker, font zoom and the Help modals
// (extracted from app.js — #221, P3-04d-2) ───────────────────────────────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/shell-menus.js`),
// imports it as a blob module and calls createShellMenusModule(H) with the
// shared host object H: every symbol app.js owns (state, helpers, log access
// and the settings constants). The function bodies below are a verbatim move
// of app.js lines 3950–4673 as of commit ef1b28e (#221) — no behavior change.
// Quick Open and the command palette live in shell-palette.js (#221); calls
// into it, into tabs.js/find.js-owned code and into terminal.js state resolve
// through H (lazy wrappers where the symbol is attached after this module).
//
// Ordering (#221): app.js assigns terminal.js to the host first (this module
// destructures its _term* state directly), then this module, then
// shell-palette.js, and only then tabs.js/find.js — their factories
// destructure _showTreeMenu / _askUnsavedChanges from the host at creation.

export function createShellMenusModule(H) {
    const {
        _states, _editorSettings, _el, addNotification, showFormModal,
        _nameOf, _loadFile, _releaseEditorState, _setSideView, _persistSettings,
        DEFAULT_SETTINGS, WRAP_STORAGE_KEY, _shellOnDispose,
        _cloneRepoModal, _newProjectModal, _openProject, _renderWelcome,
        _treeNewItem, pickFile, pickFolder,
        // terminal.js (#220) — assigned to the host before this module.
        _termStates, _termToggle, _termAddSession, _termRestartAll,
        _termShowTargetMenu,
    } = H;
    // Owned by tabs.js / find.js and attached to the host after this module
    // is created — resolve lazily through H so instantiation order is free.
    const _closeTab = (...args) => H._closeTab(...args);
    const _save = (...args) => H._save(...args);
    const _reloadEditor = (...args) => H._reloadEditor(...args);
    const _toggleWrap = (...args) => H._toggleWrap(...args);
    const _findOpen = (...args) => H._findOpen(...args);
    const _findStep = (...args) => H._findStep(...args);
    const _selectNextOccurrence = (...args) => H._selectNextOccurrence(...args);
    const _selectAllOccurrences = (...args) => H._selectAllOccurrences(...args);
    const _saveAsActive = (...args) => H._saveAsActive(...args);
    // Owned by shell-palette.js and attached right after this module (#221).
    const _quickOpen = (...args) => H._quickOpen(...args);
    const _showCommandPalette = (...args) => H._showCommandPalette(...args);

function _eventRow(e) {
    const ts = e.ts ? new Date(e.ts * 1000).toLocaleTimeString() : '';
    const level = (e.level || 'info').toLowerCase();
    const row = _el('div', 'ed-out-row');
    row.appendChild(_el('span', 'ed-out-time', ts));
    row.appendChild(_el('span', `ed-out-level ${level}`, level.toUpperCase()));
    row.appendChild(_el('span', 'ed-out-msg', e.message || ''));
    if (e.source) row.appendChild(_el('span', 'ed-out-src', e.source));
    return row;
}

// ── Tree context menu ──────────────────────────────────────────────────────
let _treeMenuKeyCleanup = null;

function _showTreeMenu(x, y, items, opts = {}) {
    _closeTreeMenu();
    const menu = document.createElement('div');
    menu.className = 'ed-tree-menu';
    for (const item of items) {
        if (item.separator) {
            const sep = document.createElement('div');
            sep.className = 'ed-tree-menu-sep';
            menu.appendChild(sep);
            continue;
        }
        const btn = document.createElement('button');
        btn.className = `ed-tree-menu-item${item.danger ? ' danger' : ''}${item.disabled ? ' disabled' : ''}`;
        btn.textContent = item.label;
        if (!item.disabled) {
            btn.onclick = () => { _closeTreeMenu(); item.action(); };
        }
        menu.appendChild(btn);
    }
    document.body.appendChild(menu);
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.min(x, window.innerWidth - w - 6)}px`;
    menu.style.top = opts.up
        ? `${Math.max(6, y - h)}px`
        : `${Math.min(y, window.innerHeight - h - 6)}px`;
    setTimeout(() => {
        const onDoc = (e) => {
            if (!menu.contains(e.target)) {
                _closeTreeMenu();
                document.removeEventListener('mousedown', onDoc, true);
            }
        };
        document.addEventListener('mousedown', onDoc, true);
    }, 0);
    const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); _closeTreeMenu(); }
    };
    document.addEventListener('keydown', onKey, true);
    _treeMenuKeyCleanup = () => document.removeEventListener('keydown', onKey, true);
}

function _closeTreeMenu() {
    for (const el of document.querySelectorAll('.ed-tree-menu')) el.remove();
    if (_treeMenuKeyCleanup) {
        try { _treeMenuKeyCleanup(); } catch {}
        _treeMenuKeyCleanup = null;
    }
}

// ── Unsaved-changes dialog ─────────────────────────────────────────────────
function _askUnsavedChanges(containerEl, st, onProceed) {
    for (const el of document.querySelectorAll('.ed-unsaved-overlay')) el.remove();
    const overlay = _el('div', 'ed-unsaved-overlay');
    const box = _el('div', 'ed-unsaved-box');
    box.appendChild(_el('div', 'ed-unsaved-title', 'Unsaved Changes'));
    box.appendChild(_el('div', 'ed-unsaved-msg', `${_nameOf(st.path)} has unsaved changes.`));
    const actions = _el('div', 'ed-unsaved-actions');
    const saveClose = _el('button', 'ed-ask-saveclose', 'Save & Close');
    saveClose.dataset.testid = 'ed-ask-save-close';
    const discard = _el('button', 'ed-ask-discard', 'Discard Changes');
    discard.dataset.testid = 'ed-ask-discard';
    const cancel = _el('button', 'ed-ask-cancel', 'Cancel');
    cancel.dataset.testid = 'ed-ask-cancel';
    actions.append(saveClose, discard, cancel);
    box.appendChild(actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const proceed = () => { overlay.remove(); onProceed(); };
    overlay.querySelector('.ed-ask-saveclose').onclick = async () => {
        overlay.querySelector('.ed-unsaved-actions').style.visibility = 'hidden';
        const ok = await _save(containerEl);
        if (ok) proceed();
        else overlay.querySelector('.ed-unsaved-actions').style.visibility = '';
    };
    overlay.querySelector('.ed-ask-discard').onclick = () => { st.dirty = false; proceed(); };
    overlay.querySelector('.ed-ask-cancel').onclick = () => overlay.remove();
}

// ── Menu bar (File / Edit / View / Terminal / Help) ─────────────────────────

/** Current view context for menu actions, resolved at action time. */
function _menuCtx(shell) {
    const content = shell.querySelector('.ed-content');
    return {
        shell,
        content,
        proj: content ? content.querySelector('.ed-proj') : null,
        term: _termStates.get(shell),
    };
}

/** Active editor state: the active tab's st in project mode, the file's st in single-file mode. */
function _activeSt(ctx) {
    if (ctx.proj) {
        const t = ctx.proj.__active;
        return t && t.st ? t.st : null;
    }
    return _states.get(ctx.content) || null;
}

function _saveActive(ctx) {
    if (ctx.proj) {
        const t = ctx.proj.__active;
        if (t && t.st) _save(t.el);
    } else {
        const st = _states.get(ctx.content);
        if (st) _save(ctx.content);
    }
}

function _reloadActive(ctx) {
    if (ctx.proj) {
        const t = ctx.proj.__active;
        if (t && t.st) _reloadEditor(t.el);
    } else if (_states.get(ctx.content)) {
        _reloadEditor(ctx.content);
    }
}

async function _saveAll(ctx) {
    if (ctx.proj) {
        for (const t of ctx.proj.__tabs || []) {
            if (t.dirty && t.st && !t.st.binary) await _save(t.el);
        }
    } else {
        _saveActive(ctx);
    }
}

function _closeActive(ctx) {
    if (ctx.proj) {
        const t = ctx.proj.__active;
        if (t) _closeTab(ctx.proj, t);
        return;
    }
    const st = _states.get(ctx.content);
    const close = () => {
        if (st) { _releaseEditorState(st); _states.delete(ctx.content); }
        _renderWelcome(ctx.content);
    };
    if (st && st.dirty && !st.binary) _askUnsavedChanges(ctx.content, st, close);
    else close();
}

function _closeProject(ctx) {
    const proj = ctx.proj;
    if (!proj) return;
    const dirty = (proj.__tabs || []).find(t => t.dirty && t.st && !t.st.binary);
    const doClose = () => _renderWelcome(ctx.content);
    if (dirty) _askUnsavedChanges(dirty.el, dirty.st, doClose);
    else doClose();
}

function _cmCommand(ctx, cmd) {
    const st = _activeSt(ctx);
    if (!st || !st.cm) return;
    try { st.cm.focus(); st.cm.execCommand(cmd); } catch {}
}

function _toggleWrapActive(ctx) {
    if (ctx.proj) {
        const t = ctx.proj.__active;
        if (t && t.st) _toggleWrap(t.el, t.st);
    } else {
        const st = _states.get(ctx.content);
        if (st) _toggleWrap(ctx.content, st);
    }
}

function _openSearchView(proj) {
    const sidebar = proj.querySelector('[data-testid="ed-sidebar"]');
    if (proj.__sideView !== 'search') { _setSideView(proj, 'search'); return; }
    sidebar.classList.remove('collapsed');
    const i = sidebar.querySelector('[data-testid="ed-search-input"]');
    if (i) setTimeout(() => i.focus(), 30);
}

function _hasDirtyEditors(ctx) {
    if (ctx.proj) return (ctx.proj.__tabs || []).some(t => t.dirty && t.st && !t.st.binary);
    const st = _states.get(ctx.content);
    return !!(st && st.dirty && !st.binary);
}

/** Status-bar label for the current indentation setting. */
function _indentLabel() {
    return _editorSettings.useTabs ? 'Tab' : `Spaces: ${_editorSettings.tabSize}`;
}

/** Status-bar indent picker (2/4/8 spaces or Tab) — persists and applies live. */
function _showIndentMenu(anchor) {
    const mark = (on) => (on ? '✓ ' : '');
    const sp = (n) => !_editorSettings.useTabs && _editorSettings.tabSize === n;
    const items = [
        { label: mark(sp(2)) + '2 spaces', action: () => _setIndent(2, false) },
        { label: mark(sp(4)) + '4 spaces', action: () => _setIndent(4, false) },
        { label: mark(sp(8)) + '8 spaces', action: () => _setIndent(8, false) },
        { separator: true },
        { label: mark(_editorSettings.useTabs) + 'Tab', action: () => _setIndent(_editorSettings.tabSize || 4, true) },
    ];
    const r = anchor.getBoundingClientRect();
    _showTreeMenu(r.left, r.top - 4, items, { up: true });
}

function _setIndent(tabSize, useTabs) {
    _persistSettings({ tabSize, useTabs });
    _applySettingsToOpenEditors();
    addNotification(`Indentation: ${_indentLabel()}`, 'info');
}

// ── Editor settings ────────────────────────────────────────────────────────
async function _showEditorSettings() {
    const pending = showFormModal({
        title: 'Editor Settings',
        confirmLabel: 'Apply',
        bodyHtml: `
            <div class="ed-np-form">
                <label>Font size (px)</label>
                <input class="ethos-modal-input" type="number" name="fontSize" min="10" max="24" value="${_editorSettings.fontSize}">
                <label>Tab size (spaces)</label>
                <select class="ethos-modal-input" name="tabSize" aria-label="Tab size (spaces)">
                    ${[2, 4, 8].map(n => `<option value="${n}"${_editorSettings.tabSize === n ? ' selected' : ''}>${n}</option>`).join('')}
                </select>
                <label class="ed-np-check"><input type="checkbox" name="useTabs"${_editorSettings.useTabs ? ' checked' : ''}> Indent with tabs</label>
                <label class="ed-np-check"><input type="checkbox" name="autoCloseBrackets"${_editorSettings.autoCloseBrackets ? ' checked' : ''}> Auto-close brackets</label>
                <label class="ed-np-check"><input type="checkbox" name="autoSave"${_editorSettings.autoSave ? ' checked' : ''}> Auto-save after 1.2 s of inactivity</label>
                <label class="ed-np-check"><input type="checkbox" name="wrap"${_editorSettings.wrap ? ' checked' : ''}> Word wrap</label>
            </div>`,
    });
    const values = await pending;
    if (!values) return;
    const fontSize = Math.max(10, Math.min(24, parseInt(values.fontSize, 10) || DEFAULT_SETTINGS.fontSize));
    const tabSize = parseInt(values.tabSize, 10) || DEFAULT_SETTINGS.tabSize;
    _persistSettings({
        fontSize,
        tabSize,
        useTabs: !!values.useTabs,
        autoCloseBrackets: !!values.autoCloseBrackets,
        autoSave: !!values.autoSave,
        wrap: !!values.wrap,
    });
    try { localStorage.setItem(WRAP_STORAGE_KEY, _editorSettings.wrap ? '1' : '0'); } catch {}
    _applySettingsToOpenEditors();
    addNotification('Editor settings applied', 'success');
}

function _applySettingsToOpenEditors() {
    for (const shell of document.querySelectorAll('.ed-shell')) {        const content = shell.querySelector('.ed-content');
        const containers = [content, ...shell.querySelectorAll('.ed-editor-pane')].filter(Boolean);
        for (const el of containers) {
            const st = _states.get(el);
            if (!st || !st.cm) continue;
            try {
                st.cm.setOption('tabSize', _editorSettings.tabSize);
                st.cm.setOption('indentUnit', _editorSettings.tabSize);
                st.cm.setOption('indentWithTabs', !!_editorSettings.useTabs);
                st.cm.setOption('autoCloseBrackets', _editorSettings.autoCloseBrackets);
                st.cm.setOption('lineWrapping', _editorSettings.wrap);
                st.wrap = _editorSettings.wrap;
                st.cm.getWrapperElement().style.fontSize = `${_editorSettings.fontSize}px`;
                st.cm.refresh();
            } catch {}
        }
        const spacesEl = shell.querySelector('[data-testid="ed-spaces"]');
        if (spacesEl) spacesEl.textContent = _indentLabel();
        const wrapBtn = shell.querySelector('[data-testid="ed-wrap"]');
        if (wrapBtn) wrapBtn.textContent = `Wrap: ${_editorSettings.wrap ? 'On' : 'Off'}`;
    }
}

/** Ctrl+= / Ctrl+- / Ctrl+0 font zoom. */
function _zoomFont(delta) {
    const next = delta === 'reset'
        ? DEFAULT_SETTINGS.fontSize
        : Math.max(10, Math.min(24, _editorSettings.fontSize + delta));
    _persistSettings({ fontSize: next });
    _applySettingsToOpenEditors();
    addNotification(`Editor font size: ${next}px`, 'info');
}

/** Menu definitions, evaluated when a menu is opened so enabled-state is live. */
function _menuDefs(ctx) {
    const st = _activeSt(ctx);
    const proj = ctx.proj;
    return [
        { label: 'File', items: [
            { label: 'New File', enabled: !!proj, action: () => _treeNewItem(proj, proj.dataset.root, 'file') },
            { label: 'Open File…', action: async () => { const p = await pickFile(); if (p) _loadFile(ctx.content, p); } },
            { label: 'Open Folder…', action: async () => { const p = await pickFolder(); if (p) _openProject(ctx.content, p); } },
            { label: 'New Project…', action: () => _newProjectModal(ctx.content) },
            { label: 'Clone Repository…', action: () => _cloneRepoModal(ctx.content) },
            { sep: true },
            { label: 'Save', hint: 'Ctrl+S', enabled: !!(st && st.dirty && !st.binary), action: () => _saveActive(ctx) },
            { label: 'Save All', enabled: _hasDirtyEditors(ctx), action: () => _saveAll(ctx) },
            { label: 'Save As…', hint: 'Ctrl+Shift+S', enabled: !!(st && st.cm), action: () => _saveAsActive(ctx) },
            { label: 'Reload from Disk', enabled: !!st, action: () => _reloadActive(ctx) },
            { label: 'Close Tab', hint: 'Ctrl+W', enabled: !!(proj ? proj.__active : st), action: () => _closeActive(ctx) },
            { sep: true },
            { label: 'Quick Open…', hint: 'Ctrl+P', enabled: !!proj, action: () => _quickOpen(proj) },
            { label: 'Close Project', enabled: !!proj, action: () => _closeProject(ctx) },
        ] },
        { label: 'Edit', items: [
            { label: 'Undo', hint: 'Ctrl+Z', enabled: !!(st && st.cm), action: () => _cmCommand(ctx, 'undo') },
            { label: 'Redo', hint: 'Ctrl+Shift+Z', enabled: !!(st && st.cm), action: () => _cmCommand(ctx, 'redo') },
            { sep: true },
            { label: 'Cut', hint: 'Ctrl+X', enabled: !!(st && st.cm), action: () => _cmCommand(ctx, 'cut') },
            { label: 'Copy', hint: 'Ctrl+C', enabled: !!(st && st.cm), action: () => _cmCommand(ctx, 'copy') },
            { label: 'Paste', hint: 'Ctrl+V', enabled: !!(st && st.cm), action: () => _cmCommand(ctx, 'paste') },
            { label: 'Select All', hint: 'Ctrl+A', enabled: !!(st && st.cm), action: () => _cmCommand(ctx, 'selectAll') },
            { label: 'Select Next Occurrence', hint: 'Ctrl+D', enabled: !!(st && st.cm), action: () => _selectNextOccurrence(st.cm) },
            { label: 'Select All Occurrences', hint: 'Ctrl+Shift+L', enabled: !!(st && st.cm), action: () => _selectAllOccurrences(st.cm) },
            { sep: true },
            { label: 'Find', hint: 'Ctrl+F', enabled: !!(st && st.cm), action: () => _findOpen(st, false) },
            { label: 'Replace', hint: 'Ctrl+H', enabled: !!(st && st.cm), action: () => _findOpen(st, true) },
            { label: 'Find in Files', enabled: !!proj, action: () => _openSearchView(proj) },
            { label: 'Toggle Word Wrap', hint: 'Alt+Z', enabled: !!st, action: () => _toggleWrapActive(ctx) },
        ] },
        { label: 'View', items: [
            { label: 'Toggle Sidebar', hint: 'Ctrl+B', enabled: !!proj, action: () => _setSideView(proj, proj.__sideView) },
            { label: 'Toggle Bottom Panel', hint: 'Ctrl+`', action: () => { if (ctx.term) _termToggle(ctx.term); } },
            { label: 'Toggle Word Wrap', hint: 'Alt+Z', enabled: !!st, action: () => _toggleWrapActive(ctx) },
            { sep: true },
            { label: 'Command Palette…', hint: 'Ctrl+Shift+P', action: () => _showCommandPalette(ctx) },
            { label: 'Editor Settings…', action: () => _showEditorSettings() },
        ] },
        { label: 'Terminal', items: [
            { label: 'New Terminal (Split)', action: () => { if (ctx.term) _termAddSession(ctx.term); } },
            { label: 'Restart Terminals', action: () => { if (ctx.term) _termRestartAll(ctx.term); } },
            { label: 'Shell Target…', action: () => {
                const btn = ctx.shell.querySelector('[data-testid="ed-term-target"]');
                if (ctx.term && btn) _termShowTargetMenu(ctx.term, btn);
            } },
            { sep: true },
            { label: 'Hide / Show Panel', hint: 'Ctrl+`', action: () => { if (ctx.term) _termToggle(ctx.term); } },
        ] },
        { label: 'Help', items: [
            { label: 'Keyboard Shortcuts', action: () => _showShortcutsModal() },
            { label: 'About Code Editor', action: () => _showAboutModal() },
        ] },
    ];
}

function _initMenubar(shell) {
    const bar = shell.querySelector('[data-testid="ed-menubar"]');
    if (!bar) return;
    let dropdown = null;
    let openLabel = null;
    let enabledItems = [];   // [{ el, action }] for the open dropdown
    let hlIndex = -1;

    const closeMenu = () => {
        if (dropdown) dropdown.remove();
        dropdown = null;
        openLabel = null;
        enabledItems = [];
        hlIndex = -1;
        for (const b of bar.querySelectorAll('.ed-menu-btn')) b.classList.remove('open');
    };

    const setHl = () => {
        enabledItems.forEach((it, i) => { it.el.classList.toggle('hl', i === hlIndex); });
        if (hlIndex >= 0 && enabledItems[hlIndex]) enabledItems[hlIndex].el.scrollIntoView({ block: 'nearest' });
    };

    const openMenu = (key) => {
        closeMenu();
        const def = _menuDefs(_menuCtx(shell)).find(m => m.label.toLowerCase() === key);
        const btn = bar.querySelector(`.ed-menu-btn[data-menu="${key}"]`);
        if (!def || !btn) return;
        enabledItems = [];
        dropdown = _el('div', 'ed-menu');
        for (const item of def.items) {
            if (item.sep) { dropdown.appendChild(_el('div', 'ed-menu-sep')); continue; }
            const row = _el('div', 'ed-menu-item');
            row.appendChild(_el('span', null, item.label));
            if (item.hint) row.appendChild(_el('span', 'ed-menu-hint', item.hint));
            if (item.enabled === false) {
                row.setAttribute('disabled', '');
            } else {
                enabledItems.push({ el: row, action: item.action });
                row.onclick = () => { closeMenu(); item.action(); };
            }
            dropdown.appendChild(row);
        }
        document.body.appendChild(dropdown);
        const r = btn.getBoundingClientRect();
        const maxLeft = window.innerWidth - dropdown.offsetWidth - 8;
        dropdown.style.left = `${Math.max(4, Math.min(r.left, maxLeft))}px`;
        dropdown.style.top = `${r.bottom}px`;
        btn.classList.add('open');
        openLabel = key;
    };

    for (const b of bar.querySelectorAll('.ed-menu-btn')) {
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            if (openLabel === b.dataset.menu) closeMenu();
            else openMenu(b.dataset.menu);
        });
    }

    const onDocMouseDown = (e) => {
        if (!dropdown) return;
        if (dropdown.contains(e.target) || bar.contains(e.target)) return;
        closeMenu();
    };
    document.addEventListener('mousedown', onDocMouseDown);

    const onKey = (e) => {
        if (!openLabel) return;
        const n = enabledItems.length;
        if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!n) return;
            const dir = e.key === 'ArrowDown' ? 1 : -1;
            hlIndex = (hlIndex + dir + n) % n;
            setHl();
            return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (hlIndex >= 0 && enabledItems[hlIndex]) {
                const act = enabledItems[hlIndex].action;
                closeMenu();
                act();
            }
            return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const keys = [...bar.querySelectorAll('.ed-menu-btn')].map(b => b.dataset.menu);
            const i = keys.indexOf(openLabel);
            const d = e.key === 'ArrowRight' ? 1 : -1;
            openMenu(keys[(i + d + keys.length) % keys.length]);
            return;
        }
        closeMenu();
    };
    document.addEventListener('keydown', onKey);
    _shellOnDispose(shell, () => {
        document.removeEventListener('mousedown', onDocMouseDown);
        document.removeEventListener('keydown', onKey);
    });
}

/** Window-scoped shortcuts: Ctrl+B sidebar, Ctrl+W close tab, Alt+Z wrap, Ctrl+S fallback. */
function _initEditorShortcuts(shell) {
    const onKey = (e) => {
        const winEl = shell.closest('.app-window');
        if (!winEl || !winEl.classList.contains('focused')) return;
        if (e.defaultPrevented) return;
        const ctx = _menuCtx(shell);
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        const activeSt = _activeSt(ctx);
        const ae = document.activeElement;
        const typingElsewhere = ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName)
            && !ae.closest('.CodeMirror') && !ae.closest('.ed-findbar');
        if (typingElsewhere) return;
        if (mod && !e.altKey && !e.shiftKey && (k === 'f' || k === 'h')) {
            if (activeSt && activeSt.cm) { e.preventDefault(); _findOpen(activeSt, k === 'h'); }
            return;
        }
        if (mod && !e.altKey && !e.shiftKey && (k === '=' || k === '+')) { e.preventDefault(); _zoomFont(1); return; }
        if (mod && !e.altKey && k === '-') { e.preventDefault(); _zoomFont(-1); return; }
        if (mod && !e.altKey && k === '0') { e.preventDefault(); _zoomFont('reset'); return; }
        if (mod && e.shiftKey && !e.altKey && k === 'e' && ctx.proj) { e.preventDefault(); _setSideView(ctx.proj, 'explorer'); return; }
        if (mod && e.shiftKey && !e.altKey && k === 'p') { e.preventDefault(); _showCommandPalette(ctx); return; }
        if (mod && e.shiftKey && !e.altKey && k === 'f' && ctx.proj) { e.preventDefault(); _openSearchView(ctx.proj); return; }
        if (mod && e.shiftKey && !e.altKey && k === 'g' && ctx.proj) { e.preventDefault(); _setSideView(ctx.proj, 'scm'); return; }
        if (!mod && !e.altKey && e.key === 'F3') {
            if (activeSt && activeSt.cm) { e.preventDefault(); _findStep(activeSt, e.shiftKey ? -1 : 1); }
            return;
        }
        if (mod && !e.altKey && !e.shiftKey && k === 'b') {
            if (ctx.proj) { e.preventDefault(); _setSideView(ctx.proj, ctx.proj.__sideView); }
            return;
        }
        if (mod && !e.altKey && !e.shiftKey && k === 'w') {
            const has = ctx.proj ? ctx.proj.__active : _states.get(ctx.content);
            if (has) { e.preventDefault(); _closeActive(ctx); }
            return;
        }
        if (mod && !e.altKey && !e.shiftKey && k === 'p') {
            if (ctx.proj) { e.preventDefault(); _quickOpen(ctx.proj); }
            return;
        }
        if (e.altKey && !mod && k === 'z') {
            if (_activeSt(ctx)) { e.preventDefault(); _toggleWrapActive(ctx); }
            return;
        }
        if (mod && !e.shiftKey && !e.altKey && k === 's') {
            // CodeMirror handles Ctrl+S itself while focused; this covers the rest of the window.
            const st = _activeSt(ctx);
            if (st && st.dirty && !st.binary) { e.preventDefault(); _saveActive(ctx); }
        }
    };
    document.addEventListener('keydown', onKey);
    _shellOnDispose(shell, () => document.removeEventListener('keydown', onKey));
}

function _showShortcutsModal() {
    const rows = [
        ['Save', 'Ctrl+S'],
        ['Save As…', 'Ctrl+Shift+S'],
        ['Close Tab', 'Ctrl+W'],
        ['Quick Open (file by name)', 'Ctrl+P'],
        ['Find / Replace in file', 'Ctrl+F / Ctrl+H'],
        ['Select next / all occurrences', 'Ctrl+D / Ctrl+Shift+L'],
        ['Next / previous match', 'F3 / Shift+F3'],
        ['Go to line', 'Ctrl+G'],
        ['Explorer / Search / Source Control', 'Ctrl+Shift+E / F / G'],
        ['Command Palette', 'Ctrl+Shift+P'],
        ['Zoom font in / out / reset', 'Ctrl+= / Ctrl+- / Ctrl+0'],
        ['Toggle Sidebar', 'Ctrl+B'],
        ['Toggle Bottom Panel', 'Ctrl+`'],
        ['Toggle Word Wrap', 'Alt+Z'],
        ['Undo / Redo', 'Ctrl+Z / Ctrl+Shift+Z'],
        ['Cut / Copy / Paste', 'Ctrl+X / Ctrl+C / Ctrl+V'],
        ['New Terminal (split)', '＋ in the Terminal panel'],
    ];
    const bodyHtml = `
        <div class="ed-kbd-table">
            ${rows.map(([l, k]) => `<div class="ed-kbd-row"><span>${l}</span><kbd>${k}</kbd></div>`).join('')}
        </div>`;
    showFormModal({ title: 'Keyboard Shortcuts', bodyHtml });
}

function _showAboutModal() {
    showFormModal({
        title: 'About Code Editor',
        bodyHtml: `
            <div class="ed-about">
                <div class="ed-about-name">⌨ EthOS NAS — Code Editor</div>
                <div class="ed-about-desc">
                    VS Code-style workbench: resizable Explorer sidebar, tabbed CodeMirror 5 editor
                    with git diff gutter, Source Control panel, split terminals, and a
                    File / Edit / View / Terminal / Help menu bar.
                </div>
            </div>`,
    });
}

    return {
        _eventRow, _showTreeMenu, _closeTreeMenu, _askUnsavedChanges,
        _menuCtx, _activeSt, _saveActive, _reloadActive, _saveAll,
        _closeActive, _closeProject, _cmCommand, _toggleWrapActive,
        _openSearchView, _hasDirtyEditors, _indentLabel, _showIndentMenu,
        _setIndent, _showEditorSettings, _applySettingsToOpenEditors,
        _zoomFont, _menuDefs, _initMenubar, _initEditorShortcuts,
        _showShortcutsModal, _showAboutModal,
    };
}
