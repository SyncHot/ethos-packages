// EthOS native package UI — Download Manager
// Contract: export async function render(container, ctx).
//
// The engine is the Download Station backend in EthOS core; this module is a
// first-class window for it and calls /api/downloads/* through ctx.apiFetch.
// Visual contract: the shared package shell (218 px rail, tokens, panels,
// summary tiles, tables, tags, ctx.progress/ctx.modal/ctx.notifications).

const STYLE = `
.dm-root {
    color-scheme: light;
    --dm-bg: #eef2f7;
    --dm-side-bg: rgba(255, 255, 255, 0.88);
    --dm-panel: #ffffff;
    --dm-surface: #f4f5f7;
    --dm-input-bg: #ffffff;
    --dm-border: #e3e5e8;
    --dm-text: #1f2430;
    --dm-muted: #5b6472;
    --dm-accent: #2563eb;
    --dm-accent-soft: rgba(37, 99, 235, 0.10);
    --dm-accent-border: rgba(37, 99, 235, 0.45);
    --dm-green: #15803d;
    --dm-green-soft: rgba(21, 128, 61, 0.12);
    --dm-green-border: rgba(21, 128, 61, 0.35);
    --dm-red: #b91c1c;
    --dm-red-soft: rgba(185, 28, 28, 0.08);
    --dm-red-border: rgba(185, 28, 28, 0.32);
    --dm-amber: #b45309;
    --dm-amber-soft: rgba(180, 83, 9, 0.10);
    --dm-amber-border: rgba(180, 83, 9, 0.30);
    --dm-hover: rgba(15, 23, 42, 0.06);
    --dm-tag-bg: rgba(37, 99, 235, 0.08);
    --dm-tag-border: rgba(37, 99, 235, 0.28);
    --dm-tag-text: #1e40af;
    --dm-glow-1: rgba(37, 99, 235, 0.08);
    --dm-glow-2: rgba(21, 128, 61, 0.06);
    display: flex; height: 100%; overflow: hidden;
    background:
        radial-gradient(circle at 8% 4%, var(--dm-glow-1), transparent 40%),
        radial-gradient(circle at 92% 96%, var(--dm-glow-2), transparent 40%),
        var(--dm-bg);
    color: var(--dm-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .dm-root {
    color-scheme: dark;
    --dm-bg: #08111d;
    --dm-side-bg: rgba(2, 6, 23, 0.45);
    --dm-panel: rgba(148, 163, 184, 0.07);
    --dm-surface: rgba(15, 23, 42, 0.45);
    --dm-input-bg: rgba(2, 6, 23, 0.55);
    --dm-border: rgba(148, 163, 184, 0.22);
    --dm-text: #e2e8f0;
    --dm-muted: #94a3b8;
    --dm-accent: #38bdf8;
    --dm-accent-soft: rgba(56, 189, 248, 0.14);
    --dm-accent-border: rgba(56, 189, 248, 0.55);
    --dm-green: #4ade80;
    --dm-green-soft: rgba(74, 222, 128, 0.14);
    --dm-green-border: rgba(74, 222, 128, 0.45);
    --dm-red: #f87171;
    --dm-red-soft: rgba(248, 113, 113, 0.12);
    --dm-red-border: rgba(248, 113, 113, 0.45);
    --dm-amber: #fbbf24;
    --dm-amber-soft: rgba(251, 191, 36, 0.10);
    --dm-amber-border: rgba(251, 191, 36, 0.45);
    --dm-hover: rgba(148, 163, 184, 0.09);
    --dm-tag-bg: rgba(56, 189, 248, 0.10);
    --dm-tag-border: rgba(56, 189, 248, 0.25);
    --dm-tag-text: #bae6fd;
    --dm-glow-1: rgba(56, 189, 248, 0.16);
    --dm-glow-2: rgba(74, 222, 128, 0.10);
}
.dm-root, .dm-root * { box-sizing: border-box; }
.dm-root [hidden] { display: none !important; }
.dm-root button, .dm-root input, .dm-root select { font-family: inherit; }
.dm-side { flex: none; width: 218px; display: flex; flex-direction: column; gap: 16px; padding: 20px 14px; border-right: 1px solid var(--dm-border); background: var(--dm-side-bg); overflow-y: auto; }
.dm-brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; }
.dm-brand-icon { font-size: 26px; line-height: 1; }
.dm-brand strong { display: block; font-size: 14px; letter-spacing: -0.01em; }
.dm-brand small { display: block; color: var(--dm-muted); font-size: 10px; }
.dm-nav { display: flex; flex-direction: column; gap: 2px; }
.dm-nav-item { display: block; width: 100%; padding: 9px 11px; border: 0; border-radius: 9px; background: transparent; color: var(--dm-muted); font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; }
.dm-nav-item:hover { background: var(--dm-hover); color: var(--dm-text); }
.dm-nav-item.is-active { background: var(--dm-accent-soft); color: var(--dm-text); }
.dm-nav-item:focus-visible { outline: 2px solid var(--dm-accent); outline-offset: 1px; }
.dm-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding: 0 8px; }
.dm-side-note { color: var(--dm-muted); font-size: 10px; line-height: 1.6; }
.dm-main { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 28px 32px; }
.dm-main h1 { margin: 0; font-size: clamp(22px, 3.4vw, 30px); letter-spacing: -0.02em; }
.dm-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.dm-head-left { min-width: 0; }
.dm-head-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.dm-page-sub { margin: 4px 0 0; color: var(--dm-muted); font-size: 12px; line-height: 1.5; }
.dm-status { min-height: 18px; margin: 12px 0 0; color: var(--dm-accent); font-size: 12px; font-weight: 600; }
.dm-status.error { color: var(--dm-red); }
.dm-status.warn { color: var(--dm-amber); }
.dm-pill { align-self: flex-start; padding: 5px 10px; border-radius: 999px; font-size: 10px; font-weight: 700; border: 1px solid var(--dm-border); white-space: nowrap; }
.dm-pill.ready { color: var(--dm-green); border-color: var(--dm-green-border); background: var(--dm-green-soft); }
.dm-pill.starting { color: var(--dm-amber); border-color: var(--dm-amber-border); background: var(--dm-amber-soft); }
.dm-pill.offline { color: var(--dm-red); border-color: var(--dm-red-border); background: var(--dm-red-soft); }
.dm-view { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }
.dm-panel { padding: 17px 18px; border: 1px solid var(--dm-border); border-radius: 15px; background: var(--dm-panel); }
.dm-panel h2 { margin: 0 0 3px; font-size: 13px; }
.dm-muted { margin: 0; color: var(--dm-muted); font-size: 11px; line-height: 1.55; }
.dm-ready { display: flex; align-items: center; gap: 14px; }
.dm-check { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--dm-green-soft); color: var(--dm-green); font-size: 17px; font-weight: 700; }
.dm-check.waiting { background: var(--dm-amber-soft); color: var(--dm-amber); }
.dm-startup { margin: 10px 0 0; padding: 9px 11px; border: 1px solid var(--dm-amber-border); border-radius: 9px; background: var(--dm-amber-soft); color: var(--dm-muted); font-size: 11px; line-height: 1.55; }
.dm-startup.error { border-color: var(--dm-red-border); background: var(--dm-red-soft); }
.dm-startup.info { border-color: var(--dm-accent-border); background: var(--dm-accent-soft); }
.dm-label { display: block; margin-bottom: 7px; font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--dm-muted); }
.dm-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; }
.dm-summary div { padding: 11px; border: 1px solid var(--dm-border); border-radius: 10px; background: var(--dm-surface); }
.dm-summary span { display: block; font-size: 9px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dm-muted); margin-bottom: 4px; }
.dm-summary strong { font-size: 20px; font-variant-numeric: tabular-nums; }
.dm-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.dm-toolbar > div { min-width: 0; }
.dm-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.dm-row.end { justify-content: flex-end; }
.dm-btn { padding: 8px 13px; border: 1px solid var(--dm-border); border-radius: 9px; background: var(--dm-surface); color: var(--dm-text); font-size: 11px; font-weight: 600; cursor: pointer; }
.dm-btn:hover:not(:disabled) { border-color: var(--dm-accent); }
.dm-btn:disabled { opacity: 0.5; cursor: wait; }
.dm-btn.primary { border-color: var(--dm-accent-border); background: var(--dm-accent-soft); }
.dm-btn.danger { border-color: var(--dm-red-border); color: var(--dm-red); }
.dm-btn.small { padding: 4px 9px; font-size: 10px; font-family: ui-monospace, monospace; }
.dm-btn:focus-visible, .dm-input:focus-visible, .dm-root select:focus-visible { outline: 2px solid var(--dm-accent); outline-offset: 2px; }
.dm-input { flex: 1; min-width: 0; padding: 9px 11px; border: 1px solid var(--dm-border); border-radius: 9px; background: var(--dm-input-bg); color: var(--dm-text); font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
.dm-input.dm-search { flex: 0 0 200px; min-width: 150px; }
.dm-root select.dm-mini { flex: 0 0 auto; padding: 3px 6px; font-size: 10px; min-width: 96px; }
.dm-root select { padding: 8px 10px; border: 1px solid var(--dm-border); border-radius: 9px; background: var(--dm-input-bg); color: var(--dm-text); font-size: 11px; }
.dm-tabs { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 10px; }
.dm-tab { padding: 5px 11px; border: 1px solid var(--dm-border); border-radius: 999px; background: var(--dm-surface); color: var(--dm-muted); font-size: 10px; font-weight: 600; cursor: pointer; }
.dm-tab.is-active { border-color: var(--dm-accent-border); background: var(--dm-accent-soft); color: var(--dm-text); }
.dm-scroll { overflow-x: auto; margin-top: 12px; }
.dm-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.dm-table th, .dm-table td { text-align: left; padding: 8px 9px; border-bottom: 1px solid var(--dm-border); vertical-align: middle; }
.dm-table th { color: var(--dm-muted); font-size: 9px; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap; }
.dm-table tbody tr:last-child td { border-bottom: 0; }
.dm-table td.path { font-family: ui-monospace, monospace; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dm-table td.actions { text-align: right; white-space: nowrap; }
.dm-table td.actions .dm-row { flex-wrap: nowrap; justify-content: flex-end; }
.dm-table tr.is-drag-source { opacity: 0.45; }
.dm-table tr.is-drop-target { box-shadow: inset 0 0 0 2px var(--dm-accent); }
.dm-handle { width: 22px; text-align: center; color: var(--dm-muted); cursor: grab; user-select: none; }
.dm-handle:active { cursor: grabbing; }
.dm-name { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-weight: 600; color: var(--dm-text); word-break: break-word; }
.dm-bar { height: 5px; margin-top: 6px; border-radius: 999px; background: var(--dm-hover); overflow: hidden; }
.dm-bar > i { display: block; height: 100%; border-radius: 999px; background: var(--dm-accent); transition: width 0.3s ease; }
.dm-bar.is-done > i { background: var(--dm-green); }
.dm-bar.is-error > i { background: var(--dm-red); }
.dm-bar.is-extracting > i { width: 100% !important; background: repeating-linear-gradient(90deg, var(--dm-accent) 0 12px, var(--dm-accent-soft) 12px 24px); background-size: 24px 100%; animation: dm-extract-sweep 0.8s linear infinite; }
@keyframes dm-extract-sweep { to { background-position: 24px 0; } }
@media (prefers-reduced-motion: reduce) { .dm-bar.is-extracting > i { animation: none; } }
.dm-meta { margin-top: 4px; color: var(--dm-muted); font-size: 10px; }
.dm-tag { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--dm-tag-border); background: var(--dm-tag-bg); color: var(--dm-tag-text); font: 10px ui-monospace, monospace; white-space: nowrap; }
.dm-tag.is-ok { border-color: var(--dm-green-border); background: var(--dm-green-soft); color: var(--dm-green); }
.dm-tag.is-bad { border-color: var(--dm-red-border); background: var(--dm-red-soft); color: var(--dm-red); }
.dm-tag.is-warn { border-color: var(--dm-amber-border); background: var(--dm-amber-soft); color: var(--dm-amber); }
.dm-tag.is-info { border-color: var(--dm-accent-border); background: var(--dm-accent-soft); color: var(--dm-accent); }
.dm-empty { margin-top: 12px; padding: 24px; text-align: center; color: var(--dm-muted); font-size: 11px; border: 1px dashed var(--dm-border); border-radius: 11px; }
.dm-empty strong { display: block; color: var(--dm-text); margin-bottom: 4px; }
.dm-field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
.dm-field:first-of-type { margin-top: 8px; }
.dm-field > label { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dm-muted); }
.dm-field > label.dm-checkline { text-transform: none; letter-spacing: 0; color: var(--dm-text); font-size: 12px; font-weight: 400; display: flex; align-items: center; gap: 9px; }
.dm-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.dm-fields .full { grid-column: 1 / -1; }
.dm-checkline { display: flex; align-items: flex-start; gap: 9px; margin-top: 12px; font-size: 12px; cursor: pointer; }
.dm-checkline input { margin: 2px 0 0; accent-color: var(--dm-accent); }
.dm-form-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; padding-top: 13px; border-top: 1px solid var(--dm-border); flex-wrap: wrap; }
.dm-hint { margin: 8px 0 0; color: var(--dm-muted); font-size: 10px; line-height: 1.5; }
.dm-danger { color: var(--dm-red); }
.dm-root code { color: var(--dm-accent); font-family: ui-monospace, monospace; }
.dm-def-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 9px; margin-top: 12px; }
.dm-def-grid div { padding: 11px; border: 1px solid var(--dm-border); border-radius: 10px; background: var(--dm-surface); }
.dm-def-grid span { display: block; margin-bottom: 4px; font-size: 9px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--dm-muted); }
.dm-def-grid strong { font-size: 12px; font-weight: 600; word-break: break-word; }
@container dlm-window (max-width: 780px) {
    .dm-root { flex-direction: column; }
    .dm-side { width: auto; flex-direction: row; align-items: center; gap: 10px; padding: 10px 12px; border-right: 0; border-bottom: 1px solid var(--dm-border); overflow-x: auto; }
    .dm-brand { padding: 0; }
    .dm-brand small, .dm-side-note { display: none; }
    .dm-nav { flex-direction: row; }
    .dm-nav-item { white-space: nowrap; }
    .dm-side-foot { margin: 0 0 0 auto; padding: 0; }
    .dm-main { padding: 16px; }
    .dm-summary, .dm-fields { grid-template-columns: 1fr; }
    .dm-input.dm-search { flex: 1 1 100%; }
}
@media (prefers-reduced-motion: reduce) { .dm-root * { transition: none !important; animation: none !important; } }
.dm-table tr:focus-visible { outline: 2px solid var(--dm-accent); outline-offset: -2px; }
.sr-only { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
`;

const VIEWS = {
    overview: ['Overview', 'Live queue, speed and recent activity.'],
    downloads: ['Downloads', 'Order the queue, inspect progress and act on tasks.'],
    add: ['Add download', 'URL, magnet link, .torrent or .nzb files.'],
    settings: ['Settings', 'Destination, schedule, providers, categories and RSS.'],
};

const STATUS = {
    waiting: ['Waiting', ''], downloading: ['Downloading', 'is-ok'],
    debrid_downloading: ['Debrid', 'is-ok'], paused: ['Paused', 'is-warn'],
    completed: ['Completed', 'is-ok'], error: ['Error', 'is-bad'], canceled: ['Canceled', ''],
    skipped: ['Skipped', 'is-warn'],
};
const ACTIVE = new Set(['waiting', 'downloading', 'debrid_downloading']);
const ARCHIVE_NAME_RE = /\.(zip|rar|7z|tar|tgz|tbz|txz|gz|bz2|xz|zst|lz4)(\.html)?$/i;
// Presets for the per-package bandwidth cap (bytes/s); 0 = follow the global limit.
const PACKAGE_LIMITS = [
    [0, 'Limit: off'], [1048576, '1 MB/s'], [2097152, '2 MB/s'], [5242880, '5 MB/s'],
    [10485760, '10 MB/s'], [20971520, '20 MB/s'], [52428800, '50 MB/s'],
];

export async function render(container, ctx) {
    // #173 — window-width responsiveness: the package renders as a blob module
    // inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
    // shell must key on the WINDOW width, not the browser viewport. Declare the
    // mount element as a named inline-size container (`dlm-window` — distinct
    // from domains' `dm-window`; both shells share the dm- class prefix);
    // the width breakpoint below is a @container query. Pattern:
    // backup-manager #170 (`bm-window`), skill package-ui "Window-width
    // responsiveness".
    container.style.containerType = 'inline-size';
    container.style.containerName = 'dlm-window';
    container.replaceChildren();
    const escHtml = ctx.escape?.html || ((v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const escAttr = ctx.escape?.attr || escHtml;
    const notify = (message, kind = 'info') => {
        if (ctx.notifications?.toast) ctx.notifications.toast(message, kind);
        else if (ctx.notify) ctx.notify(message, kind);
    };
    const announceReorder = (taskId, direction) => {
        const el = root.querySelector('#dm-reorder-announce');
        if (!el) return;
        const task = state.tasks.find(t => t.id === taskId);
        const name = task ? task.name : '';
        const dirText = direction === -1 ? 'w górę' : direction === 1 ? 'w dół' : '';
        el.textContent = `Zadanie ${name} przesunięte ${dirText}`;
        // clear after a short delay to allow re-announcement
        setTimeout(() => { el.textContent = ''; }, 2000);
    };
    // ctx.modal.confirm is callback-based and returns the dialog element, so it must
    // be wrapped in a promise; ctx.modal.alert takes (title, message).
    const confirmDialog = (title, message, okText = 'Confirm') => {
        if (ctx.modal?.confirm) {
            return new Promise((resolve) => {
                ctx.modal.confirm({ title, message, okText,
                    onConfirm: () => resolve(true), onCancel: () => resolve(false) });
            });
        }
        return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    };
    // Settings/keys are admin-only on the backend; say so instead of "HTTP 403".
    const saveError = (error, action = 'save') => {
        if (error?.status === 403) notify(`Only an admin can ${action}`, 'error');
        else notify(error?.message || `Could not ${action}`, 'error');
    };
    const $ = (selector) => root.querySelector(selector);

    const state = {
        view: 'overview', tasks: [], config: null, providers: null, filter: 'all', search: '',
        sort: 'newest', dragId: '', timer: null, fatal: '', busy: false, loaded: false,
        quickUrl: '', expanded: new Set(), nzbErrors: [],
    };

    const style = document.createElement('style');
    style.textContent = STYLE;
    const root = document.createElement('div');
    root.className = 'dm-root';
    root.innerHTML = `
        <aside class="dm-side">
            <div class="dm-brand">
                <span class="dm-brand-icon" aria-hidden="true">⬇️</span>
                <div><strong>Download Manager</strong><small data-version>EthOS package</small></div>
            </div>
            <nav class="dm-nav" aria-label="Download sections">
                ${Object.entries(VIEWS).map(([id, v], i) => `<button class="dm-nav-item${i === 0 ? ' is-active' : ''}" type="button" data-view="${id}" data-testid="dm-nav-${id}">${escHtml(v[0])}</button>`).join('')}
            </nav>
            <div class="dm-side-foot">
                <span class="dm-pill starting" id="dm-pill" role="status" aria-live="polite">Connecting…</span>
                <span class="dm-side-note">HTTP, magnet and debrid downloads with a priority queue.</span>
            </div>
        </aside>
        <main class="dm-main">
            <header>
                <div class="dm-head">
                    <div class="dm-head-left">
                        <h1 id="dm-title">Overview</h1>
                        <p class="dm-page-sub" id="dm-sub"></p>
                    </div>
                    <div class="dm-head-actions">
                        <button class="dm-btn primary" type="button" data-view="add" data-testid="dm-new-download">⬇ Download</button>
                    </div>
                </div>
                <p class="dm-status" id="dm-status" role="status" aria-live="polite">Loading…</p>
            </header>
            <div class="dm-view" id="dm-view"></div>
        </main>`;
    const announce = document.createElement('div');
    announce.id = 'dm-reorder-announce';
    announce.setAttribute('aria-live', 'polite');
    announce.className = 'sr-only';
    root.appendChild(announce);
    container.append(style, root);
    const version = $('[data-version]');
    if (version) version.textContent = `v${ctx.pkg?.version || '1.0.0'}`;

    // ── API ────────────────────────────────────────────────────────────────
    async function api(path, options = {}) {
        const response = await ctx.apiFetch(`/api/downloads${path}`, options);
        let body = null;
        try { body = await response.json(); } catch { body = null; }
        if (!response.ok) {
            const detail = body?.detail || `HTTP ${response.status}`;
            const error = new Error(typeof detail === 'string' ? detail : 'Request failed');
            error.status = response.status;
            throw error;
        }
        return body;
    }
    const postJson = (path, body) => api(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
    });

    // ── Formatting ─────────────────────────────────────────────────────────
    const fmtBytes = (v) => {
        const n = Number(v || 0);
        if (!n) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let i = 0; let s = n;
        while (s >= 1024 && i < units.length - 1) { s /= 1024; i++; }
        return `${parseFloat(s.toFixed(1))} ${units[i]}`;
    };
    const fmtSpeed = (v) => (Number(v || 0) > 0 ? `${fmtBytes(v)}/s` : '—');
    const fmtTime = (ts) => {
        if (!ts) return '—';
        try { return new Date(ts * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
        catch { return '—'; }
    };
    const fmtEta = (seconds) => {
        if (!Number.isFinite(seconds) || seconds <= 0) return '—';
        if (seconds < 60) return `${Math.round(seconds)}s`;
        const m = Math.floor(seconds / 60);
        if (m < 60) return `${m}m`;
        return `${Math.floor(m / 60)}h ${m % 60}m`;
    };
    const pct = (task) => Math.round(Number(task.progress || 0) * 100);
    const groupOf = (task) => {
        if (ACTIVE.has(task.status)) return 'active';
        if (task.status === 'completed') return 'completed';
        if (task.status === 'paused') return 'paused';
        if (task.status === 'error') return 'errors';
        return 'all';
    };
    // Waiting AND paused tasks are orderable: a paused task keeps its priority when resumed.
    const ORDERABLE = new Set(['waiting', 'paused']);
    const orderableOrder = () => state.tasks
        .filter((t) => ORDERABLE.has(t.status))
        .sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.created_at - b.created_at);
    const queueOrder = () => state.tasks
        .filter((t) => t.status === 'waiting')
        .sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.created_at - b.created_at);
    // ── Packages (multi-part archives) ─────────────────────────────────────
    // The API derives `package_key`/`package`/`part` from the filename and the
    // destination; parts of one archive render as a single row with aggregate
    // status and package-level actions (JDownloader-style).
    const packageStatus = (tasks) => {
        const order = ['downloading', 'debrid_downloading', 'waiting', 'error', 'paused', 'completed', 'canceled', 'skipped'];
        return order.find((status) => tasks.some((t) => t.status === status)) || tasks[0]?.status || 'waiting';
    };
    const buildGroups = (tasks) => {
        const map = new Map();
        for (const task of tasks) {
            const key = task.package_key ? `pkg:${task.package_key}` : `task:${task.id}`;
            let group = map.get(key);
            if (!group) {
                group = { key: task.package_key || '', name: task.package || task.name, tasks: [], newest: 0 };
                map.set(key, group);
            }
            group.tasks.push(task);
            group.newest = Math.max(group.newest, Number(task.created_at) || 0);
        }
        const groups = [...map.values()];
        for (const group of groups) {
            group.tasks.sort((a, b) => (a.part || 0) - (b.part || 0) || (a.created_at || 0) - (b.created_at || 0));
            group.status = group.tasks.length > 1 ? packageStatus(group.tasks) : group.tasks[0].status;
            group.size = group.tasks.reduce((sum, t) => sum + Number(t.size || 0), 0);
            group.downloaded = group.tasks.reduce((sum, t) => sum + Number(t.downloaded || 0), 0);
            group.speed = group.tasks.reduce((sum, t) => sum + Number(t.speed || 0), 0);
            group.progress = group.size > 0 ? Math.min(1, group.downloaded / group.size) : 0;
            group.done = group.tasks.filter((t) => t.status === 'completed').length;
            group.failed = group.tasks.filter((t) => t.status === 'error').length;
            // Skipped parts stay visible but never block the package.
            group.skipped = group.tasks.filter((t) => t.status === 'skipped').length;
        }
        return groups;
    };
    const filterBucket = (group) => groupOf({ status: group.status });
    const groupQueueRank = (group) => {
        const waiting = group.tasks.filter((t) => t.status === 'waiting');
        if (waiting.length) return Math.min(...waiting.map((t) => Number(t.queue_position) || 998));
        return 1000 + ({ downloading: 0, debrid_downloading: 0, paused: 1, error: 2, completed: 3, canceled: 4 }[group.status] ?? 9);
    };
    const visibleGroups = () => {
        const needle = state.search.trim().toLowerCase();
        let groups = buildGroups(state.tasks);
        if (state.filter !== 'all') groups = groups.filter((group) => filterBucket(group) === state.filter);
        if (needle) {
            groups = groups.filter((group) => String(group.name).toLowerCase().includes(needle)
                || group.tasks.some((t) => [t.name, t.url, t.category].some((v) => String(v || '').toLowerCase().includes(needle))));
        }
        const rank = { downloading: 0, debrid_downloading: 0, waiting: 1, paused: 2, error: 3, completed: 4, canceled: 5 };
        const cmp = {
            newest: (a, b) => b.newest - a.newest,
            oldest: (a, b) => a.newest - b.newest,
            name: (a, b) => String(a.name).localeCompare(String(b.name)),
            size: (a, b) => (b.size || 0) - (a.size || 0),
            progress: (a, b) => (b.progress || 0) - (a.progress || 0),
            status: (a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9),
            queue: (a, b) => (groupQueueRank(a) - groupQueueRank(b)) || (b.newest - a.newest),
        };
        return groups.sort(cmp[state.sort] || cmp.newest);
    };
    const taskFolder = (task) => {
        const path = String(task.path || '');
        if (!path) return '—';
        if (task.kind === 'http') return path.substring(0, path.lastIndexOf('/')) || '/';
        return path;
    };

    // ── Providers ──────────────────────────────────────────────────────────
    // The backend owns the provider catalogue (capabilities, credential fields,
    // hoster list); the package renders whatever /providers returns.
    const providerList = () => state.providers?.providers || [];
    const providerById = (id) => providerList().find((p) => p.id === id) || null;
    const providerLabel = (id) => providerById(id)?.label || id || '—';
    const providerFields = (id) => providerById(id)?.credentials || [];
    const slotProviderIds = (slot) => state.providers?.slots?.[slot] || [];
    const activeTorrentProvider = () => state.config?.debrid?.provider || '';
    const activeLinkProvider = () => state.config?.debrid?.link_provider || '';
    const accountLine = (provider) => {
        const account = provider?.account || {};
        const parts = [];
        if (account.premium_until) parts.push(`Premium until ${account.premium_until}`);
        if (Number(account.traffic_left_bytes) > 0) parts.push(`${fmtBytes(account.traffic_left_bytes)} left`);
        return parts.join(' · ');
    };
    const providerHint = () => {
        const torrent = providerById(activeTorrentProvider());
        const link = providerById(activeLinkProvider());
        const parts = [];
        if (torrent) parts.push(`Torrents: ${torrent.label}`);
        if (link) parts.push(`Hoster links: ${link.label}${link.hosters?.length ? ` (${link.hosters.length} hosters)` : ''}`);
        return parts.join(' · ');
    };

    // ── Source selection (the core `source` field of POST /api/downloads/tasks) ──
    // '' / 'auto' keeps the core routing, 'direct' pins the built-in HTTP engine,
    // a provider id pins that link provider. Only configured link providers are
    // offered — the catalogue comes from /providers, never hardcoded here.
    const configuredLinkProviders = () => {
        const linkIds = new Set(state.providers?.slots?.link || []);
        return providerList().filter((p) => linkIds.has(p.id)
            && (p.credentials || []).every((f) => !f.secret || f.set));
    };
    const urlHost = (url) => {
        try { return new URL(String(url || '')).hostname.toLowerCase(); } catch { return ''; }
    };
    // Known premium file hosters = union of the hoster lists /providers exposes.
    // Direct HTTP on such a host saves the HTML landing page, not the file.
    const isKnownHosterUrl = (url) => {
        const host = urlHost(url);
        if (!host) return false;
        for (const p of providerList()) {
            for (const known of p.hosters || []) {
                const domain = String(known).toLowerCase();
                if (domain && (host === domain || host.endsWith('.' + domain))) return true;
            }
        }
        return false;
    };
    const sourceInfo = (task) => {
        const raw = String(task?.source || 'auto');
        if (raw === 'direct') return { text: 'Direct HTTP', tone: 'is-info', title: 'Pinned to the built-in HTTP engine' };
        if (raw === 'auto') return { text: 'Auto', tone: '', title: 'Automatic source routing' };
        if (raw.startsWith('engine:')) return { text: 'Engine', tone: 'is-info', title: `Routed through ${raw.slice(7)}` };
        return { text: providerLabel(raw), tone: '', title: `Pinned to ${providerLabel(raw)}` };
    };

    // ── Data ───────────────────────────────────────────────────────────────
    async function loadConfig() {
        state.config = await api('/config');
    }
    async function loadProviders() {
        state.providers = await api('/providers');
    }
    async function loadTasks() {
        const data = await api('/tasks');
        state.tasks = Array.isArray(data?.tasks) ? data.tasks : [];
    }
    async function refresh(quiet = false) {
        try {
            await loadTasks();
            if (!state.config) await loadConfig();
            state.fatal = '';
            setPill('ready', 'Ready');
            // Never rebuild a view while the user is typing in it or mid-drag:
            // the 2 s poll would otherwise wipe the input and drop the click.
            const active = document.activeElement;
            const typing = Boolean(active && root.contains(active)
                && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName));
            if (!typing && !state.dragId && (state.view === 'overview' || state.view === 'downloads')) renderView();
            if (!quiet) await loadConfig();
        } catch (error) {
            state.fatal = error.message || 'Download engine unavailable';
            setPill('offline', 'Offline');
            if (!quiet) renderView();
        }
    }
    function setPill(kind, label) {
        const pill = $('#dm-pill');
        if (!pill) return;
        pill.className = `dm-pill ${kind}`;
        pill.textContent = label;
    }
    function statusLine(text, tone = '') {
        const el = $('#dm-status');
        if (!el) return;
        el.className = `dm-status ${tone}`;
        el.textContent = text || '';
    }

    // ── Views ──────────────────────────────────────────────────────────────
    const summary = () => {
        const active = state.tasks.filter((t) => ACTIVE.has(t.status) && t.status !== 'waiting');
        const speed = state.tasks.reduce((sum, t) => sum + (ACTIVE.has(t.status) ? Number(t.speed || 0) : 0), 0);
        const queued = queueOrder().length;
        const completed = state.tasks.filter((t) => t.status === 'completed').length;
        return `<div class="dm-summary">
            <div><span>Active</span><strong>${active.length}</strong></div>
            <div><span>Speed</span><strong>${fmtSpeed(speed)}</strong></div>
            <div><span>Queued</span><strong>${queued}</strong></div>
            <div><span>Completed</span><strong>${completed}</strong></div>
        </div>`;
    };

    const taskRow = (task, compact = false) => {
        const [label, tone] = STATUS[task.status] || [task.status, ''];
        const percent = pct(task);
        const waiting = task.status === 'waiting';
        const orderable = ORDERABLE.has(task.status);
        const eta = task.speed > 0 && task.size > task.downloaded
            ? fmtEta((task.size - task.downloaded) / task.speed) : '—';
        const canPause = ACTIVE.has(task.status);
        const canResume = task.status === 'paused' || task.status === 'error';
        const canSkip = task.status !== 'completed' && task.status !== 'skipped';
        const canUnskip = task.status === 'skipped';
        const canExtract = task.status === 'completed' && ARCHIVE_NAME_RE.test(String(task.name || ''));
        const extracting = task.extract_state === 'running';
        const extractInfo = task.extract_state === 'done' ? ' · extracted'
            : task.extract_state === 'error' ? ` · <span class="dm-danger">extract failed: ${escHtml(task.extract_error || '')}</span>` : '';
        const barClass = extracting ? 'is-extracting'
            : task.status === 'completed' ? 'is-done'
            : task.status === 'error' ? 'is-error' : '';
        const retryAt = Number(task.retry_at || 0);
        const retryMax = Number(state.config?.retry_max ?? 3);
        const retrying = task.status === 'waiting' && retryAt > Date.now() / 1000;
        const retryInfo = retrying
            ? ` · <span class="dm-danger">retry ${Number(task.retry_count || 1)}/${retryMax} in ${fmtEta(retryAt - Date.now() / 1000)}</span>`
            : (task.retry_count ? ` · ${task.retry_count} retr${Number(task.retry_count) === 1 ? 'y' : 'ies'} used` : '');
        const mirrorCount = Number(task.mirror_count || 1);
        const mirrorInfo = mirrorCount > 1
            ? ` · <span${Number(task.mirror_index || 0) > 0 ? ' class="dm-danger"' : ''}>mirror ${Number(task.mirror_index || 0) + 1}/${mirrorCount}</span>` : '';
        // NZB info early for meta
        const nzbInfo = task.kind === 'nzb' ? (task.nzb || null) : null;
        const segmentDownloaded = Number(nzbInfo?.segment_downloaded || 0);
        const segmentTotal = Number(nzbInfo?.segment_total || 0);
        const hasSegments = segmentTotal > 0 && segmentDownloaded >= 0;
        const segmentMeta = hasSegments ? `segments ${segmentDownloaded}/${segmentTotal}` : '';
        const meta = extracting
            ? `Extracting… · ${fmtBytes(task.downloaded)} / ${fmtBytes(task.size)}`
            : `${hasSegments ? segmentMeta + ' · ' : ''}${percent}% · ${fmtBytes(task.downloaded)} / ${fmtBytes(task.size)} · ${fmtSpeed(task.speed)} · ETA ${eta}${retryInfo}${mirrorInfo}${extractInfo}${task.error ? ` · <span class="dm-danger">${escHtml(task.error)}</span>` : ''}`;
        const actions = compact ? '' : `<td class="actions"><div class="dm-row end">
                ${canPause ? `<button class="dm-btn small" type="button" data-action="pause" data-id="${escAttr(task.id)}" data-testid="dm-pause-${escAttr(task.id)}">Pause</button>` : ''}
                ${canResume ? `<button class="dm-btn small" type="button" data-action="resume" data-id="${escAttr(task.id)}" data-testid="dm-resume-${escAttr(task.id)}">Resume</button>` : ''}
                ${canExtract && task.extract_state !== 'running' ? `<button class="dm-btn small" type="button" data-action="extract" data-id="${escAttr(task.id)}" data-testid="dm-extract-${escAttr(task.id)}">${task.extract_state === 'done' ? 'Extract again' : 'Extract'}</button>` : ''}
                ${orderable ? `<button class="dm-btn small" type="button" data-action="move-up" data-id="${escAttr(task.id)}" title="Start earlier" aria-label="Move ${escAttr(task.name)} earlier" data-testid="dm-up-${escAttr(task.id)}">↑</button>
                    <button class="dm-btn small" type="button" data-action="move-down" data-id="${escAttr(task.id)}" title="Start later" aria-label="Move ${escAttr(task.name)} later" data-testid="dm-down-${escAttr(task.id)}">↓</button>` : ''}
                <button class="dm-btn small" type="button" data-action="details" data-id="${escAttr(task.id)}" data-testid="dm-details-${escAttr(task.id)}">Details</button>
                ${canSkip ? `<button class="dm-btn small" type="button" data-action="skip" data-id="${escAttr(task.id)}" title="Exclude this file from the package" data-testid="dm-skip-${escAttr(task.id)}">Skip</button>` : ''}
                ${canUnskip ? `<button class="dm-btn small" type="button" data-action="unskip" data-id="${escAttr(task.id)}" data-testid="dm-unskip-${escAttr(task.id)}">Unskip</button>` : ''}
                ${task.status === 'paused' ? `<button class="dm-btn small" type="button" data-action="reset" data-id="${escAttr(task.id)}" data-testid="dm-reset-${escAttr(task.id)}">Reset</button>` : ''}
                <button class="dm-btn small danger" type="button" data-action="delete" data-id="${escAttr(task.id)}" data-testid="dm-delete-${escAttr(task.id)}">Delete</button>
            </div></td>`;
        const src = sourceInfo(task);
        const landingWarn = task.source === 'direct' && isKnownHosterUrl(task.url);
        // NZB (#260): Usenet tasks carry the parsed file/segment metadata —
        // a kind tag so the queue distinguishes them from HTTP/torrent rows.
        const nzbTag = nzbInfo
            ? `<span class="dm-tag is-info" title="${escAttr(`Usenet (NZB) — ${Number(nzbInfo.file_count || 0)} files · ${Number(nzbInfo.segment_count || 0)} segments · ${fmtBytes(Number(nzbInfo.total_bytes || 0))}`)}" data-testid="dm-task-kind-nzb-${escAttr(task.id)}">NZB</span>`
            : '';
        // Seeding stats (#252): torrent/debrid tasks carry uploaded/ratio plus
        // the enforced limits; show the live ratio while seeding, else the set limit.
        const uploaded = Number(task.uploaded || 0);
        const ratio = Number(task.ratio || 0);
        const maxRatio = Number(task.max_ratio || 0);
        const maxSeedMinutes = Number(task.max_seed_minutes || 0);
        const hasSeedLimits = maxRatio > 0 || maxSeedMinutes > 0;
        const seedLimitText = [maxRatio > 0 ? `ratio ${maxRatio}` : '', maxSeedMinutes > 0 ? `${maxSeedMinutes} min` : ''].filter(Boolean).join(' · ');
        const seedActionText = task.seed_action === 'remove' ? 'remove' : 'pause';
        const seedingTag = uploaded > 0 || ratio > 0
            ? `<span class="dm-tag is-info" title="Seeding — uploaded ${escAttr(fmtBytes(uploaded))}${hasSeedLimits ? ` · limit ${escAttr(seedLimitText)} → ${seedActionText}` : ''}" data-testid="dm-task-seed-${escAttr(task.id)}">⇡ Seeding · ratio ${ratio.toFixed(2)}</span>`
            : hasSeedLimits
                ? `<span class="dm-tag" title="Seeding limit: ${escAttr(seedLimitText)} → ${seedActionText}" data-testid="dm-task-seedlimit-${escAttr(task.id)}">⇡ Limit ${maxRatio > 0 ? `×${maxRatio}` : `${maxSeedMinutes}m`}</span>`
                : '';
        return `<tr data-task-id="${escAttr(task.id)}" data-status="${escAttr(task.status)}" data-testid="dm-task-${escAttr(task.id)}"${orderable && !compact ? ' draggable="true" tabindex="0"' : ''}>
            <td class="dm-handle">${!compact && orderable ? '<span data-drag-handle title="Drag this row to reorder the queue">⣿</span>' : ''}</td>
            <td>
                <div class="dm-name">${escHtml(task.name)}
                    <span class="dm-tag ${tone}">${escHtml(label)}</span>
                    <span class="dm-tag ${src.tone}" title="${escAttr(src.title)}" data-testid="dm-task-source-${escAttr(task.id)}">${escHtml(src.text)}</span>${nzbTag}${landingWarn ? '<span class="dm-tag is-warn" title="Direct HTTP on a known file hoster saves the HTML landing page, not the file — pick Auto or a provider for the real download." data-testid="dm-task-landing">⚠ Landing page</span>' : ''}
                    ${waiting && task.queue_position ? `<span class="dm-tag is-info">#${task.queue_position}</span>` : ''}
                    ${task.category ? `<span class="dm-tag">${escHtml(task.category)}</span>` : ''}
                    ${seedingTag}
                    ${extracting ? '<span class="dm-tag is-info">Extracting…</span>' : ''}
                </div>
                <div class="dm-bar ${barClass}" role="progressbar" aria-busy="${extracting ? 'true' : 'false'}"${hasSegments ? ` aria-label="segments ${segmentDownloaded}/${segmentTotal}"` : ''}><i style="width:${percent}%"></i></div>
                <div class="dm-meta">${meta}</div>
            </td>
            <td class="path" title="${escAttr(task.path || '')}">${escHtml(task.path || '—')}</td>
            <td class="num">${fmtTime(task.created_at)}</td>
            ${actions}
        </tr>`;
    };

    const packageLimit = async (key, bps) => {
        try {
            await postJson(`/packages/${encodeURIComponent(key)}/limit`, { bps: Number(bps) || 0 });
            notify(bps > 0 ? `Package limited to ${fmtSpeed(bps)}` : 'Package limit removed', 'success');
            await refresh(true);
        } catch (error) { notify(error.message || 'Could not set the package limit', 'error'); }
    };

    const packageRow = (group, compact = false) => {
        const [label, tone] = STATUS[group.status] || [group.status, ''];
        const percent = Math.round((group.progress || 0) * 100);
        const pkgLimit = Number((state.config?.package_limits || {})[group.key] || 0);
        const parts = group.tasks.length;
        const expanded = !compact && state.expanded.has(group.key);
        const firstError = group.tasks.find((t) => t.error)?.error || '';
        const retrying = group.tasks.filter((t) => t.status === 'waiting'
            && Number(t.retry_at || 0) > Date.now() / 1000).length;
        const extractState = group.tasks.map((t) => t.extract_state).find(Boolean) || '';
        const extracting = extractState === 'running';
        const barClass = extracting ? 'is-extracting'
            : group.status === 'completed' ? 'is-done'
            : group.status === 'error' ? 'is-error' : '';
        const meta = extracting
            ? `Extracting… · ${group.done}/${parts} done · ${fmtBytes(group.downloaded)} / ${fmtBytes(group.size)}`
            : `${group.done}/${parts} done · ${percent}% · ${fmtBytes(group.downloaded)} / ${fmtBytes(group.size)} · ${fmtSpeed(group.speed)}${retrying ? ` · ${retrying} retrying` : ''}${firstError ? ` · <span class="dm-danger">${escHtml(firstError)}</span>` : ''}`;
        const canExtract = group.tasks.length > 1 && group.tasks.every((t) => t.status === 'completed')
            && !extracting
            && group.tasks.some((t) => ARCHIVE_NAME_RE.test(String(t.name || '')));
        const canResume = group.tasks.some((t) => t.status === 'paused' || t.status === 'error');
        const canPause = group.tasks.some((t) => ACTIVE.has(t.status));
        const key = escAttr(group.key);
        const actions = compact ? '' : `<td class="actions"><div class="dm-row end">
                ${canResume ? `<button class="dm-btn small" type="button" data-action="pkg-resume" data-key="${key}" data-testid="dm-pkg-resume-${key}">Resume</button>` : ''}
                ${canPause ? `<button class="dm-btn small" type="button" data-action="pkg-pause" data-key="${key}" data-testid="dm-pkg-pause-${key}">Pause</button>` : ''}
                ${canExtract ? `<button class="dm-btn small" type="button" data-action="pkg-extract" data-key="${key}" data-testid="dm-pkg-extract-${key}">${extractState === 'done' ? 'Extract again' : 'Extract'}</button>` : ''}
                ${compact ? '' : `<select class="dm-input dm-mini" data-action="pkg-limit" data-key="${key}" aria-label="Package speed limit" title="Shared bandwidth limit for every part" data-testid="dm-pkg-limit-${key}">
                    ${PACKAGE_LIMITS.map(([bps, text]) => `<option value="${bps}"${pkgLimit === bps ? ' selected' : ''}>${text}</option>`).join('')}
                    ${pkgLimit && !PACKAGE_LIMITS.some(([bps]) => bps === pkgLimit)
                        ? `<option value="${pkgLimit}" selected>${fmtSpeed(pkgLimit)}</option>` : ''}
                </select>`}
                <button class="dm-btn small" type="button" data-action="pkg-toggle" data-key="${key}" aria-expanded="${expanded}" data-testid="dm-pkg-toggle-${key}">${expanded ? 'Hide parts' : 'Show parts'}</button>
                <button class="dm-btn small" type="button" data-action="pkg-details" data-key="${key}" data-testid="dm-pkg-details-${key}">Details</button>
                <button class="dm-btn small danger" type="button" data-action="pkg-delete" data-key="${key}" data-testid="dm-pkg-delete-${key}">Delete</button>
            </div></td>`;
        return `<tr data-package-key="${key}" data-status="${escAttr(group.status)}" data-testid="dm-package-${key}">
            <td class="dm-handle"><span title="Multi-part package">📦</span></td>
            <td>
                <div class="dm-name">${escHtml(group.name)}
                    <span class="dm-tag ${tone}">${escHtml(label)}</span>
                    <span class="dm-tag is-info">${parts} parts</span>
                    ${group.failed ? `<span class="dm-tag is-bad">${group.failed} failed</span>` : ''}
                    ${group.skipped ? `<span class="dm-tag is-warn">${group.skipped} skipped</span>` : ''}
                    ${extracting ? '<span class="dm-tag is-info">Extracting…</span>' : ''}
                    ${extractState === 'done' ? '<span class="dm-tag is-ok">Extracted</span>' : ''}
                    ${extractState === 'error' ? '<span class="dm-tag is-bad">Extract failed</span>' : ''}
                </div>
                <div class="dm-bar ${barClass}" role="progressbar" aria-busy="${extracting ? 'true' : 'false'}"><i style="width:${percent}%"></i></div>
                <div class="dm-meta">${meta}</div>
            </td>
            <td class="path" title="${escAttr(taskFolder(group.tasks[0]))}">${escHtml(taskFolder(group.tasks[0]))}</td>
            <td class="num">${fmtTime(group.newest)}</td>
            ${actions}
        </tr>`;
    };

    const tasksPanel = () => {
        const groups = visibleGroups();
        const counts = { all: 0, active: 0, completed: 0, paused: 0, errors: 0 };
        for (const group of buildGroups(state.tasks)) {
            counts.all += 1;
            const bucket = filterBucket(group);
            if (bucket !== 'all') counts[bucket] += 1;
        }
        const tabs = [['all', 'All'], ['active', 'Active'], ['completed', 'Completed'], ['paused', 'Paused'], ['errors', 'Errors']];
        return `<section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>Downloads</h2><p class="dm-muted">Drag a waiting row (or use ↑ ↓) to change the start order — switch the sort to <strong>Queue order</strong> to see it.</p></div>
                <div class="dm-row">
                    <input class="dm-input dm-search" id="dm-search" data-role="search" placeholder="Search name, URL or category…" value="${escAttr(state.search)}" aria-label="Search downloads" data-testid="dm-search">
                    <select data-role="sort" aria-label="Sort downloads" data-testid="dm-sort">
                        ${[['newest', 'Newest'], ['queue', 'Queue order'], ['oldest', 'Oldest'], ['name', 'Name'], ['size', 'Size'], ['progress', 'Progress'], ['status', 'Status']]
                            .map(([v, l]) => `<option value="${v}"${state.sort === v ? ' selected' : ''}>${l}</option>`).join('')}
                    </select>
                    <button class="dm-btn" type="button" data-action="refresh" data-testid="dm-refresh">Refresh</button>
                    <button class="dm-btn" type="button" data-action="pause-all" data-testid="dm-pause-all">Pause all</button>
                    <button class="dm-btn" type="button" data-action="resume-all" data-testid="dm-resume-all">Resume all</button>
                    <button class="dm-btn" type="button" data-action="clear-completed" data-testid="dm-clear-completed">Clear completed</button>
                    <button class="dm-btn" type="button" data-action="clear-failed" data-testid="dm-clear-failed">Clear failed</button>
                    <button class="dm-btn" type="button" data-action="retry-failed" data-testid="dm-retry-failed">Retry failed</button>
                </div>
            </div>
            <div class="dm-tabs">
                ${tabs.map(([id, label]) => `<button class="dm-tab${state.filter === id ? ' is-active' : ''}" type="button" data-filter="${id}" data-testid="dm-filter-${id}">${label} ${counts[id]}</button>`).join('')}
            </div>
            ${groups.length ? `<div class="dm-scroll"><table class="dm-table">
                <thead><tr><th></th><th>Download</th><th>Destination</th><th style="text-align:right">Added</th><th></th></tr></thead>
                <tbody>${groups.map((group) => {
                    if (group.tasks.length === 1) return taskRow(group.tasks[0]);
                    const rows = [packageRow(group)];
                    if (state.expanded.has(group.key)) rows.push(...group.tasks.map((task) => taskRow(task)));
                    return rows.join('');
                }).join('')}</tbody>
            </table></div>` : `<div class="dm-empty"><strong>Nothing here</strong>No downloads match this view — start one with the Download button.</div>`}
        </section>`;
    };

    const overviewView = () => {
        const active = state.tasks.filter((t) => t.status === 'downloading' || t.status === 'debrid_downloading');
        const queued = queueOrder().length;
        const failures = state.tasks.filter((t) => t.status === 'error').length;
        const speed = state.tasks.reduce((sum, t) => sum + (ACTIVE.has(t.status) ? Number(t.speed || 0) : 0), 0);
        const linkProvider = providerById(activeLinkProvider());
        const recent = buildGroups(state.tasks).sort((a, b) => b.newest - a.newest).slice(0, 5);
        const readyText = failures
            ? `${failures} download(s) stopped with an error — open Downloads to read the message and retry.`
            : active.length
                ? `${active.length} transfer(s) running at ${fmtSpeed(speed)} · ${queued} waiting in the queue.`
                : 'Nothing is downloading right now. Paste a link below, or press Download for the full form.';
        return `<section class="dm-panel dm-ready">
                <span class="dm-check ${failures ? 'waiting' : ''}" aria-hidden="true">${failures ? '!' : '✓'}</span>
                <div><h2>${failures ? 'Attention needed' : 'Ready to download'}</h2><p class="dm-muted">${escHtml(readyText)}</p></div>
            </section>
            ${failures ? `<div class="dm-startup error">${failures} download(s) failed. Provider credentials, expired links and full disks are the usual causes.</div>` : ''}
            ${activeTorrentProvider() ? '' : '<div class="dm-startup">No torrent provider configured — magnet links and .torrent files need one. Hoster links can still use a multihoster. Set both in <strong>Settings → Providers</strong>.</div>'}
            ${summary()}
            <section class="dm-panel">
                <div class="dm-toolbar">
                    <div><h2>New download</h2><p class="dm-muted">Paste an http(s) URL, a magnet link or a premium hoster link.</p></div>
                    <div class="dm-row"><button class="dm-btn" type="button" data-view="add">More options</button></div>
                </div>
                <div class="dm-row" style="margin-top:12px">
                    <input class="dm-input" id="dm-quick-url" placeholder="https://… or magnet:?xt=urn:btih:…" aria-label="Download URL" value="${escAttr(state.quickUrl)}" data-testid="dm-quick-url">
                    <button class="dm-btn primary" type="button" data-action="quick-add" data-testid="dm-quick-add">⬇ Download</button>
                </div>
                <p class="dm-hint">${escHtml(providerHint() || 'No provider configured — http(s) links download directly.')}${linkProvider?.hosters?.length ? ` · ${escHtml(linkProvider.hosters.slice(0, 6).join(', '))}${linkProvider.hosters.length > 6 ? '…' : ''}` : ''}</p>
            </section>
            <section class="dm-panel">
                <div class="dm-toolbar">
                    <div><h2>Recent activity</h2><p class="dm-muted">Newest tasks first.</p></div>
                    <div class="dm-row"><button class="dm-btn" type="button" data-view="downloads">All downloads</button></div>
                </div>
                ${recent.length ? `<div class="dm-scroll"><table class="dm-table">
                    <thead><tr><th></th><th>Download</th><th>Destination</th><th style="text-align:right">Added</th></tr></thead>
                    <tbody>${recent.map((group) => (group.tasks.length > 1 ? packageRow(group, true) : taskRow(group.tasks[0], true))).join('')}</tbody>
                </table></div>` : '<div class="dm-empty"><strong>No downloads yet</strong>Start one above and it will show up here.</div>'}
            </section>
            <section class="dm-panel">
                <h2>How it works</h2>
                <p class="dm-muted" style="margin-top:6px">HTTP links stream straight to the destination. Magnets and .torrent files are resolved by your debrid provider and pulled to the NAS over HTTPS. Waiting tasks start by priority, then oldest first — drag ⣿ to reorder. In-flight data stays in <code>&lt;name&gt;.part</code> and is renamed only when complete.</p>
                <div class="dm-row" style="margin-top:12px"><button class="dm-btn primary" type="button" data-view="add">+ New download</button></div>
            </section>`;
    };

    const addView = () => {
        const categories = state.config?.categories || [];
        return `<form data-form="add" autocomplete="off">
            <section class="dm-panel">
                <h2>1 · Source</h2>
                <p class="dm-muted">A single URL: HTTP(S), a magnet link or a premium hoster link.</p>
                <div class="dm-field full"><label for="dm-add-url">URL or magnet</label>
                    <input class="dm-input" id="dm-add-url" name="url" placeholder="https://example.com/file.iso or magnet:?xt=urn:btih:…" required data-testid="dm-add-url">
                    <p class="dm-hint">${escHtml(providerHint() || 'No provider configured — http(s) links download directly.')}</p></div>
                <div class="dm-field full"><label for="dm-add-source">Download via</label>
                    <select class="dm-input" id="dm-add-source" name="source" data-testid="dm-add-source">
                        <option value="">Auto — known file hoster → link provider, otherwise direct HTTP</option>
                        <option value="direct">Direct HTTP — built-in engine (http(s) URLs only)</option>
                        ${configuredLinkProviders().map((p) => `<option value="${escAttr(p.id)}">${escHtml(p.label)}</option>`).join('')}
                    </select>
                    <p class="dm-hint" id="dm-add-source-hint" data-testid="dm-add-source-hint">Auto routes known file hosters through your link provider and everything else straight to the HTTP engine.</p></div>
                <div class="dm-field full"><label for="dm-add-mirrors">Alternative URLs (optional)</label>
                    <textarea class="dm-input" id="dm-add-mirrors" name="mirrors" rows="2" placeholder="One mirror per line — tried in order when the first source fails" data-testid="dm-add-mirrors"></textarea>
                    <p class="dm-hint">Same file on another hoster (direct link or premium link). A mirror restarts the transfer from zero with its own retry budget.</p></div>
                <div class="dm-fields">
                    <div class="dm-field"><label for="dm-add-name">Display name (optional)</label>
                        <input class="dm-input" id="dm-add-name" name="name" maxlength="255"></div>
                </div>
            </section>
            <section class="dm-panel">
                <h2>2 · Destination</h2>
                <p class="dm-muted">A category destination wins over the default folder; an explicit folder wins over both.</p>
                <div class="dm-field full"><label for="dm-add-category">Category</label>
                    <select class="dm-input" id="dm-add-category" name="category" data-testid="dm-add-category"><option value="">— None —</option>
                        ${categories.map((c) => `<option value="${escAttr(c.name)}">${escHtml(c.name)}${c.save_path ? ` — ${escHtml(c.save_path)}` : ''}${c.name_pattern ? ` · ${escHtml(c.name_pattern)}` : ''}</option>`).join('')}
                    </select>
                    <p class="dm-hint">Applies to the URL above and to every .torrent/.nzb uploaded below.</p></div>
                <div class="dm-field full"><label for="dm-add-folder">Folder (optional)</label>
                    <div class="dm-row"><input class="dm-input" id="dm-add-folder" name="folder" placeholder="Leave blank for the default folder" data-testid="dm-add-folder">
                        <button type="button" class="dm-btn" data-action="pick-folder" data-target="dm-add-folder">Browse…</button></div>
                    <p class="dm-hint">Current default: <code>${escHtml(state.config?.download_dir || '—')}</code>. An explicit folder wins over the category.</p></div>
            </section>
            <section class="dm-panel">
                <h2>3 · Seeding limits (torrents)</h2>
                <p class="dm-muted">Optional per-task limits for magnet/.torrent downloads (#252). Blank falls back to the category default, then to unlimited; when a limit is reached the task is paused or removed.</p>
                <div class="dm-fields" style="margin-top:10px">
                    <div class="dm-field"><label for="dm-add-max-ratio">Max share ratio</label>
                        <input class="dm-input" id="dm-add-max-ratio" name="max_ratio" type="number" min="0" max="1000" step="0.1" placeholder="0 = unlimited" data-testid="dm-add-max-ratio"></div>
                    <div class="dm-field"><label for="dm-add-max-seed">Max seeding time (minutes)</label>
                        <input class="dm-input" id="dm-add-max-seed" name="max_seed_minutes" type="number" min="0" max="43200" step="1" placeholder="Unlimited" data-testid="dm-add-max-seed-minutes"></div>
                    <div class="dm-field"><label for="dm-add-seed-action">When a limit is reached</label>
                        <select class="dm-input" id="dm-add-seed-action" name="seed_action" data-testid="dm-add-seed-action">
                            <option value="">Pause (default)</option>
                            <option value="pause">Pause</option>
                            <option value="remove">Remove from list</option>
                        </select></div>
                </div>
            </section>
            <section class="dm-panel">
                <h2>4 · Torrent files</h2>
                <p class="dm-muted">Upload one or more .torrent files; they are queued through the torrent provider into the category or folder selected in step 2.</p>
                <div class="dm-row" style="margin-top:12px">
                    <input type="file" id="dm-add-torrents" accept=".torrent" multiple aria-label="Torrent files" data-testid="dm-add-torrents">
                    <button class="dm-btn primary" type="button" data-action="upload-torrents" data-testid="dm-upload-torrents">Queue torrents</button>
                </div>
            </section>
            <section class="dm-panel">
                <h2>5 · NZB files (Usenet)</h2>
                <p class="dm-muted">Upload one or more .nzb files; they are parsed on the NAS and queued into the category or folder selected in step 2. Zadania NZB są śledzone w kolejce z postępem segmentów, statusami downloading/error/completed oraz błędami per-file.</p>
                <div class="dm-row" style="margin-top:12px">
                    <input type="file" id="dm-add-nzb" accept=".nzb" multiple aria-label="NZB files" data-testid="dm-add-nzb">
                    <button class="dm-btn primary" type="button" data-action="upload-nzb" data-testid="dm-upload-nzb">Queue NZB files</button>
                </div>
                ${state.nzbErrors.length ? `<div class="dm-startup error" data-testid="dm-nzb-errors" role="alert"><strong>${state.nzbErrors.length} file${state.nzbErrors.length === 1 ? '' : 's'} could not be queued:</strong><ul style="margin:6px 0 0; padding-left:18px">${state.nzbErrors.map((e) => `<li>${escHtml(e)}</li>`).join('')}</ul></div>` : ''}
            </section>
            <div class="dm-form-actions">
                <button class="dm-btn" type="button" data-view="downloads">Cancel</button>
                <button class="dm-btn primary" type="submit" data-testid="dm-add-submit">⬇ Start download</button>
            </div>
        </form>`;
    };

    const categoryRows = (categories) => categories.map((c, i) => `<tr data-cat-row="${i}">
        <td><input class="dm-input" data-cat-name value="${escAttr(c.name || '')}" placeholder="Name" aria-label="Category name"></td>
        <td><input class="dm-input" data-cat-path value="${escAttr(c.save_path || '')}" placeholder="Blank = download dir / name" aria-label="Category destination"></td>
        <td><input class="dm-input" data-cat-pattern value="${escAttr(c.name_pattern || '')}" placeholder="{name}_[{category}]" aria-label="Completed file name pattern" data-testid="dm-cat-pattern"></td>
        <td><input class="dm-input" data-cat-max-ratio type="number" min="0" max="1000" step="0.1" value="${c.max_ratio ?? ''}" placeholder="0 = unlimited" aria-label="Max share ratio" data-testid="dm-cat-max-ratio"></td>
        <td><input class="dm-input" data-cat-max-seed type="number" min="0" max="43200" step="1" value="${c.max_seed_minutes ?? ''}" placeholder="Minutes" aria-label="Max seeding time in minutes" data-testid="dm-cat-max-seed"></td>
        <td><select class="dm-input" data-cat-seed-action aria-label="Action when a seeding limit is reached" data-testid="dm-cat-seed-action">
            <option value="">Pause (default)</option>
            <option value="pause"${c.seed_action === 'pause' ? ' selected' : ''}>Pause</option>
            <option value="remove"${c.seed_action === 'remove' ? ' selected' : ''}>Remove</option>
        </select></td>
        <td class="actions"><button class="dm-btn small danger" type="button" data-action="remove-cat">Remove</button></td>
    </tr>`).join('');

    const rssRows = (feeds) => feeds.map((f, i) => `<tr data-rss-row="${i}" data-feed-id="${escAttr(f.id || '')}">
        <td><input type="checkbox" ${f.enabled ? 'checked' : ''} aria-label="Feed enabled"></td>
        <td><input class="dm-input" data-rss-url value="${escAttr(f.url || '')}" placeholder="https://indexer/rss" aria-label="Feed URL"></td>
        <td><input class="dm-input" data-rss-pattern value="${escAttr(f.pattern || '')}" placeholder="Include regex" aria-label="Include pattern"></td>
        <td><input class="dm-input" data-rss-exclude value="${escAttr(f.exclude || '')}" placeholder="Exclude regex" aria-label="Exclude pattern"></td>
        <td><input class="dm-input" data-rss-category value="${escAttr(f.category || '')}" placeholder="Category" aria-label="Feed category"></td>
        <td><input class="dm-input" data-rss-dest value="${escAttr(f.destination || '')}" placeholder="Destination" aria-label="Feed destination"></td>
        <td><input class="dm-input" data-rss-interval type="number" min="5" max="1440" value="${Number(f.interval_minutes || 15)}" title="Check interval (minutes)" aria-label="Check interval in minutes"></td>
        <td class="actions"><div class="dm-row end">
            <button class="dm-btn small" type="button" data-action="run-rss" data-id="${escAttr(f.id || '')}">Run</button>
            <button class="dm-btn small danger" type="button" data-action="remove-rss" aria-label="Remove feed">×</button>
        </div></td>
    </tr>`).join('');

    const watchRows = (folders) => folders.map((e, i) => `<tr data-watch-row="${i}">
        <td><input class="dm-input" data-watch-name value="${escAttr(e.name || '')}" placeholder="Name" aria-label="Watch folder name"></td>
        <td><input class="dm-input" id="watch-${i}" data-watch-folder value="${escAttr(e.folder || '')}" placeholder="/path/to/torrents" aria-label="Watched folder"></td>
        <td><input class="dm-input" data-watch-dest value="${escAttr(e.destination || '')}" placeholder="Blank = same folder" aria-label="Watch destination"></td>
        <td class="actions"><div class="dm-row end">
            <button class="dm-btn small" type="button" data-action="pick-folder" data-target="watch-${i}">Browse…</button>
            <button class="dm-btn small danger" type="button" data-action="remove-watch" aria-label="Remove folder">×</button>
        </div></td>
    </tr>`).join('');

    const providerSlotOptions = (slot, current) => ['<option value="">— None —</option>']
        .concat(slotProviderIds(slot).map((id) => {
            const provider = providerById(id);
            const label = provider ? `${provider.label} (${provider.kind})` : id;
            return `<option value="${escAttr(id)}"${current === id ? ' selected' : ''}>${escHtml(label)}</option>`;
        })).join('');

    const credentialBlock = (id) => {
        const provider = providerById(id);
        if (!provider) return '';
        const fields = provider.credentials.map((field) => `<div class="dm-field">
                <label for="dm-cred-${escAttr(id)}-${escAttr(field.name)}">${escHtml(field.label)}</label>
                <input class="dm-input" id="dm-cred-${escAttr(id)}-${escAttr(field.name)}" data-provider="${escAttr(id)}" data-field="${escAttr(field.name)}" type="${field.secret ? 'password' : 'text'}" value="${escAttr(field.secret ? '' : (field.value || ''))}" autocomplete="off" placeholder="${escAttr(field.placeholder || (field.secret && field.set ? 'Saved — leave blank to keep it' : 'Paste the credential'))}">
                ${field.secret && field.set ? '<p class="dm-hint">Saved — leave blank to keep it, or type a new value.</p>' : ''}
            </div>`).join('');
        const account = accountLine(provider);
        const hosts = provider.hosters?.length
            ? `<p class="dm-hint">${provider.hosters.length} supported hosters: ${escHtml(provider.hosters.slice(0, 12).join(', '))}${provider.hosters.length > 12 ? '…' : ''}</p>`
            : '';
        return `<div data-cred-block="${escAttr(id)}"${[activeTorrentProvider(), activeLinkProvider()].includes(id) ? '' : ' hidden'}>
            <div class="dm-toolbar">
                <div><h3>${escHtml(provider.label)}</h3><p class="dm-muted">${escHtml(provider.description || '')}</p></div>
                <div class="dm-row"><button class="dm-btn" type="button" data-action="verify-debrid" data-provider="${escAttr(id)}" data-testid="dm-verify-${escAttr(id)}">Verify</button></div>
            </div>
            ${account ? `<p class="dm-hint">${escHtml(account)}</p>` : ''}
            <div class="dm-fields">${fields}</div>
            ${hosts}
        </div>`;
    };
    // Render every provider block once; only the slots currently selected are visible.
    const settingsView = () => {
        const cfg = state.config || {};
        const sched = cfg.schedule || {};
        const limits = cfg.speed_limit || {};
        const credentialBlocks = providerList().map((p) => credentialBlock(p.id)).join('');
        const canSeeKey = typeof cfg.qb_api_key === 'string' && cfg.qb_api_key.startsWith('ethos_');
        return `<section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>General</h2><p class="dm-muted">Destination, concurrency, daily window and bandwidth limits.</p></div>
            </div>
            <form data-form="settings">
                <div class="dm-field"><label for="dm-set-dir">Download folder</label>
                    <div class="dm-row"><input class="dm-input" id="dm-set-dir" value="${escAttr(cfg.download_dir || '')}" data-testid="dm-set-dir">
                        <button class="dm-btn" type="button" data-action="pick-folder" data-target="dm-set-dir">Browse…</button></div></div>
                <div class="dm-fields">
                    <div class="dm-field"><label for="dm-set-concurrent">Max concurrent</label>
                        <input class="dm-input" id="dm-set-concurrent" type="number" min="1" max="16" value="${Number(cfg.max_concurrent || 3)}"></div>
                    <div class="dm-field"><label class="dm-checkline"><input type="checkbox" id="dm-set-schedule" ${sched.enabled ? 'checked' : ''}> Only start inside a daily window</label></div>
                    <div class="dm-field"><label class="dm-checkline"><input type="checkbox" id="dm-set-auto-debrid" ${cfg.auto_download_debrid !== false ? 'checked' : ''}> Pull cached debrid files to the NAS automatically</label></div>
                    <div class="dm-field"><label class="dm-checkline"><input type="checkbox" id="dm-set-auto-retry" ${cfg.auto_retry !== false ? 'checked' : ''}> Retry transient failures with backoff</label></div>
                    <div class="dm-field"><label for="dm-set-retry-max">Retries per download</label><input class="dm-input" id="dm-set-retry-max" type="number" min="0" max="10" value="${Number(cfg.retry_max ?? 3)}"></div>
                    <div class="dm-field"><label for="dm-set-retry-delay">Base retry delay (s)</label><input class="dm-input" id="dm-set-retry-delay" type="number" min="10" max="3600" value="${Number(cfg.retry_delay || 60)}"></div>
                    <div class="dm-field"><label for="dm-set-dup">If the file already exists</label>
                        <select class="dm-input" id="dm-set-dup">
                            ${[['rename', 'Keep both (rename)'], ['skip', 'Skip'], ['overwrite', 'Overwrite']]
                                .map(([value, label]) => `<option value="${value}"${(cfg.duplicate_policy || 'rename') === value ? ' selected' : ''}>${label}</option>`).join('')}
                        </select></div>
                    <div class="dm-field"><label class="dm-checkline"><input type="checkbox" id="dm-set-auto-extract" ${cfg.auto_extract ? 'checked' : ''}> Extract archives after download</label></div>
                    <div class="dm-field"><label class="dm-checkline"><input type="checkbox" id="dm-set-auto-extract-delete" ${cfg.auto_extract_delete ? 'checked' : ''}> Delete archives after a successful extraction</label></div>
                    <div class="dm-field"><label for="dm-set-start">Window start</label><input class="dm-input" id="dm-set-start" type="time" value="${escAttr(sched.start || '01:00')}"></div>
                    <div class="dm-field"><label for="dm-set-end">Window end</label><input class="dm-input" id="dm-set-end" type="time" value="${escAttr(sched.end || '06:00')}"></div>
                    <div class="dm-field"><label for="dm-set-global">Global speed limit (KB/s, 0 = ∞)</label><input class="dm-input" id="dm-set-global" type="number" min="0" value="${Math.round(Number(limits.global_bps || 0) / 1024)}"></div>
                    <div class="dm-field"><label for="dm-set-task">Per-task limit (KB/s)</label><input class="dm-input" id="dm-set-task" type="number" min="0" value="${Math.round(Number(limits.per_task_bps || 0) / 1024)}"></div>
                </div>
                <div class="dm-form-actions"><button class="dm-btn primary" type="submit" data-testid="dm-save-settings">Save settings</button></div>
            </form>
        </section>
        <section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>Providers</h2><p class="dm-muted">Torrents need a debrid service; premium file-hoster links can go through a multihoster. Both slots can be active at once.</p></div>
            </div>
            <form data-form="debrid">
                <div class="dm-fields">
                    <div class="dm-field"><label for="dm-set-provider">Torrent provider</label>
                        <select class="dm-input" id="dm-set-provider" data-testid="dm-set-provider">${providerSlotOptions('torrent', activeTorrentProvider())}</select>
                        <p class="dm-hint">Magnet links and .torrent uploads.</p></div>
                    <div class="dm-field"><label for="dm-set-link-provider">Hoster link provider</label>
                        <select class="dm-input" id="dm-set-link-provider" data-testid="dm-set-link-provider">${providerSlotOptions('link', activeLinkProvider())}</select>
                        <p class="dm-hint">Premium file-hoster links are unlocked through this account.</p></div>
                </div>
                ${credentialBlocks || '<p class="dm-hint">Choose a provider above to enter its credentials.</p>'}
                <div class="dm-form-actions"><button class="dm-btn primary" type="submit" data-testid="dm-save-debrid">Save providers</button></div>
            </form>
        </section>
        <section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>qBittorrent / Sonarr / Radarr</h2><p class="dm-muted">Point *arr at this NAS as a qBittorrent client: host gateway, port 9000, URL base <code>/api/downloads/qb</code>, password = the key below.</p></div>
            </div>
            <div class="dm-def-grid">
                <div><span>API key</span><strong>${canSeeKey ? `<code>${escHtml(cfg.qb_api_key)}</code>` : (cfg.qb_api_key_set ? '•••• admin only' : '—')}</strong></div>
                <div><span>Key state</span><strong>${cfg.qb_api_key_set ? 'configured' : 'not generated'}</strong></div>
            </div>
            ${canSeeKey ? `<div class="dm-form-actions"><button class="dm-btn" type="button" data-action="copy-key">Copy key</button>
                <button class="dm-btn danger" type="button" data-action="rotate-key">Rotate key</button></div>` : ''}
        </section>
        <section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>Categories</h2><p class="dm-muted">A category sets where its downloads land; a blank path means &lt;download dir&gt;/&lt;name&gt;.</p></div>
                <div class="dm-row"><button class="dm-btn" type="button" data-action="add-cat">+ Add category</button>
                    <button class="dm-btn primary" type="button" data-action="save-cats" data-testid="dm-save-cats">Save categories</button></div>
            </div>
            <div class="dm-scroll"><table class="dm-table">
                <thead><tr><th>Name</th><th>Destination</th><th>Name pattern</th><th>Max ratio</th><th>Max seed (min)</th><th>On limit</th><th></th></tr></thead>
                <tbody id="dm-cat-list">${categoryRows(cfg.categories || [])}</tbody></table></div>
        </section>
        <section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>RSS rules</h2><p class="dm-muted">Items matching the include regex (and not the exclude regex) are queued automatically.</p></div>
                <div class="dm-row"><button class="dm-btn" type="button" data-action="add-rss">+ Add feed</button>
                    <button class="dm-btn primary" type="button" data-action="save-rss" data-testid="dm-save-rss">Save RSS</button></div>
            </div>
            <div class="dm-scroll"><table class="dm-table">
                <thead><tr><th>On</th><th>Feed URL</th><th>Include</th><th>Exclude</th><th>Category</th><th>Destination</th><th>Min</th><th></th></tr></thead>
                <tbody id="dm-rss-list">${rssRows(cfg.rss_feeds || [])}</tbody></table></div>
        </section>
        <section class="dm-panel">
            <div class="dm-toolbar">
                <div><h2>Watch folders</h2><p class="dm-muted">New .torrent files dropped here are queued and moved to .processed/.</p></div>
                <div class="dm-row"><button class="dm-btn" type="button" data-action="add-watch">+ Add folder</button>
                    <button class="dm-btn primary" type="button" data-action="save-watch" data-testid="dm-save-watch">Save watch folders</button></div>
            </div>
            <label class="dm-checkline"><input type="checkbox" id="dm-watch-enabled" ${cfg.watch_enabled ? 'checked' : ''}> Enable the watch folders</label>
            <div class="dm-scroll"><table class="dm-table">
                <thead><tr><th>Name</th><th>Watched folder</th><th>Destination</th><th></th></tr></thead>
                <tbody id="dm-watch-list">${watchRows(cfg.watch_folders || [])}</tbody></table></div>
        </section>
        <section class="dm-panel">
            <h2>Package</h2>
            <div class="dm-def-grid">
                <div><span>Package</span><strong>${escHtml(ctx.pkg?.name || 'EthOS Download Manager')}</strong></div>
                <div><span>Version</span><strong>v${escHtml(ctx.pkg?.version || '1.1.0')}</strong></div>
                <div><span>Engine</span><strong>Download Station API</strong></div>
                <div><span>Config store</span><strong>v9 · json_store</strong></div>
            </div>
            <p class="dm-hint">The engine, queue and provider clients live in EthOS core. Removing the package hides this window; running downloads continue.</p>
        </section>`;
    };

    function renderView() {
        const [title, sub] = VIEWS[state.view] || VIEWS.overview;
        $('#dm-title').textContent = title;
        $('#dm-sub').textContent = sub;
        if (state.fatal) statusLine(state.fatal, 'error');
        else statusLine('', '');
        const view = $('#dm-view');
        if (state.fatal && state.view !== 'settings') {
            view.innerHTML = `<section class="dm-panel">
                <div class="dm-startup error">${escHtml(state.fatal)}</div>
                <div class="dm-form-actions"><button class="dm-btn primary" type="button" data-action="retry" data-testid="dm-retry">Retry</button></div>
            </section>`;
            return;
        }
        if (state.view === 'overview') view.innerHTML = overviewView();
        else if (state.view === 'downloads') view.innerHTML = tasksPanel();
        else if (state.view === 'add') view.innerHTML = addView();
        else view.innerHTML = settingsView();
        root.querySelectorAll('[data-view]').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.view === state.view));
    }

    // ── Actions ────────────────────────────────────────────────────────────
    async function taskById(id) { return state.tasks.find((t) => t.id === id); }

    async function taskAction(action, id) {
        const task = await taskById(id);
        if (!task) return;
        if (action === 'details') {
            const lines = [
                `Status: ${STATUS[task.status]?.[0] || task.status}`,
                `Category: ${task.category || '—'}`,
                `Priority: ${task.priority || 0}`,
                `Progress: ${pct(task)}%`,
                `Size: ${fmtBytes(task.downloaded)} / ${fmtBytes(task.size)}`,
                `Speed: ${fmtSpeed(task.speed)}`,
                `Provider: ${task.provider || '—'}${task.debrid_status ? ` (${task.debrid_status})` : ''}`,
                `Download via: ${sourceInfo(task).text}`,
                ...(Number(task.uploaded || 0) > 0 || Number(task.ratio || 0) > 0
                    ? [`Seeding: ratio ${Number(task.ratio || 0).toFixed(2)} · uploaded ${fmtBytes(task.uploaded)}`] : []),
                ...(Number(task.max_ratio || 0) > 0 || Number(task.max_seed_minutes || 0) > 0
                    ? [`Seeding limits: ${[Number(task.max_ratio || 0) > 0 ? `max ratio ${task.max_ratio}` : '', Number(task.max_seed_minutes || 0) > 0 ? `max ${task.max_seed_minutes} min` : ''].filter(Boolean).join(' · ')} → ${task.seed_action === 'remove' ? 'remove' : 'pause'}`] : []),
                `Created: ${fmtTime(task.created_at)}`,
                `Finished: ${fmtTime(task.finished_at)}`,
                `Destination: ${task.path || '—'}`,
                `Source: ${task.url || '—'}`,
            ];
            if (task.error) lines.push(`Error: ${task.error}`);
            // NZB per-file errors
            if (task.kind === 'nzb' && task.nzb) {
                const nzbErrs = [];
                if (Array.isArray(task.nzb.errors)) {
                    for (const e of task.nzb.errors) {
                        if (typeof e === 'string') nzbErrs.push({ name: '', error: e });
                        else if (e && typeof e === 'object') nzbErrs.push({ name: e.name || e.file || '', error: e.error || e.message || '' });
                    }
                } else if (Array.isArray(task.nzb.files)) {
                    for (const f of task.nzb.files) {
                        if (f.error) nzbErrs.push({ name: f.name || '', error: f.error });
                    }
                }
                if (nzbErrs.length) {
                    lines.push('', 'Błędy per-file:');
                    for (const e of nzbErrs.slice(0, 30)) {
                        const name = e.name ? `${e.name}: ` : '';
                        lines.push(`  ${name}${e.error}`);
                    }
                }
            }
            if (Array.isArray(task.files) && task.files.length) {
                lines.push('', `Files (${task.files.filter((f) => f.downloaded_to_nas).length}/${task.files.length} on NAS):`);
                for (const f of task.files.slice(0, 30)) lines.push(`  ${f.downloaded_to_nas ? '✓' : '·'} ${f.name} (${fmtBytes(f.size)})`);
            }
            if (ctx.modal?.alert) await ctx.modal.alert(task.name, lines.join('\n'));
            else notify(task.name, 'info');
            return;
        }
        if (action === 'delete') {
            const ok = await confirmDialog('Delete download?', `"${task.name}" and its downloaded files will be removed.`, 'Delete');
            if (!ok) return;
        }
        if (action === 'reset') {
            const ok = await confirmDialog('Reset download?', `Partial data for "${task.name}" is deleted and the download restarts.`, 'Reset');
            if (!ok) return;
        }
        const job = (action === 'delete' || action === 'reset') && ctx.progress?.startTask
            ? ctx.progress.startTask({ title: action === 'delete' ? `Deleting ${task.name}` : `Resetting ${task.name}`, detail: 'Working…' })
            : null;
        state.busy = true;
        try {
            if (action === 'pause') await postJson(`/tasks/${encodeURIComponent(id)}/pause`);
            else if (action === 'resume') await postJson(`/tasks/${encodeURIComponent(id)}/resume`);
            else if (action === 'reset') await postJson(`/tasks/${encodeURIComponent(id)}/reset`);
            else if (action === 'extract') await postJson(`/tasks/${encodeURIComponent(id)}/extract`);
            else if (action === 'skip') await postJson(`/tasks/${encodeURIComponent(id)}/skip`);
            else if (action === 'unskip') await postJson(`/tasks/${encodeURIComponent(id)}/unskip`);
            else if (action === 'delete') await api(`/tasks/${encodeURIComponent(id)}/cancel?delete_file=true`, { method: 'POST' });
            job?.finish?.('done', { percent: 100 });
            notify(action === 'delete' ? 'Download deleted' : action === 'reset' ? 'Download reset' : action === 'extract' ? 'Extracting archive' : action === 'skip' ? 'Skipped' : action === 'unskip' ? 'Back in the queue' : action === 'pause' ? 'Paused' : 'Resumed', 'success');
            await refresh(true);
        } catch (error) {
            job?.finish?.('failed', { detail: error.message });
            notify(error.message || 'Action failed', 'error');
        } finally {
            state.busy = false;
        }
    }

    async function quickAdd() {
        const input = $('#dm-quick-url');
        const url = (input?.value || state.quickUrl).trim();
        if (!url) return notify('Paste a URL or magnet link', 'error');
        try {
            const task = await postJson('/tasks', { url });
            state.quickUrl = '';
            if (input) input.value = '';
            notify(task?.duplicate ? 'Already in the list' : 'Download started',
                task?.duplicate ? 'info' : 'success');
            await refresh();
        } catch (error) { notify(error.message || 'Could not start the download', 'error'); }
    }

    async function submitAdd(form) {
        const url = form.querySelector('[name="url"]').value.trim();
        if (!url) return notify('URL is required', 'error');
        const mirrors = (form.querySelector('[name="mirrors"]')?.value || '')
            .split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 10);
        const source = form.querySelector('[name="source"]')?.value || '';
        const body = { url, name: form.querySelector('[name="name"]').value.trim() || null,
            folder: form.querySelector('[name="folder"]').value.trim() || null,
            category: form.querySelector('[name="category"]').value || null,
            ...(mirrors.length ? { mirrors } : {}),
            ...(source ? { source } : {}) };
        // Seeding limits (#252) — torrent tasks only; blank = inherit the
        // category default / unlimited, so the keys stay out of the body.
        const maxRatioRaw = (form.querySelector('[name="max_ratio"]')?.value || '').trim();
        const maxSeedRaw = (form.querySelector('[name="max_seed_minutes"]')?.value || '').trim();
        const seedAction = form.querySelector('[name="seed_action"]')?.value || '';
        if (maxRatioRaw !== '' && Number.isFinite(Number(maxRatioRaw))) body.max_ratio = Number(maxRatioRaw);
        if (maxSeedRaw !== '' && Number.isFinite(Number(maxSeedRaw))) body.max_seed_minutes = Math.round(Number(maxSeedRaw));
        if (seedAction) body.seed_action = seedAction;
        try {
            const task = await postJson('/tasks', body);
            notify(task?.duplicate ? 'Already in the list' : 'Download started',
                task?.duplicate ? 'info' : 'success');
            form.reset();
            state.view = 'downloads';
            await refresh();
        } catch (error) { notify(error.message || 'Could not start the download', 'error'); }
    }

    async function uploadTorrents() {
        const input = $('#dm-add-torrents');
        const files = Array.from(input?.files || []);
        if (!files.length) return notify('Choose at least one .torrent file', 'error');
        const folder = $('#dm-add-folder')?.value.trim() || '';
        const category = $('#dm-add-category')?.value || '';
        const job = ctx.progress?.startTask
            ? ctx.progress.startTask({ title: files.length === 1 ? files[0].name : `${files.length} torrents`, total: files.length, detail: 'Uploading…' })
            : null;
        try {
            const formData = new FormData();
            for (const file of files) formData.append('files', file);
            // folder/category are query parameters on the torrent endpoint; a
            // multipart field would be ignored by FastAPI.
            const query = new URLSearchParams();
            if (folder) query.set('folder', folder);
            if (category) query.set('category', category);
            const suffix = query.toString() ? `?${query}` : '';
            const response = await ctx.apiFetch(`/api/downloads/tasks/torrent${suffix}`, { method: 'POST', body: formData });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body?.detail || `HTTP ${response.status}`);
            const failed = Array.isArray(body.errors) ? body.errors.length : 0;
            job?.finish?.(failed ? 'failed' : 'done', { percent: 100, detail: failed ? `${failed} failed` : 'Queued' });
            notify(failed ? `${body.queued?.length || 0} queued, ${failed} failed` : 'Torrents queued', failed ? 'warning' : 'success');
            input.value = '';
            await refresh();
        } catch (error) {
            job?.finish?.('failed', { detail: error.message });
            notify(error.message || 'Upload failed', 'error');
        }
    }

    async function uploadNzb() {
        const input = $('#dm-add-nzb');
        const files = Array.from(input?.files || []);
        if (!files.length) return notify('Choose at least one .nzb file', 'error');
        const folder = $('#dm-add-folder')?.value.trim() || '';
        const category = $('#dm-add-category')?.value || '';
        const job = ctx.progress?.startTask
            ? ctx.progress.startTask({ title: files.length === 1 ? files[0].name : `${files.length} NZB files`, total: files.length, detail: 'Uploading…' })
            : null;
        state.nzbErrors = [];
        try {
            const formData = new FormData();
            for (const file of files) formData.append('files', file);
            // folder/category are query parameters on the nzb endpoint; a
            // multipart field would be ignored by FastAPI.
            const query = new URLSearchParams();
            if (folder) query.set('folder', folder);
            if (category) query.set('category', category);
            const suffix = query.toString() ? `?${query}` : '';
            const response = await ctx.apiFetch(`/api/downloads/tasks/nzb${suffix}`, { method: 'POST', body: formData });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) {
                // Whole batch failed — the API folds the per-file parse errors
                // into `detail`; surface them verbatim, never a bare HTTP code.
                throw new Error(body?.detail || `HTTP ${response.status}`);
            }
            const errors = Array.isArray(body.errors) ? body.errors : [];
            const queued = Array.isArray(body.queued) ? body.queued.length : 0;
            // Per-file parse failures stay visible under the upload button (#260):
            // a partial batch must never fail silently.
            state.nzbErrors = errors.map((e) => `${e?.file || 'unknown'}: ${e?.error || 'parse failed'}`);
            job?.finish?.(errors.length && !queued ? 'failed' : 'done',
                { percent: 100, detail: errors.length ? `${queued} queued, ${errors.length} failed` : 'Queued' });
            notify(errors.length
                ? `${queued} queued, ${errors.length} failed — see the list under the upload button`
                : 'NZB files queued', errors.length ? 'warning' : 'success');
            input.value = '';
            renderView();
            await refresh();
        } catch (error) {
            state.nzbErrors = [error.message || 'Upload failed'];
            job?.finish?.('failed', { detail: error.message });
            notify(error.message || 'NZB upload failed', 'error');
            renderView();
        }
    }

    function settingsPayload() {
        const dir = $('#dm-set-dir')?.value.trim();
        const concurrent = Number($('#dm-set-concurrent')?.value || 3);
        const scheduled = Boolean($('#dm-set-schedule')?.checked);
        const start = $('#dm-set-start')?.value || '01:00';
        const end = $('#dm-set-end')?.value || '06:00';
        const globalKb = Number($('#dm-set-global')?.value || 0);
        const taskKb = Number($('#dm-set-task')?.value || 0);
        return {
            download_dir: dir,
            max_concurrent: concurrent,
            auto_download_debrid: Boolean($('#dm-set-auto-debrid')?.checked),
            auto_retry: Boolean($('#dm-set-auto-retry')?.checked),
            retry_max: Number($('#dm-set-retry-max')?.value || 0),
            retry_delay: Number($('#dm-set-retry-delay')?.value || 60),
            duplicate_policy: $('#dm-set-dup')?.value || 'rename',
            auto_extract: Boolean($('#dm-set-auto-extract')?.checked),
            auto_extract_delete: Boolean($('#dm-set-auto-extract-delete')?.checked),
            schedule: { enabled: scheduled, start, end },
            speed_limit: { global_bps: globalKb * 1024, per_task_bps: taskKb * 1024 },
        };
    }

    async function saveSettings() {
        try {
            await postJson('/config', settingsPayload());
            notify('Settings saved', 'success');
            await loadConfig();
            renderView();
        } catch (error) { saveError(error, 'change settings'); }
    }

    async function saveDebrid() {
        const debrid = {
            provider: $('#dm-set-provider')?.value || '',
            link_provider: $('#dm-set-link-provider')?.value || '',
        };
        for (const providerId of new Set([debrid.provider, debrid.link_provider].filter(Boolean))) {
            for (const field of providerFields(providerId)) {
                const input = root.querySelector(`[data-provider="${providerId}"][data-field="${field.name}"]`);
                const value = (input?.value || '').trim();
                if (!value) continue;
                if (field.secret && value.includes('****')) continue;
                debrid[field.name] = value;
            }
        }
        try {
            await postJson('/config', { debrid });
            notify('Provider settings saved', 'success');
            await Promise.all([loadConfig(), loadProviders()]);
            renderView();
        } catch (error) { saveError(error, 'change provider settings'); }
    }

    async function verifyDebrid(provider) {
        const info = providerById(provider);
        if (!info) return notify('Choose a provider first', 'error');
        const credentials = {};
        for (const field of providerFields(provider)) {
            const input = root.querySelector(`[data-provider="${provider}"][data-field="${field.name}"]`);
            const value = (input?.value || '').trim();
            // A masked/blank secret is verified against the stored value.
            if (!value || (field.secret && value.includes('****'))) continue;
            credentials[field.name] = value;
        }
        try {
            const result = await postJson('/verify', { provider, credentials });
            const account = result?.account || {};
            const extra = account.premium_until ? ` — premium until ${account.premium_until}` : '';
            notify(`${info.label} accepted the credentials${extra}`, 'success');
            await Promise.all([loadConfig(), loadProviders()]);
            renderView();
        } catch (error) {
            if (error.status === 403) notify('Only an admin can verify provider credentials', 'error');
            else notify(error.message || 'Verification failed', 'error');
        }
    }

    async function saveCategories() {
        const rows = [...root.querySelectorAll('[data-cat-row]')];
        const categories = rows.map((row) => {
            const cat = {
                name: row.querySelector('[data-cat-name]').value.trim(),
                save_path: row.querySelector('[data-cat-path]').value.trim(),
            };
            // Per-category name pattern (#254) — the core renames a completed
            // download with it; blank keeps the downloaded file name, so only
            // send what carries one.
            const namePattern = (row.querySelector('[data-cat-pattern]')?.value || '').trim();
            if (namePattern) cat.name_pattern = namePattern;
            // Seeding-limit defaults (#252) ride along per category; the core
            // drops unusable values, so only send what carries one.
            const maxRatio = (row.querySelector('[data-cat-max-ratio]')?.value || '').trim();
            const maxSeed = (row.querySelector('[data-cat-max-seed]')?.value || '').trim();
            const seedAction = row.querySelector('[data-cat-seed-action]')?.value || '';
            if (maxRatio !== '' && Number.isFinite(Number(maxRatio)) && Number(maxRatio) > 0) cat.max_ratio = Number(maxRatio);
            if (maxSeed !== '' && Number.isFinite(Number(maxSeed)) && Number(maxSeed) > 0) cat.max_seed_minutes = Math.round(Number(maxSeed));
            if (seedAction) cat.seed_action = seedAction;
            return cat;
        }).filter((c) => c.name);
        try {
            await postJson('/config', { categories });
            notify('Categories saved', 'success');
            await loadConfig();
            renderView();
        } catch (error) { saveError(error, 'change categories'); }
    }

    function readRssRows() {
        return [...root.querySelectorAll('[data-rss-row]')].map((row, index) => ({
            id: row.dataset.feedId || `rss${index + 1}`,
            enabled: row.querySelector('input[type="checkbox"]').checked,
            url: row.querySelector('[data-rss-url]').value.trim(),
            pattern: row.querySelector('[data-rss-pattern]').value.trim(),
            exclude: row.querySelector('[data-rss-exclude]').value.trim(),
            category: row.querySelector('[data-rss-category]').value.trim(),
            destination: row.querySelector('[data-rss-dest]').value.trim(),
            interval_minutes: Number(row.querySelector('[data-rss-interval]')?.value || 15),
        }));
    }

    async function saveRss() {
        const rss_feeds = readRssRows().filter((f) => f.url);
        try {
            await postJson('/config', { rss_feeds });
            notify('RSS rules saved', 'success');
            await loadConfig();
            renderView();
        } catch (error) { saveError(error, 'change RSS rules'); }
    }

    async function runRss(id) {
        if (!id) return notify('Save the feed first', 'error');
        try {
            const out = await postJson(`/rss/${encodeURIComponent(id)}/run`);
            notify(`RSS run: ${out?.queued || 0} queued`, 'success');
            await refresh(true);
        } catch (error) { notify(error.message || 'RSS run failed', 'error'); }
    }

    async function saveWatch() {
        const rows = [...root.querySelectorAll('[data-watch-row]')];
        const watch_folders = rows.map((row, index) => ({
            name: row.querySelector('[data-watch-name]').value.trim() || `Watch ${index + 1}`,
            folder: row.querySelector('[data-watch-folder]').value.trim(),
            destination: row.querySelector('[data-watch-dest]').value.trim(),
        })).filter((entry) => entry.folder);
        try {
            await postJson('/config', {
                watch_enabled: Boolean($('#dm-watch-enabled')?.checked),
                watch_folders: watch_folders.length ? watch_folders : [{ name: 'Default', folder: '', destination: '' }],
            });
            notify('Watch folders saved', 'success');
            await loadConfig();
            renderView();
        } catch (error) { saveError(error, 'change watch folders'); }
    }

    async function copyKey() {
        const key = state.config?.qb_api_key || '';
        if (!key.startsWith('ethos_')) return notify('Only an admin can view the key', 'error');
        try { await navigator.clipboard.writeText(key); notify('API key copied', 'success'); }
        catch { notify('Could not copy the key', 'error'); }
    }

    async function rotateKey() {
        const ok = await confirmDialog('Rotate API key?', 'Radarr/Sonarr will stop working until you update their download-client password.', 'Rotate');
        if (!ok) return;
        try {
            await postJson('/config/qb-key/rotate');
            await loadConfig();
            notify('API key rotated — update Radarr/Sonarr', 'success');
            renderView();
        } catch (error) { saveError(error, 'rotate the API key'); }
    }

    async function pickFolder(targetId) {
        if (typeof ctx.pickFolder !== 'function') return;
        const input = document.getElementById(targetId);
        const current = input?.value || '';
        try {
            const path = await ctx.pickFolder({
                title: 'Choose folder', startPath: current || '/mnt',
                roots: ['/home', '/mnt', '/media'], acceptLabel: 'Use this folder',
            });
            if (path && input) input.value = path;
        } catch { /* cancelled */ }
    }

    async function reorderQueue(movingId, targetId) {
        if (!movingId || !targetId || movingId === targetId) return;
        const order = orderableOrder().map((t) => t.id);
        const from = order.indexOf(movingId);
        const to = order.indexOf(targetId);
        if (from < 0 || to < 0) return;
        order.splice(from, 1);
        order.splice(to, 0, movingId);
        await sendOrder(order);
        const direction = from > to ? -1 : 1;
        announceReorder(movingId, direction);
    }

    // Buttons are the fallback for browsers/touch where HTML5 drag does not start.
    async function moveTask(id, delta) {
        const order = orderableOrder().map((t) => t.id);
        const from = order.indexOf(id);
        const to = from + delta;
        if (from < 0 || to < 0 || to >= order.length) return;
        order.splice(to, 0, order.splice(from, 1)[0]);
        await sendOrder(order);
        announceReorder(id, delta);
    }

    async function sendOrder(order) {
        if (state.busy) return;
        state.busy = true;
        try {
            await postJson('/tasks/reorder', { order });
            await refresh(true);
        } catch (error) {
            notify(error.message || 'Could not reorder the queue', 'error');
        } finally {
            state.busy = false;
        }
    }

    async function bulkAction(path, label) {
        try {
            const out = await postJson(path);
            const count = Object.values(out || {}).find((v) => typeof v === 'number');
            notify(count ? `${label}: ${count}` : label, 'success');
            await refresh();
        } catch (error) { notify(error.message || 'Action failed', 'error'); }
    }

    async function clearCompleted() {
        const done = state.tasks.filter((t) => t.status === 'completed').length;
        if (!done) return notify('No completed downloads to clear', 'info');
        const ok = await confirmDialog('Clear completed history?',
            `${done} record(s) will be removed from the list. Files stay on disk.`, 'Clear');
        if (!ok) return;
        await bulkAction('/tasks/clear-completed', 'Removed');
    }

    async function clearFailed() {
        const failed = state.tasks.filter((t) => t.status === 'error').length;
        if (!failed) return notify('No failed downloads to clear', 'info');
        const ok = await confirmDialog('Clear failed downloads?',
            `${failed} failed record(s) will be removed. Leftover .part files are deleted; anything already downloaded and the destination folders stay on disk.`, 'Clear');
        if (!ok) return;
        await bulkAction('/tasks/clear-failed', 'Removed');
    }

    async function retryFailed() {
        const failed = state.tasks.filter((t) => t.status === 'error').length;
        if (!failed) return notify('No failed downloads to retry', 'info');
        await bulkAction('/tasks/retry-failed', 'Re-queued');
    }

    // ── Package actions ────────────────────────────────────────────────────
    const packageTasks = (key) => state.tasks
        .filter((t) => t.package_key === key)
        .sort((a, b) => (a.part || 0) - (b.part || 0) || (a.created_at || 0) - (b.created_at || 0));

    async function packageDetails(key) {
        const tasks = packageTasks(key);
        if (!tasks.length) return;
        const name = tasks[0].package || tasks[0].name;
        const lines = tasks.map((t) => {
            const stateLabel = STATUS[t.status]?.[0] || t.status;
            const part = t.part ? `part ${String(t.part).padStart(2, '0')}` : 'file';
            return `${part} — ${stateLabel}: ${t.name}${t.error ? `\n    ${t.error}` : ''}`;
        });
        if (ctx.modal?.alert) await ctx.modal.alert(`${name} (${tasks.length} parts)`, lines.join('\n'));
        else notify(`${name} — ${tasks.length} parts`, 'info');
    }

    async function packageAction(action, key) {
        const tasks = packageTasks(key);
        if (!tasks.length) return;
        if (action === 'delete') {
            const name = tasks[0].package || tasks[0].name;
            const ok = await confirmDialog('Delete package?',
                `${tasks.length} download(s) from "${name}" and their files will be removed.`, 'Delete');
            if (!ok) return;
        }
        const job = action === 'delete' && ctx.progress?.startTask
            ? ctx.progress.startTask({ title: `Deleting ${tasks.length} downloads`, detail: 'Working…' })
            : null;
        state.busy = true;
        try {
            if (action === 'resume') await postJson(`/packages/${encodeURIComponent(key)}/resume`);
            else if (action === 'pause') await postJson(`/packages/${encodeURIComponent(key)}/pause`);
            else if (action === 'extract') await postJson(`/packages/${encodeURIComponent(key)}/extract`);
            else if (action === 'delete') await api(`/packages/${encodeURIComponent(key)}/cancel?delete_file=true`, { method: 'POST' });
            job?.finish?.('done', { percent: 100 });
            notify(action === 'delete' ? 'Package deleted' : action === 'pause' ? 'Package paused' : action === 'extract' ? 'Extracting archive' : 'Package resumed', 'success');
            await refresh(true);
        } catch (error) {
            job?.finish?.('failed', { detail: error.message });
            notify(error.message || 'Action failed', 'error');
        } finally {
            state.busy = false;
        }
    }

    // ── Events ─────────────────────────────────────────────────────────────
    function rowFromEvent(event) {
        return event.target?.closest?.('tr[data-task-id]') || null;
    }

    function onClick(event) {
        const action = event.target.closest('[data-action]');
        if (action) {
            const { action: name, id, key, target, index } = action.dataset;
            if (name === 'refresh' || name === 'retry') { refresh(); return; }
            if (name === 'pause-all') { bulkAction('/tasks/pause-all', 'Paused'); return; }
            if (name === 'resume-all') { bulkAction('/tasks/resume-all', 'Resumed'); return; }
            if (name === 'clear-completed') { clearCompleted(); return; }
            if (name === 'clear-failed') { clearFailed(); return; }
            if (name === 'retry-failed') { retryFailed(); return; }
            if (name === 'pkg-resume' || name === 'pkg-pause' || name === 'pkg-delete' || name === 'pkg-details' || name === 'pkg-extract') {
                if (name === 'pkg-details') packageDetails(key);
                else packageAction(name.slice(4), key);
                return;
            }
            if (name === 'pkg-toggle') {
                if (state.expanded.has(key)) state.expanded.delete(key);
                else state.expanded.add(key);
                renderView();
                return;
            }
            if (name === 'move-up') { moveTask(id, -1); return; }
            if (name === 'move-down') { moveTask(id, 1); return; }
            if (name === 'quick-add') { quickAdd(); return; }
            if (name === 'pause' || name === 'resume' || name === 'reset' || name === 'delete' || name === 'details' || name === 'extract'
                || name === 'skip' || name === 'unskip') { taskAction(name, id); return; }
            if (name === 'pick-folder') { pickFolder(target || id); return; }
            if (name === 'upload-torrents') { uploadTorrents(); return; }
            if (name === 'upload-nzb') { uploadNzb(); return; }
            if (name === 'verify-debrid') { verifyDebrid(action.dataset.provider || ''); return; }
            if (name === 'save-cats') { saveCategories(); return; }
            if (name === 'add-cat') {
                const list = $('#dm-cat-list');
                if (list) list.insertAdjacentHTML('beforeend', categoryRows([{ name: '', save_path: '', name_pattern: '' }]).replace('data-cat-row="0"', `data-cat-row="${list.children.length}"`));
                return;
            }
            if (name === 'remove-cat') { action.closest('[data-cat-row]')?.remove(); return; }
            if (name === 'add-rss') {
                const list = $('#dm-rss-list');
                if (list) list.insertAdjacentHTML('beforeend', rssRows([{ id: `rss${Date.now().toString(36)}`, enabled: true }]));
                return;
            }
            if (name === 'remove-rss') { action.closest('[data-rss-row]')?.remove(); return; }
            if (name === 'run-rss') { runRss(id); return; }
            if (name === 'save-rss') { saveRss(); return; }
            if (name === 'add-watch') {
                const list = $('#dm-watch-list');
                if (list) list.insertAdjacentHTML('beforeend', watchRows([{ name: '', folder: '' }]).replace('data-watch-row="0"', `data-watch-row="${list.children.length}"`));
                return;
            }
            if (name === 'save-watch') { saveWatch(); return; }
            if (name === 'remove-watch') { action.closest('[data-watch-row]')?.remove(); return; }
            if (name === 'copy-key') { copyKey(); return; }
            if (name === 'rotate-key') { rotateKey(); return; }
        }
        const view = event.target.closest('[data-view]');
        if (view) { state.view = view.dataset.view; renderView(); return; }
        const filter = event.target.closest('[data-filter]');
        if (filter) { state.filter = filter.dataset.filter; renderView(); }
    }

    function updateSourceHint() {
        const sel = $('#dm-add-source');
        const urlInput = $('#dm-add-url');
        const hint = $('#dm-add-source-hint');
        if (!sel || !urlInput || !hint) return;
        const warn = sel.value === 'direct' && isKnownHosterUrl(urlInput.value.trim());
        hint.classList.toggle('dm-danger', warn);
        hint.textContent = warn
            ? '⚠ This host serves an HTML landing page — Direct HTTP would save the web page, not the file. Pick Auto or a provider for the real file.'
            : 'Auto routes known file hosters through your link provider and everything else straight to the HTTP engine.';
    }

    function onChange(event) {
        if (event.target.id === 'dm-add-source') { updateSourceHint(); return; }
        if (event.target.dataset.role === 'sort') { state.sort = event.target.value; renderView(); return; }
        if (event.target.dataset.action === 'pkg-limit') {
            void packageLimit(event.target.dataset.key, Number(event.target.value));
            return;
        }
        // Show the credential block of every provider picked in either slot.
        if (event.target.id === 'dm-set-provider' || event.target.id === 'dm-set-link-provider') {
            const selected = new Set([$('#dm-set-provider')?.value, $('#dm-set-link-provider')?.value].filter(Boolean));
            for (const block of root.querySelectorAll('[data-cred-block]')) block.hidden = !selected.has(block.dataset.credBlock);
        }
    }

    function onInput(event) {
        if (event.target.id === 'dm-quick-url') { state.quickUrl = event.target.value; return; }
        if (event.target.id === 'dm-add-url') { updateSourceHint(); return; }
        if (event.target.dataset.role !== 'search') return;
        state.search = event.target.value;
        const needle = state.search.trim().toLowerCase();
        const matchTask = (task) => [task?.name, task?.url, task?.category]
            .map((v) => String(v || '').toLowerCase()).join(' ').includes(needle);
        const packageNameMatches = new Map();
        for (const task of state.tasks) {
            if (!task.package_key) continue;
            const name = String(task.package || task.name || '').toLowerCase();
            packageNameMatches.set(task.package_key,
                packageNameMatches.get(task.package_key) === true || name.includes(needle));
        }
        for (const row of root.querySelectorAll('tbody tr[data-task-id], tbody tr[data-package-key]')) {
            if (row.dataset.packageKey) {
                const tasks = state.tasks.filter((t) => t.package_key === row.dataset.packageKey);
                const nameMatch = packageNameMatches.get(row.dataset.packageKey) === true;
                row.hidden = Boolean(needle) && !nameMatch && !tasks.some(matchTask);
                continue;
            }
            const task = state.tasks.find((t) => t.id === row.dataset.taskId);
            const nameMatch = task?.package_key ? packageNameMatches.get(task.package_key) === true : false;
            row.hidden = Boolean(needle) && !nameMatch && !matchTask(task);
        }
    }

    function onSubmit(event) {
        const form = event.target.closest('form[data-form]');
        if (!form) return;
        event.preventDefault();
        if (form.dataset.form === 'add') submitAdd(form);
        else if (form.dataset.form === 'settings') saveSettings();
        else if (form.dataset.form === 'debrid') saveDebrid();
    }

    function onDragStart(event) {
        const row = rowFromEvent(event);
        if (!row || !ORDERABLE.has(row.dataset.status)) { event.preventDefault(); return; }
        state.dragId = row.dataset.taskId;
        try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', state.dragId); } catch { /* ignore */ }
        row.classList.add('is-drag-source');
    }

    function onDragOver(event) {
        if (!state.dragId) return;
        const row = rowFromEvent(event);
        if (!row || !ORDERABLE.has(row.dataset.status)) return;
        event.preventDefault();
        for (const other of root.querySelectorAll('tbody tr[data-task-id]')) other.classList.remove('is-drop-target');
        row.classList.add('is-drop-target');
    }

    function onDrop(event) {
        if (!state.dragId) return;
        const row = rowFromEvent(event);
        if (!row || !ORDERABLE.has(row.dataset.status)) return;
        event.preventDefault();
        const moving = state.dragId;
        const target = row.dataset.taskId;
        clearDrag();
        reorderQueue(moving, target);
    }

    function clearDrag() {
        state.dragId = '';
        for (const row of root.querySelectorAll('tbody tr[data-task-id]')) row.classList.remove('is-drag-source', 'is-drop-target');
    }

    function onKeyDown(event) {
        const active = document.activeElement;
        if (!active || !root.contains(active)) return;
        // ignore inputs/buttons/selects
        if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(active.tagName)) return;
        const row = active.closest('tr[data-task-id]');
        if (!row) return;
        const id = row.dataset.taskId;
        if (!ORDERABLE.has(row.dataset.status)) return;
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveTask(id, -1);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveTask(id, 1);
        }
    }

    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('dragstart', onDragStart);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('drop', onDrop);
    root.addEventListener('dragend', clearDrag);

    function startPolling() {
        clearInterval(state.timer);
        state.timer = setInterval(() => {
            if (document.hidden) return;
            if (state.view === 'overview' || state.view === 'downloads') refresh(true);
        }, 2000);
    }

    try {
        await Promise.all([loadTasks(), loadConfig(), loadProviders()]);
        state.loaded = true;
        setPill('ready', 'Ready');
    } catch (error) {
        state.fatal = error.message || 'Could not load downloads';
        setPill('offline', 'Offline');
    }
    renderView();
    startPolling();

    return () => {
        clearInterval(state.timer);
        root.removeEventListener('click', onClick);
        root.removeEventListener('keydown', onKeyDown);
        root.removeEventListener('change', onChange);
        root.removeEventListener('input', onInput);
        root.removeEventListener('submit', onSubmit);
        root.removeEventListener('dragstart', onDragStart);
        root.removeEventListener('dragover', onDragOver);
        root.removeEventListener('drop', onDrop);
        root.removeEventListener('dragend', clearDrag);
    };
}
