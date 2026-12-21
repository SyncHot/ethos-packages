// EthOS NAS — PhotoStation: Moments view (#252 — P3-05e, child 5 of 7).
// createMomentsModule(H) destructures the static helpers at creation time and
// resolves live state (H._momentsView, H._items, …) through the host
// getters/setters — the same pattern as calendar.js (#251). It loads BEFORE
// grid.js: the grid/lightbox factories destructure _loadMoments from the host
// at factory-creation time; its own _tileHtml use resolves lazily through the
// host (grid.js assigns it before any Moments render).

export function createMomentsModule(H) {
    const { apiFetch, _active, _renderShell, _svg, _escHtml, _escAttr,
            _jsArg, _fmtSize, _thumbUrl, _gridCols, GRID_SIZES } = H;

// ── Moments (curated home: stats + highlights + month timeline) ────────────────

function _psNavMoments() {
    if (H._momentsView && !H._query) return;
    H._momentsView = true;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._favView = false;
    H._albumView = null;
    H._cameraView = null;
    H._privateView = false;
    H._currentFolder = '';
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    _renderShell();
}

function _momentsCell() {
    return GRID_SIZES[H._cfg.options.grid_size || 'medium'] || 140;
}

function _momentsMonthCardHtml(m) {
    const samples = (m.samples || []).slice(0, 4);
    const imgs = samples.map(s => `<img src="${_thumbUrl(s, 200)}" alt="" loading="lazy" onerror="_psThumbError(this)">`).join('');
    return `<button class="ps-month-card" data-testid="ps-moments-month-${m.month}" data-action="_momentsToggleMonth" data-args="[${_jsArg(m.month)}]" title="${_escAttr(m.label)} — ${m.count} items">
        <span class="ps-month-mosaic">${imgs}</span>
        <span class="ps-month-meta"><span class="ps-month-name">${_escHtml(m.label)}</span><span class="ps-month-total">${m.count} items</span></span>
    </button>`;
}

async function _loadMoments() {
    if (!_active()) return;
    const scroll = document.getElementById('ps-grid-scroll');
    if (!scroll) return;

    let host = document.getElementById('ps-moments');
    if (!host) {
        host = document.createElement('div');
        host.id = 'ps-moments';
        const sentinel = document.getElementById('ps-sentinel');
        scroll.insertBefore(host, sentinel || null);
    }
    host.innerHTML = '<div class="ps-loading"><span class="ps-spinner"></span><span>Loading Moments…</span></div>';

    // Lightbox list is rebuilt from the curated data below; keep paging inert.
    H._items = []; H._offset = 0; H._total = 0;
    const cell = _momentsCell();
    try {
        const [stats, hl, tl] = await Promise.all([
            apiFetch('/api/moments/stats').then(r => r.ok ? r.json() : null),
            apiFetch('/api/moments/highlights?limit=24').then(r => r.ok ? r.json() : null),
            apiFetch('/api/moments/timeline?per_month=4').then(r => r.ok ? r.json() : null),
        ]);
        if (!_active()) return;
        H._momentsTotal = stats ? (stats.total || 0) : 0;

        const highlights = (hl && hl.highlights) || [];
        const months = (tl && tl.months) || [];
        H._momentsHighlights = highlights;
        H._items = [...highlights];   // lightbox navigates the curated list (+ expanded month)

        let html = '';
        if (stats) {
            html += `<section class="ps-hero" data-testid="ps-moments-stats">
                <div>
                    <div class="ps-hero-kicker">Your library</div>
                    <div class="ps-hero-title">${stats.total || 0} memories</div>
                    <div class="ps-hero-sub">${stats.images || 0} photos · ${stats.videos || 0} videos · ${_fmtSize(stats.total_size || 0)} · ${stats.folders || 0} folders</div>
                </div>
                <div class="ps-hero-stats">
                    <div class="ps-hero-stat"><b>${stats.images || 0}</b><span>Photos</span></div>
                    <div class="ps-hero-stat"><b>${stats.videos || 0}</b><span>Videos</span></div>
                    <div class="ps-hero-stat"><b>${stats.folders || 0}</b><span>Folders</span></div>
                </div>
            </section>`;
        }

        html += `<section class="ps-section">
            <div class="ps-section-head"><h3 data-testid="ps-moments-hl-title">Highlights</h3><span>Rediscover your best shots</span></div>
            ${highlights.length ? `<div data-testid="ps-moments-highlights" class="ps-grid" style="padding:0;grid-template-columns:${_gridCols(cell)};">${highlights.map((it, i) => H._tileHtml(it, i)).join('')}</div>` : `<div class="ps-empty"><span class="ps-empty-ic">${_svg('sparkles')}</span><b>No media yet</b><span>Add a folder to start building your library.</span></div>`}
        </section>`;

        html += `<section class="ps-section">
            <div class="ps-section-head"><h3>Timeline</h3><span>Browse by month</span></div>
            ${months.length ? `<div class="ps-months" data-testid="ps-moments-months">${months.map(_momentsMonthCardHtml).join('')}</div>` : ''}
            <div id="ps-moments-expanded"></div>
        </section>`;

        host.innerHTML = html;
        const st = document.querySelector('[data-testid="ps-status"]');
        if (st) st.textContent = `${H._momentsTotal} items`;
    } catch (e) {
        host.innerHTML = `<div class="ps-empty"><span class="ps-empty-ic">${_svg('image')}</span><b>Could not load Moments</b><span>${_escHtml(e.message)}</span></div>`;
    }
}

async function _momentsToggleMonth(mk) {
    const box = document.getElementById('ps-moments-expanded');
    if (!box) return;
    if (H._momentsExpanded === mk) {   // collapse
        H._momentsExpanded = null;
        box.innerHTML = '';
        H._items = [...H._momentsHighlights];
        return;
    }
    H._momentsExpanded = mk;
    box.innerHTML = '<div class="ps-loading"><span class="ps-spinner"></span><span>Loading month…</span></div>';
    try {
        const r = await apiFetch(`/api/moments/month?month=${encodeURIComponent(mk)}&limit=120`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        if (!_active()) return;
        const hlCount = H._momentsHighlights.length;
        H._items = [...H._momentsHighlights, ...d.items];
        box.innerHTML = `<div class="ps-section-head" style="margin:4px 0 2px;">
            <h3>${_escHtml(d.label)}</h3>
            <span>${d.count} items${d.items.length < d.count ? ` (showing ${d.items.length})` : ''}</span></div>
        <div data-testid="ps-moments-month-items" class="ps-grid" style="padding:0;grid-template-columns:${_gridCols(_momentsCell())};">
            ${d.items.map((it, i) => H._tileHtml(it, hlCount + i)).join('')}</div>`;
    } catch (e) {
        box.innerHTML = `<div class="ps-empty"><span class="ps-empty-ic">${_svg('image')}</span><b>Could not load month</b><span>${_escHtml(e.message)}</span></div>`;
    }
}

    return { _psNavMoments, _loadMoments, _momentsToggleMonth };
}