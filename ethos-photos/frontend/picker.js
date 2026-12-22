// EthOS NAS — PhotoStation: folder picker (#248)
// First submodule extracted from app.js — it proves the blob-module loader:
// createPickerModule(H) destructures the static helpers (shared.js + app.js)
// at creation time and resolves live view state (H._cfg, H._body) through the
// host getters at call time. Picker-local state stays module-local here.

export function createPickerModule(H) {
    const { apiFetch, _svg, _jsArg, _escHtml, _parentPath, _saveConfigPatch, _renderShell } = H;

    // Picker-local state — only this module reads or writes these.
    let _pickerPath = '/home';
    let _pickerDirs = [];
    let _pickerSelected = new Set();

async function _psShowPicker() {
    if (!H._body) return;
    // Prefer the shared EthOS picker; the in-window browser below stays as a
    // fallback for older cores (it can still add several folders at once).
    if (typeof H._ctx.pickFolder === 'function') {
        const picked = await H._ctx.pickFolder({
            title: 'Add photo folder',
            startPath: '/home',
            roots: ['/home', '/mnt', '/media'],
            acceptLabel: 'Add folder',
        });
        if (picked) await _psAddFolders([picked]);
        return;
    }
    _pickerPath = '/home';
    _pickerDirs = [];
    _pickerSelected = new Set();
    if (document.getElementById('ps-picker')) document.getElementById('ps-picker').remove();
    H._body.style.position = 'relative';
    const el = document.createElement('div');
    el.id = 'ps-picker';
    el.className = 'ps-picker';
    el.setAttribute('data-testid', 'ps-picker');
    el.innerHTML = `
        <div class="ps-picker-head">
            <div class="ps-brand-mark" style="width:32px;height:32px;border-radius:10px;">${_svg('folderPlus')}</div>
            <div>
                <div class="ps-picker-title">Add photo folder</div>
                <div class="ps-picker-sub">Tap to select · double-tap or long-press to open</div>
            </div>
            <button class="ps-picker-close" data-testid="ps-picker-close" data-action="_psHidePicker" title="Close">${_svg('close')}</button>
        </div>
        <div class="ps-picker-mounts" data-testid="ps-picker-mounts"></div>
        <div class="ps-picker-bc" data-testid="ps-picker-bc"></div>
        <div id="ps-picker-list" class="ps-picker-list"></div>
        <div class="ps-picker-foot">
            <span data-testid="ps-picker-count" style="font-size:12.5px;color:var(--ps-text-2);"></span>
            <div style="display:flex;gap:8px;">
                <button data-testid="ps-picker-cancel" data-action="_psHidePicker" class="ps-text-btn">Cancel</button>
                <button data-testid="ps-picker-add" data-action="_psAddSelected" class="ps-primary-btn" style="height:34px;font-size:12.5px;">Add selected</button>
            </div>
        </div>`;
    H._body.appendChild(el);
    _psLoadPickerMounts();
    _psLoadPickerDirs();
}

function _psHidePicker() {
    const el = document.getElementById('ps-picker');
    if (el) el.remove();
}

async function _psLoadPickerMounts() {
    const el = document.querySelector('[data-testid="ps-picker-mounts"]');
    if (!el) return;
    const mounts = [{ name: 'Home', path: '/home' }];
    try {
        const r = await apiFetch('/api/gallery/mounts');
        if (r.ok) {
            for (const m of (await r.json()) || []) {
                if (!mounts.some(x => x.path === m.path)) mounts.push(m);
            }
        }
    } catch (e) { /* non-fatal */ }
    el.innerHTML = mounts.map(m =>
        `<button class="ps-chip" data-testid="ps-picker-mount" data-action="_psBrowseTo" data-args="[${_jsArg(m.path)}]">${_svg(m.path === '/home' ? 'folder' : 'grid')}<span>${_escHtml(m.name)}</span></button>`
    ).join('');
}

function _psBrowseTo(path) {
    _pickerPath = path || '/';
    _pickerSelected = new Set();
    _psLoadPickerDirs();
}

function _psRenderPickerBc() {
    const el = document.querySelector('[data-testid="ps-picker-bc"]');
    if (!el) return;
    const parts = _pickerPath.split('/').filter(Boolean);
    let html = `<span data-action="_psBrowseTo" data-args="[${_jsArg('/')}]" style="cursor:pointer;color: var(--ps-text-2);">/</span>`;
    let acc = '';
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        acc += '/' + p;
        // The leading "/" already acts as the separator for the first part.
        if (i > 0) html += `<span style="color: var(--ps-muted);">/</span>`;
        html += `<span data-action="_psBrowseTo" data-args="[${_jsArg(acc)}]" style="cursor:pointer;color:${acc === _pickerPath ? 'var(--ps-text)' : 'var(--ps-text-2)'};">${_escHtml(p)}</span>`;
    }
    el.innerHTML = html;
}

async function _psLoadPickerDirs() {
    _psRenderPickerBc();
    const list = document.getElementById('ps-picker-list');
    if (!list) return;
    list.innerHTML = '<div class="ps-loading" style="grid-column:1/-1"><span class="ps-spinner"></span><span>Loading…</span></div>';
    let dirs = [];
    try {
        const r = await apiFetch(`/api/gallery/browse?path=${encodeURIComponent(_pickerPath)}`);
        if (r.ok) dirs = (await r.json()) || [];
    } catch (e) { console.error('PhotoStation browse failed:', e); }
    _pickerDirs = dirs;
    let html = '';
    const parent = _parentPath(_pickerPath);
    if (_pickerPath !== '/' && parent) {
        html += `<div class="ps-pick-card" data-testid="ps-picker-up" data-action="_psBrowseTo" data-args="[${_jsArg(parent)}]"><span class="ps-pick-ic">${_svg('arrowUp')}</span><span class="ps-pick-name">.. (parent)</span></div>`;
    }
    for (let i = 0; i < dirs.length; i++) {
        const sel = _pickerSelected.has(dirs[i].path);
        html += `<div class="ps-pick-card${sel ? ' sel' : ''}" data-testid="ps-picker-dir-${i}" data-action="_psPickerToggle" data-args="[${i}]" data-action-dbl="_psPickerOpen" data-action-ctx="_psPickerCtx">
            <span class="ps-pick-ic">${_svg(sel ? 'checkSquare' : 'folder')}</span>
            <span class="ps-pick-name">${_escHtml(dirs[i].name)}</span></div>`;
    }
    if (!dirs.length) html += '<div class="ps-empty" style="grid-column:1/-1"><span class="ps-empty-ic">' + _svg('folder') + '</span><b>No subfolders</b><span>Pick a parent folder or add this one directly.</span></div>';
    list.innerHTML = html;
    _psUpdatePickerCount();
}

function _psPickerToggle(i) {
    const d = _pickerDirs[i];
    if (!d) return;
    if (_pickerSelected.has(d.path)) _pickerSelected.delete(d.path);
    else _pickerSelected.add(d.path);
    const card = document.querySelector(`[data-testid="ps-picker-dir-${i}"]`);
    if (card) {
        const sel = _pickerSelected.has(d.path);
        card.classList.toggle('sel', sel);
        const icon = card.querySelector('.ps-pick-ic');
        if (icon) icon.innerHTML = _svg(sel ? 'checkSquare' : 'folder');
    }
    _psUpdatePickerCount();
}

function _psPickerOpen(i) {
    const d = _pickerDirs[i];
    if (d) _psBrowseTo(d.path);
}

// Long-press / right-click opens a folder — touch-friendly alternative to double-tap.
function _psPickerCtx(i, e) {
    if (e && e.preventDefault) e.preventDefault();
    _psPickerOpen(i);
}

function _psUpdatePickerCount() {
    const el = document.querySelector('[data-testid="ps-picker-count"]');
    if (el) el.textContent = `${_pickerSelected.size} folder${_pickerSelected.size === 1 ? '' : 's'} selected`;
}

async function _psAddSelected() {
    const paths = [..._pickerSelected];
    if (!paths.length) return;
    await _psAddFolders(paths);
}

async function _psAddFolders(paths) {
    const existing = new Set(H._cfg.folders.map(f => f.path));
    const add = paths.filter(p => !existing.has(p)).map(p => ({ path: p }));
    if (!add.length) { _psHidePicker(); return; }
    const ok = await _saveConfigPatch({ folders: [...H._cfg.folders, ...add] });
    if (!ok) {
        if (window.addNotification) window.addNotification('Failed to save library folders', 'error');
        return;
    }
    _psHidePicker();
    H._invalidateCountCache();
    if (window.addNotification) window.addNotification('Folder added — scanning…', 'success');
    _renderShell();
}

    return {
        _psShowPicker, _psHidePicker, _psLoadPickerMounts, _psBrowseTo,
        _psRenderPickerBc, _psLoadPickerDirs, _psPickerToggle, _psPickerOpen,
        _psPickerCtx, _psUpdatePickerCount, _psAddSelected, _psAddFolders,
    };
}
