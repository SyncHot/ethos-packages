// EthOS NAS — PhotoStation: sidebar, navigation, facet chips and the
// month/day grouping helpers (#254 — P3-05f, child 6 of 7). Moved verbatim
// out of app.js; live state through the host (#222 pattern). Loads after
// shell.js — the grid factory destructures _renderSidebar/_showDateHeaders/
// _monthKeyOf/_monthHeaderHtml/_dateKeyOf/_dayHeaderHtml from the host at
// factory-creation time.

export function createSidebarModule(H) {
    const { apiFetch, _active, _svg, _escHtml, _escAttr, _jsArg, _baseName, _parentPath } = H;

async function _renderSidebar() {
    const nav = document.querySelector('[data-testid="ps-nav"]');
    if (!nav) return;
    await Promise.all([
        H._countFor('', 'all'),
        H._refreshPrivateCount(),
        H._loadAlbums(),
        ...H._cfg.folders.map((f, i) => H._countFor(f.path, 'f' + i)),
    ]);
    if (!_active()) return;
    _updateHeading();
    const special = H._momentsView || H._calendarView || H._mapView || H._facesView || H._favView || H._albumView || H._privateView || H._cameraView;
    let html = `<div class="ps-nav-group" style="padding-top:8px;">Library</div>`;
    html += _navRow('ps-nav-moments', 'sparkles', 'Moments', null, H._momentsView, 'data-action="_psNavMoments"', 'Curated highlights and month timeline');
    html += _navRow('ps-nav-all', 'grid', 'All Photos', H._counts.all, !special && H._currentFolder === '', 'data-action="_psNavAll"', 'Everything in your library');
    html += _navRow('ps-nav-favorites', 'star', 'Favorites', null, H._favView, 'data-action="_psNavFavorites"', 'Photos you starred');
    html += _navRow('ps-nav-calendar', 'calendar', 'Calendar', null, H._calendarView, 'data-action="_psNavCalendar"', 'Browse photos by day on a calendar');
    html += _navRow('ps-nav-map', 'mapPin', 'Map', null, H._mapView, 'data-action="_psNavMap"', 'Geo-tagged photos on a world map');
    html += _navRow('ps-nav-faces', 'users', 'Faces', null, H._facesView, 'data-action="_psNavFaces"', 'People detected in your photos');
    html += _navRow('ps-nav-private', 'lock', 'Private', H._counts.private, H._privateView, 'data-action="_psNavPrivate"', 'Hidden items — encrypted at rest');
    html += `<div class="ps-nav-group" data-testid="ps-albums-header">Albums
        <button data-testid="ps-album-new" data-action="_psAlbumCreate" title="New album">${_svg('plus')}</button></div>`;
    html += H._albums.map(a => _navRow(
        `ps-nav-album-${a.id}`, 'folder', a.name, a.count, H._albumView === a.id,
        `data-action="_psNavAlbum" data-args="[${_jsArg(a.id)}]"`, a.name,
        `<button class="ps-nav-mini" data-testid="ps-album-share-${a.id}" data-action="_psShareAlbum" data-args="[${_jsArg(a.id)}]" title="Share album with other users">${_svg('share')}</button>`
        + `<button class="ps-nav-mini" data-testid="ps-album-link-${a.id}" data-action="_psShareAlbumLink" data-args="[${_jsArg(a.id)}]" title="Create a public link (no account needed)">${_svg('link')}</button>`
        + `<button class="ps-nav-mini" data-testid="ps-album-del-${a.id}" data-action="_psAlbumDelete" data-args="[${_jsArg(a.id)}]" title="Delete album (items stay on disk)">${_svg('close')}</button>`,
    )).join('');
    if (H._sharedAlbums.length) {
        html += `<div class="ps-nav-group" data-testid="ps-shared-albums-header">Shared with me</div>`;
        html += H._sharedAlbums.map(a => {
            const ref = '@' + a.owner + ':' + a.id;
            return _navRow(
                `ps-nav-shared-album-${a.owner}-${a.id}`, 'share', a.name, null, H._albumView === ref,
                `data-action="_psNavAlbum" data-args="[${_jsArg(ref)}]"`, `${a.owner} · ${a.name}`,
                `<span class="ps-nav-mini" title="Read-only — shared by ${_escAttr(a.owner)}">${_svg('lock')}</span>`,
            );
        }).join('');
    }
    html += `<div class="ps-nav-group" data-testid="ps-folders-header">Folders</div>`;
    html += H._cfg.folders.map((f, i) => _navRow(
        `ps-nav-folder-${i}`, 'folder', f.name, H._counts['f' + i], !H._privateView && H._currentFolder === f.path,
        `data-action="_psNavFolder" data-args="[${i}]"`, f.path,
        `<button class="ps-nav-mini" data-testid="ps-share-folder-${i}" data-action="_psShareFolder" data-args="[${i}]" title="Create public share link for this folder">${_svg('share')}</button>`
        + `<button class="ps-nav-mini" data-testid="ps-remove-folder-${i}" data-action="_psRemoveFolder" data-args="[${i}]" title="Remove from library">${_svg('close')}</button>`,
    )).join('');
    nav.innerHTML = html;
}

// One sidebar row: tinted icon square + label + optional count + hover actions.
function _navRow(testid, icon, label, count, active, dataAttr, title, actions) {
    const cnt = `<span class="ps-nav-count">${count != null && count !== '' ? count : ''}</span>`;
    return `<div class="ps-nav-item${active ? ' active' : ''}" data-testid="${testid}" ${dataAttr}${title ? ` title="${_escAttr(title)}"` : ''}>
        <span class="ps-nav-ic">${_svg(icon)}</span>
        <span class="ps-nav-label">${_escHtml(label)}</span>
        ${cnt}${actions ? `<span class="ps-nav-actions">${actions}</span>` : ''}
    </div>`;
}

// Page title/subtitle for the current scope (top bar heading).
function _viewTitle() {
    if (H._momentsView) return ['Moments', 'Rediscover your library'];
    if (H._calendarView) return ['Calendar', 'Browse your photos by day'];
    if (H._mapView) return ['Map', 'Where your photos were taken'];
    if (H._facesView) return ['Faces', 'People detected in your photos'];
    if (H._favView) return ['Favorites', 'Everything you starred'];
    if (H._albumView) {
        const a = H._albumMeta();
        const shared = H._sharedAlbumRef();
        return [a ? a.name : 'Album', shared ? `Shared by ${shared.owner}` : 'Album'];
    }
    if (H._privateView) return ['Private', 'PIN-protected, encrypted at rest'];
    if (H._cameraView) return [H._cameraView, 'Photos from this camera'];
    if (H._currentFolder) return [_baseName(H._currentFolder), H._currentFolder];
    return ['All Photos', 'Everything in your library'];
}

function _updateHeading() {
    const [title, sub] = _viewTitle();
    const t = document.getElementById('ps-title');
    if (t) t.textContent = title;
    const s = document.getElementById('ps-subtitle');
    if (s) s.textContent = sub;
}

function _psNavAll() { _psSelectFolder(''); }
function _psNavFolder(i) { const f = H._cfg.folders[i]; if (f) _psSelectFolder(f.path); }

function _psNavCamera(cam) {
    H._cameraView = cam || null;
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._favView = false;
    H._albumView = null;
    H._privateView = false;
    H._currentFolder = '';
    // The search box shows only the free-text part; the camera chip carries
    // the rest, so keep the two sources in sync.
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    H._renderShell();
}

async function _loadCameras() {
    // Exclude the camera filter itself so the list shows every camera that
    // still matches the current folder/search/favourites/album scope.
    const params = H._viewParams();
    params.delete('sort'); params.delete('camera'); params.delete('day');
    try {
        const r = await apiFetch(`/api/gallery/cameras?${params.toString()}`);
        if (!r.ok || !_active()) return;
        const d = await r.json();
        H._cameras = d.cameras || [];
    } catch (e) { H._cameras = []; }
}

// Enter the Private section: only items flagged private are shown.
// Requires an active PIN session — prompts to create/enter the PIN first.
async function _psNavPrivate() {
    if (H._privateView && !H._query) return;
    if (!H._psToken) {
        const set = await H._psPinStatus();
        const ok = await H._psPinModal(set ? 'enter' : 'create');
        if (!ok || !H._psToken) return;   // cancelled / wrong PIN → stay where we are
    }
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._favView = false;
    H._albumView = null;
    H._privateView = true;
    H._cameraView = null;
    H._currentFolder = '';
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    H._renderShell();
}

// Mobile drawer toggle (no-op on desktop — the button is hidden there).
function _psToggleSidebar() {
    const sb = document.querySelector('[data-testid="ps-sidebar"]');
    if (!sb) return;
    let bd = document.getElementById('ps-sb-backdrop');
    const open = !sb.classList.contains('open');
    sb.classList.toggle('open', open);
    if (open && !bd) {
        bd = document.createElement('div');
        bd.id = 'ps-sb-backdrop';
        bd.style.cssText = 'position:absolute;inset:0;z-index:34;background:rgba(0,0,0,.45);display:none;cursor:pointer;';
        const shell = H._body && H._body.querySelector('[data-testid="ps-shell"]');
        if (shell) { shell.appendChild(bd); bd.onclick = () => _psToggleSidebar(); }
    }
    if (bd) bd.style.display = open ? 'block' : 'none';
}

function _psSelectFolder(path) {
    // Special views (Calendar, Favorites, Album, Camera, Private, Moments) all
    // reset `_currentFolder` to '', so a plain "path === _currentFolder" check
    // used to make the sidebar "All Photos" entry a no-op from those views.
    const inSpecialView = H._privateView || H._momentsView || H._calendarView || H._mapView || H._facesView
        || H._favView || H._albumView || H._cameraView;
    H._privateView = false;
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._favView = false;
    H._albumView = null;
    H._cameraView = null;
    if (!inSpecialView && path === H._currentFolder && !H._query) return;
    H._currentFolder = path || '';
    H._query = '';
    H._renderShell();
}

async function _psRemoveFolder(i) {
    const f = H._cfg.folders[i];
    if (!f) return;
    if (window.showModalConfirm) {
        const ok = await window.showModalConfirm('Remove Folder', `Remove "${f.name}" from the PhotoStation library?\nFiles on disk are not deleted.`);
        if (!ok) return;
    }
    await H._saveConfigPatch({ folders: H._cfg.folders.filter(x => x.path !== f.path) });
    if (H._currentFolder === f.path || H._currentFolder.startsWith(f.path + '/')) H._currentFolder = '';
    H._counts = {};
    H._renderShell();
}

// ── Facet chips (subfolders of the current scope) ─────────────────────────────

function _psFacetGo(i) {
    const f = H._facets[i];
    if (!f) return;
    // Inside the Private section stay private — folder chips drill down there
    // too (the backend supports folder scoping with view=private).
    if (H._privateView) { H._currentFolder = f.path; H._renderShell(); return; }
    _psSelectFolder(f.path);
}
function _psFacetParent() {
    if (!H._facetParent || H._facetParent === '/') return;
    if (H._privateView) { H._currentFolder = H._facetParent; H._renderShell(); return; }
    _psSelectFolder(H._facetParent);
}

function _renderFacets() {
    const el = document.querySelector('[data-testid="ps-facets"]');
    if (!el) return;
    const searchChip = H._query
        ? `<button class="ps-chip" data-testid="ps-search-chip" data-action="_psClearSearch" title="Clear search">${_svg('search')}<span>${_escHtml(H._query)}</span>${_svg('close')}</button>`
        : '';
    const tagChip = H._tagView
        ? `<button class="ps-chip" data-testid="ps-tag-chip" data-action="_psClearTag" title="Clear tag filter">${_svg('sparkles')}<span>${_escHtml(H._tagView)}</span>${_svg('close')}</button>`
        : '';
    const blurryChip = H._blurryView
        ? `<button class="ps-chip" data-testid="ps-blurry-chip" data-action="_psClearBlurry" title="Clear blurry filter">${_svg('blur')}<span>Blurry</span>${_svg('close')}</button>`
        : '';
    if (H._albumView) {
        const a = H._albumMeta();
        const shared = H._sharedAlbumRef();
        el.innerHTML = `<button class="ps-chip" data-testid="ps-album-chip" data-action="_psNavAll" title="Back to All Photos">${_svg(shared ? 'share' : 'folder')}<span>${_escHtml(a ? a.name : 'Album')}${shared ? ' · ' + _escHtml(shared.owner) : ''}</span>${_svg('close')}</button>${searchChip}${tagChip}${blurryChip}`;
        el.style.display = 'flex';
        return;
    }
    let html = searchChip + tagChip + blurryChip;
    if (H._cameraView) {
        html += `<button class="ps-chip" data-testid="ps-camera-chip" data-action="_psNavCamera" data-args="[null]" title="Clear camera filter">${_svg('camera')}<span>${_escHtml(H._cameraView)}</span>${_svg('close')}</button>`;
    }
    H._facetParent = (H._currentFolder && H._currentFolder !== '/') ? _parentPath(H._currentFolder) : '';
    const isLibraryRoot = H._cfg.folders.some(f => f.path === H._currentFolder);
    if (isLibraryRoot || H._facetParent === '/') H._facetParent = '';
    if (H._facetParent && H._facetParent !== '/') {
        html += `<button class="ps-chip" data-testid="ps-facet-parent" data-action="_psFacetParent">${_svg('arrowUp')}<span>${_escHtml(_baseName(H._facetParent))}</span></button>`;
    }
    for (let i = 0; i < H._facets.length; i++) {
        const f = H._facets[i];
        // '.' means media sitting directly in the current folder — the grid
        // already shows it, so the chip would be a no-op.
        if (f.name === '.') continue;
        html += `<button class="ps-chip" data-testid="ps-facet-${i}" data-action="_psFacetGo" data-args="[${i}]">${_svg('folder')}<span>${_escHtml(f.name)}</span><span class="ps-chip-count">${f.count}</span></button>`;
    }
    el.innerHTML = html;
    el.style.display = html ? 'flex' : 'none';
}

// ── Grid tiles + infinite scroll ──────────────────────────────────────────────

// ── Timeline (month-grouped) view ────────────────────────────────────────────

function _monthKeyOf(it) {
    const ts = it.taken || it.modified;
    if (!ts) return '';
    const d = new Date(Number(ts) * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function _monthLabelOf(mk) {
    const meta = H._monthMeta[mk];
    if (meta && meta.label) return meta.label;
    const [y, m] = mk.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function _monthCountText(m) {
    if (!m) return '';
    const bits = [];
    if (m.images) bits.push(`${m.images} photo${m.images === 1 ? '' : 's'}`);
    if (m.videos) bits.push(`${m.videos} video${m.videos === 1 ? '' : 's'}`);
    return bits.join(' · ');
}

function _monthHeaderHtml(mk) {
    return `<div class="ps-month" data-mk="${mk}">
        <span class="ps-month-label">${_escHtml(_monthLabelOf(mk))}</span>
        <span class="ps-month-count" data-testid="ps-month-count-${mk}">${_monthCountText(H._monthMeta[mk])}</span>
        <span class="ps-day-line"></span>
    </div>`;
}

// ── Day grouping (grid view, date sort) ──────────────────────────────────────
// Synology Photos groups the library by day ("Today", "Yesterday", dates) —
// the month headers stay for the timeline mode.
function _showDateHeaders() {
    const sort = H._psViewMode === 'timeline' ? 'date_desc' : (H._cfg.options.sort || 'date_desc');
    return sort === 'date_desc' || sort === 'date_asc';
}

function _dateKeyOf(it) {
    const ts = it.taken || it.modified;
    if (!ts) return '';
    const d = new Date(Number(ts) * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function _dayLabelOf(dk) {
    const d = new Date(dk + 'T12:00:00');
    if (isNaN(d.getTime())) return dk;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const that = new Date(d); that.setHours(0, 0, 0, 0);
    const diff = Math.round((today - that) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    if (diff === -1) return 'Tomorrow';
    return d.toLocaleDateString(undefined, {
        weekday: 'long', day: 'numeric', month: 'long',
        year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    });
}

function _dayHeaderHtml(dk) {
    return `<div class="ps-day-header" data-day="${dk}">
        <span class="ps-day-title">${_escHtml(_dayLabelOf(dk))}</span>
        <span class="ps-day-line"></span>
    </div>`;
}

async function _loadMonthsMeta() {
    if (H._fmCollection) return; // File Manager collection — no index-backed counts
    const myGen = H._gen;
    const params = H._viewParams();
    params.delete('sort'); params.delete('offset'); params.delete('limit');
    params.delete('day');
    try {
        const r = await apiFetch(`/api/gallery/months?${params.toString()}`);
        if (!r.ok || myGen !== H._gen) return; // view changed while loading
        const d = await r.json();
        const meta = {};
        for (const m of d.months || []) meta[m.month] = m;
        H._monthMeta = meta;
        // Patch counts on headers already rendered.
        const grid = document.getElementById('ps-grid');
        if (!grid) return;
        for (const hdr of grid.querySelectorAll('.ps-month')) {
            const mk = hdr.dataset.mk;
            const m = meta[mk];
            if (!m) continue;
            const lbl = hdr.querySelector('.ps-month-label');
            if (lbl) lbl.textContent = _monthLabelOf(mk);
            const cnt = hdr.querySelector('.ps-month-count');
            if (cnt) cnt.textContent = _monthCountText(m);
        }
    } catch (e) { /* counts are optional */ }
}

function _psSetViewMode(mode) {
    if (H._psViewMode === mode || !_active()) return;
    H._psViewMode = mode;
    const sel = document.querySelector('[data-testid="ps-sort"]');
    if (sel) {
        sel.disabled = mode === 'timeline';
        sel.value = mode === 'timeline' ? 'date_desc' : (H._cfg.options.sort || 'date_desc');
    }
    for (const [id, on] of [['ps-view-grid', mode === 'grid'], ['ps-view-timeline', mode === 'timeline']]) {
        const b = document.querySelector(`[data-testid="${id}"]`);
        if (b) b.classList.toggle('on', on);
    }
    H._reloadView();
}

function _psNavFavorites() {
    if (H._favView && !H._query) return;
    H._favView = true;
    H._albumView = null;
    H._cameraView = null;
    H._privateView = false;
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._currentFolder = '';
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    H._renderShell();
}

function _psNavAlbum(id) {
    if (H._albumView === id && !H._query) return;
    if (String(id).startsWith('@')) { H._selectMode = false; H._selected.clear(); }
    H._albumView = id;
    H._cameraView = null;
    H._privateView = false;
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._calendarView = false; H._calDay = null;
    H._favView = false;
    H._currentFolder = '';
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    H._renderShell();
}

    return { _renderSidebar, _updateHeading, _psNavAll, _psNavFolder, _psNavCamera, _loadCameras, _psNavPrivate, _psToggleSidebar, _psSelectFolder, _psRemoveFolder, _psFacetGo, _psFacetParent, _renderFacets, _showDateHeaders, _monthKeyOf, _monthHeaderHtml, _dateKeyOf, _dayHeaderHtml, _loadMonthsMeta, _psSetViewMode, _psNavFavorites, _psNavAlbum };
}
