// EthOS NAS — Shared Folder Sync (Package Center app, ethos-packages#250)
// One-way folder replication (/mnt, /media → remote NAS over rsync/SSH) with a
// cron schedule, run history and dry-run. Backend: this package's own service
// (server/main.py) through the authenticated package proxy:
//   /api/packages/ethos-replication/proxy/api/replication/…
//
// Native-module shim: the module is loaded as a blob, so everything it needs
// comes from `ctx` (the loader passes it to render()). Self-contained: no
// relative imports, inline styles, own --rp-* tokens (light + :root.dark).

let _ctx = null;
let _jobs = [];
let _loadError = null;
let _expandedJobId = null;   // job whose history panel is open
let _historyCache = {};      // job id → history entries
let _pollTimer = null;

// ── Helpers ──────────────────────────────────────────────────────────────────

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function api(path, options) {
    const suffix = 'api/replication/' + String(path || '').replace(/^\/+/, '');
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

function fmtDateTime(iso) {
    if (!iso) return '—';
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        return d.toLocaleString();
    } catch (_) { return String(iso); }
}

function fmtDuration(seconds) {
    if (seconds === null || seconds === undefined) return '—';
    const s = Number(seconds);
    if (!Number.isFinite(s)) return '—';
    if (s < 60) return `${s.toFixed(1)}s`;
    const m = Math.floor(s / 60);
    return `${m}m ${Math.round(s % 60)}s`;
}

function fmtBytes(bytes) {
    if (bytes === null || bytes === undefined) return '';
    const n = Number(bytes);
    if (!Number.isFinite(n)) return '';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let value = n;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
    return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function statusPill(run) {
    if (!run) return '<span class="rp-pill rp-pill-never" data-testid="rp-status-never">never run</span>';
    const status = String(run.status || '');
    if (status === 'running') return '<span class="rp-pill rp-pill-running" data-testid="rp-status-running">running…</span>';
    if (status === 'ok') return '<span class="rp-pill rp-pill-ok" data-testid="rp-status-ok">ok</span>';
    return `<span class="rp-pill rp-pill-error" data-testid="rp-status-error" title="${escapeHtml(run.message || '')}">error</span>`;
}

// ── Styles (own --rp-* tokens; values map 1:1 from the EthOS host palette) ──

const STYLES = `
<style>
.rp-root {
    color-scheme: light;
    --rp-bg: #f5f6f7;
    --rp-surface-0: #ffffff;
    --rp-surface-1: #f4f5f7;
    --rp-surface-2: #e8eaed;
    --rp-text-1: #1f2430;
    --rp-text-2: #4b5563;
    --rp-text-3: #5b6472;
    --rp-border: #e3e5e8;
    --rp-accent: #2563eb;
    --rp-accent-soft: rgba(37, 99, 235, 0.10);
    --rp-accent-contrast: #ffffff;
    --rp-danger: #ef4444;
    --rp-danger-strong: #b91c1c;
    --rp-danger-soft: rgba(239, 68, 68, 0.08);
    --rp-ok: #15803d;
    --rp-ok-soft: rgba(21, 128, 61, 0.12);
    --rp-warn: #b45309;
    --rp-warn-soft: rgba(180, 83, 9, 0.10);
    --rp-hover: rgba(15, 23, 42, 0.06);
    --rp-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
    container-type: inline-size;
    background: var(--rp-bg);
    color: var(--rp-text-1);
    min-height: 100%;
    font-size: 13px;
    line-height: 1.45;
}
:root.dark .rp-root {
    color-scheme: dark;
    --rp-bg: #0a0f1e;
    --rp-surface-0: #111827;
    --rp-surface-1: #1a2332;
    --rp-surface-2: #243044;
    --rp-text-1: #e2e8f0;
    --rp-text-2: #a5b3c4;
    --rp-text-3: #8b98a9;
    --rp-border: #2c3a52;
    --rp-accent-soft: rgba(59, 130, 246, 0.16);
    --rp-danger-soft: rgba(239, 68, 68, 0.14);
    --rp-ok-soft: rgba(21, 128, 61, 0.20);
    --rp-warn-soft: rgba(180, 83, 9, 0.18);
    --rp-hover: rgba(226, 232, 240, 0.07);
    --rp-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
}
.rp-root * { box-sizing: border-box; }
.rp-shell { padding: 16px; max-width: 1100px; margin: 0 auto; }
.rp-header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.rp-title { font-size: 17px; font-weight: 650; margin: 0; }
.rp-subtitle { color: var(--rp-text-3); font-size: 12px; margin: 2px 0 0; }
.rp-header-actions { margin-left: auto; display: flex; gap: 8px; }

.rp-btn {
    appearance: none; border: 1px solid var(--rp-border); background: var(--rp-surface-0);
    color: var(--rp-text-1); border-radius: 8px; padding: 7px 12px; font-size: 13px;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
}
.rp-btn:hover { background: var(--rp-hover); }
.rp-btn:focus-visible { outline: 2px solid var(--rp-accent); outline-offset: 2px; }
.rp-btn.primary { background: var(--rp-accent); border-color: var(--rp-accent); color: var(--rp-accent-contrast); }
.rp-btn.primary:hover { filter: brightness(1.08); }
.rp-btn.danger { color: var(--rp-danger-strong); border-color: rgba(239, 68, 68, 0.4); background: var(--rp-surface-0); }
.rp-btn.danger:hover { background: var(--rp-danger-soft); }
.rp-btn.small { padding: 4px 9px; font-size: 12px; border-radius: 7px; }
.rp-btn:disabled { opacity: 0.55; cursor: default; }

.rp-panel { background: var(--rp-surface-0); border: 1px solid var(--rp-border); border-radius: 12px; box-shadow: var(--rp-shadow); }
.rp-empty, .rp-error { padding: 40px 20px; text-align: center; color: var(--rp-text-2); }
.rp-empty-icon { font-size: 34px; margin-bottom: 8px; }
.rp-empty h3, .rp-error h3 { margin: 0 0 6px; color: var(--rp-text-1); font-size: 15px; }
.rp-error { color: var(--rp-danger-strong); }
:root.dark .rp-error { color: var(--rp-danger-strong); }

.rp-table { width: 100%; border-collapse: collapse; }
.rp-table th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--rp-text-3); padding: 10px 12px; border-bottom: 1px solid var(--rp-border); }
.rp-table td { padding: 10px 12px; border-bottom: 1px solid var(--rp-border); vertical-align: middle; }
.rp-table tr:last-child td { border-bottom: none; }
.rp-job-name { font-weight: 600; cursor: pointer; color: var(--rp-accent); }
.rp-job-path { color: var(--rp-text-2); font-size: 12px; word-break: break-all; }
.rp-cron { font-family: ui-monospace, monospace; font-size: 12px; color: var(--rp-text-2); }
.rp-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.rp-pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; }
.rp-pill-ok { background: var(--rp-ok-soft); color: var(--rp-ok); }
.rp-pill-error { background: var(--rp-danger-soft); color: var(--rp-danger-strong); }
.rp-pill-running { background: var(--rp-accent-soft); color: var(--rp-accent); }
.rp-pill-never { background: var(--rp-surface-2); color: var(--rp-text-3); }
.rp-pill-off { background: var(--rp-surface-2); color: var(--rp-text-3); margin-left: 6px; }
.rp-drytag { background: var(--rp-warn-soft); color: var(--rp-warn); margin-left: 6px; }

.rp-history { padding: 10px 12px 12px 12px; background: var(--rp-surface-1); border-bottom: 1px solid var(--rp-border); }
.rp-history h4 { margin: 0 0 8px; font-size: 12px; color: var(--rp-text-3); text-transform: uppercase; letter-spacing: 0.04em; }
.rp-history table { width: 100%; border-collapse: collapse; font-size: 12px; }
.rp-history th { text-align: left; color: var(--rp-text-3); padding: 4px 8px; font-weight: 500; }
.rp-history td { padding: 4px 8px; border-top: 1px solid var(--rp-border); }
.rp-history .rp-msg { color: var(--rp-text-2); max-width: 340px; word-break: break-word; }

// Job form fields live inside the shared EthOS modal (ctx.modal.form →
// core/modal.js showFormModal, portal at z-index 10000): inputs carry the
// design-system .ethos-modal-input class; these rules only add layout and the
// toggle switch / key textarea looks.
.rp-field { margin-bottom: 10px; }
.rp-field label { display: block; font-size: 12px; color: var(--rp-text-2); margin-bottom: 4px; }
.rp-field .rp-hint { font-size: 11px; color: var(--rp-text-3); margin-top: 3px; }
.rp-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.rp-keyarea { min-height: 84px; resize: vertical; font-family: ui-monospace, monospace; font-size: 12px; }
.rp-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--rp-text-1); margin-bottom: 10px; cursor: pointer; }
.rp-check input[type="checkbox"] {
    appearance: none; -webkit-appearance: none; flex: none; margin: 0;
    width: 34px; height: 19px; border-radius: 999px; cursor: pointer;
    background: var(--rp-surface-2); border: 1px solid var(--rp-border);
    position: relative; transition: background 0.15s ease, border-color 0.15s ease;
}
.rp-check input[type="checkbox"]::after {
    content: ''; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px;
    border-radius: 50%; background: var(--rp-text-3);
    transition: transform 0.15s ease, background 0.15s ease;
}
.rp-check input[type="checkbox"]:checked { background: var(--rp-accent-soft); border-color: var(--rp-accent); }
.rp-check input[type="checkbox"]:checked::after { transform: translateX(15px); background: var(--rp-accent); }
.rp-check input[type="checkbox"]:focus-visible { outline: 2px solid var(--rp-accent); outline-offset: 2px; }

@container (max-width: 760px) {
    .rp-table thead { display: none; }
    .rp-table, .rp-table tbody, .rp-table tr, .rp-table td { display: block; width: 100%; }
    .rp-table tr.rp-job-row { border-bottom: 1px solid var(--rp-border); padding: 8px 0; }
    .rp-table td { border-bottom: none; padding: 4px 12px; }
    .rp-table td.rp-cell-actions { padding-top: 8px; }
    .rp-row2 { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: no-preference) {
    .rp-pill-running { animation: rp-pulse 1.4s ease-in-out infinite; }
    @keyframes rp-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
}
</style>`;

// ── Shell rendering ──────────────────────────────────────────────────────────

function shellHtml() {
    return `
<div class="rp-root" data-testid="rp-shell">
<div class="rp-shell">
  <div class="rp-header">
    <div>
      <h2 class="rp-title">Shared Folder Sync</h2>
      <p class="rp-subtitle">One-way mirror of /mnt and /media folders to another NAS over rsync/SSH.</p>
    </div>
    <div class="rp-header-actions">
      <button type="button" class="rp-btn" data-action="refresh" data-testid="rp-refresh">⟳ Refresh</button>
      <button type="button" class="rp-btn primary" data-action="new-job" data-testid="rp-new-job">+ New job</button>
    </div>
  </div>
  <div id="rp-body" data-testid="rp-body"></div>
</div>
</div>`;
}

function renderBody() {
    const body = document.getElementById('rp-body');
    if (!body) return;
    if (_loadError) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- every dynamic value passes through escapeHtml() (repo pattern: ethos-kanban/ethos-velvet)
        body.innerHTML = `
<div class="rp-panel rp-error" data-testid="rp-error">
  <h3>Could not load sync jobs</h3>
  <p>${escapeHtml(_loadError)}</p>
  <p style="margin-top:10px"><button type="button" class="rp-btn" data-action="refresh">Try again</button></p>
</div>`;
        return;
    }
    if (!_jobs.length) {
        // pi-lens-ignore: ast-grep:no-inner-html-js -- static markup only; no interpolated values
        body.innerHTML = `
<div class="rp-panel rp-empty" data-testid="rp-empty">
  <div class="rp-empty-icon">🗂️➡️🖥️</div>
  <h3>No sync jobs yet</h3>
  <p>Create a job to mirror a folder from <strong>/mnt</strong> or <strong>/media</strong> to another NAS.</p>
  <p style="margin-top:12px"><button type="button" class="rp-btn primary" data-action="new-job">+ New job</button></p>
</div>`;
        return;
    }
    const rows = _jobs.map(jobRowHtml).join('');
    // pi-lens-ignore: ast-grep:no-inner-html-js -- jobRowHtml escapes every dynamic field via escapeHtml()
    body.innerHTML = `
<div class="rp-panel" data-testid="rp-job-list">
  <table class="rp-table">
    <thead><tr>
      <th>Job</th><th>Source → Target</th><th>Schedule</th><th>Last run</th><th class="rp-cell-actions">Actions</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>`;
    if (_expandedJobId) renderHistoryPanel();
}

function jobRowHtml(job) {
    const target = job.target || {};
    const last = job.last_run || null;
    const running = last && last.status === 'running';
    const disabled = !job.enabled;
    const dry = job.dry_run ? '<span class="rp-pill rp-drytag">dry-run</span>' : '';
    const off = disabled ? '<span class="rp-pill rp-pill-off">disabled</span>' : '';
    const historyOpen = _expandedJobId === job.id;
    return `
<tr class="rp-job-row" data-job-id="${escapeHtml(job.id)}">
  <td>
    <span class="rp-job-name" data-action="toggle-history" data-testid="rp-job-name" role="button" tabindex="0">${escapeHtml(job.name)}</span>
    ${historyOpen ? '' : ''}
  </td>
  <td>
    <div class="rp-job-path">${escapeHtml(job.source)} →</div>
    <div class="rp-job-path">${escapeHtml(target.user || '')}@${escapeHtml(target.host || '')}:${escapeHtml(String(target.port || 22))}${escapeHtml(target.remote_path || '')}</div>
  </td>
  <td><span class="rp-cron">${escapeHtml(job.cron)}</span>${dry}${off}</td>
  <td>${statusPill(running ? last : (last && last.status === 'running' ? last : last))}${disabled ? '' : ''}</td>
  <td class="rp-cell-actions">
    <div class="rp-actions">
      <button type="button" class="rp-btn small" data-action="run-now" ${running ? 'disabled' : ''} data-testid="rp-run-now">▶ Run now</button>
      <button type="button" class="rp-btn small" data-action="edit-job" data-testid="rp-edit-job">Edit</button>
      <button type="button" class="rp-btn small danger" data-action="delete-job" data-testid="rp-delete-job">Delete</button>
    </div>
  </td>
</tr>${historyOpen ? `<tr class="rp-history-row"><td colspan="5" style="padding:0"><div class="rp-history" data-testid="rp-history" id="rp-history-panel"></div></td></tr>` : ''}`;
}

async function renderHistoryPanel() {
    const panel = document.getElementById('rp-history-panel');
    if (!panel) return;
    let history = _historyCache[_expandedJobId];
    if (!history) {
        try {
            const resp = await api(`jobs/${encodeURIComponent(_expandedJobId)}/history`);
            const data = await resp.json();
            history = data.history || [];
            _historyCache[_expandedJobId] = history;
        } catch (err) {
            // pi-lens-ignore: ast-grep:no-inner-html-js -- err.message escaped via escapeHtml()
            panel.innerHTML = `<h4>Run history</h4><p>Could not load history: ${escapeHtml(err.message || err)}</p>`;
            return;
        }
    }
    if (!history.length) {
        panel.innerHTML = '<h4>Run history</h4><p>This job has not run yet.</p>';
        return;
    }
    const rows = history.map((run) => `
<tr>
  <td>${statusPill(run)}</td>
  <td>${escapeHtml(fmtDateTime(run.started_at))}</td>
  <td>${escapeHtml(fmtDuration(run.duration_s))}</td>
  <td>${escapeHtml(run.dry_run ? 'dry-run' : escapeHtml(fmtBytes(run.total_size) || (run.files_transferred != null ? `${run.files_transferred} files` : '')))}</td>
  <td class="rp-msg">${escapeHtml(run.message || '')}</td>
</tr>`).join('');
    // pi-lens-ignore: ast-grep:no-inner-html-js -- run fields escaped via escapeHtml()/fmt* helpers
    panel.innerHTML = `
<h4>Run history</h4>
<table>
  <thead><tr><th>Status</th><th>Started</th><th>Duration</th><th>Size</th><th>Message</th></tr></thead>
  <tbody>${rows}</tbody>
</table>`;
}

// ── Data loading ─────────────────────────────────────────────────────────────

async function loadJobs() {
    try {
        const resp = await api('jobs');
        if (!resp.ok) throw new Error(await readError(resp));
        const data = await resp.json();
        _jobs = data.jobs || [];
        _loadError = null;
    } catch (err) {
        _loadError = err.message || String(err);
        log('warn', 'failed to load replication jobs', _loadError);
    }
    renderBody();
    schedulePoll();
}

function schedulePoll() {
    if (_pollTimer) { clearTimeout(_pollTimer); _pollTimer = null; }
    const anyRunning = _jobs.some((job) => job.last_run && job.last_run.status === 'running');
    if (!anyRunning) return;
    _pollTimer = setTimeout(() => { loadJobs().catch(() => {}); }, 4000);
}

// ── Job form (create / edit) — shared EthOS modal ─────────────────────────
// The dialog goes through ctx.modal.form (core/modal.js showFormModal): portal
// above every window (z-index 10000), focus trap, ESC / backdrop close, inline
// validation and a busy state. A failed submit keeps the dialog open with the
// filled data and shows the backend error inline (#520).

function jobFormBodyHtml(job, editing, target) {
    // pi-lens-ignore: ast-grep:no-inner-html-js -- form values escaped via escapeHtml() on interpolation
    return `
<div data-testid="rp-form">
  <div class="rp-field">
    <label for="rp-f-name">Name</label>
    <input id="rp-f-name" name="name" class="ethos-modal-input" type="text" maxlength="80" value="${escapeHtml(editing ? job.name : '')}" placeholder="e.g. Photos → backup NAS" data-testid="rp-f-name">
  </div>
  <div class="rp-field">
    <label for="rp-f-source">Source folder</label>
    <input id="rp-f-source" name="source" class="ethos-modal-input" type="text" value="${escapeHtml(editing ? job.source : '')}" placeholder="/mnt/photos" data-testid="rp-f-source">
    <div class="rp-hint">Must be an existing folder inside /mnt or /media.</div>
  </div>
  <div class="rp-row2">
    <div class="rp-field">
      <label for="rp-f-host">Target host</label>
      <input id="rp-f-host" name="host" class="ethos-modal-input" type="text" value="${escapeHtml(target.host || '')}" placeholder="192.168.1.10 or nas2.local" data-testid="rp-f-host">
    </div>
    <div class="rp-field">
      <label for="rp-f-port">SSH port</label>
      <input id="rp-f-port" name="port" class="ethos-modal-input" type="number" min="1" max="65535" value="${escapeHtml(target.port || 22)}" data-testid="rp-f-port">
    </div>
  </div>
  <div class="rp-row2">
    <div class="rp-field">
      <label for="rp-f-user">Target user</label>
      <input id="rp-f-user" name="user" class="ethos-modal-input" type="text" value="${escapeHtml(target.user || '')}" placeholder="backup" data-testid="rp-f-user">
    </div>
    <div class="rp-field">
      <label for="rp-f-remote">Remote path</label>
      <input id="rp-f-remote" name="remote_path" class="ethos-modal-input" type="text" value="${escapeHtml(target.remote_path || '')}" placeholder="/volume1/backup/photos" data-testid="rp-f-remote">
    </div>
  </div>
  <div class="rp-field">
    <label for="rp-f-key">${editing && target.has_key ? 'Replace SSH private key (optional)' : 'SSH private key'}</label>
    <textarea id="rp-f-key" name="key_pem" class="ethos-modal-input rp-keyarea" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" ${editing && target.has_key ? '' : 'required'} data-testid="rp-f-key"></textarea>
    <div class="rp-hint">${editing && target.has_key
        ? `A key is stored (${escapeHtml(target.key_name || '')}); leave empty to keep it. The key is stored with mode 0600 and never returned by the API.`
        : 'Paste the private key that may access the target account. Stored with mode 0600, never exposed via the API. Password auth is not supported.'}</div>
  </div>
  <div class="rp-row2">
    <div class="rp-field">
      <label for="rp-f-cron">Schedule (cron, 5 fields)</label>
      <input id="rp-f-cron" name="cron" class="ethos-modal-input" type="text" value="${escapeHtml(editing ? job.cron : '0 3 * * *')}" placeholder="0 3 * * *" data-testid="rp-f-cron">
      <div class="rp-hint">minute hour day-of-month month day-of-week — e.g. nightly at 03:00.</div>
    </div>
    <div class="rp-field">
      <label for="rp-f-excludes">Exclude patterns (comma-separated, optional)</label>
      <input id="rp-f-excludes" name="excludes" class="ethos-modal-input" type="text" value="${escapeHtml(editing ? (job.excludes || []).join(', ') : '')}" placeholder="@ea-dir, .cache/*" data-testid="rp-f-excludes">
    </div>
  </div>
  <label class="rp-check"><input id="rp-f-dry" name="dry_run" type="checkbox" ${editing && job.dry_run ? 'checked' : ''} data-testid="rp-f-dry"> Dry run (simulate, change nothing on the target)</label>
  <label class="rp-check"><input id="rp-f-enabled" name="enabled" type="checkbox" ${!editing || job.enabled ? 'checked' : ''} data-testid="rp-f-enabled"> Enabled (runs on schedule)</label>
</div>`;
}

function validateJobForm(values, editing) {
    const req = (key, label) => (String(values[key] ?? '').trim() ? null : `${label} is required.`);
    const port = Number(values.port);
    const cronFields = String(values.cron || '').trim().split(/\s+/);
    return req('name', 'Name')
        || req('source', 'Source folder')
        || (/^\/(mnt|media)\//.test(String(values.source || '').trim()) ? null : 'Source must be a folder inside /mnt or /media.')
        || req('host', 'Target host')
        || req('user', 'Target user')
        || (String(values.remote_path || '').trim().startsWith('/') ? null : 'Remote path must be absolute (e.g. /volume1/backup/photos).')
        || (Number.isInteger(port) && port >= 1 && port <= 65535 ? null : 'SSH port must be a number between 1 and 65535.')
        || (cronFields.length === 5 && cronFields.every(Boolean) ? null : 'Schedule needs exactly 5 cron fields (minute hour day-of-month month day-of-week).')
        || (editing || String(values.key_pem ?? '').trim() ? null : 'SSH private key is required.');
}

async function openJobForm(job) {
    const editing = Boolean(job && job.id);
    const target = (job && job.target) || {};
    let values = null;
    try {
        values = await _ctx.modal.form({
            title: editing ? 'Edit sync job' : 'New sync job',
            bodyHtml: jobFormBodyHtml(job, editing, target),
            confirmLabel: editing ? 'Save changes' : 'Create job',
            width: '620px',
            validate: (v) => validateJobForm(v, editing),
            onSubmit: async (v) => {
                const payload = {
                    name: String(v.name || '').trim(),
                    source: String(v.source || '').trim(),
                    host: String(v.host || '').trim(),
                    port: Number(v.port || 22),
                    user: String(v.user || '').trim(),
                    remote_path: String(v.remote_path || '').trim(),
                    cron: String(v.cron || '').trim(),
                    excludes: String(v.excludes || '').trim(),
                    dry_run: Boolean(v.dry_run),
                    enabled: Boolean(v.enabled),
                };
                const key = String(v.key_pem ?? '').trim();
                if (key) payload.key_pem = key;
                const resp = editing
                    ? await api(`jobs/${encodeURIComponent(job.id)}`, {
                        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
                    })
                    : await api('jobs', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
                    });
                if (!resp.ok) throw new Error(await readError(resp));
                return true;
            },
        });
    } catch (_) {
        // showFormModal already surfaced the error inline and kept the dialog
        // open with the filled data — nothing else to do here.
        return;
    }
    if (!values) return; // cancelled
    toast(editing ? 'Sync job updated.' : 'Sync job created.', 'success');
    log('info', editing ? 'sync job updated' : 'sync job created');
    await loadJobs();
}

// ── Actions ──────────────────────────────────────────────────────────────────

async function runNow(job) {
    try {
        const resp = await api(`jobs/${encodeURIComponent(job.id)}/run`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
        });
        if (resp.status === 409) {
            toast('This job is already running.', 'warning');
            return;
        }
        if (!resp.ok) throw new Error(await readError(resp));
        toast(`Run started for “${job.name}”.`, 'info');
        await loadJobs();
    } catch (err) {
        toast(`Run failed to start: ${err.message || err}`, 'error');
    }
}

async function deleteJob(job) {
    const ok = await _ctx.modal.confirm({
        title: 'Delete sync job?',
        message: `“${job.name}” and its stored SSH key will be deleted. Files already mirrored on the target are NOT touched.`,
        confirmLabel: 'Delete',
        danger: true,
    });
    if (!ok) return;
    try {
        const resp = await api(`jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
        if (!resp.ok) throw new Error(await readError(resp));
        toast('Sync job deleted.', 'success');
        log('info', 'sync job deleted');
        if (_expandedJobId === job.id) { _expandedJobId = null; delete _historyCache[job.id]; }
        await loadJobs();
    } catch (err) {
        toast(`Delete failed: ${err.message || err}`, 'error');
    }
}

function findJob(id) {
    return _jobs.find((job) => job.id === id) || null;
}

// ── Event wiring (one delegated listener; no inline handlers) ───────────────

function bindEvents(container) {
    if (container.__rpBound) return;
    container.__rpBound = true;
    container.addEventListener('click', (event) => {
        const actionEl = event.target.closest('[data-action]');
        if (!actionEl || !container.contains(actionEl)) return;
        const action = actionEl.getAttribute('data-action');
        const row = actionEl.closest('[data-job-id]');
        const job = row ? findJob(row.getAttribute('data-job-id')) : null;
        switch (action) {
            case 'refresh':
                loadJobs().catch(() => {});
                break;
            case 'new-job':
                openJobForm(null);
                break;
            case 'edit-job':
                if (job) openJobForm(job);
                break;
            case 'delete-job':
                if (job) deleteJob(job);
                break;
            case 'run-now':
                if (job) runNow(job);
                break;
            case 'toggle-history':
                if (!job) break;
                _expandedJobId = _expandedJobId === job.id ? null : job.id;
                renderBody();
                break;
            default:
                break;
        }
    });
    container.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const actionEl = event.target.closest('[data-action="toggle-history"]');
        if (!actionEl) return;
        event.preventDefault();
        actionEl.click();
    });
}

// ── Entry point (native module contract: render(container, ctx)) ────────────

export async function render(container, ctx) {
    _ctx = ctx;
    // pi-lens-ignore: ast-grep:no-inner-html-js -- STYLES/shellHtml are static module constants
    container.innerHTML = STYLES + shellHtml();
    bindEvents(container);
    await loadJobs();
}
