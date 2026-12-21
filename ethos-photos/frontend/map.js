// EthOS NAS — PhotoStation: geo map view (#251 — P3-05d, child 4 of 7).
// createMapModule(H) destructures the static helpers at creation time and
// resolves live state (H._mapView, H._mapItems, …) through the host
// getters/setters — the same pattern as grid.js (#250). It loads AFTER
// lightbox.js: it destructures _lbOpen from the lightbox host at factory
// creation time (a marker click opens the viewer on the geo list).

export function createMapModule(H) {
    const { apiFetch, _active, _renderShell, _svg, _fmtDate, _svgNode,
            _lbOpen } = H;

// ── Map view (F-10e): geo-tagged photos on a world map ───────────────────────
// The EthOS CSP is ``img-src 'self' data: blob:``, so remote tile servers are
// out; this is the documented v1 fallback — an equirectangular canvas plot of
// the markers over a graticule background. Data comes from /api/gallery/geo
// (core-scoped, private/encrypted items never included). Clicking a marker
// opens the photo in the lightbox, which navigates the geo list.

function _psNavMap() {
    if (H._mapView && !H._query) return;
    H._mapView = true;
    H._momentsView = false;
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

async function _loadMap() {
    const scroll = document.getElementById('ps-grid-scroll');
    if (!scroll || !H._mapView) return;
    let host = document.getElementById('ps-map-host');
    if (!host) {
        host = document.createElement('div');
        host.id = 'ps-map-host';
        const sentinel = document.getElementById('ps-sentinel');
        scroll.insertBefore(host, sentinel || null);
    }
    host.innerHTML = '<div class="ps-loading"><span class="ps-spinner"></span><span>Loading map…</span></div>';
    // The lightbox navigates this list; keep the paged grid inert while open.
    H._items = []; H._offset = 0; H._total = 0;
    try {
        const r = await apiFetch('/api/gallery/geo?limit=2000');
        if (!r.ok || !_active() || !H._mapView) return;
        const d = await r.json();
        H._mapItems = (d.items || []).filter(it => it.lat != null && it.lon != null);
        H._mapTotal = Number(d.total) || H._mapItems.length;
        _renderMapPanel();
    } catch (e) {
        if (_active() && H._mapView) {
            host.replaceChildren(_mapStateNode('ps-map-error', 'Could not load map', e.message));
        }
    }
}


function _mapStateNode(testid, title, body) {
    const div = document.createElement('div');
    div.className = 'ps-empty';
    div.setAttribute('data-testid', testid);
    const ic = document.createElement('span');
    ic.className = 'ps-empty-ic';
    ic.appendChild(_svgNode('mapPin'));
    const b = document.createElement('b');
    b.textContent = title;
    const sp = document.createElement('span');
    sp.textContent = body;
    div.append(ic, b, sp);
    return div;
}

function _renderMapPanel() {
    const host = document.getElementById('ps-map-host');
    if (!host || !H._mapView) return;
    if (!H._mapItems.length) {
        host.replaceChildren(_mapStateNode('ps-map-empty', 'No geo-tagged photos',
            'Photos whose EXIF data carries a GPS location will appear here after the next library scan.'));
        return;
    }
    const shown = H._mapItems.length;
    const card = document.createElement('div');
    card.className = 'ps-map-card';
    card.setAttribute('data-testid', 'ps-map-panel');
    const head = document.createElement('div');
    head.className = 'ps-map-head';
    const count = document.createElement('span');
    count.className = 'ps-map-count';
    count.setAttribute('data-testid', 'ps-map-count');
    count.textContent = `${shown} geo-tagged photo${shown === 1 ? '' : 's'}${H._mapTotal > shown ? ` of ${H._mapTotal}` : ''}`;
    const hint = document.createElement('span');
    hint.className = 'ps-map-hint';
    hint.textContent = 'Click a marker to open the photo';
    head.append(count, hint);
    const wrapEl = document.createElement('div');
    wrapEl.className = 'ps-map-wrap';
    wrapEl.setAttribute('data-testid', 'ps-map-wrap');
    const canvas = document.createElement('canvas');
    canvas.id = 'ps-map-canvas';
    canvas.setAttribute('data-testid', 'ps-map-canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Map of geo-tagged photos');
    const tip = document.createElement('div');
    tip.id = 'ps-map-tip';
    tip.className = 'ps-map-tip';
    tip.style.display = 'none';
    wrapEl.append(canvas, tip);
    card.append(head, wrapEl);
    host.replaceChildren(card);
    _mapBindCanvas();
}

function _mapColors() {
    const cs = getComputedStyle(document.querySelector('.ps-app') || document.body);
    const v = (name, fb) => (cs.getPropertyValue(name) || '').trim() || fb;
    return {
        bg: v('--surface-1', '#12161f'),
        grid: v('--border', 'rgba(148,163,184,.18)'),
        marker: v('--accent', '#3b82f6'),
        ring: v('--surface-0', '#0b0e14'),
        text: v('--text-3', '#8b95a5'),
    };
}

function _mapNiceStep(span) {
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 45, 90];
    for (const s of steps) if (span / s <= 8) return s;
    return 90;
}

function _mapDraw(canvas) {
    const wrap = canvas.parentElement;
    if (!wrap || !H._mapView) return;
    const w = Math.max(300, wrap.clientWidth - 20 || 640);
    const h = Math.round(Math.min(560, Math.max(300, w * 0.5)));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const C = _mapColors();
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);

    const items = H._mapItems;
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const it of items) {
        if (it.lat < minLat) minLat = it.lat;
        if (it.lat > maxLat) maxLat = it.lat;
        if (it.lon < minLon) minLon = it.lon;
        if (it.lon > maxLon) maxLon = it.lon;
    }
    // Pad degenerate spans so a single photo does not blow the projection up.
    const padLat = Math.max((maxLat - minLat) * 0.12, 0.25);
    const padLon = Math.max((maxLon - minLon) * 0.12, 0.25);
    minLat = Math.max(minLat - padLat, -85); maxLat = Math.min(maxLat + padLat, 85);
    minLon = Math.max(minLon - padLon, -180); maxLon = Math.min(maxLon + padLon, 180);

    const m = 26;   // margin for the graticule labels
    const px = lon => m + (lon - minLon) / ((maxLon - minLon) || 1) * (w - 2 * m);
    const py = lat => m + (maxLat - lat) / ((maxLat - minLat) || 1) * (h - 2 * m);

    // Graticule + degree labels — the only "geography" without remote tiles.
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace,SFMono-Regular,Menlo,monospace';
    ctx.fillStyle = C.text;
    const latStep = _mapNiceStep(maxLat - minLat);
    for (let la = Math.ceil(minLat / latStep) * latStep; la <= maxLat + 1e-9; la += latStep) {
        const y = py(la);
        ctx.beginPath(); ctx.moveTo(m, y); ctx.lineTo(w - m, y); ctx.stroke();
        ctx.fillText(`${la.toFixed(latStep < 1 ? 1 : 0)}°`, 4, Math.max(y - 3, 10));
    }
    const lonStep = _mapNiceStep(maxLon - minLon);
    for (let lo = Math.ceil(minLon / lonStep) * lonStep; lo <= maxLon + 1e-9; lo += lonStep) {
        const x = px(lo);
        ctx.beginPath(); ctx.moveTo(x, m); ctx.lineTo(x, h - m); ctx.stroke();
        ctx.fillText(`${lo.toFixed(lonStep < 1 ? 1 : 0)}°`, Math.min(x + 3, w - 26), h - 8);
    }

    // Markers; hit-test list kept in CSS px for click/hover.
    const pts = [];
    items.forEach((it, i) => {
        const x = px(it.lon), y = py(it.lat);
        pts.push({ x, y, i });
        const hov = i === H._mapHoverIdx;
        ctx.beginPath();
        ctx.arc(x, y, hov ? 6.5 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = C.marker;
        ctx.globalAlpha = hov ? 1 : 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = hov ? 2 : 1.4;
        ctx.strokeStyle = C.ring;
        ctx.stroke();
    });
    canvas._mapPts = pts;
}

function _mapHit(canvas, ev) {
    const r = canvas.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = -1, bestD = 14 * 14;
    for (const p of (canvas._mapPts || [])) {
        const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
        if (d < bestD) { bestD = d; best = p.i; }
    }
    return best;
}

function _mapOnClick(ev) {
    const canvas = ev.currentTarget;
    const i = _mapHit(canvas, ev);
    if (i < 0 || !H._mapItems[i]) return;
    H._items = H._mapItems.slice();   // lightbox navigates the geo list
    _lbOpen(i);
}

function _mapOnMove(ev) {
    const canvas = ev.currentTarget;
    const i = _mapHit(canvas, ev);
    const tip = document.getElementById('ps-map-tip');
    if (i !== H._mapHoverIdx) {
        H._mapHoverIdx = i;
        _mapDraw(canvas);
    }
    if (!tip) return;
    if (i < 0) { tip.style.display = 'none'; canvas.style.cursor = 'default'; return; }
    canvas.style.cursor = 'pointer';
    const it = H._mapItems[i];
    const p = (canvas._mapPts || []).find(q => q.i === i);
    if (!p) return;
    const b = document.createElement('b');
    b.textContent = it.name;
    tip.replaceChildren(b);
    if (it.taken) {
        const s = document.createElement('span');
        s.textContent = _fmtDate(it.taken);
        tip.appendChild(s);
    }
    tip.style.display = 'flex';
    // +10: the canvas sits inside .ps-map-wrap's 10px padding; the tip is
    // absolutely positioned against the wrap. Flip below near the top edge.
    const wrapW = canvas.parentElement ? canvas.parentElement.clientWidth : 400;
    tip.classList.toggle('below', p.y < 70);
    tip.style.left = Math.min(Math.max(p.x + 10, 85), Math.max(wrapW - 85, 85)) + 'px';
    tip.style.top = (p.y + 10) + 'px';
}

function _mapOnLeave() {
    const canvas = document.getElementById('ps-map-canvas');
    const tip = document.getElementById('ps-map-tip');
    if (tip) tip.style.display = 'none';
    if (canvas && H._mapHoverIdx !== -1) { H._mapHoverIdx = -1; _mapDraw(canvas); }
}

function _mapBindCanvas() {
    const canvas = document.getElementById('ps-map-canvas');
    if (!canvas) return;
    _mapDraw(canvas);
    canvas.addEventListener('click', _mapOnClick);
    canvas.addEventListener('mousemove', _mapOnMove);
    canvas.addEventListener('mouseleave', _mapOnLeave);
    // Window resize + EthOS light/dark toggle (class on <html>) both need an
    // explicit re-draw — canvas pixels do not follow CSS variables by them-
    // selves. Old listeners were dropped at the top of _renderShell().
    H._mapResizeFn = () => { if (H._mapView) _mapDraw(canvas); };
    window.addEventListener('resize', H._mapResizeFn);
    H._mapThemeObs = new MutationObserver(() => {
        if (H._mapView && document.getElementById('ps-map-canvas')) _mapDraw(canvas);
    });
    H._mapThemeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

    return { _psNavMap, _loadMap };
}
