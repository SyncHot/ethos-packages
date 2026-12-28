// EthOS NAS — PhotoStation (Package Center app)
// Library model: configured folders are indexed by the backend (/api/gallery/*).
// Views: shell (sidebar + toolbar + infinite grid), lightbox viewer, folder picker.
//
// The gallery API stays in the EthOS core (the Android Moments app uses it); this
// package owns the desktop UI only.

// ── Native-module shim ────────────────────────────────────────────────────────
// Loaded as a blob module, so core helpers arrive through `ctx` in render().
let _ctx = null;

function apiFetch(path, options) {
    return _ctx.apiFetch(path, options); // core API, same origin, caller's JWT
}

// Visibility-aware poller with the same contract as core/poller.js: pauses in a
// hidden tab, skips a tick while the previous one is in flight, returns stop().
function poll(fn, intervalMs, { immediate = true } = {}) {
    let busy = false;
    let stopped = false;
    const tick = async () => {
        if (stopped || document.hidden || busy) return;
        busy = true;
        try { await fn(); } catch (_) { /* the app renders its own error state */ }
        finally { busy = false; }
    };
    const timer = setInterval(tick, Math.max(250, Number(intervalMs) || 1000));
    const onVisible = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onVisible);
    if (immediate) tick();
    return () => {
        stopped = true;
        clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisible);
    };
}

// ── Submodule loader (#248 — ethos-nas P3-05a) ───────────────────────────────
// The entry is a blob module, so siblings cannot be imported statically:
// shared.js / picker.js are fetched through the package UI asset endpoint and
// instantiated against the shared host `_host` (ethos-editor pattern, #218–#224).
// render() awaits _initSubmodules() before the first paint.
const _host = {};
let _submodulesPromise = null;

async function _loadSubmodule(name) {
    const res = await apiFetch(`/api/packages/${encodeURIComponent(_ctx.pkg.id)}/ui/frontend/${name}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading frontend/${name}`);
    const source = await res.text();
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
        return await import(/* webpackIgnore: true */ url);
    } finally {
        URL.revokeObjectURL(url);
    }
}

function _initSubmodules() {
    if (!_submodulesPromise) {
        _submodulesPromise = (async () => {
            // app.js-owned symbols; `_ctx`/`_cfg`/`_body` are reassigned per
            // render/config-load/window-open, so the host exposes live getters
            // (editor #222 pattern) and submodules never hold a stale copy.
            // The data/shell/sidebar/albums layers moved to frontend/data.js,
            // shell.js, sidebar.js and albums.js (#254) and join the host there;
            // what stays is the entry plumbing, the pure helpers and the constants.
            Object.assign(_host, { apiFetch, poll,
                _active, _isVideo, _privMediaUrl, _thumbUrl,
                _triggerDownload, _downloadUrlFor,
                _gridCols, GRID_SIZES, SORTS, PAGE_SIZE,
                _cellPx, _durationOf });
            // Calendar/map host surface (#251): _viewParams feeds the
            // calendar's month/day fetches; _svgNode builds the map/faces
            // state icons. _loadCalendar arrives from frontend/calendar.js
            // (assigned to the host before grid.js is created — the grid
            // destructures it at factory time).
            Object.defineProperty(_host, '_ctx', { get: () => _ctx, configurable: true });
            // Setter added for the data submodule (#254): _loadConfig replaces the
            // whole config object after a fetch.
            Object.defineProperty(_host, '_cfg', { get: () => _cfg, set: (v) => { _cfg = v; }, configurable: true });
            Object.defineProperty(_host, '_body', { get: () => _body, configurable: true });
            // Live view state the lightbox reads (and in two cases writes):
            // reassigned per view load, so getters/setters keep it fresh (#222).
            // Setters added for the map submodule (#251): _loadMap empties the
            // paged grid while the geo list is mounted; the lightbox navigates it.
            Object.defineProperty(_host, '_items', { get: () => _items, set: (v) => { _items = v; }, configurable: true });
            Object.defineProperty(_host, '_offset', { get: () => _offset, set: (v) => { _offset = v; }, configurable: true });
            Object.defineProperty(_host, '_total', { get: () => _total, set: (v) => { _total = v; }, configurable: true });
            Object.defineProperty(_host, '_fmCollection', { get: () => _fmCollection, set: (v) => { _fmCollection = v; }, configurable: true });
            Object.defineProperty(_host, '_momentsView', { get: () => _momentsView, set: (v) => { _momentsView = v; }, configurable: true });
            Object.defineProperty(_host, '_privateView', { get: () => _privateView, set: (v) => { _privateView = v; }, configurable: true });
            // Calendar/map live state (#251) — the calendar/map submodules
            // read and write these through the host (#222 pattern).
            Object.defineProperty(_host, '_currentFolder', { get: () => _currentFolder, set: (v) => { _currentFolder = v; }, configurable: true });
            Object.defineProperty(_host, '_calMonth', { get: () => _calMonth, set: (v) => { _calMonth = v; }, configurable: true });
            Object.defineProperty(_host, '_selected', { get: () => _selected, configurable: true });
            Object.defineProperty(_host, '_psToken', { get: () => _psToken, set: (v) => { _psToken = v; if (v) { _setPrivateCookies(); } else { _clearPrivateCookies(); } }, configurable: true });
            // Grid/selection live state (#250) — reassigned per view load or by
            // user actions; getters/setters keep the submodules fresh (#222).
            Object.defineProperty(_host, '_calDays', { get: () => _calDays, set: (v) => { _calDays = v; }, configurable: true });
            Object.defineProperty(_host, '_psViewMode', { get: () => _psViewMode, set: (v) => { _psViewMode = v; }, configurable: true });
            Object.defineProperty(_host, '_gen', { get: () => _gen, set: (v) => { _gen = v; }, configurable: true });
            Object.defineProperty(_host, '_counts', { get: () => _counts, set: (v) => { _counts = v; }, configurable: true });
            Object.defineProperty(_host, '_momentsTotal', { get: () => _momentsTotal, set: (v) => { _momentsTotal = v; }, configurable: true });
            // Moments/faces live state (#252) — the moments/faces submodules read
            // and write these through the host (#222 pattern); renderGallery()
            // above still resets the locals directly.
            Object.defineProperty(_host, '_momentsExpanded', { get: () => _momentsExpanded, set: (v) => { _momentsExpanded = v; }, configurable: true });
            Object.defineProperty(_host, '_momentsHighlights', { get: () => _momentsHighlights, set: (v) => { _momentsHighlights = v; }, configurable: true });
            Object.defineProperty(_host, '_facesClusters', { get: () => _facesClusters, set: (v) => { _facesClusters = v; }, configurable: true });
            Object.defineProperty(_host, '_facesEngineOn', { get: () => _facesEngineOn, set: (v) => { _facesEngineOn = v; }, configurable: true });
            Object.defineProperty(_host, '_lastMonthKey', { get: () => _lastMonthKey, set: (v) => { _lastMonthKey = v; }, configurable: true });
            Object.defineProperty(_host, '_lastDayKey', { get: () => _lastDayKey, set: (v) => { _lastDayKey = v; }, configurable: true });
            Object.defineProperty(_host, '_observer', { get: () => _observer, set: (v) => { _observer = v; }, configurable: true });
            Object.defineProperty(_host, '_loadingPage', { get: () => _loadingPage, set: (v) => { _loadingPage = v; }, configurable: true });
            Object.defineProperty(_host, '_statusTimer', { get: () => _statusTimer, set: (v) => { _statusTimer = v; }, configurable: true });
            Object.defineProperty(_host, '_wasScanning', { get: () => _wasScanning, set: (v) => { _wasScanning = v; }, configurable: true });
            Object.defineProperty(_host, '_searchTimer', { get: () => _searchTimer, set: (v) => { _searchTimer = v; }, configurable: true });
            Object.defineProperty(_host, '_query', { get: () => _query, set: (v) => { _query = v; }, configurable: true });
            Object.defineProperty(_host, '_searchSeq', { get: () => _searchSeq, set: (v) => { _searchSeq = v; }, configurable: true });
            Object.defineProperty(_host, '_tagView', { get: () => _tagView, set: (v) => { _tagView = v; }, configurable: true });
            Object.defineProperty(_host, '_blurryView', { get: () => _blurryView, set: (v) => { _blurryView = v; }, configurable: true });
            Object.defineProperty(_host, '_calendarView', { get: () => _calendarView, set: (v) => { _calendarView = v; }, configurable: true });
            Object.defineProperty(_host, '_calDay', { get: () => _calDay, set: (v) => { _calDay = v; }, configurable: true });
            Object.defineProperty(_host, '_favView', { get: () => _favView, set: (v) => { _favView = v; }, configurable: true });
            Object.defineProperty(_host, '_albumView', { get: () => _albumView, set: (v) => { _albumView = v; }, configurable: true });
            Object.defineProperty(_host, '_cameraView', { get: () => _cameraView, set: (v) => { _cameraView = v; }, configurable: true });
            Object.defineProperty(_host, '_mapView', { get: () => _mapView, set: (v) => { _mapView = v; }, configurable: true });
            Object.defineProperty(_host, '_mapItems', { get: () => _mapItems, set: (v) => { _mapItems = v; }, configurable: true });
            Object.defineProperty(_host, '_mapTotal', { get: () => _mapTotal, set: (v) => { _mapTotal = v; }, configurable: true });
            Object.defineProperty(_host, '_mapHoverIdx', { get: () => _mapHoverIdx, set: (v) => { _mapHoverIdx = v; }, configurable: true });
            Object.defineProperty(_host, '_mapThemeObs', { get: () => _mapThemeObs, set: (v) => { _mapThemeObs = v; }, configurable: true });
            Object.defineProperty(_host, '_mapResizeFn', { get: () => _mapResizeFn, set: (v) => { _mapResizeFn = v; }, configurable: true });
            Object.defineProperty(_host, '_facesView', { get: () => _facesView, set: (v) => { _facesView = v; }, configurable: true });
            // Photos ML analysis live state (#148) — analysis.js reads/writes these
            // through the host; renderGallery() resets the locals directly.
            Object.defineProperty(_host, '_mlRunning', { get: () => _mlRunning, set: (v) => { _mlRunning = v; }, configurable: true });
            Object.defineProperty(_host, '_mlError', { get: () => _mlError, set: (v) => { _mlError = v; }, configurable: true });
            Object.defineProperty(_host, '_mlStatus', { get: () => _mlStatus, set: (v) => { _mlStatus = v; }, configurable: true });
            Object.defineProperty(_host, '_mlWorkSeen', { get: () => _mlWorkSeen, set: (v) => { _mlWorkSeen = v; }, configurable: true });
            Object.defineProperty(_host, '_mlStopPoll', { get: () => _mlStopPoll, set: (v) => { _mlStopPoll = v; }, configurable: true });
            Object.defineProperty(_host, '_selectMode', { get: () => _selectMode, set: (v) => { _selectMode = v; }, configurable: true });
            Object.defineProperty(_host, '_lastSelIdx', { get: () => _lastSelIdx, set: (v) => { _lastSelIdx = v; }, configurable: true });
            // Data/sidebar/albums live state (#254) — the data/shell/sidebar/albums
            // submodules read and write these through the host (#222 pattern);
            // renderGallery() below still resets the locals directly.
            Object.defineProperty(_host, '_albums', { get: () => _albums, set: (v) => { _albums = v; }, configurable: true });
            Object.defineProperty(_host, '_sharedAlbums', { get: () => _sharedAlbums, set: (v) => { _sharedAlbums = v; }, configurable: true });
            Object.defineProperty(_host, '_cameras', { get: () => _cameras, set: (v) => { _cameras = v; }, configurable: true });
            Object.defineProperty(_host, '_facets', { get: () => _facets, set: (v) => { _facets = v; }, configurable: true });
            Object.defineProperty(_host, '_facetParent', { get: () => _facetParent, set: (v) => { _facetParent = v; }, configurable: true });
            Object.defineProperty(_host, '_monthMeta', { get: () => _monthMeta, set: (v) => { _monthMeta = v; }, configurable: true });
            Object.defineProperty(_host, '_pinSet', { get: () => _pinSet, set: (v) => { _pinSet = v; }, configurable: true });
            Object.defineProperty(_host, '_blurryWarned', { get: () => _blurryWarned, set: (v) => { _blurryWarned = v; }, configurable: true });
            _host._invalidateCountCache = () => { _counts = {}; };
            const [dataMod, shellMod, sidebarMod, albumsMod,
                   sharedMod, pickerMod, calMod, momentsMod, gridMod, gridActMod, lightboxMod, mapMod, facesMod,
                   analysisMod] = await Promise.all([
                _loadSubmodule('data.js'),
                _loadSubmodule('shell.js'),
                _loadSubmodule('sidebar.js'),
                _loadSubmodule('albums.js'),
                _loadSubmodule('shared.js'),
                _loadSubmodule('picker.js'),
                _loadSubmodule('calendar.js'),
                _loadSubmodule('moments.js'),
                _loadSubmodule('grid.js'),
                _loadSubmodule('grid-actions.js'),
                _loadSubmodule('lightbox.js'),
                _loadSubmodule('map.js'),
                _loadSubmodule('faces.js'),
                _loadSubmodule('analysis.js'),
            ]);
            // shared.js joins first: picker.js and lightbox.js destructure its
            // pure helpers from the host at factory-creation time.
            Object.assign(_host, sharedMod);
            ({ _token, _rawUrl, _extOf } = sharedMod);
            // The #254 sweep modules join right after shared.js — picker/calendar/
            // moments/grid/lightbox/map/faces destructure their exports (_viewParams,
            // _renderShell, _reloadView, _saveConfigPatch, _isSharedAlbum, _svgNode,
            // _psToast, the month/day helpers, …) from the host at factory-creation
            // time, so the assignment order below is load-bearing.
            Object.assign(_host, dataMod.createDataModule(_host));
            Object.assign(_host, shellMod.createShellModule(_host));
            Object.assign(_host, sidebarMod.createSidebarModule(_host));
            Object.assign(_host, albumsMod.createAlbumsModule(_host));
            // The sidebar submodule (#254) keeps its window exports and allowlist
            // entries — no new actions are added.
            for (const k of ['_psNavAll', '_psNavFolder', '_psNavCamera',
                             '_psNavPrivate', '_psSelectFolder', '_psRemoveFolder',
                             '_psFacetGo', '_psFacetParent', '_psToggleSidebar',
                             '_psSetViewMode', '_psNavFavorites', '_psNavAlbum']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The shell submodule (#254): the PIN-settings entry point regains its
            // window export + allowlist slot (it moved out of app.js verbatim).
            for (const k of ['_psTogglePinSettings']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The albums submodule (#254) keeps its window exports and allowlist
            // entries; _psLinkCopy/_psLinkOpen stay window-only (the modal wires
            // them via addEventListener, exactly as before).
            for (const k of ['_psShareAlbum', '_psShareAlbumLink',
                             '_psAlbumCreate', '_psAlbumDelete', '_psAddToAlbumModal',
                             '_psAlbumPick', '_psAlbumCreateFromModal',
                             '_psRemoveFromAlbum', '_psCloseAlbumModal', '_psShareFolder']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            for (const k of ['_psLinkCopy', '_psLinkOpen']) {
                window[k] = _host[k];
            }
            Object.assign(_host, pickerMod.createPickerModule(_host));
            // The extracted picker keeps its window exports and allowlist
            // entries — no new actions are added (#248).
            for (const k of ['_psShowPicker', '_psHidePicker', '_psBrowseTo',
                             '_psPickerToggle', '_psPickerOpen', '_psPickerCtx',
                             '_psAddSelected']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The calendar submodule (#251) loads before grid.js — the grid
            // destructures _loadCalendar from the host at factory time.
            Object.assign(_host, calMod.createCalendarModule(_host));
            // The extracted calendar keeps its window exports and allowlist
            // entries — no new actions are added (#251).
            for (const k of ['_psNavCalendar', '_psCalShift', '_psCalPickDay',
                             '_psCalClearDay', '_psCalShiftDay']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The moments submodule (#252) loads before grid.js — the grid/lightbox
            // factories destructure _loadMoments from the host at factory time; its
            // own _tileHtml use resolves lazily through the host (grid.js assigns it
            // to the host before any Moments render).
            Object.assign(_host, momentsMod.createMomentsModule(_host));
            for (const k of ['_psNavMoments', '_momentsToggleMonth']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The grid + selection submodules (#250) load before the lightbox —
            // it destructures _loadMore/_appendTiles/_updateTileSelection/
            // _bumpPrivacyCounts/_updateActionBar from the host at factory time.
            Object.assign(_host, gridMod.createGridModule(_host));
            // The extracted grid keeps its window exports and allowlist entries
            // — no new actions are added (#250).
            for (const k of ['_psOnSearch', '_psClearSearch', '_gridKeyNav',
                             '_psOnSort', '_psFilterByTag', '_psClearTag',
                             '_psToggleBlurry', '_psClearBlurry',
                             '_psSelectAllInView', '_psThumbError']) {
                window[k] = _host[k];
            }
            for (const k of ['_psOnSearch', '_psClearSearch', '_gridKeyNav',
                             '_psOnSort', '_psFilterByTag', '_psClearTag',
                             '_psToggleBlurry', '_psClearBlurry',
                             '_psSelectAllInView', '_psThumbError']) {
                _PS_ACTIONS[k] = _host[k];
            }
            Object.assign(_host, gridActMod.createGridActionsModule(_host));
            for (const k of ['_tileClick', '_psToggleSelectMode', '_psLoadMore',
                             '_psClearSelection', '_psDeleteSelected',
                             '_psTogglePrivateSelected', '_favToggle',
                             '_psFavoriteSelected', '_psDownloadSelected',
                             '_psShareSelected', '_psToggleSettings',
                             '_psOptVideos', '_psOptGridSize', '_psRescanNow']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The grid helpers are host-resident only since #254 — no app.js
            // call sites bind them locally anymore. _tileHtml stays lazy on the
            // host (the moments submodule (#252) reads it through H._tileHtml).
            // The lightbox (#249) keeps its window exports and allowlist
            // entries too; app.js call sites use the bound locals below.
            Object.assign(_host, lightboxMod.createLightboxModule(_host));
            _lbOpen = _host._lbOpen;
            _stopWinWatcher = _host._stopWinWatcher;
            _lbResetView = _host._lbResetView; _lbClearTagsCache = _host._lbClearTagsCache;
            for (const k of ['_lbClose', '_lbDeleteCurrent', '_lbDownloadCurrent',
                             '_lbNext', '_lbPrev', '_lbResetZoom', '_lbShareCurrent',
                             '_lbToggleFavorite', '_lbToggleMeta', '_lbTogglePrivateCurrent']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The map submodule (#251) loads after lightbox.js — it destructures
            // _lbOpen from the lightbox host at factory-creation time.
            Object.assign(_host, mapMod.createMapModule(_host));
            for (const k of ['_psNavMap']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The faces submodule (#252) loads after lightbox.js — it destructures
            // _lbOpen from the lightbox host at factory-creation time (a cluster
            // photo opens the viewer on the synthesized member list).
            Object.assign(_host, facesMod.createFacesModule(_host));
            for (const k of ['_psNavFaces']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
            // The analysis submodule (#148) loads last — it resolves _loadFaces/
            // _reloadView lazily through the host. _psStartAnalysis is the only
            // action that POSTs /api/gallery/ml/scan (user-initiated, AC1).
            Object.assign(_host, analysisMod.createAnalysisModule(_host));
            for (const k of ['_psStartAnalysis']) {
                window[k] = _host[k];
                _PS_ACTIONS[k] = _host[k];
            }
        })();
    }
    return _submodulesPromise;
}

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v', '.wmv', '.flv']);

const SORTS = [
    { id: 'date_desc', label: 'Newest first' },
    { id: 'date_asc',  label: 'Oldest first' },
    { id: 'name_asc',  label: 'Name A→Z' },
    { id: 'size_desc', label: 'Largest first' },
];

const GRID_SIZES = { small: 96, medium: 140, large: 200 };
const PAGE_SIZE = 90;

// ── SVG icon set (stroke icons, inherit currentColor) ─────────────────────────
// Emoji glyphs rendered differently on every platform; a small inline icon set
// keeps the UI consistent and crisp in dark and light themes.

// ── State ─────────────────────────────────────────────────────────────────────
let _body = null;            // .window-body element of the current window
let _cfg = { folders: [], options: { sort: 'date_desc', include_videos: true, grid_size: 'medium' } };
let _currentFolder = '';     // '' → All Photos
let _query = '';
let _items = [];             // accumulated pages of the current view
let _total = 0;
let _offset = 0;
let _facets = [];            // subfolder chips for the current scope
let _facetParent = '';       // parent dir of _currentFolder (chip target)
let _counts = {};            // sidebar count cache keyed 'all' | 'f<i>'
let _loadingPage = false;
let _gen = 0;                // generation counter — drops stale page responses
// Lightbox entry points (#249 — P3-05b): bound once frontend/lightbox.js
// loads in _initSubmodules(); the viewer module owns its own state
// (_lightboxIndex, zoom/pan, strip thumbs, meta caches).
let _lbOpen = null, _stopWinWatcher = null;
let _lbResetView = null, _lbClearTagsCache = null;
// The calendar/map/moments/faces/grid entry points (#249–#252) and the grid
// helpers no longer need bound locals: after the #254 sweep every app.js call
// site goes through _host (or lives in the submodules themselves), so the
// loaders are host-resident only.
let _fmCollection = null;    // {files:[...], dir:''} from File Manager double-click
let _searchTimer = null;
let _statusTimer = null;
let _wasScanning = false;    // previous /rescan-status scanning flag (auto-refresh on completion)
let _observer = null;
let _selectMode = false;     // grid click toggles selection instead of opening the lightbox
let _selected = new Set();   // selected item paths (current view)
let _lastSelIdx = -1;        // anchor tile for shift-click range select
let _privateView = false;    // viewing the Private section instead of a folder scope
let _psToken = null;         // active Private session token (in-memory only, ~30 min)
let _pinSet = null;          // null=unknown | true/false — whether a PIN is configured
let _psViewMode = 'grid';    // 'grid' | 'timeline'
let _monthMeta = {};         // month key → {label, count, images, videos} (from /api/gallery/months)
let _lastMonthKey = null;    // last rendered timeline group header
let _lastDayKey = null;      // last rendered day group header (grid view)
let _momentsView = false;    // curated Moments home instead of a folder grid
let _momentsExpanded = null; // 'YYYY-MM' | null — month expanded inline in Moments
let _momentsTotal = 0;       // library total from /api/moments/stats (status line)
let _momentsHighlights = []; // highlight items (prefix of the lightbox list in Moments)
let _calendarView = false;  // Calendar home instead of a folder grid
let _calMonth = '';         // 'YYYY-MM' currently shown on the calendar
let _calDay = null;         // 'YYYY-MM-DD' | null — day picked for the item grid
let _calDays = [];          // [{date,count,videos,images,samples}] from /calendar
let _mapView = false;       // Map home instead of a folder grid
let _mapItems = [];         // [{path,name,folder,taken,lat,lon,thumb}] from /api/gallery/geo
let _mapTotal = 0;          // total geo-tagged items (may exceed the loaded page)
let _mapHoverIdx = -1;      // marker under the cursor (-1 → none)
let _mapThemeObs = null;    // re-draws the canvas when EthOS toggles light/dark
let _mapResizeFn = null;    // window resize handler while the map is mounted
let _facesView = false;     // Faces home (Photos ML clusters) instead of a folder grid
let _facesClusters = [];    // [{id,name,named,size,representative,members,thumb}] from /api/gallery/faces
let _facesEngineOn = false; // engine.available from the last /api/gallery/faces fetch
// Photos ML analysis state (#148) — owned by frontend/analysis.js through the host.
let _mlRunning = false;     // an explicit analysis (POST /ml/scan) is in flight
let _mlError = null;        // engine-missing / start-failure message for the banner
let _mlStatus = null;       // last GET /ml/status snapshot (empty-state cache)
let _mlWorkSeen = false;    // a poll observed running work (completion race guard)
let _mlStopPoll = null;     // stop() of the /ml/status poller while active
let _tagView = null;        // active AI tag filter (core `tag` param on /items) | null
let _blurryView = false;    // active "blurry only" filter (core `blurry=1` param on /items, EthOS ≥ 2.56.70)
let _blurryWarned = false;  // one-shot notice when the core ignores ?blurry=1 (pre-2.56.70)
let _searchSeq = 0;         // guards tag-first search probes against reordering
let _favView = false;       // Favorites view (starred items)
let _albumView = null;      // album id being viewed | '@owner:id' for a shared album
let _albums = [];           // [{id,name,count,created}] from /api/gallery/albums
let _sharedAlbums = [];     // [{owner,id,name}] from /api/sharing/incoming?kind=album
let _cameraView = null;      // camera string being viewed | null
let _cameras = [];           // [{camera, count}] from /api/gallery/cameras
let _durationCache = new Map();   // path → seconds (filled from items or /meta)

// ── Helpers ───────────────────────────────────────────────────────────────────

// Pure helpers and the icon set live in frontend/shared.js (#248) — single
// source of truth. Only the three app.js call sites below still bind them
// locally; everything else resolves through the host (#254).
let _token, _rawUrl, _extOf;

function _setPrivateCookies() {
    if (_psToken) {
        document.cookie = `ps_token=${encodeURIComponent(_psToken)}; Path=/; SameSite=Lax`;
    }
    const jwt = _token ? _token() : '';
    if (jwt) {
        document.cookie = `token=${encodeURIComponent(jwt)}; Path=/; SameSite=Lax`;
    }
}

function _clearPrivateCookies() {
    document.cookie = 'ps_token=; Path=/; SameSite=Lax; Max-Age=0';
    document.cookie = 'token=; Path=/; SameSite=Lax; Max-Age=0';
}

// Private items live on disk as ciphertext — they are only served through the
// session-gated gallery endpoints (PIN-unlocked), never via /api/files/*.
/* AUDIT #427: token przekazywany w query string – ryzyko wycieku do logów; wymaga przeniesienia do nagłówka/cookie w backendzie */
function _privMediaUrl(it) {
    return `/api/gallery/private-media?path=${encodeURIComponent(it.path)}`;
}

// Download URL for one item. Private items use the session-gated endpoint,
// which serves the PIN-encrypted blob (a copied file is useless without the PIN).
/* AUDIT #427: token przekazywany w query string – ryzyko wycieku do logów; wymaga przeniesienia do nagłówka/cookie w backendzie */
function _downloadUrlFor(it) {
    if (it.private) {
        return `/api/gallery/private-download?path=${encodeURIComponent(it.path)}`;
    }
    return _rawUrl(it.path);
}

function _triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || '';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 4000);
}
/* AUDIT #427: token przekazywany w query string – ryzyko wycieku do logów; wymaga przeniesienia do nagłówka/cookie w backendzie */
function _thumbUrl(it, size) {
    // /api/files/video-thumbnail rejects sizes below 64 px (422), so clamp —
    // the calendar/strip ask for 48/72 px thumbs.
    const px = Math.max(64, Math.round(Number(size) || 64));
    if (it.private && _psToken) {
        return `/api/gallery/private-thumb?path=${encodeURIComponent(it.path)}&size=${px}`;
    }
    const ep = _isVideo(it) ? '/api/files/video-thumbnail' : '/api/files/thumbnail';
    return `${ep}?path=${encodeURIComponent(it.path)}&size=${px}&token=${_token()}`;
}

function _isVideo(it) { return it.type === 'video' || VIDEO_EXTS.has(_extOf(it.name)); }



function _durationOf(it) {
    if (_durationCache.has(it.path)) return _durationCache.get(it.path);
    const d = it.duration != null ? it.duration : null;
    if (d != null) _durationCache.set(it.path, d);
    return d;
}


function _cellPx() { return GRID_SIZES[_cfg.options.grid_size] || 140; }
// Grid template that keeps ≥2 columns on phones (cells capped at 44vw).
function _gridCols(cell) { return `repeat(auto-fill,minmax(min(${cell}px,44vw),1fr))`; }
function _active() { return !!(_body && _body.isConnected); }

// _ensureStyles is gone (#253): the stylesheet is a static frontend/styles.css
// loaded once via <link> by _loadStylesheet() below — no runtime <style>
// injection from JS string literals anywhere under frontend/.

// ════════════════════════════════════════════
// APP: PhotoStation — API layer → frontend/data.js (#254)
// ════════════════════════════════════════════

// ════════════════════════════════════════════
// APP: PhotoStation — Shell + Private PIN → frontend/shell.js (#254)
// ════════════════════════════════════════════

// _countFor moved to frontend/data.js (#254).

// ── Sidebar / navigation / facets / month-day helpers → frontend/sidebar.js (#254)
// ── Albums / share links / welcome → frontend/albums.js (#254)

// ════════════════════════════════════════════
// APP: PhotoStation — Entry
// ════════════════════════════════════════════

// _renderWelcome moved to frontend/albums.js (#254).

// ── Static stylesheet (#253 — ethos-nas P3-05g, child 7 of 7) ───────────────
// Replaces the old runtime <style> injection (_ensureStyles): the CSS lives in
// frontend/styles.css and is served by the core package UI asset endpoint
// (/api/packages/<id>/ui/...). One <link> per document, idempotent.
function _loadStylesheet() {
    if (document.getElementById('ps-styles')) return;
    const link = document.createElement('link');
    link.id = 'ps-styles';
    link.rel = 'stylesheet';
    link.href = `/api/packages/${encodeURIComponent(_ctx.pkg.id)}/ui/frontend/styles.css`;
    document.head.appendChild(link);
}

async function _initApp(openLightboxIndex) {
    _loadStylesheet();
    await _host._loadConfig();
    if (!_active()) return;
    if (_fmCollection && _fmCollection.files.length && openLightboxIndex != null) {
        _host._renderShell();
        setTimeout(() => _lbOpen(openLightboxIndex), 60);
        return;
    }
    if (!_cfg.folders.length && !_currentFolder) {
        // A recipient with no library of their own still needs the sidebar:
        // shared albums live there and are the only thing to browse.
        await _host._loadAlbums();
        if (!_active()) return;
        if (_sharedAlbums.length) _host._renderShell();
        else _host._renderWelcome();
    } else {
        _host._renderShell();
    }
}

function renderGallery(winBody) {
    _body = winBody || document.querySelector('[data-testid="window-pkg-ethos-photos"] .window-body');
    if (!_body) return;
    // Invalidate any fetch from a previous window instance so its results can
    // never land in the freshly opened view.
    _gen++;
    _host._resetFetchChain();
    _loadingPage = false;
    _wasScanning = false;
    _items = []; _offset = 0; _total = 0; _facets = []; _query = ''; _privateView = false;
    _psToken = null; _pinSet = null;
    _clearPrivateCookies();
    _psViewMode = 'grid'; _monthMeta = {}; _lastMonthKey = null; _lastDayKey = null;
    _momentsView = false; _momentsExpanded = null; _momentsTotal = 0; _momentsHighlights = [];
    _calendarView = false; _calMonth = ''; _calDay = null; _calDays = []; _favView = false; _albumView = null; _albums = [];
    _mapView = false; _mapItems = []; _mapTotal = 0; _mapHoverIdx = -1;
    _facesView = false; _facesClusters = []; _facesEngineOn = false;
    // Stop any in-flight analysis polling from a previous window instance (#148).
    if (_mlStopPoll) { _mlStopPoll(); _mlStopPoll = null; }
    _mlRunning = false; _mlError = null; _mlStatus = null; _mlWorkSeen = false;
    _tagView = null; _lbClearTagsCache();
    _blurryView = false; _blurryWarned = false;
    _sharedAlbums = [];
    _cameraView = null; _cameras = []; _durationCache.clear();
    _lbResetView(); _counts = {}; _currentFolder = '';
    _selectMode = false; _selected.clear(); _lastSelIdx = -1;
    if (_statusTimer) { clearInterval(_statusTimer); _statusTimer = null; }
    if (_observer) { _observer.disconnect(); _observer = null; }
    const oldLb = document.getElementById('ps-lightbox'); if (oldLb) oldLb.remove();
    _stopWinWatcher();
    const oldPk = document.getElementById('ps-picker'); if (oldPk) oldPk.remove();

    const ctx = window.__fmGalleryCtx || null;
    window.__fmGalleryCtx = null;
    if (ctx && ctx.files && ctx.files.length > 0) {
        _fmCollection = { files: ctx.files.filter(f => !f.is_dir), dir: ctx.dir || '' };
        _currentFolder = _fmCollection.dir;
        _initApp(ctx.index != null ? ctx.index : 0);
    } else if (ctx && ctx.folder) {
        _currentFolder = ctx.folder;
        _initApp();
    } else {
        _initApp();
    }
}

// ════════════════════════════════════════════
// APP: PhotoStation — Global exports for inline handlers
// ════════════════════════════════════════════

// Every window export below moved out with its module (#254): the sidebar,
// shell and albums actions are wired from the host in _initSubmodules() once
// frontend/sidebar.js, frontend/shell.js and frontend/albums.js load — same
// names, same allowlist entries, no new actions.
window.__galleryImages = () => _items;

// ════════════════════════════════════════════
// APP: PhotoStation — CSP-safe event delegation
// ════════════════════════════════════════════
// Replaces the former inline on*="_fn(...)" string handlers (CSP-unsafe, ethos-nas #30).
// Markup carries `data-action` (+ optional JSON `data-args`, `data-action-dbl`,
// `data-action-ctx`); one delegated listener per event type dispatches through the
// allowlist below. Handlers that took `event` as their last argument receive it
// appended by the dispatcher; nested action buttons keep working because closest()
// resolves to the innermost [data-action] element (they call stopPropagation anyway).

// _psCloseAlbumModal moved to frontend/albums.js (#254).

const _PS_ACTIONS = {
    // Every action moved out with its module (#254): the sidebar/shell/albums
    // actions are registered from the host in _initSubmodules() alongside their
    // window exports; the lightbox (#249), grid/selection (#250), calendar/map
    // (#251) and moments/faces (#252) actions are registered there too. The
    // allowlist shape is unchanged — no new actions are added.
};

let _psDelegationInstalled = false;
function _psInstallDelegation() {
    if (_psDelegationInstalled) return;
    _psDelegationInstalled = true;
    const dispatch = (e, kind) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        const el = target.closest('[data-action]');
        if (!el) return;
        let name = el.dataset.action;
        if (kind === 'dblclick') name = el.dataset.actionDbl || name;
        else if (kind === 'contextmenu') name = el.dataset.actionCtx || name;
        const fn = _PS_ACTIONS[name];
        if (typeof fn !== 'function') return;
        if (kind === 'input' || kind === 'change') {
            fn(el.type === 'checkbox' ? el.checked : el.value, e);
            return;
        }
        let args = [];
        if (el.dataset.args) {
            try {
                const parsed = JSON.parse(el.dataset.args);
                if (Array.isArray(parsed)) args = parsed;
            } catch { /* malformed data-args — ignore the click */ }
        }
        fn(...args, e);
    };
    document.addEventListener('click', (e) => dispatch(e, 'click'));
    document.addEventListener('dblclick', (e) => dispatch(e, 'dblclick'));
    document.addEventListener('contextmenu', (e) => dispatch(e, 'contextmenu'));
    document.addEventListener('input', (e) => dispatch(e, 'input'));
    document.addEventListener('change', (e) => dispatch(e, 'change'));
    // Thumbnail-error fallback (#120, audit F-02): `error` does not bubble, so
    // the delegated listener runs in the CAPTURE phase and picks up every
    // <img data-thumb-error> that fails to load — replaces the surviving
    // inline onerror="_psThumbError(this)" (grid.js / moments.js).
    document.addEventListener('error', (e) => {
        const t = e.target;
        if (!(t instanceof HTMLImageElement) || !t.hasAttribute('data-thumb-error')) return;
        const fn = _PS_ACTIONS._psThumbError;
        if (typeof fn === 'function') fn(t);
    }, true);
    // Grid keyboard navigation (#120): #ps-grid is re-rendered through
    // innerHTML on every shell paint, so a per-element listener would be lost;
    // one document-level keydown filtered to the grid replaces the surviving
    // inline onkeydown="_gridKeyNav(event)" (shell.js).
    document.addEventListener('keydown', (e) => {
        const t = e.target;
        if (!(t instanceof Element) || !t.closest('#ps-grid')) return;
        const fn = _PS_ACTIONS._gridKeyNav;
        if (typeof fn === 'function') fn(e);
    });
}
_psInstallDelegation();

export { renderGallery };

// ── Package entry point ───────────────────────────────────────────────────────
export async function render(container, ctx) {
    _ctx = ctx;
    ctx.log('info', 'Photos opened');
    await _initSubmodules();
    await renderGallery(container);
}
