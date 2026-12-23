// EthOS NAS — PhotoStation: Photos ML analysis trigger + progress (#148).
// createAnalysisModule(H) owns the explicit "Analyse" action: POST
// /api/gallery/ml/scan feeds every visible library photo to the Photos ML
// engine (face scan) and starts the sharpness pass; GET /api/gallery/ml/status
// is polled ONLY while an analysis is active. Nothing here runs on open, on
// view switch or after a rescan — analysis is strictly user-initiated (AC1).
// On completion the Faces and Blurry views refresh automatically; engine
// absence (503 engine_unavailable) renders a readable message with Retry.
//
// Loads LAST in _initSubmodules() (after faces.js): it resolves _loadFaces /
// _reloadView lazily through the host so the module order stays flexible.

export function createAnalysisModule(H) {
    const { apiFetch, poll, _active, _psToast, _svgNode } = H;

const ML_POLL_MS = 2000;          // status cadence while an analysis runs
const ENGINE_OFF_MSG = 'The Photos ML engine is not installed or not running. Install it from Package Center to enable face detection and sharpness scoring.';

// ── Start (the only code path that POSTs /ml/scan — AC1) ─────────────────────

async function _psStartAnalysis() {
    if (H._mlRunning) return;                       // idempotent: one pass at a time
    H._mlRunning = true;
    H._mlError = null;
    H._mlWorkSeen = false;
    _mlSyncButton();
    _psMlRender();
    let d = null;
    try {
        const r = await apiFetch('/api/gallery/ml/scan', { method: 'POST' });
        if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            const detail = String((body && body.detail) || '');
            if (r.status === 503 && detail.includes('engine_unavailable')) {
                // Engine package absent/not running — readable message, not a crash.
                H._mlRunning = false;
                H._mlError = ENGINE_OFF_MSG;
                _psMlRender(); _mlSyncButton();
                return;
            }
            if (r.status === 409 && detail.includes('scan_busy')) {
                // A pass is already running (e.g. started elsewhere) — just follow it.
                _psToast('Analysis already running — following its progress', 'info');
            } else {
                throw new Error(detail || `HTTP ${r.status}`);
            }
        } else {
            d = await r.json().catch(() => ({}));
            if ((Number(d && d.fed) || 0) === 0) H._mlWorkSeen = true; // empty library → done fast
            _psToast('Photo analysis started', 'success');
        }
    } catch (e) {
        H._mlRunning = false;
        H._mlError = 'Could not start the analysis: ' + String((e && e.message) || e);
        _psMlRender(); _mlSyncButton();
        return;
    }
    H._mlStatus = null;                             // invalidate the empty-state cache
    _mlStartPolling();
}

// ── Polling (GET /ml/status only while active — AC1/AC2) ─────────────────────

function _mlStartPolling() {
    _mlStopPolling();
    H._mlStopPoll = poll(async () => {
        if (!_active()) { _mlStopPolling(); return; }
        let d;
        try {
            const r = await apiFetch('/api/gallery/ml/status');
            if (!r.ok) return;                      // transient — next tick retries
            d = await r.json();
        } catch (e) { return; }                     // transient network blip
        H._mlStatus = d;
        const faces = d.faces || {};
        const sharp = d.sharpness || {};
        const scanning = !!sharp.scanning || String(faces.state || '') === 'scanning';
        if (scanning) H._mlWorkSeen = true;
        _psMlRender();
        const needs = !!(d.analysis || {}).needs_analysis;
        // Done when nothing is running anymore. `_mlWorkSeen` guards the race
        // where the spawned pass has not flipped its flag yet on the first tick;
        // an empty/fully-analysed library (fed=0 / needs_analysis=false) ends at once.
        if (!scanning && (H._mlWorkSeen || !needs)) {
            _mlFinish();
        }
    }, ML_POLL_MS);
}

function _mlStopPolling() {
    if (typeof H._mlStopPoll === 'function') { H._mlStopPoll(); H._mlStopPoll = null; }
}

function _mlFinish() {
    _mlStopPolling();
    H._mlRunning = false;
    H._mlWorkSeen = false;
    H._mlStatus = null;                             // force a fresh read for empty states
    _psMlRender(); _mlSyncButton();
    _psToast('Photo analysis finished', 'success');
    // Auto-refresh the surfaces the analysis feeds (AC2): Faces reloads its
    // clusters, the Blurry filter re-scores, and the status line/counts catch up.
    if (!_active()) return;
    try {
        if (H._facesView && typeof H._loadFaces === 'function') H._loadFaces();
        else if (H._blurryView && typeof H._reloadView === 'function') H._reloadView();
        if (typeof H._renderSidebar === 'function') H._renderSidebar();
        if (typeof H._updateStatus === 'function') H._updateStatus();
    } catch (e) { /* refresh is best-effort; the data is already persisted */ }
}

// ── One-shot status read for the empty states (read-only, triggers nothing) ──
// Faces/Blurry ask "has this library been analysed yet?" to tell *not analysed*
// apart from *analysed, nothing matches*. The GET is a pure counter snapshot —
// no scan is started (AC1). Cached per window session; invalidated on start/finish.
async function _psMlEnsureStatus() {
    if (H._mlStatus) return H._mlStatus;
    if (H._mlRunning) return null;                  // the poller owns the cache while running
    try {
        const r = await apiFetch('/api/gallery/ml/status');
        if (!r.ok) return null;
        H._mlStatus = await r.json();
        return H._mlStatus;
    } catch (e) { return null; }                    // degrade to the generic hint
}

// ── Progress banner (#ps-ml-progress, rendered by shell.js) ──────────────────

function _pct(done, total) {
    const d = Number(done) || 0, t = Number(total) || 0;
    if (t <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((d / t) * 100)));
}

function _mlBarRow(label, done, total, testid) {
    const t = Number(total) || 0;
    const row = document.createElement('div');
    row.className = 'ps-ml-row';
    const lab = document.createElement('span');
    lab.className = 'ps-ml-label';
    lab.textContent = t > 0 ? `${label} ${done}/${t}` : label;
    const track = document.createElement('span');
    track.className = 'ps-ml-track';
    const fill = document.createElement('span');
    fill.className = 'ps-ml-fill';
    fill.setAttribute('data-testid', testid);
    fill.style.width = `${_pct(done, t)}%`;
    track.appendChild(fill);
    row.append(lab, track);
    return row;
}

function _psMlRender() {
    const host = document.getElementById('ps-ml-progress');
    if (!host) return;
    if (!H._mlRunning && !H._mlError) { host.style.display = 'none'; host.replaceChildren(); return; }
    host.style.display = 'flex';
    if (H._mlError) {
        // Engine missing / start failed — readable message + Retry (AC2).
        const box = document.createElement('div');
        box.className = 'ps-ml-error';
        box.setAttribute('data-testid', 'ps-ml-error');
        box.setAttribute('role', 'alert');
        const msg = document.createElement('span');
        msg.textContent = H._mlError;
        const retry = document.createElement('button');
        retry.className = 'ps-text-btn';
        retry.setAttribute('data-testid', 'ps-ml-retry');
        retry.setAttribute('data-action', '_psStartAnalysis');
        retry.textContent = 'Retry';
        box.append(msg, retry);
        host.replaceChildren(box);
        return;
    }
    const d = H._mlStatus || {};
    const faces = d.faces || {};
    const sharp = d.sharpness || {};
    const card = document.createElement('div');
    card.className = 'ps-ml-card';
    card.setAttribute('data-testid', 'ps-ml-progress-card');
    const head = document.createElement('div');
    head.className = 'ps-ml-head';
    const spin = document.createElement('span');
    spin.className = 'ps-spinner ps-ml-spin';
    const title = document.createElement('b');
    title.textContent = 'Analysing photos…';
    head.append(spin, title);
    card.appendChild(head);
    card.appendChild(_mlBarRow('Faces', faces.processed, faces.total, 'ps-ml-faces-bar'));
    card.appendChild(_mlBarRow('Sharpness', sharp.done, sharp.total, 'ps-ml-sharpness-bar'));
    host.replaceChildren(card);
}

// Keep the toolbar button in sync (label/disabled) without a full shell repaint.
function _mlSyncButton() {
    const btn = document.getElementById('ps-analyse-btn');
    if (!btn) return;
    const label = btn.querySelector('span');
    btn.disabled = !!H._mlRunning;
    btn.classList.toggle('on', !!H._mlRunning);
    if (label) label.textContent = H._mlRunning ? 'Analysing…' : 'Analyse';
}

// Re-apply the running state after a shell repaint (the toolbar is re-rendered
// on every view switch; the next poll tick would fix it within 2 s anyway).
function _psMlResync() {
    if (H._mlRunning || H._mlError) { _mlSyncButton(); _psMlRender(); }
}

    return { _psStartAnalysis, _psMlEnsureStatus, _psMlResync, _mlStopPolling };
}