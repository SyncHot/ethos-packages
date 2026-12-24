// EthOS NAS — PhotoStation: app shell + Private PIN session (#254 — P3-05f,
// child 6 of 7). _renderShell and the PIN gate moved verbatim out of app.js;
// cross-module calls (sidebar, grid, moments/map/faces/calendar loaders)
// resolve lazily through the host. Loads after data.js, before sidebar.js.

export function createShellModule(H) {
    const { apiFetch, _cellPx, _gridCols, SORTS, _svg } = H;
    // Notification Center delivery path (audit #23 F-03, ethos-packages#122):
    // albums.js joins _host after this factory runs, so resolve _psToast lazily.
    const _psToast = (msg, kind) => { if (H._psToast) H._psToast(msg, kind); };

function _renderShell() {
    if (!H._body) return;
    if (H._observer) { H._observer.disconnect(); H._observer = null; }
    // Map listeners are re-bound after each render (_mapBindCanvas); drop the
    // old ones so they cannot fire against a detached canvas.
    if (H._mapThemeObs) { H._mapThemeObs.disconnect(); H._mapThemeObs = null; }
    if (H._mapResizeFn) { window.removeEventListener('resize', H._mapResizeFn); H._mapResizeFn = null; }
    const cell = _cellPx();
    H._body.innerHTML = `
        <div class="ps-app" data-testid="ps-shell">
            <aside class="ps-sidebar" data-testid="ps-sidebar">
                <div class="ps-brand">
                    <div class="ps-brand-mark">${_svg('camera')}</div>
                    <div style="min-width:0;">
                        <div class="ps-brand-title">Photos</div>
                        <div class="ps-brand-sub">Personal media library</div>
                    </div>
                </div>
                <nav class="ps-nav" data-testid="ps-nav"></nav>
                <div class="ps-side-foot">
                    <button class="ps-side-btn" data-testid="ps-add-folder-btn" data-action="_psShowPicker">${_svg('plus')} Add folder</button>
                </div>
            </aside>
            <main class="ps-main">
                <header class="ps-topbar" id="ps-toolbar" data-testid="ps-toolbar">
                    <button class="ps-menu-btn" data-testid="ps-menu-btn" data-action="_psToggleSidebar" title="Menu">${_svg('menu')}</button>
                    <div class="ps-heading">
                        <div class="ps-title-row">
                            <h1 class="ps-title" id="ps-title">All Photos</h1>
                            ${H._privateView ? `<span class="ps-badge private" data-testid="ps-private-badge">${_svg('lock')} Private</span>` : ''}
                            ${H._momentsView ? `<span class="ps-badge moments" data-testid="ps-moments-badge">${_svg('sparkles')} Moments</span>` : ''}
                        </div>
                        <div class="ps-subtitle" id="ps-subtitle"></div>
                    </div>
                    <div class="ps-toolbar-controls" data-testid="ps-toolbar-controls">
                        <label class="ps-search" title="Search by name, folder or camera">
                            ${_svg('search')}
                            <input data-testid="ps-search" id="ps-search-input" type="search" placeholder="Search photos, folders, cameras…" autocomplete="off" data-action="_psOnSearch">
                        </label>
                        <select aria-label="Sort" class="ps-select" data-testid="ps-sort" data-action="_psOnSort" title="Sort order">
                            ${SORTS.map(s => `<option value="${s.id}" ${(H._cfg.options.sort || 'date_desc') === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}
                        </select>
                        <div class="ps-seg" data-testid="ps-view-toggle" title="Grid or timeline view">
                            <button class="${H._psViewMode === 'grid' ? 'on' : ''}" data-testid="ps-view-grid" data-action="_psSetViewMode" data-args="[&quot;grid&quot;]" title="Grid view">${_svg('grid')}</button>
                            <button class="${H._psViewMode === 'timeline' ? 'on' : ''}" data-testid="ps-view-timeline" data-action="_psSetViewMode" data-args="[&quot;timeline&quot;]" title="Timeline — grouped by month">${_svg('timeline')}</button>
                        </div>
                        <button class="ps-text-btn" data-testid="ps-analyse-btn" id="ps-analyse-btn" data-action="_psStartAnalysis" title="Analyse the library with the Photos ML engine — detects faces and scores sharpness (nothing runs before you click)">${_svg('sparkles')}<span>Analyse</span></button>
                        <button class="ps-text-btn${H._blurryView ? ' on' : ''}" data-testid="ps-blurry-btn" id="ps-blurry-btn" data-action="_psToggleBlurry" title="Show only blurry (unclear) photos — scored by the Photos ML sharpness analysis">${_svg('blur')}<span>Blurry</span></button>
                        ${H._isSharedAlbum() ? '' : `<button class="ps-text-btn${H._selectMode ? ' on' : ''}" data-testid="ps-select-btn" id="ps-select-btn" data-action="_psToggleSelectMode" title="Click tiles to select multiple items (Ctrl/⌘+click works too)">
                            ${_svg('checkSquare')}<span>${H._selectMode ? 'Selecting' : 'Select'}</span>
                        </button>
                        <button class="ps-text-btn" data-testid="ps-selectall-btn" id="ps-selectall-btn" data-action="_psSelectAllInView" title="Select every photo in the current view" style="${H._selectMode ? '' : 'display:none;'}">${_svg('checkSquare')}<span>Select all</span></button>`}
                        <button class="ps-icon-btn" data-testid="ps-settings-btn" id="ps-settings-btn" data-action="_psToggleSettings" title="Library settings">${_svg('settings')}</button>
                        <span class="ps-pill ps-status-pill" data-testid="ps-status" id="ps-status"></span>
                    </div>
                </header>
                <div id="ps-ml-progress" class="ps-ml-progress" data-testid="ps-ml-progress" style="display:none;"></div>
                <div id="ps-settings-pop" class="ps-pop" style="display:none;">
                    <div class="ps-pop-row">
                        ${_svg('video')} <span>Include videos</span>
                        <label class="ps-switch"><input type="checkbox" data-testid="ps-opt-videos" ${H._cfg.options.include_videos !== false ? 'checked' : ''} data-action="_psOptVideos"><span></span></label>
                    </div>
                    <label class="ps-pop-row">
                        ${_svg('grid')} <span>Thumbnail size</span>
                        <select aria-label="Opt Gridsize" data-testid="ps-opt-gridsize" data-action="_psOptGridSize">
                            <option value="small" ${H._cfg.options.grid_size === 'small' ? 'selected' : ''}>Small</option>
                            <option value="medium" ${(H._cfg.options.grid_size || 'medium') === 'medium' ? 'selected' : ''}>Medium</option>
                            <option value="large" ${H._cfg.options.grid_size === 'large' ? 'selected' : ''}>Large</option>
                        </select>
                    </label>
                    <div class="ps-pop-sep"></div>
                    <button class="ps-pop-btn" data-testid="ps-pin-btn" data-action="_psTogglePinSettings" title="Set or change the PIN that protects and encrypts the Private section">${_svg('key')} Private PIN (set / change)</button>
                    <button class="ps-pop-btn" data-testid="ps-rescan-btn" data-action="_psRescanNow">${_svg('refresh')} Rescan library now</button>
                </div>
                <div class="ps-chips" data-testid="ps-facets"></div>
                <div class="ps-scroll" id="ps-grid-scroll">
                    <div id="ps-cal-host"></div>
                    <div id="ps-grid" class="ps-grid" data-testid="ps-grid" style="grid-template-columns:${_gridCols(cell)};"></div>
                    <div id="ps-sentinel" style="height:2px;"></div>
                    <div id="ps-loadmore" style="display:none;padding:0 18px 26px;text-align:center;">
                        <button class="ps-text-btn" data-testid="ps-loadmore-btn" data-action="_psLoadMore">Load more</button>
                    </div>
                </div>
                <div id="ps-actionbar" class="ps-actionbar" data-testid="ps-actionbar">
                    <span class="ps-act-count" data-testid="ps-actionbar-count"></span>
                    <button class="ps-act warn" data-testid="ps-private-selected-btn" data-action="_psTogglePrivateSelected" title="Move selected items to/from the Private section (encrypted at rest)">${H._privateView ? _svg('unlock') : _svg('lock')}<span>${H._privateView ? 'Make public' : 'Make private'}</span></button>
                    ${H._albumView ? `<button class="ps-act danger" data-testid="ps-album-remove-btn" data-action="_psRemoveFromAlbum" title="Remove selected items from this album (files stay on disk)">${_svg('minus')}<span>From album</span></button>` : ''}
                    <button class="ps-act ok" data-testid="ps-album-add-btn" data-action="_psAddToAlbumModal" title="Add selected items to an album">${_svg('folderPlus')}<span>Album</span></button>
                    <button class="ps-act" data-testid="ps-fav-selected-btn" data-action="_psFavoriteSelected" title="Star/unstar the selected items">${_svg('star')}<span>Favorite</span></button>
                    <button class="ps-act info" data-testid="ps-download-selected-btn" data-action="_psDownloadSelected" title="Download selected items (private items download as PIN-encrypted files)">${_svg('download')}<span>Download</span></button>
                    <button class="ps-act info" data-testid="ps-share-selected-btn" data-action="_psShareSelected" title="Create public share link(s) for the selected photos">${_svg('share')}<span>Share</span></button>
                    <div class="ps-act-div"></div>
                    <button class="ps-act danger" data-testid="ps-delete-selected-btn" data-action="_psDeleteSelected" title="Move selected items to trash">${_svg('trash')}<span>Delete</span></button>
                    <button class="ps-act" data-testid="ps-clear-selection-btn" data-action="_psClearSelection" title="Clear selection">${_svg('close')}</button>
                </div>
            </main>
        </div>`;
    H._updateHeading();
    H._renderSidebar();
    H._setupObserver();
    H._startStatusPolling();
    // Re-apply a running/failed analysis banner + button state after the repaint
    // (#148) — the toolbar markup above is fresh, so the progress host is empty.
    if (typeof H._psMlResync === 'function') H._psMlResync();
    if (H._momentsView) {
        const ctl = document.querySelector('[data-testid="ps-toolbar-controls"]');
        if (ctl) ctl.style.display = 'none';
        const grid = document.getElementById('ps-grid');
        if (grid) grid.style.display = 'none';
        H._loadMoments();
    } else if (H._mapView) {
        const ctl = document.querySelector('[data-testid="ps-toolbar-controls"]');
        if (ctl) ctl.style.display = 'none';
        const grid = document.getElementById('ps-grid');
        if (grid) grid.style.display = 'none';
        H._loadMap();
    } else if (H._facesView) {
        const ctl = document.querySelector('[data-testid="ps-toolbar-controls"]');
        if (ctl) ctl.style.display = 'none';
        const grid = document.getElementById('ps-grid');
        if (grid) grid.style.display = 'none';
        H._loadFaces();
    } else {
        const host = document.getElementById('ps-moments');
        if (host) host.remove();
        if (H._calendarView) H._loadCalendar();
        H._reloadView();
    }
}

async function _psPinStatus() {
    try {
        const r = await apiFetch('/api/gallery/private-pin/status');
        if (r.ok) { const d = await r.json(); H._pinSet = !!d.set; }
    } catch (e) { /* keep previous value */ }
    return H._pinSet;
}

// PIN prompt. mode: 'enter' | 'create' | 'change'. Resolves true on success
// (_psToken set), false when cancelled or failed.
function _psPinModal(mode) {
    return new Promise((resolve) => {
        const titles = { enter: 'Unlock Private section', create: 'Create a Private PIN', change: 'Change Private PIN' };
        const hints = {
            enter: 'Enter your PIN to view private photos.',
            create: 'Private photos are encrypted on disk with this PIN. If you forget it, they cannot be recovered — choose something memorable (min 6 characters).',
            change: 'All encrypted private files will be re-encrypted with the new PIN.',
        };
        const fields = {
            enter: [{ id: 'pin1', label: 'PIN' }],
            create: [{ id: 'pin1', label: 'New PIN (min 6 characters)' }, { id: 'pin2', label: 'Repeat PIN' }],
            change: [{ id: 'pin0', label: 'Current PIN' }, { id: 'pin1', label: 'New PIN (min 6 characters)' }, { id: 'pin2', label: 'Repeat new PIN' }],
        }[mode];

        const ov = document.createElement('div');
        ov.id = 'ps-pin-overlay';
        ov.style.cssText = 'position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px);';
        const inputHtml = fields.map(f => `
            <label style="display:block;font-size:12px;color:var(--ps-muted);margin-bottom:4px;">${f.label}</label>
            <input id="${f.id}" type="password" autocomplete="off" spellcheck="false" class="ps-pin-input">`).join('');
        ov.innerHTML = `
            <div style="width:min(360px,90vw);background:var(--ps-panel);border:1px solid var(--ps-border);border-radius:14px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.55);">
                <div style="display:flex;align-items:center;gap:8px;font-size:15px;font-weight:600;color:var(--ps-text);margin-bottom:6px;">${_svg('lock', 'width:16px;height:16px;')} ${titles[mode]}</div>
                <div id="ps-pin-hint" style="font-size:12.5px;line-height:1.45;color:var(--ps-muted);margin-bottom:14px;">${hints[mode]}</div>
                ${inputHtml}
                <div id="ps-pin-error" style="display:none;font-size:12.5px;color:var(--ps-error);margin:-4px 0 10px;"></div>
                <div style="display:flex;gap:8px;justify-content:flex-end;">
                    <button id="ps-pin-cancel" class="btn-ghost" style="font-size:13px;padding:8px 14px;border-radius:8px;">Cancel</button>
                    <button id="ps-pin-ok" style="background:var(--ps-accent);border:none;color:#fff;font-size:13px;font-weight:600;padding:8px 18px;border-radius:8px;cursor:pointer;">${mode === 'enter' ? 'Unlock' : 'Save PIN'}</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
        const first = ov.querySelector('#pin1'); if (first) first.focus();

        let done = false;
        const cleanup = () => { document.removeEventListener('keydown', escKey, true); };
        const close = (ok) => { if (!done) { done = true; cleanup(); ov.remove(); resolve(ok); } };
        const errEl = () => { const e = ov.querySelector('#ps-pin-error'); e.style.display = 'block'; return e; };
        const val = (id) => { const el = ov.querySelector('#' + id); return el ? el.value : ''; };

        ov.querySelector('#ps-pin-cancel').onclick = () => close(false);
        ov.onclick = (e) => { if (e.target === ov) close(false); }
        const escKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };
        document.addEventListener('keydown', escKey, true);

        const submit = async () => {
            try {
                if (mode !== 'enter' && val('pin1') !== val('pin2')) { errEl().textContent = 'PINs do not match'; return; }
                let r;
                if (mode === 'enter') {
                    r = await apiFetch('/api/gallery/private-pin/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: val('pin1') }) });
                } else if (mode === 'create') {
                    r = await apiFetch('/api/gallery/private-pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'set', new_pin: val('pin1') }) });
                } else {
                    r = await apiFetch('/api/gallery/private-pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'change', old_pin: val('pin0'), new_pin: val('pin1') }) });
                }
                if (!r.ok) {
                    let msg = `HTTP ${r.status}`;
                    try { const e2 = await r.clone().json(); if (e2.detail) msg = typeof e2.detail === 'string' ? e2.detail : JSON.stringify(e2.detail); } catch (_) {}
                    errEl().textContent = msg === 'wrong_pin' ? 'Wrong PIN — try again.' : msg;
                    return;
                }
                const d = await r.json();
                H._psToken = d.ps_token || null;
                H._pinSet = true;
                close(true);
            } catch (e) { errEl().textContent = e.message; }
        };
        ov.querySelector('#ps-pin-ok').onclick = submit;
        const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
        ov.addEventListener('keydown', onKey);
    });
}

// Ensure a Private session exists before an operation that needs the key.
async function _psEnsureSession() {
    if (H._psToken) return true;
    const set = await _psPinStatus();
    return await _psPinModal(set ? 'enter' : 'create');
}

// POST /api/gallery/private with the active session token attached.
async function _psPrivateRequest(paths, makePrivate) {
    return apiFetch('/api/gallery/private', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths, private: makePrivate, ps: H._psToken || '' }),
    });
}

async function _psTogglePinSettings() {
    const pop = document.getElementById('ps-settings-pop');
    if (pop) pop.style.display = 'none';
    const set = await _psPinStatus();
    const ok = await _psPinModal(set ? 'change' : 'create');
    if (ok) _psToast(set ? 'Private PIN changed — files re-encrypted' : 'Private PIN created', 'success');
}

    return { _renderShell, _psPinStatus, _psPinModal, _psEnsureSession, _psPrivateRequest, _psTogglePinSettings };
}
