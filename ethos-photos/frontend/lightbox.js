// EthOS NAS — PhotoStation: lightbox viewer (#249 — P3-05b, child 2 of 7)
// Second UI submodule extracted from app.js. createLightboxModule(H)
// destructures the static helpers (shared.js + the app.js host surface) at
// creation time and resolves live view state (H._items, H._fmCollection,
// H._momentsView, H._body, …) through the host getters at call time.
// Viewer-local state (_lightboxIndex, zoom/pan, strip thumbs, meta caches)
// stays module-local here. Selection-action helpers shared with the grid
// (_favToggle, _psFavoriteSelected, _psDownloadSelected, _psShare*) remain
// in app.js until the grid/selection extraction (child C, ethos-nas#250).

export function createLightboxModule(H) {
    const { apiFetch, _svg, _escHtml, _escAttr, _jsArg, _rawUrl, _parentPath,
            _fmtSize, _fmtDuration, _fmtDate,
            _loadMore, _active, _isVideo, _privMediaUrl, _thumbUrl,
            _triggerDownload, _downloadUrlFor, _psPrivateRequest,
            _psEnsureSession, _bumpPrivacyCounts, _updateActionBar,
            _reloadView, _loadMoments, _appendTiles, _updateTileSelection,
            _renderSidebar } = H;

    // Viewer-local state — only this module reads or writes these.
    let _lightboxIndex = -1;                 // -1 → lightbox closed
    let _lbZoom = { scale: 1, x: 0, y: 0 };  // image zoom/pan state (images only)
    let _lbThumbEls = {};                    // strip: index -> <img> element

    // ════════════════════════════════════════════
    // APP: PhotoStation — Lightbox viewer (flicker-free)
    // The overlay is built once per open. Prev/next only swap the media src and
    // update text/strip in place, so the current image stays visible until the
    // next one has finished loading (no blank flash). Neighbours are preloaded.
    // ════════════════════════════════════════════

    const _LB_STRIP_HALF = 24;   // strip thumbs on each side of the active item

    function _lbItems() {
        if (H._momentsView) return H._items;
        return H._fmCollection ? H._fmCollection.files : H._items;
    }

    function _lbOpen(i) {
        const items = _lbItems();
        if (!items.length || !H._body) return;
        i = ((i % items.length) + items.length) % items.length;
        _lightboxIndex = i;
        _lbBuild();
        _lbShow(i);
    }

    function _lbClose() {
        removeEventListener('keydown', _lbKeyHandler);
        const el = document.getElementById('ps-lightbox');
        if (el) el.remove();
        _lightboxIndex = -1;
        H._fmCollection = null;
        _lbThumbEls = {};
        _lbPtr.pts.clear(); _lbPtr.downPt = null; _lbPtr.lastPt = null; _lbPtr.dragMode = null; _lbPtr.pinchStart = null;
        _stopWinWatcher();
    }

    // The lightbox is a full-viewport overlay on document.body. If its window is
    // closed out from under it, close the overlay (and key handler) as well.
    let _winWatcher = null;
    function _startWinWatcher() {
        if (_winWatcher) return;
        const winEl = H._body && H._body.closest('.app-window');
        if (!winEl || !winEl.parentNode) return;
        _winWatcher = new MutationObserver(() => {
            if (_lightboxIndex >= 0 && !_active()) _lbClose();
        });
        _winWatcher.observe(winEl.parentNode, { childList: true });
    }
    function _stopWinWatcher() {
        if (_winWatcher) { _winWatcher.disconnect(); _winWatcher = null; }
    }

    function _lbPrev() { if (_lightboxIndex > 0) _lbOpen(_lightboxIndex - 1); }
    // Next: if the lightbox is at the end of the loaded page, pull the next page
    // first so browsing never stops at the initial 60 items.
    async function _lbNext() {
        const items = _lbItems();
        if (_lightboxIndex < items.length - 1) { _lbOpen(_lightboxIndex + 1); return; }
        if (H._fmCollection || H._momentsView || H._offset >= H._total) return;
        const before = H._items.length;
        await _loadMore();
        if (H._items.length > before && _lightboxIndex < H._items.length - 1) _lbOpen(_lightboxIndex + 1);
    }

    function _lbKeyHandler(e) {
        if (_lightboxIndex < 0) return;
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        if (e.key === 'Escape') _lbClose();
        else if (e.key === 'ArrowLeft') _lbPrev();
        else if (e.key === 'ArrowRight') _lbNext()
        else if (e.key === 'Delete') { e.preventDefault(); _lbDeleteCurrent(); }
        else if (e.key.toLowerCase() === 'd') _lbDownloadCurrent()
        else if (e.key.toLowerCase() === 's') _lbShareCurrent()
        else if (e.key.toLowerCase() === 'i') _lbToggleMeta()
        else if (e.key.toLowerCase() === 'f') _lbToggleFavorite()
        else if ((e.key === '+' || e.key === '=') && !_isVideoCurrent()) {
            const box = document.getElementById('ps-lb-media');
            if (box) { const r = box.getBoundingClientRect(); _lbZoomAt(r.left + r.width / 2, r.top + r.height / 2, _lbZoom.scale * 1.4); }
        } else if ((e.key === '-' || e.key === '_') && !_isVideoCurrent()) {
            const box = document.getElementById('ps-lb-media');
            if (box) { const r = box.getBoundingClientRect(); _lbZoomAt(r.left + r.width / 2, r.top + r.height / 2, _lbZoom.scale / 1.4); }
        } else if (e.key === '0') _lbResetZoom(true);
    }

    function _lbBuild() {
        let el = document.getElementById('ps-lightbox');
        if (el) return;
        // Full-viewport viewer with a blurred copy of the current photo as backdrop.
        el = document.createElement('div');
        el.id = 'ps-lightbox';
        el.setAttribute('data-testid', 'ps-lightbox');
        el.innerHTML = `
            <div id="ps-lb-backdrop"></div>
            <div class="ps-lb-topbar">
                <span class="ps-lb-counter" data-testid="ps-lb-counter">–</span>
                <span class="ps-lb-name" data-testid="ps-lb-name"></span>
                <div class="ps-lb-actions">
                    <button class="ps-lb-btn" data-testid="ps-lb-zoom-reset" data-action="_lbResetZoom" data-args="[true]" title="Reset zoom (0)" style="display:none;">${_svg('zoom')}</button>
                    <button class="ps-lb-btn" data-testid="ps-lb-fav" data-action="_lbToggleFavorite" title="Add to Favorites (f)">${_svg('star')}</button>
                    <button class="ps-lb-btn" data-testid="ps-lb-meta-btn" data-action="_lbToggleMeta" title="Photo info / EXIF (i)">${_svg('info')}</button>
                    <button class="ps-lb-btn" data-testid="ps-lb-private" data-action="_lbTogglePrivateCurrent" title="Make private (hidden from normal views, encrypted on disk)">${_svg('lock')}</button>
                    <button class="ps-lb-btn" data-testid="ps-lb-share" data-action="_lbShareCurrent" title="Create public share link (s)">${_svg('share')}</button>
                    <button class="ps-lb-btn" data-testid="ps-lb-download" data-action="_lbDownloadCurrent" title="Download (d)">${_svg('download')}</button>
                    <button class="ps-lb-btn danger" data-testid="ps-lb-delete" data-action="_lbDeleteCurrent" title="Move to trash (or swipe down)">${_svg('trash')}</button>
                    <button class="ps-lb-btn close" data-testid="ps-lb-close" data-action="_lbClose" title="Close (Esc)">×</button>
                </div>
            </div>
            <div id="ps-lb-media">
                <button class="ps-lb-nav prev" data-testid="ps-lb-prev" data-action="_lbPrev" title="Previous (←)">${_svg('chevronLeft')}</button>
                <button class="ps-lb-nav next" data-testid="ps-lb-next" data-action="_lbNext" title="Next (→)">${_svg('chevronRight')}</button>
            </div>
            <div class="ps-lb-foot">
                <div class="ps-lb-info" data-testid="ps-lb-info"></div>
                <div class="ps-lb-strip" id="ps-lb-strip" data-testid="ps-lb-strip"></div>
            </div>
            <div id="ps-lb-meta-panel" class="ps-lb-meta" data-testid="ps-lb-meta-panel" style="display:none;"></div>`;
        document.body.appendChild(el);
        addEventListener('keydown', _lbKeyHandler);   // once per open — prev/next re-enter via _lbOpen
        _startWinWatcher();
        _lbBindMediaPointer(el.querySelector('#ps-lb-media'));
    }

    // Swipe gestures on the media area (mobile): horizontal → prev/next,
    // down → move current item to trash without confirmation.
    // ---- Zoom & pan (images only; videos keep native controls) -----------------

    function _isVideoCurrent() {
        const it = _lbItems()[_lightboxIndex];
        return !!it && _isVideo(it);
    }

    // Keep the world point under (px, py) fixed while changing scale.
    function _lbZoomAt(px, py, newScale) {
        if (_isVideoCurrent()) return;
        const box = document.getElementById('ps-lb-media');
        const el = box && box.querySelector('img,video');
        if (!el || !(el instanceof HTMLImageElement)) return;
        const st = _lbZoom;
        const s0 = st.scale;
        const s1 = Math.min(8, Math.max(1, newScale));
        if (s1 === s0) return;
        if (!el.offsetWidth || !el.offsetHeight) {   // not loaded yet — zoom around center
            st.scale = s1; _lbApplyTransform(false); return;
        }
        const br = box.getBoundingClientRect();
        const cx = br.left + el.offsetLeft + el.offsetWidth / 2;
        const cy = br.top + el.offsetTop + el.offsetHeight / 2;
        st.x = (px - cx) - (s1 / s0) * (px - cx - st.x);
        st.y = (py - cy) - (s1 / s0) * (py - cy - st.y);
        st.scale = s1;
        if (st.scale <= 1.001) { st.scale = 1; st.x = 0; st.y = 0; }
        _lbClampPan();
        _lbApplyTransform(false);
    }

    // Never let a zoomed image be dragged fully off-screen.
    function _lbClampPan() {
        const st = _lbZoom;
        if (st.scale <= 1) { st.x = 0; st.y = 0; return; }
        const box = document.getElementById('ps-lb-media');
        const el = box && box.querySelector('img,video');
        if (!el || !(el instanceof HTMLImageElement)) return;
        const keep = 80;   // px of image always visible
        const mx = Math.max(0, (el.offsetWidth * st.scale - keep) / 2);
        const my = Math.max(0, (el.offsetHeight * st.scale - keep) / 2);
        st.x = Math.min(mx, Math.max(-mx, st.x));
        st.y = Math.min(my, Math.max(-my, st.y));
    }

    function _lbApplyTransform(smooth) {
        const box = document.getElementById('ps-lb-media');
        const el = box && box.querySelector('img,video');
        if (!el || !(el instanceof HTMLImageElement)) return;
        const st = _lbZoom;
        el.style.transition = smooth ? 'transform .18s ease-out' : 'none';
        el.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.scale})`;
        el.style.cursor = st.scale > 1 ? 'grab' : '';
        const zb = document.querySelector('[data-testid="ps-lb-zoom-reset"]');
        if (zb) zb.style.display = st.scale > 1 ? 'grid' : 'none';
    }

    function _lbResetZoom(smooth) {
        _lbZoom = { scale: 1, x: 0, y: 0 };
        _lbApplyTransform(!!smooth);
    }

    // Pointer handling: swipe at 1× (legacy), pan when zoomed, pinch to zoom.
    // move/up are tracked on document (no setPointerCapture — Chromium drops
    // subsequent mouse moves when capture is taken by an ancestor of the target).
    const _lbPtr = { pts: new Map(), downPt: null, lastPt: null, dragMode: null, pinchStart: null };
    let _lbDocBound = false;

    function _lbPtrMove(e) {
        const st = _lbPtr;
        if (!st.pts.has(e.pointerId)) return;
        st.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (st.pinchStart && st.pts.size === 2) {
            const [a, b] = [...st.pts.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (d > 0 && st.pinchStart.dist > 0)
                _lbZoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, st.pinchStart.scale * d / st.pinchStart.dist);
        } else if (st.pts.size === 1 && st.dragMode === 'pan') {
            const p = st.pts.get(e.pointerId);
            _lbZoom.x += p.x - st.lastPt.x;
            _lbZoom.y += p.y - st.lastPt.y;
            st.lastPt = { x: p.x, y: p.y };
            _lbClampPan();
            _lbApplyTransform(false);
        }
    }

    function _lbPtrFinish(e) {
        const st = _lbPtr;
        if (!st.pts.has(e.pointerId)) return;
        st.pts.delete(e.pointerId);
        if (st.pinchStart && st.pts.size < 2) st.pinchStart = null;
        if (st.pts.size === 0) {
            // Legacy swipe decisions, only at 1× zoom.
            if (st.dragMode === 'swipe' && st.downPt && !_isVideoCurrent()) {
                const dx = e.clientX - st.downPt.x, dy = e.clientY - st.downPt.y;
                if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                    if (dx < 0) _lbNext(); else _lbPrev();
                } else if (dy > 96 && dy > Math.abs(dx) * 1.5) {
                    _lbTrashCurrent();   // swipe-down delete — no confirmation
                }
            }
            st.dragMode = null; st.downPt = null; st.lastPt = null;
        } else if (st.pts.size === 1) {
            const [p] = [...st.pts.values()];
            st.lastPt = { x: p.x, y: p.y };
            st.dragMode = (!_isVideoCurrent() && _lbZoom.scale > 1) ? 'pan' : 'swipe';
        }
    }

    function _lbBindMediaPointer(area) {
        if (!area || area.dataset.pointerBound) return;
        area.dataset.pointerBound = '1';
        const st = _lbPtr;

        area.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            st.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (!st.downPt) st.downPt = { x: e.clientX, y: e.clientY };
            if (st.pts.size === 2) {
                const [a, b] = [...st.pts.values()];
                st.pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: _lbZoom.scale };
                st.dragMode = null;
            } else if (st.pts.size === 1) {
                st.dragMode = (!_isVideoCurrent() && _lbZoom.scale > 1) ? 'pan' : 'swipe';
                st.lastPt = { x: e.clientX, y: e.clientY };
            }
        });

        area.addEventListener('dragstart', (e) => e.preventDefault());   // no native drags in the media area
        if (!_lbDocBound) {
            _lbDocBound = true;   // document handlers live for the page lifetime
            document.addEventListener('pointermove', _lbPtrMove);
            document.addEventListener('pointerup', _lbPtrFinish);
            document.addEventListener('pointercancel', _lbPtrFinish);
        }

        // Wheel / trackpad-pinch zoom toward the cursor.
        area.addEventListener('wheel', (e) => {
            if (_isVideoCurrent()) return;   // let videos keep native behavior
            e.preventDefault();
            const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
            _lbZoomAt(e.clientX, e.clientY, _lbZoom.scale * factor);
        }, { passive: false });

        // Double-click toggles between fit and 250% at the click point.
        area.addEventListener('dblclick', (e) => {
            if (_isVideoCurrent()) return;
            if (_lbZoom.scale > 1) _lbResetZoom(true);
            else _lbZoomAt(e.clientX, e.clientY, 2.5);
        });
    }

    function _lbShow(i) {
        const items = _lbItems();
        const it = items[i];
        if (!it || !H._body) return;
        const lb = document.getElementById('ps-lightbox');
        if (!lb) return;

        // Media — swap src in place; the old frame stays visible until the new
        // one has loaded, which is what makes prev/next flicker-free.
        const box = lb.querySelector('#ps-lb-media');
        _lbResetZoom(false);   // each item starts at fit
        if (_isVideo(it)) {   // zoom is image-only — hide the reset button for videos
            const zb = document.querySelector('[data-testid="ps-lb-zoom-reset"]');
            if (zb) zb.style.display = 'none';
        }
        let el = box.querySelector('img,video');
        const video = _isVideo(it);
        const url = it.private ? _privMediaUrl(it) : _rawUrl(it.path);
        const bd = lb.querySelector('#ps-lb-backdrop');
        if (bd) bd.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
        if (video && !(el instanceof HTMLVideoElement)) {
            if (el) el.remove();
            const v = document.createElement('video');
            v.src = url; v.controls = true; v.autoplay = true;
            box.appendChild(v);
        } else if (!video && !(el instanceof HTMLImageElement)) {
            if (el) el.remove();
            const im = document.createElement('img');
            im.alt = it.name;
            im.src = url;
            im.draggable = false;   // native HTML5 drag would swallow pointer moves (breaks pan)
            box.appendChild(im);
        } else if (el.getAttribute('src') !== url) {
            el.src = url;
            if (video) el.play().catch(() => {});
        }

        // Text bits.
        const counter = lb.querySelector('[data-testid="ps-lb-counter"]');
        if (counter) counter.textContent = `${i + 1} / ${items.length}`;
        const name = lb.querySelector('[data-testid="ps-lb-name"]');
        if (name) name.textContent = it.name;
        const folder = it.folder || _parentPath(it.path || '');
        const dur = _isVideo(it) && it.duration != null ? ` · ${_fmtDuration(it.duration)}` : '';
        const infoBits = [_fmtDate(it.taken || it.modified, true) + dur, it.size != null ? _fmtSize(it.size) : '', folder].filter(Boolean);
        const info = lb.querySelector('[data-testid="ps-lb-info"]');
        if (info) info.textContent = infoBits.join(' · ');

        // Privacy toggle reflects the current item's state.
        const privBtn = lb.querySelector('[data-testid="ps-lb-private"]');
        if (privBtn) {
            const isPriv = !!it.private;
            privBtn.classList.toggle('priv', isPriv);
            privBtn.title = isPriv ? 'Make public (show in normal views)' : 'Make private (hidden from normal views)';
        }

        // Favorite star reflects the current item's state.
        const favBtn = lb.querySelector('[data-testid="ps-lb-fav"]');
        if (favBtn) {
            const isFav = !!it.favorite;
            favBtn.classList.toggle('on', isFav);
            favBtn.title = isFav ? 'Remove from Favorites (f)' : 'Add to Favorites (f)';
        }

        // Prev/next visibility.
        const prev = lb.querySelector('[data-testid="ps-lb-prev"]');
        const next = lb.querySelector('[data-testid="ps-lb-next"]');
        if (prev) prev.style.display = i > 0 ? 'grid' : 'none';
        if (next) next.style.display = i < items.length - 1 ? 'grid' : 'none';

        _lbMetaMaybeRefresh();   // info panel follows prev/next when open
        _lbUpdateStrip(i);
        _lbPreload(i);
    }

    // ---- Info panel (EXIF / file metadata) --------------------------------------
    const _metaCache = new Map();   // path -> meta JSON (per page session)
    const _tagsCache = new Map();   // path -> [tag,…] AI suggestions (per page session)

    // AI tag suggestions for one photo (Photos ML via the core). Private items and
    // a missing/unreachable engine degrade to no chips — never an error row.
    async function _fetchTagsFor(it) {
        if (!it || it.private) return [];
        try {
            const r = await apiFetch(`/api/gallery/tags?path=${encodeURIComponent(it.path)}`);
            if (!r.ok) return [];
            const d = await r.json();
            return Array.isArray(d.tags) ? d.tags.filter(t => typeof t === 'string' && t) : [];
        } catch { return []; }
    }

    function _fmtShutter(s) {
        if (s == null || !(s > 0)) return '';
        if (s >= 1) return `${parseFloat(s.toFixed(2))} s`;
        const d = Math.round(1 / s);
        if (d > 0 && Math.abs(1 / d - s) / s < 0.08) return `1/${d} s`;
        return `${parseFloat(s.toFixed(3))} s`;
    }

    function _lbMetaRows(it, meta) {
        const rows = [];
        const add = (label, val) => { if (val != null && val !== '') rows.push([label, String(val)]); };
        add('Camera', [meta.make, meta.model].filter(Boolean).join(' '));
        add('Lens', meta.lens);
        const exp = [];
        if (meta.focal_length_mm != null) exp.push(`${meta.focal_length_mm} mm`);
        if (meta.aperture != null) exp.push(`f/${meta.aperture}`);
        const sh = _fmtShutter(meta.shutter_s);
        if (sh) exp.push(sh);
        if (meta.iso != null) exp.push(`ISO ${meta.iso}`);
        add('Exposure', exp.join(' · '));
        if (meta.width && meta.height) add('Dimensions', `${meta.width} × ${meta.height}`);
        if (meta.lat != null && meta.lon != null) {
            const mapUrl = `https://www.openstreetmap.org/?mlat=${meta.lat}&mlon=${meta.lon}#map=17/${meta.lat}/${meta.lon}`;
            rows.push(['Location', `<span style="font-family:ui-monospace,monospace;">${meta.lat.toFixed(4)}, ${meta.lon.toFixed(4)}</span><a href="${mapUrl}" target="_blank" rel="noopener" style="color:#60a5fa;text-decoration:none;margin-left:8px;white-space:nowrap;">🗺 map</a>`]);
        }
        add('Software', meta.software);
        add('Size', it.size != null ? _fmtSize(it.size) : (meta.size != null ? _fmtSize(meta.size) : ''));
        add('Taken', _fmtDate(it.taken || meta.mtime, true));
        if (it.modified && it.modified !== it.taken) add('Modified', _fmtDate(it.modified, true));
        add('Folder', it.folder || _parentPath(it.path || ''));
        return rows;
    }

    function _lbMetaRender(panel, it, meta, tags) {
        const rows = _lbMetaRows(it, meta);
        // AI tag chips (click one to filter the timeline by that tag). The meta
        // panel is a fixed dark overlay, so the chips get an on-dark palette.
        const tagHtml = (tags && tags.length)
            ? `<div class="ps-meta-row"><span class="ps-meta-k">Tags</span><span class="ps-meta-v ps-meta-tags">${tags.map(t =>
                `<button class="ps-chip" data-testid="ps-meta-tag" title="Show photos tagged “${_escAttr(t)}”" data-action="_psFilterByTag" data-args="[${_jsArg(t)}]">${_svg('sparkles')}<span>${_escHtml(t)}</span></button>`).join('')}</span></div>`
            : '';
        if (!rows.length && !tagHtml) {
            panel.innerHTML = `<div class="ps-lb-meta-head"><b>Photo info</b><button class="ps-lb-btn close" data-action="_lbToggleMeta" title="Close">×</button></div><div class="ps-empty"><span class="ps-empty-ic">${_svg('info')}</span><b>No metadata</b><span>This file carries no EXIF data.</span></div>`;
            return;
        }
        const html = rows.map(([l, v]) =>
            `<div class="ps-meta-row"><span class="ps-meta-k">${l}</span><span class="ps-meta-v">${v}</span></div>`).join('') + tagHtml;
        panel.innerHTML = `
            <div class="ps-lb-meta-head"><b>Photo info</b><button class="ps-lb-btn close" data-action="_lbToggleMeta" title="Close">×</button></div>
            <div class="ps-lb-meta-body">${html}</div>`;
    }

    async function _lbMetaRefresh() {
        const lb = document.getElementById('ps-lightbox');
        if (!lb) return;
        const panel = lb.querySelector('#ps-lb-meta-panel');
        if (!panel || panel.style.display === 'none') return;
        const it = _lbItems()[_lightboxIndex];
        if (!it) return;
        let meta = _metaCache.get(it.path);
        let tags = _tagsCache.get(it.path);
        if (meta == null || tags == null) {
            panel.innerHTML = '<div class="ps-loading"><span class="ps-spinner"></span><span>Loading…</span></div>';
            const ps = it.private ? `&ps=${encodeURIComponent(H._psToken || '')}` : '';
            try {
                const [m, t] = await Promise.all([
                    meta != null ? Promise.resolve(meta) : (async () => {
                        const r = await apiFetch(`/api/gallery/meta?path=${encodeURIComponent(it.path)}${ps}`);
                        return r.ok ? await r.json() : {};
                    })(),
                    tags != null ? Promise.resolve(tags) : _fetchTagsFor(it),
                ]);
                meta = m; tags = t;
            } catch { if (meta == null) meta = {}; if (tags == null) tags = []; }
            if (meta != null) _metaCache.set(it.path, meta);
            if (tags != null) _tagsCache.set(it.path, tags);
        }
        // The item may have changed while the request was in flight.
        const cur = _lbItems()[_lightboxIndex];
        if (cur && cur.path === it.path) _lbMetaRender(panel, it, meta, tags);
    }

    function _lbToggleMeta() {
        const lb = document.getElementById('ps-lightbox');
        if (!lb) return;
        const panel = lb.querySelector('#ps-lb-meta-panel');
        if (!panel) return;
        const open = panel.style.display !== 'none';
        panel.style.display = open ? 'none' : 'flex';
        if (!open) _lbMetaRefresh();
    }

    function _lbMetaMaybeRefresh() {
        const p = document.getElementById('ps-lb-meta-panel');
        if (p && p.style.display !== 'none') _lbMetaRefresh();
    }

    // Keep a sliding window of strip thumbs in the DOM; only add/remove the edges.
    function _lbUpdateStrip(i) {
        const items = _lbItems();
        const strip = document.getElementById('ps-lb-strip');
        if (!strip) return;
        let end = Math.min(items.length, i + _LB_STRIP_HALF * 2 + 1);
        let start = Math.max(0, end - (_LB_STRIP_HALF * 2 + 1));
        for (const key of Object.keys(_lbThumbEls)) {
            const idx = Number(key);
            if (idx < start || idx >= end) { _lbThumbEls[key].remove(); delete _lbThumbEls[key]; }
        }
        for (let k = start; k < end; k++) {
            if (_lbThumbEls[k]) continue;
            const img = document.createElement('img');
            img.className = 'ps-strip-thumb';
            img.src = _thumbUrl(items[k], 72);
            img.alt = '';
            img.loading = 'lazy';
            img.onclick = () => _lbOpen(k);
            _lbThumbEls[k] = img;
            let inserted = false;
            for (const key of Object.keys(_lbThumbEls)) {
                if (Number(key) > k) { strip.insertBefore(img, _lbThumbEls[key]); inserted = true; break; }
            }
            if (!inserted) strip.appendChild(img);
        }
        for (const key of Object.keys(_lbThumbEls)) {
            const idx = Number(key), e = _lbThumbEls[key];
            e.classList.toggle('active', idx === i);
        }
        const act = _lbThumbEls[i];
        if (act) act.scrollIntoView({ inline: 'center', block: 'nearest' });
    }

    // Preload the neighbours at full size so both prev and next are instant.
    function _lbPreload(i) {
        const items = _lbItems();
        for (const j of [i - 1, i + 1]) {
            const it2 = items[j];
            if (!it2 || _isVideo(it2)) continue;
            const im = new Image();
            im.src = it2.private ? _privMediaUrl(it2) : _rawUrl(it2.path);
        }
    }

    // Delete the current item → shared trash (restorable from File Manager).
    function _lbDownloadCurrent() {
        const it = _lbItems()[_lightboxIndex];
        if (!it) return;
        _triggerDownload(_downloadUrlFor(it), it.name);
    }
    function _lbToggleFavorite() {
        const it = _lbItems()[_lightboxIndex];
        if (!it) return;
        const next = !it.favorite;
        it.favorite = next;   // optimistic — also updates any matching tile in place
        const btn = document.querySelector('[data-testid="ps-lb-fav"]');
        if (btn) btn.classList.toggle('on', next);
        apiFetch('/api/gallery/favorite', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths: [it.path], favorite: next }),
        }).then(r => r.json()).catch(() => null).then(d => {
            if (!d || !d.ok) {
                it.favorite = !next;
                const b2 = document.querySelector('[data-testid="ps-lb-fav"]');
                if (b2) b2.classList.toggle('on', !next);
            }
        });
    }
    // Share the photo currently open in the lightbox → Shared Links app with
    // path pre-filled (same flow as File Station's "Share link…" context action).
    function _lbShareCurrent() {
        const it = _lbItems()[_lightboxIndex];
        if (!it) return;
        if (it.private && window.addNotification) {
            window.addNotification('This photo is private/encrypted — make it public first to share.', 'warning');
            return;
        }
        window.__fmShareCtx = { path: it.path, name: it.name };
        window.openApp('shared-links');
    }
    // Lightbox 🗑 button — moves the current item straight to trash, no confirmation.
    function _lbDeleteCurrent() {
        const it = _lbItems()[_lightboxIndex];
        if (!it) return;
        _lbTrashCurrent();
    }
    // Toggle privacy of the current item. If it leaves the current view's scope
    // (made private while browsing normally, or made public inside Private),
    // drop it from the list like trash does and advance to the next item.
    async function _lbTogglePrivateCurrent() {
        const items = _lbItems();
        const it = items[_lightboxIndex];
        if (!it) return;
        const makePrivate = !it.private;
        try {
            let r = await _psPrivateRequest([it.path], makePrivate);
            if (!r.ok && (r.status === 403 || r.status === 409)) {
                const ok = await _psEnsureSession();
                if (ok) r = await _psPrivateRequest([it.path], makePrivate);
            }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const d = await r.json();
            if (d.failed && d.failed.length) {
                if (window.addNotification) window.addNotification('Failed to update privacy: ' + d.failed[0].error, 'error');
                return;
            }
        } catch (e) {
            if (window.addNotification) window.addNotification('Failed to update privacy: ' + e.message, 'error');
            return;
        }
        it.private = makePrivate;
        _bumpPrivacyCounts(makePrivate ? 1 : -1);
        const idx = _lightboxIndex;
        if (it.private !== H._privateView) {   // item no longer belongs to this view
            if (H._fmCollection) {
                H._fmCollection.files.splice(idx, 1);
            } else {
                const k = H._items.findIndex(x => x.path === it.path);
                if (k >= 0) H._items.splice(k, 1);
                H._total = Math.max(0, H._total - 1);
            }
        }
        if (H._selected.has(it.path)) {   // keep an active multi-select in sync
            H._selected.delete(it.path);
            _updateActionBar();
        }
        if (!_lbItems().length) { _lbClose(); _reloadView(); return; }
        const nextIdx = Math.min(idx, _lbItems().length - 1);
        _lightboxIndex = nextIdx;
        _lbShow(nextIdx);
        if (H._momentsView) {
            _loadMoments();   // the curated feed has its own DOM, refresh it too
        } else {
            const grid = document.getElementById('ps-grid');
            if (grid) { grid.innerHTML = ''; _appendTiles(0); _updateTileSelection(); }
        }
        _renderSidebar();
        if (window.addNotification) window.addNotification(makePrivate ? `"${it.name}" moved to Private` : `"${it.name}" made public`, 'success');
    }
    // Core delete path (no confirmation) — shared by the 🗑 button and swipe-down.
    async function _lbTrashCurrent() {
        const items = _lbItems();
        const it = items[_lightboxIndex];
        if (!it) return;
        try {
            const r = await apiFetch('/api/gallery/trash', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ paths: [it.path] }),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const d = await r.json();
            if (d.failed && d.failed.length) {
                if (window.addNotification) window.addNotification('Delete failed: ' + d.failed[0].error, 'error');
                return;
            }
        } catch (e) {
            if (window.addNotification) window.addNotification('Delete failed: ' + e.message, 'error');
            return;
        }
        const idx = _lightboxIndex;
        if (H._fmCollection) {
            H._fmCollection.files.splice(idx, 1);
        } else {
            const k = H._items.findIndex(x => x.path === it.path);
            if (k >= 0) H._items.splice(k, 1);
            H._total = Math.max(0, H._total - 1);
        }
        if (H._selected.has(it.path)) {   // keep an active multi-select in sync
            H._selected.delete(it.path);
            _updateActionBar();
        }
        if (!_lbItems().length) { _lbClose(); _reloadView(); return; }
        const nextIdx = Math.min(idx, _lbItems().length - 1);
        _lightboxIndex = nextIdx;
        _lbShow(nextIdx);
        if (H._momentsView) {
            _loadMoments();   // the curated feed has its own DOM, refresh it too
        } else {
            const grid = document.getElementById('ps-grid');
            if (grid) { grid.innerHTML = ''; _appendTiles(0); _updateTileSelection(); }
        }
        _renderSidebar();
        if (window.addNotification) window.addNotification(`Moved "${it.name}" to trash`, 'success');
    }
    // renderGallery() reset hooks (#249): drop per-view viewer state without
    // touching the DOM — the caller removes the overlay and the window watcher
    // itself. _lbClearTagsCache keeps the previous renderGallery() behaviour
    // (the tag cache is per page session; the EXIF cache intentionally is not).
    function _lbResetView() {
        _lightboxIndex = -1;
        H._fmCollection = null;
        _lbThumbEls = {};
    }

    function _lbClearTagsCache() { _tagsCache.clear(); }

    return {
        _lbOpen, _lbClose, _lbPrev, _lbNext, _lbDeleteCurrent, _lbDownloadCurrent,
        _lbToggleFavorite, _lbShareCurrent, _lbToggleMeta, _lbResetZoom,
        _lbTogglePrivateCurrent, _stopWinWatcher, _lbResetView, _lbClearTagsCache,
    };
}
