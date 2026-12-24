/* #174 — window-width responsiveness: the package renders as a blob module
   inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
   layout must key on the WINDOW width, not the browser viewport. render()
   declares the mount element as a named inline-size container (`ts-window`);
   the width breakpoint is a @container query. The height breakpoint stays
   @media — landscape phones (812×375) are fullscreen, where viewport ≈ window.
   One ruleset feeds both at-rules (no duplication). Pattern: backup-manager
   #170 (`bm-window`), documented in skill package-ui. */
const COMPACT_RULES = `.ts-root{flex-direction:column}.ts-side{width:auto;flex-direction:row;align-items:center;gap:10px;padding:10px 12px;border-right:0;border-bottom:1px solid var(--ts-border);overflow-x:auto}.ts-brand{padding:0}.ts-brand small,.ts-side-note{display:none}.ts-nav{flex-direction:row}.ts-nav-item{white-space:nowrap}.ts-side-foot{margin:0 0 0 auto;padding:0}.ts-main{padding:16px}.ts-fields,.ts-summary{grid-template-columns:1fr}`;

const STYLE = `
.ts-root{color-scheme:light;--ts-bg:#eef2f7;--ts-side-bg:rgba(255,255,255,.88);--ts-panel:#fff;--ts-surface:#f4f5f7;--ts-input:#fff;--ts-border:#e3e5e8;--ts-text:#1f2430;--ts-muted:#5b6472;--ts-accent:#2563eb;--ts-accent-soft:rgba(37,99,235,.10);--ts-accent-border:rgba(37,99,235,.45);--ts-green:#15803d;--ts-green-soft:rgba(21,128,61,.12);--ts-green-border:rgba(21,128,61,.35);--ts-red:#b91c1c;--ts-red-soft:rgba(185,28,28,.08);--ts-red-border:rgba(185,28,28,.32);--ts-amber:#b45309;--ts-amber-soft:rgba(180,83,9,.10);--ts-amber-border:rgba(180,83,9,.30);--ts-hover:rgba(15,23,42,.06);--ts-glow-1:rgba(37,99,235,.08);--ts-glow-2:rgba(21,128,61,.06);display:flex;height:100%;overflow:hidden;background:radial-gradient(circle at 8% 4%,var(--ts-glow-1),transparent 40%),radial-gradient(circle at 92% 96%,var(--ts-glow-2),transparent 40%),var(--ts-bg);color:var(--ts-text);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
:root.dark .ts-root{color-scheme:dark;--ts-bg:#08111d;--ts-side-bg:rgba(2,6,23,.45);--ts-panel:rgba(148,163,184,.07);--ts-surface:rgba(15,23,42,.45);--ts-input:rgba(2,6,23,.55);--ts-border:rgba(148,163,184,.22);--ts-text:#e2e8f0;--ts-muted:#94a3b8;--ts-accent:#38bdf8;--ts-accent-soft:rgba(56,189,248,.14);--ts-accent-border:rgba(56,189,248,.55);--ts-green:#4ade80;--ts-green-soft:rgba(74,222,128,.14);--ts-green-border:rgba(74,222,128,.45);--ts-red:#f87171;--ts-red-soft:rgba(248,113,113,.12);--ts-red-border:rgba(248,113,113,.45);--ts-amber:#fbbf24;--ts-amber-soft:rgba(251,191,36,.10);--ts-amber-border:rgba(251,191,36,.45);--ts-hover:rgba(148,163,184,.09);--ts-glow-1:rgba(56,189,248,.16);--ts-glow-2:rgba(74,222,128,.10)}
.ts-root,.ts-root *{box-sizing:border-box}.ts-root button,.ts-root input,.ts-root select,.ts-root textarea{font:inherit}.ts-side{flex:none;width:218px;display:flex;flex-direction:column;gap:16px;padding:20px 14px;border-right:1px solid var(--ts-border);background:var(--ts-side-bg);overflow-y:auto}.ts-brand{display:flex;align-items:center;gap:10px;padding:0 8px}.ts-brand-icon{font-size:26px;line-height:1}.ts-brand strong{display:block;font-size:14px}.ts-brand small{display:block;color:var(--ts-muted);font-size:10px}.ts-nav{display:flex;flex-direction:column;gap:2px}.ts-nav-item{display:block;width:100%;padding:9px 11px;border:0;border-radius:9px;background:transparent;color:var(--ts-muted);font-size:12px;font-weight:600;text-align:left;cursor:pointer}.ts-nav-item:hover,.ts-nav-item.is-active{background:var(--ts-accent-soft);color:var(--ts-text)}.ts-nav-item:focus-visible,.ts-btn:focus-visible,.ts-input:focus-visible,.ts-select:focus-visible{outline:2px solid var(--ts-accent);outline-offset:2px}.ts-side-foot{margin-top:auto;display:flex;flex-direction:column;gap:8px;padding:0 8px}.ts-side-note{color:var(--ts-muted);font-size:10px;line-height:1.6}.ts-pill{align-self:flex-start;padding:5px 10px;border:1px solid var(--ts-border);border-radius:999px;font-size:10px;font-weight:700;white-space:nowrap}.ts-pill.ready{color:var(--ts-green);border-color:var(--ts-green-border);background:var(--ts-green-soft)}.ts-pill.starting{color:var(--ts-amber);border-color:var(--ts-amber-border);background:var(--ts-amber-soft)}.ts-pill.offline{color:var(--ts-red);border-color:var(--ts-red-border);background:var(--ts-red-soft)}.ts-main{flex:1;min-width:0;overflow-y:auto;padding:24px 28px 32px}.ts-main h1{margin:0;font-size:clamp(22px,3.4vw,30px)}.ts-sub{margin:4px 0 0;color:var(--ts-muted);font-size:12px;line-height:1.5}.ts-status{min-height:18px;margin:12px 0 0;color:var(--ts-accent);font-size:12px;font-weight:600}.ts-status.error{color:var(--ts-red)}.ts-status.warn{color:var(--ts-amber)}.ts-view{display:flex;flex-direction:column;gap:14px;margin-top:16px}.ts-panel{padding:17px 18px;border:1px solid var(--ts-border);border-radius:15px;background:var(--ts-panel)}.ts-panel h2{margin:0 0 4px;font-size:13px}.ts-muted{margin:0;color:var(--ts-muted);font-size:11px;line-height:1.55}.ts-toolbar{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}.ts-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ts-btn{padding:8px 13px;border:1px solid var(--ts-border);border-radius:9px;background:var(--ts-surface);color:var(--ts-text);font-size:11px;font-weight:600;cursor:pointer}.ts-btn:hover:not(:disabled){border-color:var(--ts-accent)}.ts-btn:disabled{opacity:.5;cursor:not-allowed}.ts-btn.primary{border-color:var(--ts-accent-border);background:var(--ts-accent-soft)}.ts-btn.danger{border-color:var(--ts-red-border);color:var(--ts-red)}.ts-btn.small{padding:4px 9px;font-size:10px}.ts-label{display:block;margin-bottom:7px;color:var(--ts-muted);font-size:10px;text-transform:uppercase}.ts-input{width:100%;min-width:0;padding:9px 11px;border:1px solid var(--ts-border);border-radius:9px;background:var(--ts-input);color:var(--ts-text);font:12px ui-monospace,SFMono-Regular,Menlo,monospace}.ts-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.ts-field{display:flex;flex-direction:column;gap:6px;margin-top:14px}.ts-field.full{grid-column:1/-1}.ts-checkline{display:flex;align-items:center;gap:8px;color:var(--ts-text);font-size:12px}.ts-checkline input{accent-color:var(--ts-accent)}.ts-form-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--ts-border)}.ts-table{width:100%;border-collapse:collapse;font-size:11px}.ts-table th,.ts-table td{padding:8px 9px;border-bottom:1px solid var(--ts-border);text-align:left;vertical-align:top}.ts-table th{color:var(--ts-muted);font-size:9px;text-transform:uppercase;white-space:nowrap}.ts-table th .ts-sort{border:0;background:transparent;color:inherit;font:inherit;letter-spacing:inherit;text-transform:inherit;cursor:pointer;padding:0}.ts-table th .ts-sort:focus-visible{outline:2px solid var(--ts-accent);outline-offset:2px}.ts-table th[aria-sort="ascending"] .ts-sort::after{content:' ↑'}.ts-table th[aria-sort="descending"] .ts-sort::after{content:' ↓'}.ts-table tbody tr:last-child td{border-bottom:0}.ts-table td.path{font:12px ui-monospace,monospace;word-break:break-all}.ts-table td.actions{text-align:right;white-space:nowrap}.ts-scroll{overflow-x:auto;margin-top:12px}.ts-tag{display:inline-flex;padding:3px 8px;border:1px solid var(--ts-accent-border);border-radius:999px;background:var(--ts-accent-soft);color:var(--ts-accent);font:10px ui-monospace,monospace;white-space:nowrap}.ts-tag.ok{border-color:var(--ts-green-border);background:var(--ts-green-soft);color:var(--ts-green)}.ts-tag.warn{border-color:var(--ts-amber-border);background:var(--ts-amber-soft);color:var(--ts-amber)}.ts-tag.bad{border-color:var(--ts-red-border);background:var(--ts-red-soft);color:var(--ts-red)}.ts-empty{padding:24px;border:1px dashed var(--ts-border);border-radius:11px;color:var(--ts-muted);font-size:11px;text-align:center}.ts-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}.ts-summary>div{padding:11px;border:1px solid var(--ts-border);border-radius:10px;background:var(--ts-surface)}.ts-summary span{display:block;margin-bottom:4px;color:var(--ts-muted);font-size:9px;text-transform:uppercase}.ts-summary strong{font-size:20px;font-variant-numeric:tabular-nums}.ts-error{min-height:16px;color:var(--ts-red);font-size:11px}.ts-select{width:100%;padding:9px 11px;border:1px solid var(--ts-border);border-radius:9px;background:var(--ts-input);color:var(--ts-text);font-size:12px}.ts-out{max-width:340px;font:10px ui-monospace,monospace;color:var(--ts-muted);white-space:pre-wrap;word-break:break-word;max-height:54px;overflow:hidden}.ts-startup{padding:9px 11px;border:1px solid var(--ts-amber-border);border-radius:9px;background:var(--ts-amber-soft);color:var(--ts-muted);font-size:11px;line-height:1.55}
/* #174: narrow WINDOW (not viewport) → horizontal strip; short viewport
   (landscape phone, fullscreen) → same compact layout via @media. */
@container ts-window (max-width: 780px) {${COMPACT_RULES}}
@media (max-height: 500px) {${COMPACT_RULES}}
@media(prefers-reduced-motion:reduce){.ts-root *{transition:none!important;animation:none!important}}
`;
const VIEWS = { jobs: 'Scheduled jobs', runs: 'Run history' };
const esc = (ctx, value) => ctx.escape.html(String(value ?? ''));
const attr = (ctx, value) => ctx.escape.attr(String(value ?? ''));
async function api(ctx, path, options = {}) {
    const response = await ctx.apiFetch(path, options);
    if (!response.ok) {
        let detail = `Request failed (${response.status})`;
        try {
            const body = await response.clone().json();
            if (typeof body.detail === 'string') detail = body.detail;
        } catch (_) { /* Keep the status-only error for non-JSON responses. */ }
        throw new Error(detail);
    }
    return response.status === 204 ? null : response.json();
}
const fmtTime = (iso) => {
    if (!iso) return '—';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString();
};
const shortOutput = (text, limit = 160) => {
    const clean = String(text ?? '').trim();
    if (!clean) return '';
    return clean.length > limit ? `${clean.slice(0, limit)}…` : clean;
};
// Client-side sorting over the loaded rows (package-ui table sorting
// standard, ethos-packages#193/#204): sortable headers with aria-sort;
// .ts-sort copies the ethos-cleaner .dc-sort style. Pure comparators so the
// guard test can drive them through a Node hook without touching the DOM.
const jobName = (job) => (job.comment || '').trim() || shortOutput(job.command, 60) || '(no comment)';
function sortJobs(jobs, sort) {
    const list = [...(jobs || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'name') cmp = jobName(a).localeCompare(jobName(b));
        else if (sort.key === 'schedule') cmp = String(a.schedule || '').localeCompare(String(b.schedule || ''));
        else if (sort.key === 'next_run') cmp = String(a.next_run || '').localeCompare(String(b.next_run || ''));
        else if (sort.key === 'state') cmp = Number(a.enabled !== false) - Number(b.enabled !== false);
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}
function sortRuns(runs, sort) {
    const list = [...(runs || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'time') cmp = String(a.timestamp || '').localeCompare(String(b.timestamp || ''));
        else if (sort.key === 'trigger') cmp = String(a.trigger || '').localeCompare(String(b.trigger || ''));
        else if (sort.key === 'status') cmp = String(a.status || '').localeCompare(String(b.status || ''));
        else if (sort.key === 'exit') cmp = Number(a.exit_code ?? 0) - Number(b.exit_code ?? 0);
        else if (sort.key === 'duration') cmp = Number(a.duration_s ?? 0) - Number(b.duration_s ?? 0);
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}
function sortTh(table, key, label, activeKey, dir) {
    const active = activeKey === key;
    const aria = active ? (dir === 1 ? 'ascending' : 'descending') : 'none';
    return `<th aria-sort="${aria}"><button class="ts-sort" type="button"
        data-action="table-sort" data-table="${table}" data-sort="${key}"
        data-testid="scheduler-${table}-sort-${key}">${label}</button></th>`;
}
export async function render(container, ctx) {
    // #174: declare the mount element as the sizing context — a named
    // inline-size container the shell's @container rules key on (window
    // width), because @media answers to the browser viewport instead.
    container.style.containerType = 'inline-size';
    container.style.containerName = 'ts-window';
    if (!document.getElementById('task-scheduler-package-style')) {
        const style = document.createElement('style');
        style.id = 'task-scheduler-package-style';
        style.textContent = STYLE;
        document.head.appendChild(style);
    }
    const state = {
        view: 'jobs', jobs: [], runs: [], selectedJob: '', loaded: false, busy: false,
        jobsSort: { key: 'name', dir: 1 }, runsSort: { key: 'time', dir: -1 },
    };
    const root = document.createElement('div');
    root.className = 'ts-root';
    root.innerHTML = `<aside class="ts-side">
        <div class="ts-brand"><span class="ts-brand-icon" aria-hidden="true">⏰</span><div><strong>Task Scheduler</strong><small>EthOS package</small></div></div>
        <nav class="ts-nav" aria-label="Task Scheduler sections">${Object.entries(VIEWS).map(([id, label], index) => `<button class="ts-nav-item${index === 0 ? ' is-active' : ''}" type="button" data-action="view" data-view="${id}">${label}</button>`).join('')}</nav>
        <div class="ts-side-foot"><span class="ts-pill starting" data-testid="scheduler-pill" role="status" aria-live="polite">Connecting</span><span class="ts-side-note">Managed cron jobs run as the EthOS service user. Admin only.</span></div>
    </aside><main class="ts-main"><header><h1 data-testid="scheduler-title">Scheduled jobs</h1><p class="ts-sub" data-testid="scheduler-subtitle">Cron jobs managed by EthOS, their next run and last result.</p><p class="ts-status" data-testid="scheduler-status" role="status" aria-live="polite"></p></header><div class="ts-view" data-testid="scheduler-view"></div></main>`;
    container.replaceChildren(root);
    const $ = (selector) => root.querySelector(selector);
    const viewRoot = $('[data-testid="scheduler-view"]');
    const notify = (message, kind = 'info') => ctx.notifications.toast(message, kind);
    const confirm = (title, message, okText) => new Promise((resolve) => {
        const dialog = ctx.modal.confirm({
            title,
            message,
            okText,
            onConfirm: () => resolve(true),
            onCancel: () => resolve(false),
        });
        dialog.querySelector('[data-testid="unified-confirm-close"]')?.addEventListener(
            'click', () => resolve(false), { once: true },
        );
    });
    function notice(message = '', kind = '') {
        const status = $('[data-testid="scheduler-status"]');
        status.textContent = message;
        status.className = `ts-status${kind ? ` ${kind}` : ''}`;
    }
    function pill(mode, text) {
        const element = $('[data-testid="scheduler-pill"]');
        element.className = `ts-pill ${mode}`;
        element.textContent = text;
    }
    function header() {
        const jobsView = state.view === 'jobs';
        root.querySelector('h1').textContent = VIEWS[state.view];
        $('[data-testid="scheduler-subtitle"]').textContent = jobsView
            ? 'Cron jobs managed by EthOS, their next run and last result.'
            : 'Recent executions of a job: exit code, duration and output.';
        root.querySelectorAll('[data-action="view"]').forEach((button) => {
            button.classList.toggle('is-active', button.dataset.view === state.view);
        });
    }
    function lastRunTag(job) {
        const run = job.last_run;
        if (!run) return '<span class="ts-tag" data-testid="job-last-none">no runs yet</span>';
        const ok = run.status === 'success';
        const when = fmtTime(run.timestamp);
        return `<span class="ts-tag ${ok ? 'ok' : 'bad'}" title="${attr(ctx, `${when} · ${run.trigger || ''}`)}" data-testid="job-last-result">${ok ? 'ok' : `exit ${esc(ctx, run.exit_code)}`} · ${esc(ctx, when)}</span>`;
    }
    function summaryTiles() {
        const jobs = state.jobs;
        const enabled = jobs.filter((job) => job.enabled !== false).length;
        const failed = jobs.filter((job) => job.last_run && job.last_run.status !== 'success').length;
        const upcoming = jobs.map((job) => job.next_run).filter(Boolean).sort();
        return `<div class="ts-summary" data-testid="scheduler-summary">
            <div><span>Jobs</span><strong>${jobs.length}</strong></div>
            <div><span>Enabled</span><strong>${enabled}</strong></div>
            <div><span>Last run failed</span><strong>${failed}</strong></div>
            <div><span>Next run</span><strong style="font-size:12px">${esc(ctx, upcoming[0] ? fmtTime(upcoming[0]) : '—')}</strong></div>
        </div>`;
    }
    function renderJobs() {
        const jobs = state.jobs;
        const toolbar = `<div class="ts-toolbar"><div><h2 style="margin:0">Scheduled jobs</h2><p class="ts-muted">Every EthOS-managed cron job. Writes go through the core API.</p></div>
            <div class="ts-row"><button class="ts-btn primary" type="button" data-action="new-job" data-testid="scheduler-new-job">New job</button><button class="ts-btn" type="button" data-action="refresh" data-testid="scheduler-refresh">Refresh</button></div></div>`;
        if (!state.loaded) {
            viewRoot.innerHTML = `${toolbar}<div class="ts-empty" data-testid="scheduler-loading">Loading jobs…</div>`;
            return;
        }
        if (!jobs.length) {
            viewRoot.innerHTML = `${toolbar}<div class="ts-empty" data-testid="scheduler-empty">No scheduled jobs yet. Create one with “New job” — e.g. schedule <code>* * * * *</code> and command <code>echo test</code>.</div>`;
            return;
        }
        const rows = sortJobs(jobs, state.jobsSort).map((job) => {
            const enabled = job.enabled !== false;
            const name = jobName(job);
            return `<tr data-testid="scheduler-job-row" data-job-id="${attr(ctx, job.id)}">
                <td><strong>${esc(ctx, name)}</strong><div class="ts-out" title="${attr(ctx, job.command)}">${esc(ctx, shortOutput(job.command, 80))}</div></td>
                <td><span class="ts-tag">${esc(ctx, job.schedule)}</span><div class="ts-muted">${esc(ctx, job.description || '')}</div></td>
                <td>${esc(ctx, fmtTime(job.next_run))}</td>
                <td>${lastRunTag(job)}</td>
                <td>${enabled ? '<span class="ts-tag ok" data-testid="job-enabled">enabled</span>' : '<span class="ts-tag warn" data-testid="job-disabled">disabled</span>'}</td>
                <td class="actions">
                    <button class="ts-btn small" type="button" data-action="run-now" data-id="${attr(ctx, job.id)}" data-testid="job-run-now">Run now</button>
                    <button class="ts-btn small" type="button" data-action="logs" data-id="${attr(ctx, job.id)}" data-testid="job-logs">Logs</button>
                    <button class="ts-btn small" type="button" data-action="toggle" data-id="${attr(ctx, job.id)}" data-testid="job-toggle">${enabled ? 'Disable' : 'Enable'}</button>
                    <button class="ts-btn small" type="button" data-action="edit" data-id="${attr(ctx, job.id)}" data-testid="job-edit">Edit</button>
                    <button class="ts-btn small danger" type="button" data-action="delete" data-id="${attr(ctx, job.id)}" data-testid="job-delete">Delete</button>
                </td>
            </tr>`;
        }).join('');
        viewRoot.innerHTML = `${toolbar}${summaryTiles()}<section class="ts-panel"><div class="ts-scroll"><table class="ts-table" data-testid="scheduler-job-table"><thead><tr>${sortTh('jobs', 'name', 'Job', state.jobsSort.key, state.jobsSort.dir)}${sortTh('jobs', 'schedule', 'Schedule', state.jobsSort.key, state.jobsSort.dir)}${sortTh('jobs', 'next_run', 'Next run', state.jobsSort.key, state.jobsSort.dir)}<th>Last result</th>${sortTh('jobs', 'state', 'State', state.jobsSort.key, state.jobsSort.dir)}<th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
    }
    function renderRuns() {
        const jobs = state.jobs;
        if (!jobs.length) {
            viewRoot.innerHTML = `<div class="ts-toolbar"><div><h2 style="margin:0">Run history</h2><p class="ts-muted">Recent executions per job.</p></div><div class="ts-row"><button class="ts-btn" type="button" data-action="refresh" data-testid="scheduler-refresh">Refresh</button></div></div><div class="ts-empty" data-testid="scheduler-runs-empty">No jobs to show history for yet.</div>`;
            return;
        }
        if (!state.selectedJob || !jobs.some((job) => job.id === state.selectedJob)) {
            state.selectedJob = jobs[0].id;
        }
        const options = jobs.map((job) => `<option value="${attr(ctx, job.id)}" ${job.id === state.selectedJob ? 'selected' : ''}>${esc(ctx, (job.comment || '').trim() || shortOutput(job.command, 50) || job.id)}</option>`).join('');
        const toolbar = `<div class="ts-toolbar"><div><h2 style="margin:0">Run history</h2><p class="ts-muted">Last executions of the selected job (newest first).</p></div>
            <div class="ts-row"><select class="ts-select" data-testid="scheduler-runs-job" aria-label="Select job" style="width:auto;min-width:220px">${options}</select><button class="ts-btn" type="button" data-action="refresh-runs" data-testid="scheduler-refresh-runs">Refresh</button></div></div>`;
        let body;
        if (!state.runs.length) {
            body = `<div class="ts-empty" data-testid="scheduler-runs-none">No runs recorded for this job yet. Use “Run now” on the jobs list, or wait for the schedule to fire.</div>`;
        } else {
            const rows = sortRuns(state.runs, state.runsSort).map((run) => {
                const ok = run.status === 'success';
                const output = shortOutput(run.stdout || run.stderr || '', 200);
                return `<tr data-testid="scheduler-run-row">
                    <td>${esc(ctx, fmtTime(run.timestamp))}</td>
                    <td><span class="ts-tag">${esc(ctx, run.trigger || '—')}</span></td>
                    <td><span class="ts-tag ${ok ? 'ok' : 'bad'}" data-testid="run-status">${ok ? 'success' : 'failed'}</span></td>
                    <td>${esc(ctx, run.exit_code ?? '—')}</td>
                    <td>${esc(ctx, typeof run.duration_s === 'number' ? `${run.duration_s}s` : '—')}</td>
                    <td><div class="ts-out" title="${attr(ctx, (run.stdout || '') + (run.stderr ? `\n${run.stderr}` : ''))}">${esc(ctx, output)}</div></td>
                </tr>`;
            }).join('');
            body = `<section class="ts-panel"><div class="ts-scroll"><table class="ts-table" data-testid="scheduler-runs-table"><thead><tr>${sortTh('runs', 'time', 'Time', state.runsSort.key, state.runsSort.dir)}${sortTh('runs', 'trigger', 'Trigger', state.runsSort.key, state.runsSort.dir)}${sortTh('runs', 'status', 'Status', state.runsSort.key, state.runsSort.dir)}${sortTh('runs', 'exit', 'Exit', state.runsSort.key, state.runsSort.dir)}${sortTh('runs', 'duration', 'Duration', state.runsSort.key, state.runsSort.dir)}<th>Output</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
        }
        viewRoot.innerHTML = toolbar + body;
    }
    function renderView() {
        header();
        if (state.view === 'jobs') renderJobs(); else renderRuns();
    }
    async function loadJobs() {
        const jobs = await api(ctx, '/api/cron');
        state.jobs = Array.isArray(jobs) ? jobs : [];
        state.loaded = true;
    }
    async function loadRuns(jobId) {
        const data = await api(ctx, `/api/cron/${encodeURIComponent(jobId)}/runs?limit=20`);
        state.runs = Array.isArray(data?.runs) ? data.runs : [];
    }
    async function refresh() {
        try {
            await loadJobs();
            pill('ready', `${state.jobs.length} job${state.jobs.length === 1 ? '' : 's'}`);
            notice('');
            if (state.view === 'runs' && state.selectedJob) await loadRuns(state.selectedJob);
            renderView();
        } catch (error) {
            state.loaded = true;
            pill('offline', 'API error');
            notice(error.message, 'error');
            renderView();
        }
    }
    function jobForm(job) {
        const editing = Boolean(job);
        const bodyHtml = `<div class="ts-fields">
            <div class="ts-field"><label class="ts-label" for="ts-schedule">Schedule (cron)</label><input class="ts-input" id="ts-schedule" name="schedule" type="text" placeholder="*/15 * * * *" value="${attr(ctx, job?.schedule || '')}" required></div>
            <div class="ts-field"><label class="ts-label" for="ts-comment">Comment / name</label><input class="ts-input" id="ts-comment" name="comment" type="text" placeholder="Nightly backup" value="${attr(ctx, job?.comment || '')}"></div>
            <div class="ts-field full"><label class="ts-label" for="ts-command">Command</label><input class="ts-input" id="ts-command" name="command" type="text" placeholder="/usr/local/bin/backup.sh" value="${attr(ctx, job?.command || '')}" required></div>
            <div class="ts-field full"><label class="ts-checkline"><input type="checkbox" name="enabled" ${job?.enabled === false ? '' : 'checked'}> Enabled</label></div>
        </div><p class="ts-muted" style="margin-top:12px">The schedule is validated by EthOS; an invalid expression is rejected before anything is written. Jobs run as the EthOS service user.</p>`;
        return ctx.modal.form({
            title: editing ? `Edit job: ${job.comment || shortOutput(job.command, 40)}` : 'New cron job',
            bodyHtml,
            confirmLabel: editing ? 'Save changes' : 'Create job',
            validate: (values) => {
                if (!String(values.schedule || '').trim()) return 'Schedule is required (e.g. */15 * * * *).';
                if (!String(values.command || '').trim()) return 'Command is required.';
                return null;
            },
            onSubmit: async (values, { setError }) => {
                const payload = {
                    schedule: String(values.schedule || '').trim(),
                    command: String(values.command || '').trim(),
                    comment: String(values.comment || '').trim(),
                    enabled: values.enabled !== false,
                };
                try {
                    if (editing) {
                        await api(ctx, `/api/cron/${encodeURIComponent(job.id)}`, {
                            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
                        });
                    } else {
                        await api(ctx, '/api/cron', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
                        });
                    }
                    notify(editing ? 'Job updated.' : 'Job created.', 'success');
                } catch (error) { setError(error.message); return false; }
                return true;
            },
        });
    }
    root.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-action]');
        if (!button || !root.contains(button)) return;
        const { action, view, id } = button.dataset;
        const job = state.jobs.find((item) => item.id === id);
        try {
            if (action === 'table-sort') {
                // package-ui table sorting standard (#193/#204): same key
                // toggles direction, a new key starts ascending.
                const sortState = button.dataset.table === 'jobs' ? state.jobsSort : state.runsSort;
                const key = button.dataset.sort;
                if (sortState.key === key) sortState.dir *= -1;
                else {
                    sortState.key = key;
                    sortState.dir = 1;
                }
                renderView();
                return;
            }
            if (action === 'view') {
                state.view = view; notice(''); renderView();
                if (view === 'runs' && state.loaded && state.selectedJob) { await loadRuns(state.selectedJob); renderView(); }
                return;
            }
            if (action === 'refresh' || action === 'refresh-runs') {
                if (action === 'refresh-runs' && state.selectedJob) { await loadRuns(state.selectedJob); renderView(); }
                else await refresh();
                return;
            }
            if (action === 'new-job') {
                const result = await jobForm(null);
                if (result) await refresh();
                return;
            }
            if (action === 'edit' && job) {
                const result = await jobForm(job);
                if (result) await refresh();
                return;
            }
            if (action === 'toggle' && job) {
                await api(ctx, `/api/cron/${encodeURIComponent(job.id)}`, {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ enabled: job.enabled === false }),
                });
                notify(job.enabled === false ? 'Job enabled.' : 'Job disabled.', 'success');
                await refresh();
                return;
            }
            if (action === 'delete' && job) {
                const name = (job.comment || '').trim() || shortOutput(job.command, 60);
                const ok = await confirm('Delete cron job', `Delete “${name}”? The crontab entry is removed. This cannot be undone.`, 'Delete');
                if (!ok) return;
                await api(ctx, `/api/cron/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
                notify('Job deleted.', 'success');
                await refresh();
                return;
            }
            if (action === 'run-now' && job) {
                const task = ctx.progress.startTask(`Running “${(job.comment || '').trim() || shortOutput(job.command, 40)}”`, 0);
                try {
                    task.update(50, 'Executing…');
                    const record = await api(ctx, `/api/cron/${encodeURIComponent(job.id)}/run`, { method: 'POST' });
                    task.finish(100, record.status === 'success' ? 'Finished with exit code 0.' : `Finished with exit code ${record.exit_code}.`);
                    if (record.status === 'success') notify('Job finished successfully.', 'success');
                    else notify(`Job failed (exit ${record.exit_code}).`, 'error');
                } catch (error) {
                    task.finish(100, 'Run failed.');
                    throw error;
                } finally {
                    await refresh();
                }
                return;
            }
            if (action === 'logs' && job) {
                state.view = 'runs'; state.selectedJob = job.id; state.runs = []; notice('');
                renderView();
                await loadRuns(job.id);
                renderView();
                return;
            }
        } catch (error) {
            notice(error.message, 'error');
            notify(error.message, 'error');
        }
    });
    root.addEventListener('change', async (event) => {
        const select = event.target.closest('[data-testid="scheduler-runs-job"]');
        if (!select) return;
        state.selectedJob = select.value;
        state.runs = [];
        try {
            await loadRuns(state.selectedJob);
        } catch (error) {
            notice(error.message, 'error');
        }
        renderView();
    });
    ctx.log('info', 'Task Scheduler opened');
    await refresh();
}