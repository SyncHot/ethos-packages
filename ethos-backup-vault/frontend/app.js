// EthOS NAS — Backup Vault (Package Center app, ethos-packages#249)
// Receiver side for backups sent by another EthOS: index the generations a
// backup-manager/replication run delivered into a vault directory, quick-verify
// them and restore a chosen generation into a folder under /mnt or /media.
// Backend: this package's own service (server/main.py) through the authenticated
// package proxy: /api/packages/ethos-backup-vault/proxy/api/vault/…
//
// Native-module shim: the module is loaded as a blob, so everything it needs
// comes from `ctx` (the loader passes it to render()). Self-contained: no
// relative imports, inline styles, own --bv-* tokens (light + :root.dark).

let _ctx = null;
let _view = 'generations';          // generations | history | settings
let _listing = { configured: false, generations: [], error: '' };
let _history = [];
let _settings = { vault_dir: '' };
let _loadError = null;
let _busy = false;

// ── Helpers ──────────────────────────────────────────────────────────────────

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function api(path, options) {
    const suffix = 'api/vault/' + String(path || '').replace(/^\/+/, '');
    return _ctx.apiFetch(`/api/packages/${_ctx.pkg.id}/proxy/${suffix}`, options);
}

async function readError(resp) {
    try {
        const data = await resp.clone().json();
        if (data && data.error) return String(data.error);
        if (data && data.detail) return String(data.detail);
    } catch (_) { /* fall through */ }
    return `HTTP ${resp.status}`;
}

function toast(message, kind = 'info') {
    try { _ctx.notifications.toast(String(message), kind); } catch (_) { /* window closing */ }
}

function log(level, message, detail) {
    try { _ctx.log(level, message, detail); } catch (_) { /* older cores */ }
}

function fmtBytes(bytes) {
    if (bytes === null || bytes === undefined || bytes === '') return '—';
    const n = Number(bytes);
    if (!Number.isFinite(n)) return '—';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let value = n;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
    return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function fmtDateTime(iso) {
    if (!iso) return '—';
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        return d.toLocaleString();
    } catch (_) { return String(iso); }
}

function statusPill(status, detail) {
    const title = detail ? ` title="${escapeHtml(detail)}"` : '';
    if (status === 'complete') return `<span class="bv-pill bv-pill-ok" data-testid="bv-status-complete"${title}>complete</span>`;
    if (status === 'incomplete') return `<span class="bv-pill bv-pill-warn" data-testid="bv-status-incomplete"${title}>incomplete</span>`;
    return `<span class="bv-pill bv-pill-error" data-testid="bv-status-corrupt"${title}>corrupt</span>`;
}

function opPill(status) {
    if (status === 'ok') return '<span class="bv-pill bv-pill-ok">ok</span>';
    if (status === 'differs') return '<span class="bv-pill bv-pill-warn">differs</span>';
    return `<span class="bv-pill bv-pill-error">${escapeHtml(status || 'error')}</span>`;
}

// ── Styles (own --bv-* tokens; values map 1:1 from the EthOS host palette) ──

const STYLES = `
<style>
.bv-root {
    color-scheme: light;
    --bv-bg: #f5f6f7;
    --bv-side-bg: #eef0f2;
    --bv-surface-0: #ffffff;
    --bv-surface-1: #f4f5f7;
    --bv-surface-2: #e8eaed;
    --bv-text: #1f2430;
    --bv-muted: #5b6472;
    --bv-border: #e3e5e8;
    --bv-accent: #2563eb;
    --bv-accent-soft: rgba(37, 99, 235, 0.10);
    --bv-accent-contrast: #ffffff;
    --bv-red: #b91c1c;
    --bv-red-soft: rgba(239, 68, 68, 0.08);
    --bv-red-border: rgba(239, 68, 68, 0.35);
    --bv-green: #15803d;
    --bv-green-soft: rgba(21, 128, 61, 0.12);
    --bv-green-border: rgba(21, 128, 61, 0.35);
    --bv-amber: #b45309;
    --bv-amber-soft: rgba(180, 83, 9, 0.10);
    --bv-amber-border: rgba(180, 83, 9, 0.35);
    --bv-hover: rgba(15, 23, 42, 0.06);
    --bv-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
    container-type: inline-size;
    display: flex; height: 100%; overflow: hidden;
    background: var(--bv-bg); color: var(--bv-text);
    font-size: 13px; line-height: 1.45;
}
:root.dark .bv-root {
    color-scheme: dark;
    --bv-bg: #0a0f1e;
    --bv-side-bg: #0d1424;
    --bv-surface-0: #111827;
    --bv-surface-1: #1a2332;
    --bv-surface-2: #243044;
    --bv-text: #e2e8f0;
    --bv-muted: #8b98a9;
    --bv-border: #2c3a52;
    --bv-accent-soft: rgba(59, 130, 246, 0.16);
    --bv-red-soft: rgba(239, 68, 68, 0.14);
    --bv-green-soft: rgba(21, 128, 61, 0.20);
    --bv-amber-soft: rgba(180, 83, 9, 0.18);
    --bv-hover: rgba(226, 232, 240, 0.07);
    --bv-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
}
.bv-root * { box-sizing: border-box; }
.bv-root [hidden] { display: none !important; }
.bv-root button, .bv-root input, .bv-root select { font-family: inherit; }
.bv-root { padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }

/* Rail — 218 px, text-only nav (package-ui contract) */
.bv-side {
    flex: none; width: 218px; display: flex; flex-direction: column; gap: 16px;
    padding: 20px 14px; border-right: 1px solid var(--bv-border);
    background: var(--bv-side-bg); overflow-y: auto;
}
.bv-brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; }
.bv-brand-icon { font-size: 26px; line-height: 1; }
.bv-brand strong { display: block; font-size: 14px; letter-spacing: -0.01em; }
.bv-brand small { display: block; color: var(--bv-muted); font-size: 10px; }
.bv-nav { display: flex; flex-direction: column; gap: 2px; }
.bv-nav-item {
    display: block; width: 100%; padding: 9px 11px; border: 0; border-radius: 9px;
    background: transparent; color: var(--bv-muted); font-size: 12px; font-weight: 600;
    text-align: left; cursor: pointer;
}
.bv-nav-item:hover { background: var(--bv-hover); color: var(--bv-text); }
.bv-nav-item.is-active { background: var(--bv-accent-soft); color: var(--bv-text); }
.bv-nav-item:focus-visible { outline: 2px solid var(--bv-accent); outline-offset: 1px; }
.bv-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding: 0 8px; }
.bv-side-note { color: var(--bv-muted); font-size: 10px; line-height: 1.6; }
.bv-pill { align-self: flex-start; padding: 5px 10px; border-radius: 999px; font-size: 10px; font-weight: 700; border: 1px solid var(--bv-border); white-space: nowrap; display: inline-block; }
.bv-pill.ready { color: var(--bv-green); border-color: var(--bv-green-border); background: var(--bv-green-soft); }
.bv-pill.starting { color: var(--bv-amber); border-color: var(--bv-amber-border); background: var(--bv-amber-soft); }
.bv-pill.offline { color: var(--bv-red); border-color: var(--bv-red-border); background: var(--bv-red-soft); }
.bv-pill-ok { color: var(--bv-green); border-color: var(--bv-green-border); background: var(--bv-green-soft); }
.bv-pill-warn { color: var(--bv-amber); border-color: var(--bv-amber-border); background: var(--bv-amber-soft); }
.bv-pill-error { color: var(--bv-red); border-color: var(--bv-red-border); background: var(--bv-red-soft); }

/* Main */
.bv-main { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 28px 32px; }
.bv-main h1 { margin: 0; font-size: clamp(22px, 3.4vw, 30px); letter-spacing: -0.02em; }
.bv-page-sub { margin: 4px 0 0; color: var(--bv-muted); font-size: 12px; line-height: 1.5; }
.bv-status { min-height: 18px; margin: 12px 0 0; color: var(--bv-accent); font-size: 12px; font-weight: 600; }
.bv-status.error { color: var(--bv-red); }
.bv-view { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }

.bv-panel { background: var(--bv-surface-0); border: 1px solid var(--bv-border); border-radius: 15px; box-shadow: var(--bv-shadow); padding: 17px 18px; }
.bv-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.bv-tile { background: var(--bv-surface-1); border: 1px solid var(--bv-border); border-radius: 12px; padding: 12px 14px; }
.bv-tile-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--bv-muted); font-weight: 700; }
.bv-tile-value { font-size: 20px; font-weight: 650; margin-top: 2px; }

.bv-table { width: 100%; border-collapse: collapse; }
.bv-table th { text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--bv-muted); padding: 9px 12px; border-bottom: 1px solid var(--bv-border); font-weight: 700; }
.bv-table td { padding: 10px 12px; border-bottom: 1px solid var(--bv-border); vertical-align: middle; font-size: 11px; }
.bv-table tr:last-child td { border-bottom: none; }
.bv-gen-name { font-weight: 650; font-family: ui-monospace, monospace; font-size: 12px; }
.bv-gen-set { color: var(--bv-muted); font-size: 11px; word-break: break-all; }
.bv-actions { display: flex; gap: 6px; flex-wrap: wrap; }

.bv-btn {
    appearance: none; border: 1px solid var(--bv-border); background: var(--bv-surface-0);
    color: var(--bv-text); border-radius: 8px; padding: 7px 12px; font-size: 13px;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
}
.bv-btn:hover { background: var(--bv-hover); }
.bv-btn:focus-visible { outline: 2px solid var(--bv-accent); outline-offset: 2px; }
.bv-btn.primary { background: var(--bv-accent); border-color: var(--bv-accent); color: var(--bv-accent-contrast); }
.bv-btn.primary:hover { filter: brightness(1.08); }
.bv-btn.danger { color: var(--bv-red); border-color: var(--bv-red-border); background: var(--bv-surface-0); }
.bv-btn.danger:hover { background: var(--bv-red-soft); }
.bv-btn.small { padding: 4px 9px; font-size: 12px; border-radius: 7px; }
.bv-btn:disabled { opacity: 0.55; cursor: default; }

.bv-empty, .bv-error { padding: 40px 20px; text-align: center; color: var(--bv-muted); }
.bv-empty-icon { font-size: 34px; margin-bottom: 8px; }
.bv-empty h3, .bv-error h3 { margin: 0 0 6px; color: var(--bv-text); font-size: 15px; }
.bv-error { color: var(--bv-red); }
:root.dark .bv-error { color: var(--bv-red); }

.bv-field { margin-bottom: 10px; }
.bv-field label { display: block; font-size: 12px; color: var(--bv-muted); margin-bottom: 4px; }
.bv-field input[type="text"], .bv-field select {
    width: 100%; padding: 8px 10px; font-size: 13px; border-radius: 8px;
    border: 1px solid var(--bv-border); background: var(--bv-surface-1); color: var(--bv-text);
    font-family: ui-monospace, monospace;
}
.bv-field .bv-hint { font-size: 11px; color: var(--bv-muted); margin-top: 3px; }
.bv-form-row { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; }
.bv-form-row .bv-field { flex: 1; min-width: 240px; margin-bottom: 0; }

@container (max-width: 780px) {
    .bv-root { flex-direction: column; }
    .bv-side { width: 100%; flex-direction: row; align-items: center; border-right: 0; border-bottom: 1px solid var(--bv-border); padding: 10px 14px; overflow-x: auto; }
    .bv-nav { flex-direction: row; }
    .bv-nav-item { white-space: nowrap; min-height: 32px; display: flex; align-items: center; }
    .bv-side-foot { margin-top: 0; margin-left: auto; }
    .bv-side-note { display: none; }
    .bv-main { padding: 16px; }
    .bv-tiles { grid-template-columns: 1fr 1fr; }
    .bv-table thead { display: none; }
    .bv-table, .bv-table tbody, .bv-table tr, .bv-table td { display: block; width: 100%; }
    .bv-table tr.bv-gen-row { border-bottom: 1px solid var(--bv-border); padding: 8px 0; }
    .bv-table td { border-bottom: none; padding: 4px 12px 4px 110px; position: relative; text-align: left; }
    .bv-table td::before {
        content: attr(data-label);
        position: absolute;
        left: 12px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--bv-muted);
        font-weight: 700;
    }
}
@media (max-height: 500px) {
    .bv-root { flex-direction: column; }
    .bv-side { width: 100%; flex-direction: row; align-items: center; border-right: 0; border-bottom: 1px solid var(--bv-border); padding: 10px 14px; }
    .bv-nav { flex-direction: row; }
    .bv-side-foot { margin-top: 0; margin-left: auto; }
}
@media (hover: none) {
    .bv-btn, .bv-nav-item { min-height: 44px; }
    .bv-btn.small { min-height: 32px; }
}
@media (prefers-reduced-motion: no-preference) {
    .bv-pill.starting { animation: bv-pulse 1.4s ease-in-out infinite; }
    @keyframes bv-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
}
</style>`;

// ── Shell rendering ──────────────────────────────────────────────────────────

const VIEWS = {
    generations: ['Generations', 'Backup generations found in the vault directory.'],
    history: ['History', 'Verify and restore operations, newest first.'],
    settings: ['Settings', 'The vault directory backup-manager on the source NAS writes to.'],
};

function shellHtml() {
    const nav = Object.entries(VIEWS).map(([id, view]) =>
        `<button class="bv-nav-item${id === _view ? ' is-active' : ''}" type="button" data-view="${id}" data-testid="bv-nav-${id}">${escapeHtml(view[0])}</button>`).join('');
    return `
<div class="bv-root" data-testid="bv-shell">
  <aside class="bv-side">
    <div class="bv-brand"><span class="bv-brand-icon">🗄️</span><span><strong>Backup Vault</strong><small>EthOS package</small></span></div>
    <nav class="bv-nav" aria-label="Backup Vault sections">${nav}</nav>
    <div class="bv-side-foot">
      <span class="bv-pill starting" id="bv-status-pill" data-testid="bv-status-pill">starting</span>
      <span class="bv-side-note">Generations delivered by another EthOS — verify, then restore into /mnt or /media.</span>
    </div>
  </aside>
  <main class="bv-main">
    <h1>${escapeHtml(VIEWS[_view][0])}</h1>
    <p class="bv-page-sub">${escapeHtml(VIEWS[_view][1])}</p>
    <p class="bv-status" role="status" id="bv-status-line" data-testid="bv-status-line"></p>
    <div class="bv-view" id="bv-body" data-testid="bv-body"></div>
  </main>
</div>`;
}

function setStatus(text, kind = '') {
    const el = document.getElementById('bv-status-line');
    if (el) { el.textContent = String(text || ''); el.className = `bv-status ${kind}`.trim(); }
    const pill = document.getElementById('bv-status-pill');
    if (pill) {
        pill.className = 'bv-pill ' + (_loadError ? 'offline' : (_busy ? 'starting' : 'ready'));
        pill.textContent = _loadError ? 'offline' : (_busy ? 'working…' : 'ready');
        pill.setAttribute('data-testid', 'bv-status-pill');
    }
}

function renderBody() {
    const body = document.getElementById('bv-body');
    if (!body) return;
    if (_loadError) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- every dynamic value passes through escapeHtml()
        body.innerHTML = `
<div class="bv-panel bv-error" data-testid="bv-error">
  <h3>Could not load the vault</h3>
  <p>${escapeHtml(_loadError)}</p>
  <p style="margin-top:10px"><button type="button" class="bv-btn" data-action="refresh">Try again</button></p>
</div>`;
        return;
    }
    if (_view === 'settings') { renderSettings(body); return; }
    if (_view === 'history') { renderHistory(body); return; }
    renderGenerations(body);
}

function renderGenerations(body) {
    if (!_listing.configured) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- static markup only
        body.innerHTML = `
<div class="bv-panel bv-empty" data-testid="bv-empty">
  <div class="bv-empty-icon">🗄️</div>
  <h3>No vault directory configured</h3>
  <p>Point the vault at the folder backup-manager on the source NAS writes to (for example <strong>/mnt/backups</strong>).</p>
  <p style="margin-top:12px"><button type="button" class="bv-btn primary" data-action="goto-settings">Open settings</button></p>
</div>`;
        return;
    }
    if (_listing.error) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- error escaped via escapeHtml()
        body.innerHTML = `
<div class="bv-panel bv-error" data-testid="bv-error">
  <h3>Vault directory unavailable</h3>
  <p>${escapeHtml(_listing.error)}</p>
  <p style="margin-top:10px"><button type="button" class="bv-btn" data-action="goto-settings">Change it in settings</button></p>
</div>`;
        return;
    }
    const gens = _listing.generations || [];
    if (!gens.length) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- static markup only
        body.innerHTML = `
<div class="bv-panel bv-empty" data-testid="bv-empty">
  <div class="bv-empty-icon">📭</div>
  <h3>No generations yet</h3>
  <p>Nothing has been delivered into <strong>${escapeHtml(_settings.vault_dir)}</strong> yet. Generations appear here as soon as a backup run on the source NAS finishes.</p>
</div>`;
        return;
    }
    const complete = gens.filter((g) => g.status === 'complete').length;
    const broken = gens.length - complete;
    const bytes = gens.reduce((sum, g) => sum + (Number(g.size_bytes) || 0), 0);
    const rows = gens.map(genRowHtml).join('');
    // pi-lens-ignore: ast-grep:no-inner-html-js -- genRowHtml escapes every dynamic field
    body.innerHTML = `
<div class="bv-tiles" data-testid="bv-tiles">
  <div class="bv-tile"><div class="bv-tile-label">Generations</div><div class="bv-tile-value">${gens.length}</div></div>
  <div class="bv-tile"><div class="bv-tile-label">Complete</div><div class="bv-tile-value">${complete}</div></div>
  <div class="bv-tile"><div class="bv-tile-label">Incomplete / corrupt</div><div class="bv-tile-value">${broken}</div></div>
  <div class="bv-tile"><div class="bv-tile-label">Total size</div><div class="bv-tile-value">${escapeHtml(fmtBytes(bytes))}</div></div>
</div>
<div class="bv-panel" data-testid="bv-gen-list" style="padding:0;overflow:hidden">
  <table class="bv-table">
    <thead><tr><th>Generation</th><th>Set</th><th>Created</th><th>Size</th><th>Files</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>`;
}

function genRowHtml(gen) {
    const restorable = gen.status === 'complete' && gen.restorable;
    return `
<tr class="bv-gen-row" data-gen-id="${escapeHtml(gen.id)}">
  <td data-label="Generation"><span class="bv-gen-name" data-testid="bv-gen-name">${escapeHtml(gen.generation)}</span></td>
  <td data-label="Set"><span class="bv-gen-set">${escapeHtml(gen.set)}</span></td>
  <td data-label="Created">${escapeHtml(fmtDateTime(gen.created_at))}</td>
  <td data-label="Size">${escapeHtml(fmtBytes(gen.size_bytes))}</td>
  <td data-label="Files">${gen.files_total === null || gen.files_total === undefined ? '—' : escapeHtml(String(gen.files_total))}</td>
  <td data-label="Status">${statusPill(gen.status, gen.detail)}</td>
  <td class="bv-cell-actions" data-label="Actions">
    <div class="bv-actions">
      <button type="button" class="bv-btn small" data-action="verify" data-testid="bv-verify">Verify</button>
      <button type="button" class="bv-btn small primary" data-action="restore" ${restorable ? '' : 'disabled'} data-testid="bv-restore">Restore…</button>
    </div>
  </td>
</tr>`;
}

function renderHistory(body) {
    if (!_history.length) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- static markup only
        body.innerHTML = `
<div class="bv-panel bv-empty" data-testid="bv-empty">
  <div class="bv-empty-icon">🕘</div>
  <h3>No operations yet</h3>
  <p>Verify and restore results are recorded here.</p>
</div>`;
        return;
    }
    const rows = _history.map((op) => `
<tr>
  <td data-label="Result">${opPill(op.status)}</td>
  <td data-label="Operation"><span class="bv-gen-name">${escapeHtml(op.op || '')}</span></td>
  <td data-label="Generation"><span class="bv-gen-set">${escapeHtml(op.generation || '')}</span></td>
  <td data-label="When">${escapeHtml(fmtDateTime(op.at))}</td>
  <td data-label="Duration">${op.duration_s === null || op.duration_s === undefined ? '—' : escapeHtml(`${op.duration_s}s`)}</td>
  <td data-label="Detail" class="bv-gen-set">${escapeHtml(op.detail || '')}</td>
</tr>`).join('');
    // pi-lens-ignore: ast-grep:no-inner-html-js -- rows escape every dynamic field
    body.innerHTML = `
<div class="bv-panel" data-testid="bv-history" style="padding:0;overflow:hidden">
  <table class="bv-table">
    <thead><tr><th>Result</th><th>Operation</th><th>Generation</th><th>When</th><th>Duration</th><th>Detail</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>`;
}

function renderSettings(body) {
    // pi-lens-ignore: ast-grep:no-inner-html-js -- vault_dir escaped via escapeHtml()
    body.innerHTML = `
<div class="bv-panel" data-testid="bv-settings">
  <div class="bv-form-row">
    <div class="bv-field">
      <label for="bv-vault-input">Vault directory</label>
      <input type="text" id="bv-vault-input" value="${escapeHtml(_settings.vault_dir || '')}" placeholder="/mnt/backups" data-testid="bv-vault-input">
      <div class="bv-hint">Must be inside /mnt or /media. This is the destination backup-manager writes generations to on this NAS.</div>
    </div>
    <button type="button" class="bv-btn" id="bv-pick-btn" data-action="pick-folder" data-testid="bv-pick-folder">Browse…</button>
    <button type="button" class="bv-btn primary" data-action="save-settings" data-testid="bv-save-settings">Save</button>
  </div>
</div>`;
}

// ── Data loading ─────────────────────────────────────────────────────────────

async function loadAll() {
    _busy = true;
    setStatus('Loading…');
    try {
        const [settingsResp, listingResp] = await Promise.all([api('settings'), api('generations')]);
        if (!settingsResp.ok) throw new Error(await readError(settingsResp));
        if (!listingResp.ok) throw new Error(await readError(listingResp));
        _settings = await settingsResp.json();
        _listing = await listingResp.json();
        _loadError = null;
    } catch (err) {
        _loadError = err.message || String(err);
        log('error', 'vault load failed', _loadError);
    } finally {
        _busy = false;
    }
    renderBody();
    setStatus(_loadError ? _loadError : '', _loadError ? 'error' : '');
}

async function loadHistory() {
    try {
        const resp = await api('history?limit=50');
        if (!resp.ok) throw new Error(await readError(resp));
        const data = await resp.json();
        _history = data.history || [];
        _loadError = null;
    } catch (err) {
        _loadError = err.message || String(err);
    }
    renderBody();
    setStatus(_loadError ? _loadError : '', _loadError ? 'error' : '');
}

// ── Actions ──────────────────────────────────────────────────────────────────

async function saveSettings() {
    const input = document.getElementById('bv-vault-input');
    const value = input ? input.value.trim() : '';
    if (!value) { toast('Enter the vault directory first.', 'warning'); return; }
    _busy = true; setStatus('Saving…'); renderBody();
    try {
        const resp = await api('settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vault_dir: value }),
        });
        if (!resp.ok) throw new Error(await readError(resp));
        _settings = await resp.json();
        toast('Vault directory saved.', 'success');
        log('info', 'vault directory updated');
        await loadAll();
    } catch (err) {
        _busy = false;
        toast(`Could not save: ${err.message || err}`, 'error');
        setStatus(String(err.message || err), 'error');
    }
}

async function pickFolder() {
    const input = document.getElementById('bv-vault-input');
    try {
        if (typeof _ctx.pickFolder === 'function') {
            const picked = await _ctx.pickFolder({ roots: ['/mnt', '/media'], startPath: (_settings.vault_dir || '/mnt'), acceptLabel: 'Vault directory' });
            if (picked && input) input.value = String(picked);
            return;
        }
    } catch (_) { /* older cores — typed input stays the fallback */ }
    toast('Folder picker unavailable — type the path instead.', 'info');
}

async function verifyGeneration(genId) {
    _busy = true; setStatus(`Verifying ${genId}…`);
    try {
        const resp = await api(`generations/${encodeURIComponent(genId)}/verify`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
        });
        const result = await resp.json();
        if (result.status === 'ok') {
            toast(`Verify ok: ${result.detail || 'matches the manifest'}.`, 'success');
            log('info', `verify ${genId} ok`);
        } else {
            toast(`Verify ${result.status}: ${result.detail || 'see history'}.`, result.status === 'differs' ? 'warning' : 'error');
            log('warn', `verify ${genId} ${result.status}`, result.detail);
        }
    } catch (err) {
        toast(`Verify failed: ${err.message || err}`, 'error');
    } finally {
        _busy = false;
        await loadAll();
    }
}

async function restoreGeneration(genId) {
    const bodyHtml = `
<div class="bv-field">
  <label for="bv-restore-target">Restore into</label>
  <input type="text" id="bv-restore-target" name="target" placeholder="/mnt/restored" data-testid="bv-restore-target">
  <div class="bv-hint">A folder inside /mnt or /media. Created when missing; never inside the vault.</div>
</div>
<div class="bv-field">
  <label for="bv-restore-mode">Mode</label>
  <select id="bv-restore-mode" name="mode" data-testid="bv-restore-mode">
    <option value="merge">Merge — keep extra files in the target</option>
    <option value="exact">Exact — delete files missing from the backup</option>
  </select>
</div>`;
    let result = null;
    try {
        result = await _ctx.modal.form({
            title: `Restore ${genId}`,
            bodyHtml,
            confirmLabel: 'Restore',
            validate(values) {
                if (!String(values.target || '').trim()) return 'Enter the target folder.';
                return null;
            },
            onSubmit: async (values) => {
                const resp = await api('restore', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ generation: genId, target: values.target, mode: values.mode }),
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.detail || data.error || `HTTP ${resp.status}`);
                return data;
            },
        });
    } catch (err) {
        // ctx.modal.form resolves null on cancel; a thrown error means submit failed.
        if (err && String(err.message || err).includes('cancel')) return;
        toast(`Restore failed: ${err.message || err}`, 'error');
        log('error', `restore ${genId} failed`, String(err.message || err));
        return;
    }
    if (!result) return; // cancelled
    toast(`Restored ${genId} into ${result.target}.`, 'success');
    log('info', `restore ${genId} ok`);
    await loadAll();
}

// ── Event wiring (one delegated listener; no inline handlers) ───────────────

function bindEvents(container) {
    if (container.__bvBound) return;
    container.__bvBound = true;
    container.addEventListener('click', async (event) => {
        const navEl = event.target.closest('[data-view]');
        if (navEl && container.contains(navEl)) {
            _view = navEl.getAttribute('data-view');
            // pi-lens-ignore: ast-grep:no-inner-html-js -- STYLES/shellHtml are static module constants
            container.innerHTML = STYLES + shellHtml();
            bindEvents(container);
            if (_view === 'history') await loadHistory(); else renderBody();
            return;
        }
        const actionEl = event.target.closest('[data-action]');
        if (!actionEl || !container.contains(actionEl)) return;
        const action = actionEl.getAttribute('data-action');
        const row = actionEl.closest('[data-gen-id]');
        const genId = row ? row.getAttribute('data-gen-id') : null;
        switch (action) {
            case 'refresh':
                await loadAll();
                break;
            case 'goto-settings':
                _view = 'settings';
                // pi-lens-ignore: ast-grep:no-inner-html-js -- STYLES/shellHtml are static module constants
                container.innerHTML = STYLES + shellHtml();
                bindEvents(container);
                renderBody();
                break;
            case 'save-settings':
                await saveSettings();
                break;
            case 'pick-folder':
                await pickFolder();
                break;
            case 'verify':
                if (genId && !_busy) await verifyGeneration(genId);
                break;
            case 'restore':
                if (genId && !_busy) await restoreGeneration(genId);
                break;
            default:
                break;
        }
    });
}

// ── Entry point (native module contract: render(container, ctx)) ────────────

export async function render(container, ctx) {
    _ctx = ctx;
    // pi-lens-ignore: ast-grep:no-inner-html-js -- STYLES/shellHtml are static module constants
    container.innerHTML = STYLES + shellHtml();
    bindEvents(container);
    await loadAll();
}