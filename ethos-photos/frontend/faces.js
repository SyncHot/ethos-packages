// EthOS NAS — PhotoStation: Faces view (#252 — P3-05e, child 5 of 7).
// createFacesModule(H) destructures the static helpers at creation time and
// resolves live state (H._facesView, H._facesClusters, …) through the host
// getters/setters — the same pattern as map.js (#251). It loads AFTER
// lightbox.js: it destructures _lbOpen from the lightbox host at factory-
// creation time (a cluster photo opens the viewer on the member list).

export function createFacesModule(H) {
    const { apiFetch, _active, _renderShell, _svgNode, _token, _baseName,
            _parentPath, _lbOpen, _psToast } = H;

// ── Faces view (Photos ML engine clusters) ───────────────────────────────────
// Clusters come from the core (`GET /api/gallery/faces`), which merges the
// engine's positional cluster ids with the user's persisted names and filters
// private/encrypted/out-of-scope members before anything reaches this UI. The
// engine package may be missing — then the panel degrades to a hint instead of
// an error (same contract as the core endpoint).

function _psNavFaces() {
    if (H._facesView && !H._query) return;
    H._facesView = true;
    H._momentsView = false;
    H._mapView = false;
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

async function _loadFaces() {
    const scroll = document.getElementById('ps-grid-scroll');
    if (!scroll || !H._facesView) return;
    let host = document.getElementById('ps-faces-host');
    if (!host) {
        host = document.createElement('div');
        host.id = 'ps-faces-host';
        const sentinel = document.getElementById('ps-sentinel');
        scroll.insertBefore(host, sentinel || null);
    }
    host.innerHTML = '<div class="ps-loading"><span class="ps-spinner"></span><span>Loading faces…</span></div>';
    // The lightbox navigates this list (cluster members); keep the grid inert.
    H._items = []; H._offset = 0; H._total = 0;
    try {
        const r = await apiFetch('/api/gallery/faces');
        if (!r.ok || !_active() || !H._facesView) return;
        const d = await r.json();
        H._facesEngineOn = !!((d.engine || {}).available);
        H._facesClusters = Array.isArray(d.clusters) ? d.clusters : [];
        await _renderFacesPanel();
    } catch (e) {
        if (_active() && H._facesView) {
            host.replaceChildren(_facesStateNode('ps-faces-error', 'Could not load faces', String((e && e.message) || e)));
        }
    }
}

// Empty/error state for the faces panel (same shape as the map states).
// `withAnalyse` adds the user-initiated Analyse button (#148) — CSP-safe via
// data-action delegation, never an inline handler.
function _facesStateNode(testid, title, body, withAnalyse) {
    const div = document.createElement('div');
    div.className = 'ps-empty';
    div.setAttribute('data-testid', testid);
    const ic = document.createElement('span');
    ic.className = 'ps-empty-ic';
    ic.appendChild(_svgNode('users'));
    const b = document.createElement('b');
    b.textContent = title;
    const sp = document.createElement('span');
    sp.textContent = body;
    div.append(ic, b, sp);
    if (withAnalyse) {
        const btn = document.createElement('button');
        btn.className = 'ps-text-btn ps-empty-cta';
        btn.setAttribute('data-testid', 'ps-faces-analyse-btn');
        btn.setAttribute('data-action', '_psStartAnalysis');
        btn.textContent = 'Analyse photos';
        div.appendChild(btn);
    }
    return div;
}

// One-shot status for the empty-state distinction (#148); null when the core
// is older than the endpoint or unreachable — the caller then shows the
// not-analysed variant, which is the safe default (offers Analyse).
async function _psMlStatusForFaces() {
    if (typeof H._psMlEnsureStatus !== 'function') return null;
    try { return await H._psMlEnsureStatus(); } catch (e) { return null; }
}

async function _renderFacesPanel() {
    const host = document.getElementById('ps-faces-host');
    if (!host || !H._facesView) return;
    if (!H._facesEngineOn) {
        host.replaceChildren(_facesStateNode('ps-faces-engine-off', 'Face detection is off',
            'The Photos ML engine is not installed or not running. Install it from Package Center to group faces automatically.'));
        return;
    }
    if (!H._facesClusters.length) {
        // Distinguish *not analysed yet* from *analysed, no faces found* (#148):
        // the one-shot /ml/status read is a pure counter snapshot — it triggers
        // no scan (AC1). The not-analysed state offers the Analyse button.
        const st = await _psMlStatusForFaces();
        const an = (st && st.analysis) || {};
        const analysed = !!st && an.needs_analysis === false
            && (Number(an.unscored) || 0) === 0;
        if (!analysed) {
            host.replaceChildren(_facesStateNode('ps-faces-unanalysed', 'Library not analysed yet',
                'Run the analysis to detect faces and score sharpness — clusters will appear here afterwards.',
                true));
        } else {
            host.replaceChildren(_facesStateNode('ps-faces-empty', 'No faces found',
                'Every photo has been analysed, but no faces were detected in your library.'));
        }
        return;
    }
    const totalFaces = H._facesClusters.reduce((n, c) => n + (Number(c.faces) || 0), 0);
    const card = document.createElement('div');
    card.className = 'ps-faces-card';
    card.setAttribute('data-testid', 'ps-faces-panel');
    const head = document.createElement('div');
    head.className = 'ps-faces-head';
    const count = document.createElement('span');
    count.className = 'ps-faces-count';
    count.setAttribute('data-testid', 'ps-faces-count');
    count.textContent = `${H._facesClusters.length} people · ${totalFaces} faces`;
    const hint = document.createElement('span');
    hint.className = 'ps-faces-hint';
    hint.textContent = 'Click a photo to browse · click the name to rename';
    head.append(count, hint);
    const grid = document.createElement('div');
    grid.className = 'ps-faces-grid';
    H._facesClusters.forEach((c, i) => grid.appendChild(_faceCard(c, i)));
    card.append(head, grid);
    host.replaceChildren(card);
}

// One cluster card: representative photo + name (inline rename) + photo count.
function _faceCard(c, i) {
    const el = document.createElement('div');
    el.className = 'ps-face-card';
    el.setAttribute('data-testid', `ps-face-${i}`);
    el.title = c.named ? `${c.name} — ${c.size} photo${c.size === 1 ? '' : 's'}` : `Unnamed person — ${c.size} photo${c.size === 1 ? '' : 's'}`;
    el.onclick = () => _facesOpenCluster(c);
    // The core builds the thumb URL (cache-busted); <img> cannot send the JWT
    // header, so append the token like every other thumbnail in this app.
    const img = document.createElement('img');
    img.className = 'ps-face-thumb';
    img.loading = 'lazy';
    img.alt = c.named ? `Photos of ${c.name}` : 'Unnamed face cluster';
    img.src = `${c.thumb}${String(c.thumb).includes('?') ? '&' : '?'}token=${encodeURIComponent(_token())}`;
    img.onerror = () => { img.style.visibility = 'hidden'; };
    const info = document.createElement('div');
    info.className = 'ps-face-info';
    const nameBtn = document.createElement('button');
    nameBtn.className = 'ps-face-name' + (c.named ? '' : ' add');
    nameBtn.setAttribute('data-testid', `ps-face-name-${i}`);
    nameBtn.textContent = c.named ? c.name : 'Name this person';
    nameBtn.title = c.named ? 'Rename' : 'Add a name';
    nameBtn.onclick = (e) => { e.stopPropagation(); _faceStartRename(i, nameBtn); };
    const cnt = document.createElement('span');
    cnt.className = 'ps-face-count';
    cnt.textContent = `${c.size} photo${c.size === 1 ? '' : 's'}`;
    info.append(nameBtn, cnt);
    el.append(img, info);
    return el;
}

// Browse a cluster's photos in the existing lightbox (members are already
// privacy-filtered by the core; synthesize minimal item objects from paths).
function _facesOpenCluster(c) {
    const members = (c.members || []).filter(Boolean);
    if (!members.length) return;
    H._items = members.map(p => ({ path: p, name: _baseName(p), folder: _parentPath(p) }));
    _lbOpen(0);
}

// Inline rename: swap the name button for an input; Enter/blur commits via
// POST /api/gallery/faces/name (empty name removes it — core persists it in
// the user's faces.json and re-matches it after rescans).
function _faceStartRename(i, btn) {
    const c = H._facesClusters[i];
    if (!c || !btn || !btn.isConnected) return;
    const before = c.named ? c.name : '';
    const input = document.createElement('input');
    input.className = 'ps-face-input';
    input.type = 'text';
    input.maxLength = 60;
    input.value = before;
    input.placeholder = 'Person name…';
    input.setAttribute('data-testid', `ps-face-input-${i}`);
    let done = false;
    const commit = async () => {
        if (done) return;
        done = true;
        const name = input.value.trim();
        if (name === before) { _faceCardRefresh(i); return; }   // no change
        try {
            const r = await apiFetch('/api/gallery/faces/name', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cluster_id: c.id, name }),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
            c.name = String(d.name || '');
            c.named = !!c.name;
            _psToast(c.named ? `Named “${c.name}”` : 'Name removed', 'success');
        } catch (e) {
            _psToast('Could not save the name: ' + String((e && e.message) || e), 'error');
        }
        _faceCardRefresh(i);
    };
    input.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape') { done = true; _faceCardRefresh(i); }
    };
    input.onblur = () => { commit(); };
    btn.replaceWith(input);
    input.focus();
    input.select();
}

// Re-render one card in place (keeps the panel scroll position).
function _faceCardRefresh(i) {
    const c = H._facesClusters[i];
    if (!c) return;
    const old = document.querySelector(`[data-testid="ps-face-${i}"]`);
    if (old && old.isConnected) old.replaceWith(_faceCard(c, i));
}

    return { _psNavFaces, _loadFaces };
}