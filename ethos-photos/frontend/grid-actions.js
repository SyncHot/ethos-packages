// EthOS NAS — PhotoStation: grid selection mode and bulk actions (#250 —
// P3-05c, child 3 of 7). createGridActionsModule(H) destructures the static
// helpers at creation time and resolves live state (H._items, H._selected,
// H._selectMode, …) through the host getters at call time. Selection-action
// helpers the lightbox shares with the grid (_favToggle, _psFavoriteSelected,
// _psDownloadSelected, _psShare*) moved here from app.js in this ticket
// (#249 left them behind "until child C"). Must load BEFORE lightbox.js —
// it destructures _bumpPrivacyCounts/_updateActionBar from the host at
// factory-creation time; _tileClick resolves H._lbOpen at call time.

export function createGridActionsModule(H) {
    const { apiFetch, _svg, _isSharedAlbum, _psPrivateRequest,
            _psEnsureSession, _reloadView, _renderSidebar,
            _triggerDownload, _downloadUrlFor } = H;

// ── Multi-select + bulk delete ───────────────────────────────────────────────

function _tileClick(i, e) {
    const it = H._items[i];
    if (!it) return;
    if (H._selectMode || (e && (e.ctrlKey || e.metaKey))) {
        _toggleSelectItem(i, e);
    } else {
        H._lbOpen(i);
    }
}

function _toggleSelectItem(i, e) {
    const it = H._items[i];
    if (!it) return;
    if (e && e.shiftKey && H._lastSelIdx >= 0 && H._lastSelIdx !== i) {
        // Range select from the anchor tile to this one.
        const [a, b] = [H._lastSelIdx, i].sort((x, y) => x - y);
        for (let k = a; k <= b; k++) if (H._items[k]) H._selected.add(H._items[k].path);
    } else {
        const p = it.path;
        if (H._selected.has(p)) H._selected.delete(p); else H._selected.add(p);
        H._lastSelIdx = i;
    }
    _updateTileSelection();
    _updateActionBar();
}

function _psToggleSelectMode() {
    if (_isSharedAlbum()) {
        if (window.addNotification) window.addNotification('Shared albums are read-only', 'info');
        return;
    }
    H._selectMode = !H._selectMode;
    const btn = document.querySelector('[data-testid="ps-select-btn"]');
    if (btn) {
        btn.classList.toggle('on', H._selectMode);
        const label = btn.querySelector('span');
        if (label) label.textContent = H._selectMode ? 'Selecting' : 'Select';
    }
    const allBtn = document.getElementById('ps-selectall-btn');
    if (allBtn) allBtn.style.display = H._selectMode ? '' : 'none';
    _updateTileSelection();
}

// Select every photo currently loaded in the grid ("select all in view").
function _psSelectAllInView() {
    if (!H._selectMode) return;
    for (const it of H._items) if (it && it.path) H._selected.add(it.path);
    H._lastSelIdx = -1;
    _updateTileSelection();
    _updateActionBar();
}

function _psClearSelection() {
    H._selected.clear();
    H._lastSelIdx = -1;
    _updateTileSelection();
    _updateActionBar();
}

// Refresh check badges / selection rings on all rendered tiles.
function _updateTileSelection() {
    const grid = document.getElementById('ps-grid');
    if (!grid) return;
    grid.classList.toggle('ps-select-mode', H._selectMode);
    for (const el of grid.children) {
        if (el.dataset && el.dataset.path != null) {
            el.classList.toggle('selected', H._selected.has(el.dataset.path));
        }
    }
}

function _updateActionBar() {
    const bar = document.getElementById('ps-actionbar');
    if (!bar) return;
    const n = H._selected.size;
    bar.style.display = n ? 'flex' : 'none';
    const cnt = document.querySelector('[data-testid="ps-actionbar-count"]');
    if (cnt) cnt.textContent = `${n} selected`;
}

// Bulk delete: move all selected items to the shared trash.
async function _psDeleteSelected() {
    const paths = [...H._selected];
    if (!paths.length) return;
    const ok = await H._ctx.modal.confirm(
        'Move to trash',
        `Move ${paths.length} item${paths.length === 1 ? '' : 's'} to the trash?\nYou can restore them later from File Manager → Trash.`,
    );
    if (!ok) return;
    const task = H._ctx.progress?.startTask
        ? H._ctx.progress.startTask({
            appId: 'pkg-ethos-photos',
            title: `Moving ${paths.length} item${paths.length === 1 ? '' : 's'} to trash`,
            total: paths.length,
            detail: 'Trash…',
            testIdPrefix: 'ps-trash',
        })
        : null;
    let removedCount = 0, failedCount = 0, firstErr = '';
    for (let i = 0; i < paths.length; i += 500) {   // backend caps one call at 500 paths
        const chunk = paths.slice(i, i + 500);
        try {
            const r = await apiFetch('/api/gallery/trash', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ paths: chunk }),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const d = await r.json();
            const failed = (d.failed || []).length;
            removedCount += chunk.length - failed;
            failedCount += failed;
            if (failed && !firstErr) firstErr = d.failed[0].error;
        } catch (e) {
            failedCount += chunk.length;
            if (!firstErr) firstErr = e.message;
        }
        task?.update({
            index: Math.min(paths.length, i + chunk.length),
            percent: Math.round((Math.min(paths.length, i + chunk.length) / paths.length) * 100),
        });
    }
    task?.finish(failedCount ? 'failed' : 'done', {
        percent: 100,
        detail: failedCount ? `${removedCount} moved, ${failedCount} failed: ${firstErr}` : `${removedCount} moved to trash`,
    });
    H._selected.clear();
    H._lastSelIdx = -1;
    if (H._fmCollection) {   // keep the File Manager lightbox collection in sync
        const gone = new Set(paths);
        H._fmCollection.files = H._fmCollection.files.filter(f => !gone.has(f.path));
    }
    await _reloadView();   // re-fetch the grid so it matches disk
    _renderSidebar();      // counts/albums changed
    if (window.addNotification) {
        if (removedCount && !failedCount) window.addNotification(`Moved ${removedCount} item${removedCount === 1 ? '' : 's'} to trash`, 'success');
        else if (removedCount) window.addNotification(`Moved ${removedCount}, failed ${failedCount}: ${firstErr}`, 'error');
        else window.addNotification('Delete failed: ' + firstErr, 'error');
    }
}

// Keep sidebar counts accurate after a privacy toggle without re-fetching:
// delta = +1 per item moved into Private (−1 when made public).
function _bumpPrivacyCounts(delta) {
    if (!delta) return;
    if (H._counts.all != null) H._counts.all = Math.max(0, H._counts.all - delta);
    if (H._counts.private != null) H._counts.private = Math.max(0, H._counts.private + delta);
    const allEl = document.querySelector('[data-testid="ps-nav-all"] .ps-nav-count');
    const privEl = document.querySelector('[data-testid="ps-nav-private"] .ps-nav-count');
    if (allEl) allEl.textContent = H._counts.all;
    if (privEl) privEl.textContent = H._counts.private;
}

// Bulk privacy toggle: move selected items to/from the Private section.
// Files stay on disk — only the index flag changes, so "Make Public" is
// always lossless and instant.
async function _psTogglePrivateSelected() {
    const paths = [...H._selected];
    if (!paths.length) return;
    const makePrivate = !H._privateView;   // normal view → hide them; Private section → unhide
    let updatedCount = 0, failedCount = 0, firstErr = '';
    for (let i = 0; i < paths.length; i += 500) {   // backend caps one call at 500 paths
        const chunk = paths.slice(i, i + 500);
        try {
            let r = await _psPrivateRequest(chunk, makePrivate);
            if (!r.ok && (r.status === 403 || r.status === 409)) {
                // No PIN set yet / no active Private session → prompt once, retry.
                const ok = await _psEnsureSession();
                if (ok) r = await _psPrivateRequest(chunk, makePrivate);
            }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const d = await r.json();
            updatedCount += d.updated || 0;
            failedCount += (d.failed || []).length;
            if ((d.failed || []).length && !firstErr) firstErr = d.failed[0].error;
        } catch (e) {
            failedCount += chunk.length;
            if (!firstErr) firstErr = e.message;
        }
    }
    H._selected.clear();
    H._lastSelIdx = -1;
    await _reloadView();   // items move between the normal and private scopes
    _bumpPrivacyCounts(makePrivate ? updatedCount : -updatedCount);
    _renderSidebar();      // folder counts change as well
    if (window.addNotification) {
        const verb = makePrivate ? 'moved to Private' : 'made public';
        if (updatedCount && !failedCount) window.addNotification(`${updatedCount} item${updatedCount === 1 ? '' : 's'} ${verb}`, 'success');
        else if (updatedCount) window.addNotification(`${updatedCount} ${verb}, failed ${failedCount}: ${firstErr}`, 'error');
        else window.addNotification('Failed to update privacy: ' + firstErr, 'error');
    }
}

// Favorites (P0.7): star toggle on tiles, lightbox and the action bar.
function _favToggle(i, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const it = H._items[i];
    if (!it) return;
    const next = !it.favorite;
    it.favorite = next;   // optimistic
    const el = document.querySelector(`[data-testid="ps-fav-${i}"]`);
    if (el) el.classList.toggle('on', next);
    apiFetch('/api/gallery/favorite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [it.path], favorite: next }),
    }).then(r => r.json()).catch(() => null).then(d => {
        if (!d || !d.ok) {   // revert
            it.favorite = !next;
            const el2 = document.querySelector(`[data-testid="ps-fav-${i}"]`);
            if (el2) el2.classList.toggle('on', !next);
            return;
        }
        if (H._favView && !next) _reloadView();   // unstarred inside Favorites → tile leaves the grid
    });
}

async function _psFavoriteSelected() {
    const paths = [...H._selected];
    if (!paths.length) return;
    const byPath = new Map(H._items.map(it => [it.path, it]));
    const allFav = paths.every(p => (byPath.get(p) || {}).favorite);
    for (const p of paths) { const it = byPath.get(p); if (it) it.favorite = !allFav; }
    const d = await apiFetch('/api/gallery/favorite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths, favorite: !allFav }),
    }).then(r => r.json()).catch(() => null);
    if (!d || !d.ok) { _reloadView(); return; }
    for (const p of paths) {
        const tile = document.querySelector(`.ps-tile[data-path="${CSS.escape(p)}"] .ps-fav`);
        if (tile) tile.classList.toggle('on', !allFav);
    }
    if (H._favView && allFav) _reloadView();   // unfavorited inside Favorites → tiles leave the grid
}

async function _psDownloadSelected() {
    const paths = [...H._selected];
    if (!paths.length) return;
    const byPath = new Map(H._items.map(it => [it.path, it]));
    for (let i = 0; i < paths.length; i++) {
        const p = paths[i];
        const it = byPath.get(p);
        _triggerDownload(_downloadUrlFor(it || { path: p }), it ? it.name : p.split('/').pop());
        if (i < paths.length - 1) await new Promise(r => setTimeout(r, 350)); // let the browser accept each download
    }
}

// Share selected photos via public share links (Shared Links app).
// One photo → open Shared Links with the path pre-filled so the user picks
// expiry/label. Several photos → create one 7-day link per photo directly.
// Private items are encrypted at rest and can never be served through a
// public link — they're skipped with an explanatory toast.

// Options modal for bulk sharing (mirrors the Shared Links create form):
// expiry + max downloads applied to every selected photo.
function _psShareOptionsModal(count) {
    return new Promise((resolve) => {
        const ov = document.createElement('div');
        ov.id = 'ps-share-overlay';
        ov.style.cssText = 'position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px);';
        ov.innerHTML = `
            <div style="width:min(380px,90vw);background:var(--ps-panel);border:1px solid var(--ps-border);border-radius:14px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.55);">
                <div style="display:flex;align-items:center;gap:8px;font-size:15px;font-weight:600;color:var(--ps-text);margin-bottom:6px;">${_svg('share', 'width:16px;height:16px;')} Share ${count} photo${count === 1 ? '' : 's'}</div>
                <div id="ps-share-hint" style="font-size:12.5px;line-height:1.45;color:var(--ps-muted);margin-bottom:14px;">One public link for all ${count} photos (Shared Links). Recipients can browse them, download single photos or grab everything as a .zip — no account needed.</div>
                <label style="display:block;font-size:12px;color:var(--ps-muted);margin-bottom:4px;">Expires</label>
                <select aria-label="Share Expiry" id="ps-share-expiry" style="width:100%;box-sizing:border-box;background:var(--ps-surface,#1e293b);border:1px solid var(--ps-border);border-radius:8px;color:var(--ps-text);font-size:14px;padding:9px 12px;margin-bottom:12px;">
                    <option value="">Never</option>
                    <option value="1">1 day</option>
                    <option value="7" selected>7 days</option>
                    <option value="30">30 days</option>
                </select>
                <label style="display:block;font-size:12px;color:var(--ps-muted);margin-bottom:4px;">Max downloads per link (optional)</label>
                <input id="ps-share-maxdl" type="number" min="1" placeholder="∞" autocomplete="off"
                    style="width:100%;box-sizing:border-box;background:var(--ps-surface,#1e293b);border:1px solid var(--ps-border);border-radius:8px;color:var(--ps-text);font-size:14px;padding:9px 12px;margin-bottom:16px;">
                <div style="display:flex;gap:8px;justify-content:flex-end;">
                    <button id="ps-share-cancel" class="btn-ghost" style="font-size:13px;padding:8px 14px;border-radius:8px;">Cancel</button>
                    <button id="ps-share-ok" style="background:#0e7490;border:none;color:#fff;font-size:13px;font-weight:600;padding:8px 18px;border-radius:8px;cursor:pointer;">Create link</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
        const maxEl = ov.querySelector('#ps-share-maxdl');
        if (maxEl) maxEl.focus();

        let done = false;
        const close = (opts) => { if (!done) { done = true; ov.remove(); resolve(opts); } };
        ov.querySelector('#ps-share-cancel').onclick = () => close(null);
        ov.onclick = (e) => { if (e.target === ov) close(null); };
        const escKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
        document.addEventListener('keydown', escKey, true);
        const submit = () => {
            const exp = Number(ov.querySelector('#ps-share-expiry').value || 0);
            const maxDl = parseInt(maxEl.value, 10) > 0 ? parseInt(maxEl.value, 10) : null;
            document.removeEventListener('keydown', escKey, true);
            close({ expires_in_days: exp || null, max_downloads: maxDl });
        };
        ov.querySelector('#ps-share-ok').onclick = submit;
        const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
        ov.addEventListener('keydown', onKey);
    });
}

async function _psShareSelected() {
    const paths = [...H._selected];
    if (!paths.length) return;
    const byPath = new Map(H._items.map(it => [it.path, it]));
    const items = paths.map(p => byPath.get(p)).filter(Boolean);
    const privCount = items.filter(it => it.private).length;
    if (privCount && window.addNotification) {
        window.addNotification(
            `${privCount} private photo${privCount === 1 ? '' : 's'} skipped — they're encrypted at rest. Make them public first to share.`,
            'warning');
    }
    const shareable = items.filter(it => !it.private);
    if (!shareable.length) return;

    if (shareable.length === 1) {
        window.__fmShareCtx = { path: shareable[0].path, name: shareable[0].name };
        window.openApp('shared-links');
        return;
    }

    const opts = await _psShareOptionsModal(shareable.length);
    if (!opts) return;

    // ONE link for all selected photos — recipients get a gallery page where
    // they can browse, download single photos, or grab everything as .zip.
    try {
        const payload = { paths: shareable.map(it => it.path), name: `${shareable.length} photos` };
        if (opts.expires_in_days) payload.expires_in_days = opts.expires_in_days;
        if (opts.max_downloads) payload.max_downloads = opts.max_downloads;
        const r = await apiFetch('/api/share-links', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        if (!r.ok) {
            let detail = `HTTP ${r.status}`;
            try { detail = (await r.json()).detail || detail; } catch (_) {}
            throw new Error(detail);
        }
        const expLabel = opts.expires_in_days ? `expires in ${opts.expires_in_days} day${opts.expires_in_days === 1 ? '' : 's'}` : 'no expiry';
        if (window.addNotification) {
            window.addNotification(`Share link created for ${shareable.length} photos (${expLabel})`, 'success');
        }
    } catch (e) {
        if (window.addNotification) window.addNotification(e.message, 'error');
        return;
    }
    window.openApp('shared-links');
}

    return { _tileClick, _toggleSelectItem, _psToggleSelectMode,
             _psSelectAllInView, _psClearSelection, _updateTileSelection,
             _updateActionBar, _psDeleteSelected, _bumpPrivacyCounts,
             _psTogglePrivateSelected, _favToggle, _psFavoriteSelected,
             _psDownloadSelected, _psShareOptionsModal, _psShareSelected };
}
