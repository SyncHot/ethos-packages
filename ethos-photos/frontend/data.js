// EthOS NAS — PhotoStation: data layer (#254 — P3-05f, child 6 of 7).
// Config/rescan/fetch/reload + view params moved verbatim out of app.js;
// live view state resolves through the host getters/setters (#222 pattern).
// Loads BEFORE shell/sidebar/albums and before grid.js — the grid/calendar
// factories destructure _fetchPage/_viewParams/_saveConfigPatch/… from the
// host at factory-creation time.

export function createDataModule(H) {
    const { apiFetch, poll, _active, PAGE_SIZE, _svg, _escHtml } = H;
    // Notification Center delivery path (audit #23 F-03, ethos-packages#122):
    // albums.js joins _host after this factory runs, so resolve _psToast lazily.
    const _psToast = (msg, kind) => { if (H._psToast) H._psToast(msg, kind); };

async function _loadConfig() {
    try {
        const r = await apiFetch('/api/gallery/config');
        if (r.ok) {
            const d = await r.json();
            H._cfg = { folders: d.folders || [], options: { ...H._cfg.options, ...(d.options || {}) } };
        }
    } catch (e) { console.error('PhotoStation config load failed:', e); }
}

async function _saveConfigPatch(patch) {
    // Folder changes and the include-videos toggle trigger a background rescan.
    // Capture the scan timestamp first so completion can be detected reliably
    // even when the scan finishes before the next status poll.
    const triggersScan = Array.isArray(patch.folders)
        || (patch.options && Object.prototype.hasOwnProperty.call(patch.options, 'include_videos'));
    const before = triggersScan ? await _rescanBaseline() : 0;
    let ok = false;
    try {
        const r = await apiFetch('/api/gallery/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        });
        if (r.ok) {
            const d = await r.json();
            if (Array.isArray(d.folders)) H._cfg.folders = d.folders;
            Object.assign(H._cfg.options, d.options || {});
            ok = true;
        }
    } catch (e) { console.error('PhotoStation config save failed:', e); }
    if (ok && triggersScan) _watchRescan(before);
    return ok;
}

async function _rescanBaseline() {
    try {
        const r = await apiFetch('/api/gallery/rescan-status');
        if (r.ok) return (await r.json()).scanned_at || 0;
    } catch (e) { /* non-fatal */ }
    return 0;
}

// Poll until the index reports a newer scan timestamp, then refresh the view.
// (A 5s status poll can easily miss a fast incremental scan.)
async function _watchRescan(before, maxMs = 300000) {
    const started = Date.now();
    while (Date.now() - started < maxMs) {
        await new Promise(r => setTimeout(r, 2000));
        if (!_active()) return;
        try {
            const r = await apiFetch('/api/gallery/rescan-status');
            if (!r.ok) return;
            const d = await r.json();
            if ((d.scanned_at || 0) > (before || 0)) {
                if (H._momentsView) H._loadMoments(); else _reloadView();
                H._renderSidebar();
                return;
            }
        } catch (e) { return; }
    }
}

// Current view → query params for the data endpoints.  Camera is sent as its
// own parameter (it composes with the free-text search server-side); merging
// the two into one `q` string made camera+search always return nothing.
function _viewParams(extra = {}) {
    const sort = H._psViewMode === 'timeline' ? 'date_desc' : (H._cfg.options.sort || 'date_desc');
    const params = new URLSearchParams({ sort, ...extra });
    // Folder scoping applies to the Private section too — the backend supports
    // view=private&folder=…, and without it private folder facets did nothing.
    if (H._currentFolder) params.set('folder', H._currentFolder);
    if (H._query) params.set('q', H._query);
    if (H._tagView) params.set('tag', H._tagView);
    if (H._cameraView) params.set('camera', H._cameraView);
    if (H._calendarView && H._calDay) params.set('day', H._calDay);
    if (H._favView) params.set('fav', '1');
    if (H._blurryView) params.set('blurry', '1');
    if (H._albumView) {
        const shared = _sharedAlbumRef();
        params.set('album', shared ? shared.id : H._albumView);
        if (shared) params.set('owner', shared.owner);
    }
    if (H._privateView) { params.set('view', 'private'); if (H._psToken) params.set('ps', H._psToken); }
    return params;
}

// Shared albums are identified by '@owner:albumId' so the existing _albumView
// navigation (and its reset points) keeps working without a second state flag.
function _sharedAlbumRef() {
    const raw = String(H._albumView || '');
    if (!raw.startsWith('@')) return null;
    const ix = raw.indexOf(':');
    if (ix < 0) return null;
    return { owner: raw.slice(1, ix), id: raw.slice(ix + 1) };
}

function _albumMeta() {
    const shared = _sharedAlbumRef();
    if (shared) {
        return H._sharedAlbums.find(x => x.owner === shared.owner && x.id === shared.id)
            || { ...shared, name: shared.id };
    }
    return H._albums.find(x => x.id === H._albumView) || null;
}

function _isSharedAlbum() { return Boolean(_sharedAlbumRef()); }

// Fetches are serialized through a promise chain: an in-flight request can
// never make a newer view silently skip its fetch (the old code returned
// early while a previous page was still loading, leaving the grid stuck on
// "Loading photos…" forever).  `_gen` still drops results for views the user
// has already navigated away from.
let _fetchChain = Promise.resolve();

// Last failed fetch for the current view generation, cleared on any success.
// _reloadView() uses it to swap the spinner for an error card with Retry
// instead of leaving "Loading photos…" up or claiming the view is empty (#121).
let _lastLoadError = null;

function _fetchPage(reset) {
    if (!reset && H._offset >= H._total) return Promise.resolve();
    const gen = H._gen;
    const params = _viewParams({ offset: String(reset ? 0 : H._offset), limit: String(PAGE_SIZE) });
    const run = () => _doFetchPage(reset, gen, params);
    _fetchChain = _fetchChain.then(run, run);
    return _fetchChain;
}

async function _doFetchPage(reset, gen, params) {
    H._loadingPage = true;
    try {
        let r = await apiFetch(`/api/gallery/items?${params.toString()}`);
        if (!r.ok && H._privateView && r.status === 403) {
            // Private session expired mid-browse → re-prompt for the PIN once.
            H._psToken = null;
            const ok = await H._psPinModal('enter');
            if (ok && H._psToken) { params.set('ps', H._psToken); r = await apiFetch(`/api/gallery/items?${params.toString()}`); }
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        if (gen !== H._gen) return;
        _lastLoadError = null;
        if (H._blurryView && !H._blurryWarned && (d.items || []).some(it => it && it.sharpness == null)) {
            // A core older than 2.56.70 ignores ?blurry=1 and serves unscored
            // items — say so once instead of silently showing the whole library.
            H._blurryWarned = true;
            _psToast('The blurry filter needs EthOS 2.56.70 or newer — this core does not score photos yet', 'error');
        }
        if (reset) { H._items = []; H._offset = 0; }
        H._total = d.total || 0;
        H._facets = d.folders || [];
        H._items.push(...(d.items || []));
        H._offset += (d.items || []).length;
    } catch (e) {
        console.error('PhotoStation load failed:', e);
        if (gen === H._gen) {
            _lastLoadError = e;
            _psToast('Failed to load photos: ' + e.message, 'error');
        }
    } finally {
        H._loadingPage = false;
    }
}

async function _reloadView() {
    const gen = ++H._gen;
    const grid = document.getElementById('ps-grid');
    if (grid) grid.innerHTML = '<div class="ps-loading" data-testid="ps-loading"><span class="ps-spinner"></span><span>Loading photos…</span></div>';
    H._items = []; H._offset = 0; H._facets = []; H._total = 0;
    H._lastMonthKey = null;
    H._lastDayKey = null;
    if (H._calendarView && !H._calDay) {
        const g2 = document.getElementById('ps-grid');
        if (g2) g2.innerHTML = `<div class="ps-empty" data-testid="ps-cal-hint"><span class="ps-empty-ic">${_svg('calendar')}</span><b>Pick a day</b><span>Days with photos are highlighted on the calendar.</span></div>`;
        H._renderFacets();
        H._updateLoadMore();
        H._updateStatus();
        return;
    }
    await _fetchPage(true);
    if (gen !== H._gen) return;   // another navigation started while fetching
    if (_lastLoadError) {
        // Initial fetch failed: replace the spinner with a retryable error card
        // (ethos-shares 1.3.2 pattern, #121) — never a stuck spinner and never
        // the misleading "No photos in this folder" empty state.
        const msg = _escHtml(_lastLoadError.message || 'Unknown error');
        if (grid) {
            grid.innerHTML = `<div class="ps-error" data-testid="ps-error" role="alert">
                <span class="ps-empty-ic">${_svg('refresh')}</span>
                <b>Could not load photos</b>
                <span>${msg}</span>
                <button class="ps-retry" type="button" data-testid="ps-retry">Retry</button></div>`;
            const retry = grid.querySelector('[data-testid="ps-retry"]');
            if (retry) retry.addEventListener('click', () => { _reloadView(); });
        }
        H._selected.clear(); H._lastSelIdx = -1;
        H._renderFacets();
        H._updateStatus();
        H._updateLoadMore();
        return;
    }
    if (H._psViewMode === 'timeline') H._loadMonthsMeta();
    if (grid) grid.innerHTML = '';   // drop the loading placeholder before appending tiles
    if (H._items.length) {
        H._appendTiles(0);
    } else if (grid) {
        // The Blurry empty state distinguishes *not analysed yet* from *every
        // photo is sharp enough* (#148). The one-shot /ml/status read behind
        // _psMlEnsureStatus is a pure counter snapshot — it starts no scan
        // (AC1); when the status is unavailable we keep the safe generic hint.
        let blurryTitle = 'No blurry photos here';
        let blurryHint = 'Photos are scored by the sharpness analysis (Photos ML engine). Nothing matches when every photo is sharp enough — or when the library has not been analysed yet.';
        let blurryCta = false;
        if (H._blurryView) {
            const st = (typeof H._psMlEnsureStatus === 'function')
                ? await H._psMlEnsureStatus().catch(() => null) : null;
            const an = (st && st.analysis) || {};
            if (st && an.needs_analysis === false && (Number(an.unscored) || 0) === 0) {
                blurryTitle = 'Every photo is sharp enough';
                blurryHint = 'The sharpness analysis has scored your whole library and nothing fell below the blur threshold.';
            } else if (!st || an.needs_analysis !== false || (Number(an.unscored) || 0) > 0) {
                blurryTitle = 'Library not analysed yet';
                blurryHint = 'Run the analysis to score photo sharpness — blurry photos will appear here afterwards.';
                blurryCta = true;
            }
        }
        const title = H._query ? `No matches for “${_escHtml(H._query)}”`
            : H._tagView ? `No photos tagged “${_escHtml(H._tagView)}”`
                : H._cameraView ? `No photos from ${_escHtml(H._cameraView)}`
                    : (H._calendarView && H._calDay) ? `No photos on ${H._calDay}`
                        : H._favView ? 'No favorites yet'
                            : H._privateView ? 'Nothing private yet'
                                : H._blurryView ? blurryTitle
                                    : 'No photos in this folder';
        const hint = H._favView ? 'Hover a photo and click the star to save it here.'
            : H._privateView ? 'Select photos and choose “Make private”.'
                : H._tagView ? 'Try another tag, or clear the tag chip above.'
                    : H._blurryView ? blurryHint
                        : 'Add a folder or run a rescan to build your library.';
        const cta = (H._blurryView && blurryCta)
            ? `<button class="ps-text-btn ps-empty-cta" data-testid="ps-blurry-analyse-btn" data-action="_psStartAnalysis">Analyse photos</button>`
            : '';
        grid.innerHTML = `<div class="ps-empty" data-testid="ps-empty">
            <span class="ps-empty-ic">${_svg(H._favView ? 'star' : H._privateView ? 'lock' : H._blurryView ? 'blur' : 'image')}</span>
            <b>${title}</b>
            <span>${hint}</span>${cta}</div>`;
    }
    H._selected.clear(); H._lastSelIdx = -1;
    H._renderFacets();
    H._updateTileSelection();
    H._updateActionBar();
    H._updateStatus();
    H._updateLoadMore();
}

async function _countFor(folder, key, view) {
    try {
        const params = new URLSearchParams({ offset: '0', limit: '1', sort: H._cfg.options.sort || 'date_desc' });
        if (folder) params.set('folder', folder);
        if (view) { params.set('view', view); if (H._psToken) params.set('ps', H._psToken); }
        const r = await apiFetch(`/api/gallery/items?${params.toString()}`);
        if (!r.ok) return;
        const d = await r.json();
        H._counts[key] = d.total || 0;
    } catch (e) { /* non-fatal */ }
}

// renderGallery() (app.js) resets the fetch serialization chain when a new
// window instance opens.
function _resetFetchChain() { _fetchChain = Promise.resolve(); }

    return { _loadConfig, _saveConfigPatch, _rescanBaseline, _watchRescan, _viewParams, _sharedAlbumRef, _albumMeta, _isSharedAlbum, _fetchPage, _reloadView, _countFor, _resetFetchChain };
}
