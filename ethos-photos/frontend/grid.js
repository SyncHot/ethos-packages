// EthOS NAS — PhotoStation: grid rendering, lazy loading, status/search and
// keyboard navigation (#250 — P3-05c, child 3 of 7). createGridModule(H)
// destructures the static helpers (shared.js + the app.js host surface) at
// creation time and resolves live view state (H._items, H._offset, H._query,
// …) through the host getters at call time — the same pattern as lightbox.js
// (#249, ethos-editor #222). The grid/selection submodules must load BEFORE
// lightbox.js: it destructures _loadMore/_appendTiles/_updateTileSelection/
// _bumpPrivacyCounts/_updateActionBar from the host at factory-creation time.

export function createGridModule(H) {
    const { apiFetch, poll, _svg, _escHtml, _escAttr,
            _fmtSize, _fmtDuration, _fmtDate,
            _isVideo, _cellPx, _durationOf, _thumbUrl,
            _showDateHeaders, _monthKeyOf, _monthHeaderHtml,
            _dateKeyOf, _dayHeaderHtml, _fetchPage, _active,
            _loadCalendar, _reloadView, _renderShell, _loadMoments,
            _renderSidebar, _saveConfigPatch, _rescanBaseline,
            _watchRescan, _countFor } = H;

function _tileHtml(it, i) {
    const video = _isVideo(it);
    const thumb = Math.min(720, Math.round(_cellPx() * 1.8));
    const dur = _durationOf(it);
    const durTxt = video && dur != null ? _fmtDuration(dur) : '';
    const meta = [_fmtDate(it.taken || it.modified), it.size != null ? _fmtSize(it.size) : ''].filter(Boolean).join(' · ');
    return `<figure class="ps-tile" tabindex="-1" data-testid="ps-item-${i}" data-path="${_escAttr(it.path)}" data-action="_tileClick" data-args="[${i}]" title="${_escAttr(it.name)}${durTxt ? ' — ' + durTxt : ''}">
        <img class="ps-tile-img" src="${_thumbUrl(it, thumb)}" alt="" loading="lazy" decoding="async" onerror="_psThumbError(this)">
        <span class="ps-tile-shade"></span>
        ${video ? `<span class="ps-tile-badge" title="Video${durTxt ? ' — ' + durTxt : ''}">${_svg('play')}<span>${durTxt || 'Video'}</span></span>` : ''}
        <figcaption class="ps-tile-info">
            <span class="ps-tile-name">${_escHtml(it.name)}</span>
            ${meta ? `<span class="ps-tile-meta">${_escHtml(meta)}</span>` : ''}
        </figcaption>
        <span class="ps-tile-check" title="Select"></span>
        <button class="ps-fav${it.favorite ? ' on' : ''}" data-testid="ps-fav-${i}" data-action="_favToggle" data-args="[${i}]" title="${it.favorite ? 'Remove from Favorites' : 'Add to Favorites'}">${_svg('star')}</button>
    </figure>`;
}

function _appendTiles(from) {
    const grid = document.getElementById('ps-grid');
    if (!grid) return;
    grid.querySelector('[data-testid="ps-loading"]')?.remove();
    if (from === 0) { H._lastMonthKey = null; H._lastDayKey = null; }   // full re-render → groups restart
    const dateHeaders = H._psViewMode !== 'timeline' && _showDateHeaders();
    let html = '';
    for (let i = from; i < H._items.length; i++) {
        const it = H._items[i];
        if (H._psViewMode === 'timeline') {
            const mk = _monthKeyOf(it);
            if (mk && mk !== H._lastMonthKey) {
                H._lastMonthKey = mk;
                html += _monthHeaderHtml(mk);
            } else if (!mk) {
                H._lastMonthKey = null; // undated item — next dated one starts a new group
            }
        } else if (dateHeaders) {
            const dk = _dateKeyOf(it);
            if (dk && dk !== H._lastDayKey) {
                H._lastDayKey = dk;
                html += _dayHeaderHtml(dk);
            } else if (!dk) {
                H._lastDayKey = null;
            }
        }
        html += _tileHtml(it, i);
    }
    if (html) {
        grid.insertAdjacentHTML('beforeend', html);
        _ensureGridTabStop();   // roving focus: keep exactly one tab stop in the grid
    }
}

function _psThumbError(img) {
    // Video thumbs return 202 (queued) while ffmpeg is busy → retry, else placeholder.
    const src = img.src || '';
    if (src.includes('/video-thumbnail') || src.includes('/private-thumb')) {
        const n = Number(img.dataset.retries || 0);
        if (n < 8) {
            img.dataset.retries = String(n + 1);
            setTimeout(() => { if (img.isConnected) img.src = src; }, 3000);
            return;
        }
    }
    const tile = img.closest('.ps-tile');
    if (tile) {
        img.remove();
        const video = !!tile.querySelector('span[title*="video"]') || src.includes('video-thumbnail');
        tile.insertAdjacentHTML('afterbegin', `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:30px;">${video ? '🎬' : '🖼️'}</div>`);
    }
}

function _setupObserver() {
    const sentinel = document.getElementById('ps-sentinel');
    const scroller = document.getElementById('ps-grid-scroll');
    if (!sentinel || !scroller) return;
    if (H._observer) H._observer.disconnect();
    H._observer = new IntersectionObserver((entries) => {
        if (entries.some(e => e.isIntersecting)) _loadMore();
    }, { root: scroller, rootMargin: '400px 0px' });
    H._observer.observe(sentinel);
}

async function _loadMore() {
    if (H._loadingPage || H._offset >= H._total) return;
    const gen = H._gen;
    const start = H._items.length;
    await _fetchPage(false);
    if (gen !== H._gen) return;   // a navigation happened while the page was in flight
    if (start < H._items.length) _appendTiles(start);
    _updateLoadMore();
    _updateStatus();
}

// Explicit affordance for touch devices / when the IntersectionObserver sentinel
// is missed — the grid pages in 90 items at a time.
async function _psLoadMore() {
    const btn = document.querySelector('[data-testid="ps-loadmore-btn"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
    await _loadMore();
    if (btn) btn.disabled = false;
    _updateLoadMore();
}

function _updateLoadMore() {
    const box = document.getElementById('ps-loadmore');
    if (!box) return;
    const more = H._items.length > 0 && !H._momentsView
        && !(H._calendarView && !H._calDay) && H._offset < H._total;
    box.style.display = more ? 'block' : 'none';
    const btn = box.querySelector('button');
    if (btn && more) { btn.disabled = false; btn.textContent = `Load more (${H._items.length} of ${H._total})`; }
}

// ── Status / search / sort / options ──────────────────────────────────────────

async function _updateStatus() {
    const el = document.querySelector('[data-testid="ps-status"]');
    if (!el) return;
    try {
        const r = await apiFetch('/api/gallery/rescan-status');
        if (!r.ok) return;
        const d = await r.json();
        // The Private count is available without unlocking the PIN (it is just
        // a number — the items themselves stay session-gated).
        if (typeof d.private_items === 'number') {
            H._counts.private = d.private_items;
            const privEl = document.querySelector('[data-testid="ps-nav-private"] .ps-nav-count');
            if (privEl) privEl.textContent = d.private_items;
        }
        const shownTotal = H._momentsView ? (H._momentsTotal || d.items || 0) : (H._total || d.items || 0);
        if (d.scanning) el.textContent = `Indexing… ${d.items} items`;
        else if (H._momentsView) el.textContent = `${shownTotal} items`;
        else if (H._calendarView && !H._calDay) el.textContent = `${H._calDays.length} day${H._calDays.length === 1 ? '' : 's'}`;
        else el.textContent = `${H._items.length} / ${H._total || 0} items`;
        // A rescan finishing (Add folder / Rescan now / restored from trash)
        // must refresh the grid and the sidebar counts — silence here made the
        // app look stuck on an empty library until it was reopened.
        const scanning = !!d.scanning;
        if (H._wasScanning && !scanning && _active()) {
            H._wasScanning = false;
            if (H._momentsView) _loadMoments(); else _reloadView();
            _renderSidebar();
            return;
        }
        H._wasScanning = scanning;
    } catch (e) { /* non-fatal */ }
}

async function _refreshPrivateCount() {
    if (H._psToken) return _countFor('', 'private', 'private');
    try {
        const r = await apiFetch('/api/gallery/rescan-status');
        if (!r.ok) return;
        const d = await r.json();
        if (typeof d.private_items === 'number') H._counts.private = d.private_items;
    } catch (e) { /* non-fatal */ }
}

function _startStatusPolling() {
    if (H._statusTimer) { H._statusTimer(); H._statusTimer = null; }
    // `H._statusTimer` is the shared poller's stop() handle (core/poller.js).
    H._statusTimer = poll(_updateStatus, 5000,
                        { appId: 'gallery', immediate: false, name: 'gallery-status' });
    _updateStatus();
}

function _psOnSearch(v) {
    clearTimeout(H._searchTimer);
    H._searchTimer = setTimeout(() => { _applySearch(v); }, 300);
}

// Tag-first search: when the typed text is an exact AI tag (case-insensitive —
// the core `tag` filter), filter the timeline through it instead of free text.
// The probe is a limit=1 items query against the caller's cached suggestions;
// any failure falls back to plain name/folder/camera search. Decision recorded
// on ethos-packages#47: an exact tag match wins over filename matches.
async function _applySearch(v) {
    if (!_active()) return;
    const q = (v || '').trim();
    if (H._calendarView) { H._query = q; _loadCalendar(); return; }   // filter the month panel too
    const seq = ++H._searchSeq;
    let asTag = false;
    if (q) {
        try {
            const r = await apiFetch(`/api/gallery/items?tag=${encodeURIComponent(q)}&limit=1`);
            if (r.ok) { const d = await r.json(); asTag = (d.total || 0) > 0; }
        } catch { asTag = false; }   // probe failure → plain free-text search
    }
    if (seq !== H._searchSeq || !_active()) return;   // a newer keystroke won
    if (asTag) { H._tagView = q; H._query = ''; }
    else { H._tagView = null; H._query = q; }
    _reloadView();
}

function _psClearSearch() {
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    if (H._calendarView) { _loadCalendar(); return; }
    _reloadView();
}

// Clear the active AI tag filter (facet chip ×).
function _psClearTag() {
    H._tagView = null;
    _reloadView();
}

// ── Blurry filter (core `blurry=1` on /items, EthOS ≥ 2.56.70) ──────────────
// Toggles a "only low-sharpness photos" scope over the current folder/view.
// Like the tag filter it composes with the folder scope; the facet chip clears
// it. Unscored libraries simply answer with the informative empty state — the
// filter never fails when the Photos ML engine has not run yet.
function _psToggleBlurry() {
    H._blurryView = !H._blurryView;
    const btn = document.getElementById('ps-blurry-btn');
    if (btn) btn.classList.toggle('on', H._blurryView);
    _reloadView();
}

function _psClearBlurry() {
    H._blurryView = false;
    _renderShell();
}

// Filter the timeline by an AI tag (tag chips in the photo info panel). Like a
// search it scopes the item grid: special views are left, the folder scope and
// free text are cleared, the tag composes with whatever folder is selected.
function _psFilterByTag(tag) {
    const t = String(tag || '').trim();
    if (!t || !_active()) return;
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._favView = false;
    H._albumView = null;
    H._cameraView = null;
    H._privateView = false;
    H._tagView = t;
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    _renderShell();
}

// ── Keyboard navigation (P0.10): roving focus across the grid ───────────────
// One tile carries tabindex=0; arrows/Home/End/PageUp/PageDown move it,
// Enter/Space activate (open lightbox, or toggle selection in select mode).

function _ensureGridTabStop() {
    const grid = document.getElementById('ps-grid');
    if (!grid) return;
    const tiles = grid.querySelectorAll('.ps-tile');
    if (!tiles.length) return;
    let has = false;
    for (const el of tiles) { if (el.getAttribute('tabindex') === '0') { has = true; break; } }
    if (!has) tiles[0].setAttribute('tabindex', '0');
}

function _setGridFocus(i) {
    const grid = document.getElementById('ps-grid');
    if (!grid) return;
    const tile = grid.querySelector(`[data-testid="ps-item-${i}"]`);
    if (!tile) return;
    for (const el of grid.querySelectorAll('.ps-tile')) el.setAttribute('tabindex', '-1');
    tile.setAttribute('tabindex', '0');
    tile.focus();
    tile.scrollIntoView({ block: 'nearest' });
}

function _gridKeyNav(e) {
    const grid = document.getElementById('ps-grid');
    if (!grid) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '];
    if (!keys.includes(e.key)) return;

    let idx = -1;
    const tileEl = t.closest ? t.closest('.ps-tile') : null;
    if (tileEl) {
        const m = (tileEl.getAttribute('data-testid') || '').match(/^ps-item-(\d+)$/);
        if (m) idx = Number(m[1]);
    }

    // Columns from the real layout (grid gap is 6px).
    let cols = 1;
    const firstTile = grid.querySelector('.ps-tile');
    if (firstTile) {
        const w = firstTile.getBoundingClientRect().width;
        if (w > 0) cols = Math.max(1, Math.round((grid.clientWidth + 6) / (w + 6)));
    }

    if (e.key === 'Enter' || e.key === ' ') {
        if (idx >= 0 && H._items[idx]) { e.preventDefault(); H._tileClick(idx, e); }
        return;
    }
    const maxIdx = H._items.length - 1;   // only loaded items are navigable
    let next = idx < 0 ? 0 : idx;
    if (idx >= 0) {
        switch (e.key) {
            case 'ArrowLeft': next = Math.max(0, idx - 1); break;
            case 'ArrowRight': next = Math.min(maxIdx, idx + 1); break;
            case 'ArrowUp': next = Math.max(0, idx - cols); break;
            case 'ArrowDown': next = Math.min(maxIdx, idx + cols); break;
            case 'Home': next = 0; break;
            case 'End': next = maxIdx; break;
            case 'PageUp': next = Math.max(0, idx - cols * 8); break;
            case 'PageDown': next = Math.min(maxIdx, idx + cols * 8); break;
        }
    }
    e.preventDefault();
    _setGridFocus(next);
}

async function _psOnSort(v) {
    H._cfg.options.sort = v;
    await _saveConfigPatch({ options: { sort: v } });
    _reloadView();
}

function _psToggleSettings() {
    const pop = document.getElementById('ps-settings-pop');
    if (!pop) return;
    // Keep the popup below the toolbar — it wraps to multiple rows on mobile.
    const tb = document.getElementById('ps-toolbar');
    if (tb) pop.style.top = (tb.offsetHeight + 6) + 'px';
    pop.style.display = pop.style.display === 'none' ? 'flex' : 'none';
}

async function _psOptVideos(checked) {
    await _saveConfigPatch({ options: { include_videos: checked } });
    _reloadView();
}

async function _psOptGridSize(v) {
    await _saveConfigPatch({ options: { grid_size: v } });
    if (_active()) _renderShell();
}

async function _psRescanNow() {
    try {
        const before = await _rescanBaseline();
        await apiFetch('/api/gallery/rescan', { method: 'POST' });
        if (window.addNotification) window.addNotification('Library rescan started', 'success');
        _watchRescan(before);
    } catch (e) {
        if (window.addNotification) window.addNotification('Rescan failed: ' + e.message, 'error');
    }
    _updateStatus();
}

    return { _tileHtml, _appendTiles, _psThumbError, _setupObserver,
             _loadMore, _psLoadMore, _updateLoadMore, _updateStatus,
             _refreshPrivateCount, _startStatusPolling, _psOnSearch,
             _psClearSearch, _psClearTag, _psToggleBlurry, _psClearBlurry,
             _psFilterByTag, _ensureGridTabStop, _setGridFocus, _gridKeyNav,
             _psOnSort, _psToggleSettings, _psOptVideos, _psOptGridSize,
             _psRescanNow };
}
