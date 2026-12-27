// EthOS native package UI — EthOS Backup Manager
// Contract: export function render(container, ctx). The engine lives in EthOS
// core; this module only calls /api/backup/* through ctx.apiFetch.
//
// Visual contract: same shell as EthOS AntiVirus / Domains / VMM — 218 px rail,
// tokens from the package-theme skill, panels, summary tiles, tables, tags.

/* #170 — window-width responsiveness: the package renders as a blob module
   inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
   layout must key on the WINDOW width, not the browser viewport. render()
   declares the mount element as a named inline-size container (`bm-window`);
   the width breakpoint is a @container query. The height breakpoint stays
   @media — landscape phones (812×375) are fullscreen, where viewport ≈ window.
   One ruleset feeds both at-rules (no duplication). Pattern: ethos-editor
   #169 (`ed-window`), documented in skill package-ui. */
const COMPACT_RULES = `
    .bm-root { flex-direction: column; }
    .bm-side { width: auto; flex-direction: row; align-items: center; gap: 10px; padding: 10px 12px; border-right: 0; border-bottom: 1px solid var(--bm-border); overflow-x: auto; scrollbar-width: thin; -webkit-overflow-scrolling: touch; }
    .bm-brand { padding: 0; }
    .bm-brand small, .bm-side-note { display: none; }
    .bm-nav { flex-direction: row; }
    .bm-nav-item { white-space: nowrap; }
    .bm-side-foot { margin: 0 0 0 auto; padding: 0; }
    .bm-main { padding: 16px; }
    .bm-summary, .bm-fields { grid-template-columns: 1fr; }
`;

const STYLE = `
.bm-root {
    color-scheme: light;
    --bm-bg: #eef2f7;
    --bm-side-bg: rgba(255, 255, 255, 0.88);
    --bm-panel: #ffffff;
    --bm-surface: #f4f5f7;
    --bm-input-bg: #ffffff;
    --bm-border: #e3e5e8;
    --bm-text: #1f2430;
    --bm-muted: #5b6472;
    --bm-accent: #2563eb;
    --bm-accent-soft: rgba(37, 99, 235, 0.10);
    --bm-accent-border: rgba(37, 99, 235, 0.45);
    --bm-green: #15803d;
    --bm-green-soft: rgba(21, 128, 61, 0.12);
    --bm-green-border: rgba(21, 128, 61, 0.35);
    --bm-red: #b91c1c;
    --bm-red-soft: rgba(185, 28, 28, 0.08);
    --bm-red-border: rgba(185, 28, 28, 0.32);
    --bm-amber: #b45309;
    --bm-amber-soft: rgba(180, 83, 9, 0.10);
    --bm-amber-border: rgba(180, 83, 9, 0.30);
    --bm-hover: rgba(15, 23, 42, 0.06);
    --bm-tag-bg: rgba(37, 99, 235, 0.08);
    --bm-tag-border: rgba(37, 99, 235, 0.28);
    --bm-tag-text: #1e40af;
    --bm-glow-1: rgba(37, 99, 235, 0.08);
    --bm-glow-2: rgba(21, 128, 61, 0.06);
    display: flex;
    height: 100%;
    overflow: hidden;
    background:
        radial-gradient(circle at 8% 4%, var(--bm-glow-1), transparent 40%),
        radial-gradient(circle at 92% 96%, var(--bm-glow-2), transparent 40%),
        var(--bm-bg);
    color: var(--bm-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .bm-root {
    color-scheme: dark;
    --bm-bg: #08111d;
    --bm-side-bg: rgba(2, 6, 23, 0.45);
    --bm-panel: rgba(148, 163, 184, 0.07);
    --bm-surface: rgba(15, 23, 42, 0.45);
    --bm-input-bg: rgba(2, 6, 23, 0.55);
    --bm-border: rgba(148, 163, 184, 0.22);
    --bm-text: #e2e8f0;
    --bm-muted: #94a3b8;
    --bm-accent: #38bdf8;
    --bm-accent-soft: rgba(56, 189, 248, 0.14);
    --bm-accent-border: rgba(56, 189, 248, 0.55);
    --bm-green: #4ade80;
    --bm-green-soft: rgba(74, 222, 128, 0.14);
    --bm-green-border: rgba(74, 222, 128, 0.45);
    --bm-red: #f87171;
    --bm-red-soft: rgba(248, 113, 113, 0.12);
    --bm-red-border: rgba(248, 113, 113, 0.45);
    --bm-amber: #fbbf24;
    --bm-amber-soft: rgba(251, 191, 36, 0.10);
    --bm-amber-border: rgba(251, 191, 36, 0.45);
    --bm-hover: rgba(148, 163, 184, 0.09);
    --bm-tag-bg: rgba(56, 189, 248, 0.10);
    --bm-tag-border: rgba(56, 189, 248, 0.25);
    --bm-tag-text: #bae6fd;
    --bm-glow-1: rgba(56, 189, 248, 0.16);
    --bm-glow-2: rgba(74, 222, 128, 0.10);
}
.bm-root, .bm-root * { box-sizing: border-box; }
/* Notch/home-indicator safe area (pattern: ethos-nas books.css) — the shell keeps
   its edges clear when the window is fullscreen on a phone. */
.bm-root { padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
.bm-root [hidden] { display: none !important; }
.bm-root button, .bm-root input, .bm-root select { font-family: inherit; }
.bm-side {
    flex: none; width: 218px; display: flex; flex-direction: column; gap: 16px;
    padding: 20px 14px; border-right: 1px solid var(--bm-border);
    background: var(--bm-side-bg); overflow-y: auto;
}
.bm-brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; }
.bm-brand-icon { font-size: 26px; line-height: 1; }
.bm-brand strong { display: block; font-size: 14px; letter-spacing: -0.01em; }
.bm-brand small { display: block; color: var(--bm-muted); font-size: 10px; }
.bm-nav { display: flex; flex-direction: column; gap: 2px; }
.bm-nav-item {
    display: block; width: 100%; padding: 9px 11px; border: 0; border-radius: 9px;
    background: transparent; color: var(--bm-muted); font-size: 12px; font-weight: 600;
    text-align: left; cursor: pointer;
}
.bm-nav-item:hover { background: var(--bm-hover); color: var(--bm-text); }
.bm-nav-item.is-active { background: var(--bm-accent-soft); color: var(--bm-text); }
.bm-nav-item:focus-visible { outline: 2px solid var(--bm-accent); outline-offset: 1px; }
.bm-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding: 0 8px; }
.bm-side-note { color: var(--bm-muted); font-size: 10px; line-height: 1.6; }
.bm-main { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 28px 32px; }
.bm-main h1 { margin: 0; font-size: clamp(22px, 3.4vw, 30px); letter-spacing: -0.02em; }
.bm-page-sub { margin: 4px 0 0; color: var(--bm-muted); font-size: 12px; line-height: 1.5; }
.bm-pill { align-self: flex-start; padding: 5px 10px; border-radius: 999px; font-size: 10px; font-weight: 700; border: 1px solid var(--bm-border); white-space: nowrap; }
.bm-pill.ready { color: var(--bm-green); border-color: var(--bm-green-border); background: var(--bm-green-soft); }
.bm-pill.starting { color: var(--bm-amber); border-color: var(--bm-amber-border); background: var(--bm-amber-soft); }
.bm-pill.offline { color: var(--bm-red); border-color: var(--bm-red-border); background: var(--bm-red-soft); }
.bm-status { min-height: 18px; margin: 12px 0 0; color: var(--bm-accent); font-size: 12px; font-weight: 600; }
.bm-status.error { color: var(--bm-red); }
.bm-status.warn { color: var(--bm-amber); }
.bm-startup { margin: 10px 0 0; padding: 9px 11px; border: 1px solid var(--bm-amber-border); border-radius: 9px; background: var(--bm-amber-soft); color: var(--bm-muted); font-size: 11px; line-height: 1.55; }
.bm-startup.error { border-color: var(--bm-red-border); background: var(--bm-red-soft); }
.bm-startup.info { border-color: var(--bm-accent-border); background: var(--bm-accent-soft); }
.bm-view { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }
.bm-panel { padding: 17px 18px; border: 1px solid var(--bm-border); border-radius: 15px; background: var(--bm-panel); }
.bm-panel h2 { margin: 0 0 3px; font-size: 13px; }
.bm-muted { margin: 0; color: var(--bm-muted); font-size: 11px; line-height: 1.55; }
.bm-ready { display: flex; align-items: center; gap: 14px; }
.bm-check { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--bm-green-soft); color: var(--bm-green); font-size: 17px; font-weight: 700; }
.bm-check.waiting { background: var(--bm-amber-soft); color: var(--bm-amber); }
.bm-label { display: block; margin-bottom: 7px; font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--bm-muted); }
.bm-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.bm-input {
    flex: 1; min-width: 0; padding: 9px 11px;
    border: 1px solid var(--bm-border); border-radius: 9px;
    background: var(--bm-input-bg); color: var(--bm-text);
    font: 12px ui-monospace, SFMono-Regular, Menlo, monospace;
}
.bm-input:focus-visible, .bm-btn:focus-visible { outline: 2px solid var(--bm-accent); outline-offset: 2px; }
.bm-btn {
    padding: 8px 13px; border: 1px solid var(--bm-border); border-radius: 9px;
    background: var(--bm-surface); color: var(--bm-text);
    font-size: 11px; font-weight: 600; cursor: pointer; min-height: 32px;
}
.bm-btn:hover:not(:disabled) { border-color: var(--bm-accent); }
.bm-btn:disabled { opacity: 0.5; cursor: wait; }
.bm-btn.primary { border-color: var(--bm-accent-border); background: var(--bm-accent-soft); }
.bm-btn.danger { border-color: var(--bm-red-border); color: var(--bm-red); }
.bm-btn.small { padding: 4px 9px; min-height: 32px; font-size: 10px; font-family: ui-monospace, monospace; }
.bm-hint { margin: 8px 0 0; color: var(--bm-muted); font-size: 10px; line-height: 1.5; }
.bm-root code { color: var(--bm-accent); font-family: ui-monospace, monospace; }
.bm-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; }
.bm-summary div { padding: 11px; border: 1px solid var(--bm-border); border-radius: 10px; background: var(--bm-surface); }
.bm-summary span { display: block; font-size: 9px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--bm-muted); margin-bottom: 4px; }
.bm-summary strong { font-size: 20px; font-variant-numeric: tabular-nums; }
.bm-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.bm-toolbar > div { min-width: 0; }
.bm-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.bm-table th, .bm-table td { text-align: left; padding: 8px 9px; border-bottom: 1px solid var(--bm-border); vertical-align: top; }
.bm-table th { color: var(--bm-muted); font-size: 9px; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap; }
.bm-table tbody tr:last-child td { border-bottom: 0; }
.bm-table td.path { font-family: ui-monospace, monospace; word-break: break-all; }
.bm-table td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.bm-table td.actions { text-align: right; white-space: nowrap; }
.bm-sort { border: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; padding: 0; }
.bm-sort:focus-visible { outline: 2px solid var(--bm-accent); outline-offset: 2px; }
.bm-scroll { overflow-x: auto; margin-top: 12px; }
.bm-empty { margin-top: 12px; padding: 24px; text-align: center; color: var(--bm-muted); font-size: 11px; border: 1px dashed var(--bm-border); border-radius: 11px; }
.bm-empty strong { display: block; color: var(--bm-text); margin-bottom: 4px; }
.bm-field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
.bm-field:first-of-type { margin-top: 8px; }
.bm-field > label { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--bm-muted); }
.bm-field > label.bm-checkline { text-transform: none; letter-spacing: 0; color: var(--bm-text); font-size: 12px; font-weight: 400; }
.bm-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.bm-fields .bm-field.full { grid-column: 1 / -1; }
.bm-radio {
    display: flex; align-items: flex-start; gap: 9px; margin-top: 8px;
    padding: 10px 12px; border: 1px solid var(--bm-border); border-radius: 10px;
    background: var(--bm-surface); font-size: 12px; cursor: pointer;
}
.bm-radio input { margin: 2px 0 0; accent-color: var(--bm-accent); }
.bm-radio small, .bm-checkline small { display: block; margin-top: 2px; color: var(--bm-muted); font-size: 10px; line-height: 1.45; }
.bm-checkline { display: flex; align-items: flex-start; gap: 9px; margin-top: 12px; font-size: 12px; cursor: pointer; }
.bm-checkline input { margin: 2px 0 0; accent-color: var(--bm-accent); }
.bm-tag { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--bm-tag-border); background: var(--bm-tag-bg); color: var(--bm-tag-text); font: 10px ui-monospace, monospace; white-space: nowrap; }
.bm-tag.is-ok { border-color: var(--bm-green-border); background: var(--bm-green-soft); color: var(--bm-green); }
.bm-tag.is-bad { border-color: var(--bm-red-border); background: var(--bm-red-soft); color: var(--bm-red); }
.bm-tag.is-warn { border-color: var(--bm-amber-border); background: var(--bm-amber-soft); color: var(--bm-amber); }
.bm-tag.is-info { border-color: var(--bm-accent-border); background: var(--bm-accent-soft); color: var(--bm-accent); }
/* #243 — alert history list (Replication view). */
.bm-alert-list { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-direction: column; gap: 9px; }
.bm-alert-list li { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid var(--bm-border); border-radius: 10px; background: var(--bm-surface); font-size: 11px; }
.bm-alert-list li .bm-tag { flex: none; margin-top: 1px; }
.bm-alert-list li strong { display: block; font-size: 12px; }
.bm-form-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--bm-border); }
.bm-def-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 9px; margin-top: 12px; }
.bm-def-grid div { padding: 11px; border: 1px solid var(--bm-border); border-radius: 10px; background: var(--bm-surface); }
.bm-def-grid span { display: block; margin-bottom: 4px; font-size: 9px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--bm-muted); }
.bm-def-grid strong { font-size: 12px; font-weight: 600; word-break: break-word; }
.bm-error { color: var(--bm-red); font-size: 11px; min-height: 16px; margin-top: 8px; }
.bm-danger { color: var(--bm-red); }
/* Touch devices get the 44 px hit-target minimum (desktop-first keeps 32 px). */
@media (hover: none) {
    .bm-btn, .bm-btn.small { min-height: 44px; }
    .bm-nav-item { min-height: 44px; display: flex; align-items: center; }
}
/* #170: narrow WINDOW (not viewport) → horizontal strip; short viewport
   (landscape phone, fullscreen) → same compact layout via @media. */
@container bm-window (max-width: 780px) {${COMPACT_RULES}}
@media (max-height: 500px) {${COMPACT_RULES}}
@media (prefers-reduced-motion: reduce) { .bm-root * { transition: none !important; animation: none !important; } }
`;

const VIEWS = {
    overview: ['Overview', 'Health, destinations and recent activity.'],
    schedules: ['Schedules', 'What to protect, where it lands and when it runs.'],
    restore: ['Restore', 'Pick a generation and put the data back.'],
    activity: ['Activity', 'Completed, failed and skipped runs.'],
    replication: ['Replication', 'How fresh the snapshots are, verify and offsite results, alert thresholds.'],
    settings: ['Settings', 'Defaults, offsite remotes and package info.'],
};

const CRON_PRESETS = [
    ['0 2 * * *', 'Every day at 02:00'],
    ['0 3 * * *', 'Every day at 03:00'],
    ['30 1 * * *', 'Every day at 01:30'],
    ['0 3 * * 0', 'Every Sunday at 03:00'],
    ['0 3 1 * *', 'Monthly, 1st at 03:00'],
    ['@hourly', 'Every hour'],
    ['custom', 'Custom cron expression…'],
];

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ── Replication status & alerts (#243) ─────────────────────────────────────
// DSM Snapshot Replication / QTS HBS style health view: how old the newest
// generation is, whether verify passed, whether offsite replication succeeded
// and whether the target still has free space. Threshold breaches are recorded
// once per day per type+schedule in a package-local alert history
// (localStorage) and pushed to the global Notification Center through
// ctx.notifications.emit — never a second notification channel. Every field
// the panel computes comes from the core endpoints GET /api/backup/overview,
// /schedules and /history, so a monitor can poll the identical JSON (the
// README maps the fields one for one).
const ALERT_STORE_KEY = 'backup-manager.alerts.v1';
const ALERT_DEFAULTS = { max_age_days: 7, min_free_gb: 5 };
const ALERT_EVENT_CAP = 100;

function clampThreshold(value, lo, hi, fallback) {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(hi, Math.max(lo, Math.round(value)));
}

function loadAlertStore() {
    try {
        const raw = window.localStorage?.getItem(ALERT_STORE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        const thresholds = parsed?.thresholds || {};
        return {
            thresholds: {
                max_age_days: clampThreshold(Number(thresholds.max_age_days), 1, 3650, ALERT_DEFAULTS.max_age_days),
                min_free_gb: clampThreshold(Number(thresholds.min_free_gb), 0, 100000, ALERT_DEFAULTS.min_free_gb),
            },
            events: Array.isArray(parsed?.events) ? parsed.events.slice(0, ALERT_EVENT_CAP) : [],
        };
    } catch {
        return { thresholds: { ...ALERT_DEFAULTS }, events: [] };
    }
}

function saveAlertStore(store) {
    try {
        window.localStorage?.setItem(ALERT_STORE_KEY, JSON.stringify({
            thresholds: store.thresholds,
            events: (store.events || []).slice(0, ALERT_EVENT_CAP),
        }));
    } catch { /* private mode / quota — the panel still shows live breaches */ }
}

// Pure derivation over the loaded core data (history is newest-first).
function computeReplicationStatus(schedules, history, overview, thresholds) {
    const now = Date.now();
    const targets = overview?.targets || [];
    const rows = (schedules || []).map((schedule) => {
        const runs = (history || []).filter((entry) => entry.schedule_id === schedule.id && entry.kind === 'backup');
        const latest = runs[0] || null;
        const finishedAt = latest?.finished_at || schedule.last_run_at || null;
        const finished = finishedAt ? new Date(finishedAt) : null;
        const ageDays = finished && !Number.isNaN(finished.getTime())
            ? Math.max(0, Math.round(((now - finished.getTime()) / 86_400_000) * 10) / 10)
            : null;
        const target = targets.find((item) => item.path === schedule.destination) || null;
        return {
            id: schedule.id,
            name: schedule.name || schedule.id,
            enabled: schedule.enabled !== false,
            destination: schedule.destination || '',
            generation: latest?.generation || schedule.last_generation || '',
            finished_at: finishedAt,
            age_days: ageDays,
            run_status: latest?.status || schedule.last_status || '',
            verify: latest?.verify?.status || 'never',
            replication: latest?.remote_status || (schedule.remote?.enabled ? 'not recorded' : 'disabled'),
            target_free_bytes: target ? Number(target.free_bytes || 0) : null,
            target_online: target ? Boolean(target.online) : false,
        };
    });
    const alerts = [];
    for (const row of rows) {
        if (row.enabled && (row.age_days === null || row.age_days > thresholds.max_age_days)) {
            alerts.push({
                type: 'stale', ref: row.id, schedule_id: row.id,
                title: `Backup stale: ${row.name}`,
                message: row.age_days === null
                    ? 'No generation recorded yet — run the backup once.'
                    : `Last generation is ${row.age_days} days old (limit ${thresholds.max_age_days}).`,
            });
        }
        if (row.run_status === 'failed' || row.replication === 'failed') {
            alerts.push({
                type: 'failed', ref: row.id, schedule_id: row.id,
                title: `Backup error: ${row.name}`,
                message: row.replication === 'failed'
                    ? 'Offsite replication failed on the latest run.'
                    : 'The latest run failed — open Activity for details.',
            });
        }
        if (row.target_online && row.target_free_bytes !== null && row.target_free_bytes < thresholds.min_free_gb * 1024 ** 3) {
            alerts.push({
                type: 'space', ref: row.destination || row.id, schedule_id: row.id,
                title: `Low space: ${row.name}`,
                message: `Destination has ${Math.round(row.target_free_bytes / 1024 ** 3)} GB free (limit ${thresholds.min_free_gb} GB).`,
            });
        }
    }
    return {
        generated_at: new Date(now).toISOString(),
        thresholds: { ...thresholds },
        schedules: rows,
        targets: targets.map((item) => ({
            path: item.path, online: Boolean(item.online),
            free_bytes: Number(item.free_bytes || 0), error: item.error || '',
        })),
        alerts,
    };
}

// ── Table sorting (#195, package-ui standard) ─────────────────────────────
// Pure client-side comparators over the loaded rows — a sort click never
// round-trips to the API. Pattern: ethos-cleaner .dc-sort reference, same as
// domains #197 / ethos-antivirus #196 / ethos-docker #199. Same key toggles
// direction, a new key starts ascending; missing values sort consistently
// (empty string first ascending for text, Infinity last for numbers).
function compareValues(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}

function sortTargets(list, sort) {
    const key = sort && sort.key;
    if (!key) return list;
    const dir = sort.dir === -1 ? -1 : 1;
    const value = (target) => {
        if (key === 'backups') return ((target && target.schedules) || []).join(', ').toLowerCase();
        if (key === 'destination') return String((target && target.path) || '').toLowerCase();
        if (key === 'protected') return Number((target && target.backup_bytes) || 0);
        if (key === 'free') return Number((target && target.free_bytes) || 0);
        if (key === 'status') return target && target.online ? 1 : 0;
        return 0;
    };
    return [...list].sort((a, b) => compareValues(value(a), value(b)) * dir);
}

function sortSchedules(list, sort) {
    const key = sort && sort.key;
    if (!key) return list;
    const dir = sort.dir === -1 ? -1 : 1;
    const value = (schedule) => {
        if (key === 'name') return String((schedule && schedule.name) || '').toLowerCase();
        if (key === 'path') return `${(schedule && schedule.source) || ''} ${(schedule && schedule.destination) || ''}`.toLowerCase();
        // cron expressions sort lexicographically — good enough for presets
        // and stable for custom ones; the column shows the same text.
        if (key === 'schedule') return String((schedule && schedule.cron) || '');
        // ISO-8601 — lexicographic order is chronological; never-run ('')
        // sorts first ascending, last descending.
        if (key === 'last') return String((schedule && schedule.last_run_at) || '');
        return 0;
    };
    return [...list].sort((a, b) => compareValues(value(a), value(b)) * dir);
}

function sortGenerations(list, sort) {
    const key = sort && sort.key;
    if (!key) return list;
    const dir = sort.dir === -1 ? -1 : 1;
    const value = (generation) => {
        if (!generation) return '';
        if (key === 'created') return String(generation.created_at || generation.generation || '');
        if (key === 'status') return String(generation.status || '');
        // unindexed generations (size_bytes null) sort last ascending.
        if (key === 'size') return generation.size_bytes == null ? Number.POSITIVE_INFINITY : Number(generation.size_bytes);
        if (key === 'verified') return String((generation.verified && generation.verified.status) || '');
        return 0;
    };
    return [...list].sort((a, b) => compareValues(value(a), value(b)) * dir);
}

function sortHistory(list, sort) {
    const key = sort && sort.key;
    if (!key) return list;
    const dir = sort.dir === -1 ? -1 : 1;
    const value = (item) => {
        if (!item) return '';
        if (key === 'result') return String(item.status || '');
        if (key === 'backup') return String(item.schedule_name || item.schedule_id || '').toLowerCase();
        // ISO-8601 — lexicographic order is chronological.
        if (key === 'finished') return String(item.finished_at || '');
        // runs without a recorded duration sort last ascending.
        if (key === 'duration') return item.duration_seconds == null ? Number.POSITIVE_INFINITY : Number(item.duration_seconds);
        return 0;
    };
    return [...list].sort((a, b) => compareValues(value(a), value(b)) * dir);
}

export async function render(container, ctx) {
    container.replaceChildren();
    // #170: declare the mount element as the sizing context — a named
    // inline-size container the shell's @container rules key on (window
    // width), because @media answers to the browser viewport instead.
    container.style.containerType = 'inline-size';
    container.style.containerName = 'bm-window';
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const $ = (selector) => root.querySelector(selector);

    const state = {
        view: 'overview',
        schedules: [],
        overview: null,
        history: [],
        points: [],
        settings: null,
        generations: [],
        genTarget: '',
        genLoadedFor: '',
        restoreScheduleId: '',
        restore: { generation: '', mode: 'in_place', target: '', delete_extra: false },
        form: null,
        status: null,
        lastOpId: null,
        // #195 — client-side table sorting (package-ui standard).
        targetSort: { key: '', dir: 1 },
        scheduleSort: { key: '', dir: 1 },
        generationSort: { key: '', dir: 1 },
        historySort: { key: '', dir: 1 },
        timer: null,
        task: null,
        fatal: '',
        // #243 — replication alert thresholds + local alert history.
        alertStore: loadAlertStore(),
        // #241 — SSH snapshot replication (package loopback service, port 8109).
        sshTargets: [],
        sshRuns: [],
        sshError: '',
        replicatePick: '',
        // #242 — snapshot browser: files of one generation + single-file restore.
        browse: { generation: '', path: '', payload: 'data', entries: [], total: 0, offset: 0, limit: 200, hasMore: false, loading: false, error: '' },
    };

    const style = document.createElement('style');
    style.textContent = STYLE;
    const root = document.createElement('div');
    root.className = 'bm-root';
    root.innerHTML = `
        <aside class="bm-side">
            <div class="bm-brand">
                <span class="bm-brand-icon" aria-hidden="true">🔄</span>
                <div><strong>Backup Manager</strong><small data-version>EthOS package</small></div>
            </div>
            <nav class="bm-nav" aria-label="Backup sections">
                ${Object.entries(VIEWS).map(([id, view], index) => `<button class="bm-nav-item${index === 0 ? ' is-active' : ''}" type="button" data-view="${id}">${esc(view[0])}</button>`).join('')}
            </nav>
            <div class="bm-side-foot">
                <span class="bm-pill starting" id="bm-pill" role="status" aria-live="polite">Connecting…</span>
                <span class="bm-side-note">Versioned snapshots with rsync hardlinks. Admin only.</span>
            </div>
        </aside>
        <main class="bm-main">
            <header>
                <h1 id="bm-title">Overview</h1>
                <p class="bm-page-sub" id="bm-sub">Health, destinations and recent activity.</p>
                <p class="bm-status" id="bm-job" role="status" aria-live="polite">Ready.</p>
            </header>
            <div id="bm-callout"></div>
            <div class="bm-view" id="bm-view"></div>
        </main>`;
    container.append(style, root);

    const version = $('[data-version]');
    if (version) version.textContent = `v${ctx.pkg?.version || '1.0.0'}`;

    // ── API ────────────────────────────────────────────────────────────────
    async function api(path, options = {}) {
        const response = await ctx.apiFetch(`/api/backup${path}`, options);
        let body = null;
        try { body = await response.json(); } catch { body = null; }
        if (!response.ok) {
            const detail = body?.detail || `HTTP ${response.status}`;
            const error = new Error(typeof detail === 'string' ? detail : 'Request failed');
            error.status = response.status;
            error.detail = detail;
            throw error;
        }
        return body;
    }
    const post = (path, body) => api(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
    });

    // ── pre-update points (#244) — package API, not the backup API ────────
    async function pkgApi(path, options = {}) {
        const response = await ctx.apiFetch(`/api/packages${path}`, options);
        let body = null;
        try { body = await response.json(); } catch { body = null; }
        if (!response.ok) {
            const detail = body?.detail || `HTTP ${response.status}`;
            const error = new Error(typeof detail === 'string' ? detail : 'Request failed');
            error.status = response.status;
            error.detail = detail;
            throw error;
        }
        return body;
    }

    async function loadPoints() {
        try {
            const data = await pkgApi('/preupdate-points');
            state.points = data.points || [];
        } catch {
            // Older cores without the pre-update API keep the panel empty.
            state.points = [];
        }
    }

    // ── SSH snapshot replication (#241) — package loopback service ─────────
    // server/main.py listens on 127.0.0.1:8109; the core proxies it through
    // the authenticated package endpoint (admin-only), same pattern as
    // ethos-replication. A core without the proxy answers 404 — the panels
    // then show a hint instead of breaking the whole window.
    async function packageProxyApi(prefix, path, options = {}) {
        const response = await ctx.apiFetch(`/api/packages/${encodeURIComponent(ctx.pkg?.id || 'backup-manager')}/proxy${prefix}${path}`, options);
        let body = null;
        try { body = await response.json(); } catch { body = null; }
        if (!response.ok) {
            const detail = body?.detail || body?.error || `HTTP ${response.status}`;
            const error = new Error(typeof detail === 'string' ? detail : 'Request failed');
            error.status = response.status;
            throw error;
        }
        return body;
    }

    const sshApi = (path, options) => packageProxyApi('/api/replication', path, options);
    // #242 — snapshot browser & single-file restore (same loopback service,
    // /api/snapshots routes).
    const snapshotApi = (path, options) => packageProxyApi('/api/snapshots', path, options);

    async function loadSshReplication() {
        try {
            const [targets, runs] = await Promise.all([
                sshApi('/targets'),
                sshApi('/runs'),
            ]);
            state.sshTargets = targets.targets || [];
            state.sshRuns = runs.runs || [];
            state.sshError = '';
        } catch (error) {
            state.sshError = error?.status === 404
                ? 'The replication service is not available — update EthOS and reinstall Backup Manager.'
                : (error?.message || String(error));
        }
    }

    async function waitForPackageJob(jobId) {
        if (!jobId) return null;
        for (let attempt = 0; attempt < 60; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            try {
                const job = await pkgApi(`/jobs/${encodeURIComponent(jobId)}`);
                if (job && ['success', 'failed', 'cancelled'].includes(job.status)) return job;
            } catch { /* keep polling until the budget runs out */ }
        }
        return null;
    }

    async function rollbackPoint(button) {
        const pkg = button.dataset.pkg || '';
        const point = button.dataset.point || '';
        const version = button.dataset.version || '';
        const ok = await confirmDialog(
            'Rollback package',
            `Restore ${pkg} to v${version || '?'} from this pre-update point? The service is stopped, the config/compose restored and started again. Package data is not touched.`,
            'Rollback'
        );
        if (!ok) return;
        notice('');
        try {
            const started = await pkgApi(`/${encodeURIComponent(pkg)}/preupdate-points/${encodeURIComponent(point)}/rollback`, { method: 'POST' });
            const job = await waitForPackageJob(started?.job_id);
            if (job && job.status === 'success') {
                notice(`Rolled back ${pkg} — Package Center now shows v${version || '?'}.`, 'info');
            } else {
                notice(`Rollback did not complete: ${(job && job.error) || 'timeout — check the job status in Package Center.'}`, 'bad');
            }
        } catch (error) {
            notice(error.detail || error.message || String(error), 'bad');
        }
        await loadPoints();
        renderView();
    }

    // ── formatting ─────────────────────────────────────────────────────────
    function fmtBytes(value) {
        const bytes = Number(value || 0);
        if (!bytes) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
        let index = 0;
        let size = bytes;
        while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
        return `${size >= 10 || index === 0 ? Math.round(size) : size.toFixed(1)} ${units[index]}`;
    }
    function parseDate(value) {
        if (!value) return null;
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    function relTime(value) {
        const date = parseDate(value);
        if (!date) return '—';
        const diff = date.getTime() - Date.now();
        const abs = Math.abs(diff);
        const minute = 60_000;
        const hour = 60 * minute;
        const day = 24 * hour;
        const format = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
        let text;
        if (abs < minute) text = 'just now';
        else if (abs < hour) text = format(Math.round(abs / minute), 'min');
        else if (abs < day) text = format(Math.round(abs / hour), 'hour');
        else text = format(Math.round(abs / day), 'day');
        return text === 'just now' ? text : (diff < 0 ? `${text} ago` : `in ${text}`);
    }
    function fmtTime(value) {
        const date = parseDate(value);
        return date ? date.toLocaleString() : '—';
    }
    function fmtDuration(seconds) {
        if (seconds === null || seconds === undefined) return '—';
        const value = Number(seconds);
        if (value < 60) return `${Math.round(value)}s`;
        return `${Math.floor(value / 60)}m ${Math.round(value % 60)}s`;
    }
    function badge(status) {
        const kind = { success: 'ok', complete: 'ok', failed: 'bad', incomplete: 'bad',
            skipped: 'warn', cancelled: '', legacy: 'info', running: 'info', queued: 'info' }[status] || '';
        return `<span class="bm-tag ${kind ? `is-${kind}` : ''}">${esc(status || 'unknown')}</span>`;
    }
    function retentionText(retention) {
        const value = retention || {};
        const parts = [];
        if (value.keep_last) parts.push(`${value.keep_last} last`);
        if (value.keep_daily) parts.push(`${value.keep_daily} daily`);
        if (value.keep_weekly) parts.push(`${value.keep_weekly} weekly`);
        if (value.keep_monthly) parts.push(`${value.keep_monthly} monthly`);
        return parts.join(' · ') || 'keep newest only';
    }
    function cronText(cron) {
        const preset = CRON_PRESETS.find(([value]) => value === cron);
        return preset && preset[0] !== 'custom' ? preset[1] : cron;
    }

    // ── shell ──────────────────────────────────────────────────────────────
    function setPill(text, kind = '') {
        const pill = $('#bm-pill');
        if (!pill) return;
        const cls = { busy: 'starting', bad: 'offline', '': 'ready' }[kind] ?? kind;
        pill.className = `bm-pill ${cls}`.trim();
        pill.textContent = text;
    }
    function notice(html, kind = '') {
        const box = $('#bm-callout');
        if (!box) return;
        const tone = kind === 'bad' ? 'error' : kind === 'info' ? 'info' : '';
        box.innerHTML = html ? `<div class="bm-startup ${tone}">${html}</div>` : '';
    }
    function jobLine(text, kind = '') {
        const line = $('#bm-job');
        if (!line) return;
        line.className = `bm-status ${kind}`.trim();
        line.textContent = text || 'Ready.';
    }

    function setView(name) {
        if (!VIEWS[name]) return;
        state.view = name;
        root.querySelectorAll('.bm-nav-item').forEach((button) => {
            const active = button.dataset.view === name;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-current', active ? 'page' : 'false');
        });
        renderView();
    }

    function renderView() {
        const view = VIEWS[state.view];
        $('#bm-title').textContent = view[0];
        $('#bm-sub').textContent = view[1];
        if (state.fatal) {
            $('#bm-view').innerHTML = `<div class="bm-panel"><h2>Cannot load Backup Manager</h2><p class="bm-muted" style="margin-top:8px">${esc(state.fatal)}</p><div class="bm-row" style="margin-top:12px"><button class="bm-btn primary" data-action="retry">Retry</button></div></div>`;
            return;
        }
        if (state.view === 'overview') renderOverview();
        else if (state.view === 'schedules') renderSchedules();
        else if (state.view === 'restore') renderRestore();
        else if (state.view === 'activity') renderActivity();
        else if (state.view === 'replication') renderReplication();
        else renderSettings();
    }

    // ── data ───────────────────────────────────────────────────────────────
    async function loadAll() {
        const [overview, schedules, history, settings] = await Promise.all([
            api('/overview'),
            api('/schedules'),
            api('/history?limit=50'),
            api('/settings'),
        ]);
        state.overview = overview;
        state.schedules = schedules.schedules || [];
        state.history = history.items || [];
        state.settings = settings;
        state.status = overview.status || null;
        state.fatal = '';
        // #243 — record newly breached thresholds (deduped per day) into the
        // alert history + Notification Center before anything renders.
        recordNewAlerts(computeReplicationStatus(state.schedules, state.history, state.overview, state.alertStore.thresholds));
        await loadPoints();
        await loadSshReplication();
    }

    async function boot() {
        try {
            setPill('Connecting…', 'busy');
            await loadAll();
            setPill('Ready');
            setView('overview');
            scheduleTick(20_000);
        } catch (error) {
            state.fatal = loadErrorText(error);
            setPill('Offline', 'bad');
            renderView();
        }
    }

    function loadErrorText(error) {
        if (error?.status === 403) return 'Admin access required. Sign in with an administrator account.';
        if (error?.status === 404) return 'This EthOS version does not provide Backup Manager API v2. Update EthOS and reinstall the package.';
        return error?.detail || error?.message || String(error);
    }

    function scheduleTick(delay) {
        clearTimeout(state.timer);
        state.timer = setTimeout(tick, delay);
    }

    async function tick() {
        if (!root.isConnected) return;
        try {
            const status = await api('/status');
            await applyStatus(status);
            const busy = status.running || (status.queue || []).length > 0;
            scheduleTick(busy ? 1_500 : 20_000);
        } catch {
            scheduleTick(20_000);
        }
    }

    async function applyStatus(status) {
        state.status = status;
        const op = status.op;
        if (op) {
            state.lastOpId = op.op_id;
            const percent = typeof op.percent === 'number' ? ` · ${Math.round(op.percent)}%` : '';
            setPill(`${op.kind}${percent}`, 'busy');
            jobLine(`${op.schedule_name || ''} — ${op.detail || op.phase || 'working'}`);
            updateTask(op);
            return;
        }
        if (state.lastOpId) {
            const finished = state.lastOpId;
            state.lastOpId = null;
            let entry = null;
            try {
                const recent = await api('/history?limit=10');
                entry = (recent.items || []).find((item) => item.op_id === finished) || null;
            } catch { /* history is best-effort */ }
            finishTask(entry);
            try { await loadAll(); } catch { /* keep the last good snapshot */ }
            renderView();
        }
        const queued = (status.queue || []).length;
        setPill(queued ? `Queued · ${queued}` : 'Ready', queued ? 'busy' : '');
        jobLine(queued ? `${queued} operation(s) waiting` : 'Ready.');
    }

    function updateTask(op) {
        if (!ctx.progress?.startTask) return;
        if (!state.task) {
            state.task = ctx.progress.startTask({
                appId: 'backup-manager',
                title: 'Backup Manager',
                testIdPrefix: 'bm-job',
            });
        }
        state.task.update({
            percent: typeof op.percent === 'number' ? op.percent : null,
            detail: `${op.kind} · ${op.schedule_name || ''} — ${op.detail || op.phase || 'working'}`,
            bytesDone: op.bytes_done || 0,
            bytesTotal: op.bytes_total || 0,
            filesDone: op.files_done || 0,
            filesTotal: op.files_total || 0,
        });
    }

    function finishTask(entry) {
        if (!state.task) return;
        const status = entry?.status;
        const end = status === 'success' ? 'done' : status === 'cancelled' ? 'cancelled' : 'failed';
        const detail = entry
            ? `${entry.kind} ${status}${entry.error ? ` — ${entry.error}` : ''}`
            : 'Finished';
        state.task.finish(end, { detail, percent: end === 'done' ? 100 : undefined });
        state.task = null;
    }

    async function confirmDialog(title, message, okText = 'Confirm') {
        if (ctx.modal?.confirm) {
            return new Promise((resolve) => {
                ctx.modal.confirm({ title, message, okText,
                    onConfirm: () => resolve(true), onCancel: () => resolve(false) });
            });
        }
        return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }

    function notify(message, type = 'info') {
        if (ctx.notify) ctx.notify(message, type);
    }

    async function runOperation(path, body) {
        const response = await post(path, body);
        state.lastOpId = response.op_id || null;
        setPill('Starting…', 'busy');
        scheduleTick(1_000);
        return response;
    }

    // ── #195 — sortable table headers (package-ui standard) ───────────────
    // Same key toggles direction, a new key starts ascending; aria-sort
    // follows on the <th>. Client-side only — the comparators above run over
    // the loaded rows, a sort click never round-trips to the API.
    const SORT_STATE = {
        targets: () => state.targetSort,
        schedules: () => state.scheduleSort,
        generations: () => state.generationSort,
        history: () => state.historySort,
    };
    function sortTh(table, key, label) {
        const sortState = SORT_STATE[table]();
        const active = sortState.key === key;
        const aria = active ? (sortState.dir === 1 ? 'ascending' : 'descending') : 'none';
        return `<th aria-sort="${aria}"><button class="bm-sort" type="button" data-action="table-sort" data-table="${table}" data-sort="${key}" data-testid="bm-${table}-sort-${key}">${label}</button></th>`;
    }

    // ── overview ───────────────────────────────────────────────────────────
    function renderOverview() {
        notice('');
        const summary = state.overview?.summary || {};
        const targets = sortTargets(state.overview?.targets || [], state.targetSort);
        const recent = state.overview?.recent || [];
        const points = state.points || [];
        const pointRows = points.map((point) => `<tr>
                <td><strong>${esc(point.package_name || point.pkg_id)}</strong></td>
                <td>v${esc(String(point.version ?? '—'))}</td>
                <td>${relTime(point.created_at)}</td>
                <td class="actions"><div class="bm-row" style="justify-content:flex-end">
                    <button class="bm-btn small danger" type="button" data-action="rollback-point" data-pkg="${esc(point.pkg_id)}" data-point="${esc(point.name)}" data-version="${esc(String(point.version ?? ''))}" data-testid="bm-rollback-${esc(point.pkg_id)}">Rollback…</button>
                </div></td>
            </tr>`).join('');
        const hasProblem = summary.recent_failures || summary.recent_skips;
        // #299 (audit #8 F-01): the "first backup" CTA only belongs to the empty
        // state — once destinations or schedules exist, "+ New backup" in the
        // Destinations toolbar is the primary action.
        const hasBackups = targets.length > 0 || (summary.schedules ?? 0) > 0;
        const readyText = hasProblem
            ? `${summary.recent_failures || 0} failed · ${summary.recent_skips || 0} skipped in recent runs.`
            : 'Schedules are healthy. Run a backup now or create a new schedule.';
        const warn = summary.recent_failures
            ? `<div class="bm-startup error">${summary.recent_failures} failed run(s) recorded. Open Activity for details.</div>`
            : summary.recent_skips
                ? `<div class="bm-startup">${summary.recent_skips} run(s) were skipped — a destination may be offline.</div>`
                : '';
        const targetRows = targets.length ? targets.map((target) => `<tr>
                <td>${esc((target.schedules || []).join(', ') || '—')}</td>
                <td class="path">${esc(target.path)}</td>
                <td class="num">${fmtBytes(target.backup_bytes)}</td>
                <td class="num">${fmtBytes(target.free_bytes)}</td>
                <td>${target.online ? '<span class="bm-tag is-ok">online</span>' : '<span class="bm-tag is-bad">offline</span>'}</td>
            </tr>`).join('') : '';
        $('#bm-view').innerHTML = `
            <div class="bm-panel bm-ready">
                <span class="bm-check ${hasProblem ? 'waiting' : ''}" aria-hidden="true">${hasProblem ? '!' : '✓'}</span>
                <div><h2>${hasProblem ? 'Attention needed' : 'Ready to back up'}</h2><p class="bm-muted">${readyText}</p></div>
            </div>
            ${warn}
            <div class="bm-summary">
                <div><span>Schedules</span><strong>${summary.enabled ?? 0}/${summary.schedules ?? 0}</strong></div>
                <div><span>Protected</span><strong>${fmtBytes(summary.backup_bytes)}</strong></div>
                <div><span>Last success</span><strong>${relTime(summary.last_success_at)}</strong></div>
                <div><span>Next run</span><strong>${relTime(summary.next_run_at)}</strong></div>
            </div>
            <div class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>Destinations</h2><p class="bm-muted">Space used by completed generations and free space on each target.</p></div>
                    <div class="bm-row">
                        <button class="bm-btn" type="button" data-action="refresh">Refresh</button>
                        <button class="bm-btn primary" type="button" data-action="new-schedule">+ New backup</button>
                    </div>
                </div>
                ${targets.length ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr>${sortTh('targets', 'backups', 'Backups')}${sortTh('targets', 'destination', 'Destination')}${sortTh('targets', 'protected', 'Protected')}${sortTh('targets', 'free', 'Free')}${sortTh('targets', 'status', 'Status')}</tr></thead>
                    <tbody>${targetRows}</tbody></table></div>`
                    : '<div class="bm-empty"><strong>No destinations yet</strong>Create a backup to start protecting data.</div>'}
            </div>
            <div class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>Pre-update points</h2><p class="bm-muted">Config/compose snapshots taken before every package update — up to 5 per package, oldest pruned. Rollback restores the selected point and restarts the service; package data is not touched.</p></div>
                </div>
                ${pointRows ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr><th>Package</th><th>Version</th><th>Created</th><th class="actions">Actions</th></tr></thead>
                    <tbody>${pointRows}</tbody></table></div>`
                    : '<div class="bm-empty"><strong>No pre-update points yet</strong>They appear automatically when a package is updated.</div>'}
            </div>
            <div class="bm-panel">
                <h2>Recent activity</h2>
                ${historyTable(recent, true)}
            </div>
            <div class="bm-panel">
                <h2>How it works</h2>
                <p class="bm-muted" style="margin-top:6px">Every run creates a dated snapshot. Unchanged files are hardlinks, so keeping several restore points costs little extra space. Old generations are pruned with the 7 daily / 4 weekly / 6 monthly policy.</p>
                ${hasBackups ? '' : `<div class="bm-row" style="margin-top:12px">
                    <button class="bm-btn primary" type="button" data-action="new-schedule">Create your first backup</button>
                </div>`}
            </div>`;
    }

    // ── schedules ──────────────────────────────────────────────────────────
    function renderSchedules() {
        notice('');
        if (state.form) { renderForm(); return; }
        const rows = sortSchedules(state.schedules, state.scheduleSort).map((schedule) => `<tr>
                <td><strong>${esc(schedule.name)}</strong>${schedule.enabled === false ? ' <span class="bm-tag" data-testid="bm-schedule-disabled">disabled</span>' : ''}${schedule.encryption_key ? ' <span class="bm-tag is-ok" data-testid="bm-schedule-encrypted">encrypted</span>' : ''}<div class="bm-muted">${schedule.type === 'docker-compose' ? '🐳 Docker projects' : '📁 Folder'} · ${retentionText(schedule.retention)}</div></td>
                <td class="path">${esc(schedule.source)}<div class="bm-muted">→ ${esc(schedule.destination)}</div></td>
                <td>${esc(cronText(schedule.cron))}<div class="bm-muted">next ${relTime(schedule.next_run)}</div></td>
                <td>${badge(schedule.last_status || 'never')}<div class="bm-muted">${relTime(schedule.last_run_at)}</div></td>
                <td class="actions"><div class="bm-row" style="justify-content:flex-end">
                    <button class="bm-btn small" type="button" data-action="toggle-schedule" data-id="${esc(schedule.id)}" data-testid="bm-toggle-${esc(schedule.id)}" aria-label="${schedule.enabled === false ? 'Enable' : 'Disable'} ${esc(schedule.name)}">${schedule.enabled === false ? 'Enable' : 'Disable'}</button>
                    <button class="bm-btn small" type="button" data-action="run" data-id="${esc(schedule.id)}">Run</button>
                    <button class="bm-btn small" type="button" data-action="gens" data-id="${esc(schedule.id)}">Restore</button>
                    <button class="bm-btn small" type="button" data-action="edit" data-id="${esc(schedule.id)}" aria-label="Edit ${esc(schedule.name)}">Edit</button>
                    <button class="bm-btn small danger" type="button" data-action="delete" data-id="${esc(schedule.id)}" aria-label="Delete ${esc(schedule.name)}">Delete</button>
                </div></td>
            </tr>`).join('');
        $('#bm-view').innerHTML = `<section class="bm-panel">
            <div class="bm-toolbar">
                <div><h2>Backup schedules</h2><p class="bm-muted">One row per protected folder or Docker Compose project set.</p></div>
                <div class="bm-row">
                    <button class="bm-btn" type="button" data-action="refresh">Refresh</button>
                    <button class="bm-btn primary" type="button" data-action="new-schedule">+ New backup</button>
                </div>
            </div>
            ${state.schedules.length ? `<div class="bm-scroll"><table class="bm-table">
                <thead><tr>${sortTh('schedules', 'name', 'Backup')}${sortTh('schedules', 'path', 'Source → destination')}${sortTh('schedules', 'schedule', 'Schedule')}${sortTh('schedules', 'last', 'Last run')}<th></th></tr></thead>
                <tbody>${rows}</tbody></table></div>`
                : '<div class="bm-empty"><strong>No backups yet</strong>A new backup takes three short steps: what, where, when.</div>'}
        </section>`;
    }

    function renderForm() {
        const schedule = state.form?.schedule || null;
        const defaults = state.settings || {};
        const retention = schedule?.retention || defaults.default_retention || { keep_last: 0, keep_daily: 7, keep_weekly: 4, keep_monthly: 6 };
        const options = schedule?.options || {};
        const remote = schedule?.remote || {};
        const type = schedule?.type || 'folder';
        const cron = schedule?.cron || '0 2 * * *';
        const preset = CRON_PRESETS.some(([value]) => value === cron) ? cron : 'custom';
        notice('');
        $('#bm-view').innerHTML = `
            <div class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>${schedule ? 'Edit backup' : 'New backup'}</h2><p class="bm-muted">Three steps: what to protect, where the snapshots land and when the job runs.</p></div>
                    <div class="bm-row"><button class="bm-btn" type="button" data-action="cancel-form">Cancel</button></div>
                </div>
            </div>
            <form class="bm-form" id="bm-form" autocomplete="off">
            <section class="bm-panel">
                <h2>1 · What</h2>
                <p class="bm-muted">Protect a folder, or every running Docker Compose project inside it.</p>
                <div class="bm-fields">
                    <div class="bm-field full"><label for="bm-name">Name</label><input class="bm-input" id="bm-name" value="${esc(schedule?.name || '')}" placeholder="e.g. Drive backup" required></div>
                    <div class="bm-field"><label for="bm-type">Type</label><select class="bm-input" id="bm-type">
                        <option value="folder" ${type === 'folder' ? 'selected' : ''}>Folder</option>
                        <option value="docker-compose" ${type === 'docker-compose' ? 'selected' : ''}>Docker Compose projects</option>
                    </select></div>
                    <div class="bm-field"><label for="bm-source">${type === 'docker-compose' ? 'Folder containing compose projects' : 'Source folder'}</label>
                        <div class="bm-row"><input class="bm-input" id="bm-source" value="${esc(schedule?.source || '')}" placeholder="/home or /mnt/…"><button type="button" class="bm-btn" data-action="browse" data-target="bm-source">Browse…</button></div></div>
                    <div class="bm-field full bm-docker-only" ${type === 'docker-compose' ? '' : 'hidden'}><label for="bm-projects">Projects (blank = auto-detect every project under the folder)</label><input class="bm-input" id="bm-projects" value="${esc((options.projects || []).join(', '))}" placeholder="auto"></div>
                    <div class="bm-field bm-docker-only" ${type === 'docker-compose' ? '' : 'hidden'}><label class="bm-checkline"><input type="checkbox" id="bm-inc-volumes" ${options.include_volumes !== false ? 'checked' : ''}> Snapshot named volumes</label></div>
                    <div class="bm-field bm-docker-only" ${type === 'docker-compose' ? '' : 'hidden'}><label class="bm-checkline"><input type="checkbox" id="bm-inc-images" ${options.include_images !== false ? 'checked' : ''}> Export images (large)</label></div>
                    <div class="bm-field bm-docker-only" ${type === 'docker-compose' ? '' : 'hidden'}><label class="bm-checkline"><input type="checkbox" id="bm-quiesce" ${options.quiesce ? 'checked' : ''}> Stop containers while volumes are archived</label></div>
                </div>
            </section>
            <section class="bm-panel">
                <h2>2 · Where</h2>
                <p class="bm-muted">Snapshots land in <code>&lt;destination&gt;/&lt;folder&gt;/snapshots/</code>.</p>
                <div class="bm-fields">
                    <div class="bm-field full"><label for="bm-dest">Destination root</label>
                        <div class="bm-row"><input class="bm-input" id="bm-dest" value="${esc(schedule?.destination || '')}" placeholder="/mnt/Backup1"><button type="button" class="bm-btn" data-action="browse" data-target="bm-dest">Browse…</button><button type="button" class="bm-btn" data-action="check-dest">Check</button></div>
                        <p class="bm-hint" id="bm-dest-note"></p></div>
                    <div class="bm-field"><label for="bm-min-free">Minimum free space (GB)</label><input class="bm-input" id="bm-min-free" type="number" min="0" value="${Number(options.min_free_gb ?? 5)}"></div>
                    <div class="bm-field"><label class="bm-checkline"><input type="checkbox" id="bm-skip" ${schedule?.skip_if_missing !== false ? 'checked' : ''}> Skip cleanly when the destination is offline (USB unplugged)</label></div>
                </div>
            </section>
            <section class="bm-panel">
                <h2>3 · When</h2>
                <div class="bm-fields">
                    <div class="bm-field"><label for="bm-cron-preset">Schedule</label><select class="bm-input" id="bm-cron-preset">
                        ${CRON_PRESETS.map(([value, label]) => `<option value="${esc(value)}" ${preset === value ? 'selected' : ''}>${esc(label)}</option>`).join('')}
                    </select></div>
                    <div class="bm-field" id="bm-cron-custom-wrap" ${preset === 'custom' ? '' : 'hidden'}><label for="bm-cron-custom">Cron expression</label><input class="bm-input" id="bm-cron-custom" value="${esc(preset === 'custom' ? cron : '')}" placeholder="0 2 * * *"></div>
                </div>
            </section>
            <section class="bm-panel">
                <h2>Advanced</h2>
                <div class="bm-fields">
                    <div class="bm-field full"><label for="bm-exclude">Exclude patterns (comma separated)</label><input class="bm-input" id="bm-exclude" value="${esc((options.exclude || []).join(', '))}" placeholder="*.tmp, cache/"></div>
                    <div class="bm-field"><label class="bm-checkline"><input type="checkbox" id="bm-exclude-defaults" ${options.exclude_defaults !== false ? 'checked' : ''}> Skip system folders (#recycle, @eaDir, lost+found)</label></div>
                    <div class="bm-field"><label class="bm-checkline"><input type="checkbox" id="bm-acls" ${options.preserve_acls !== false ? 'checked' : ''}> Preserve ACLs</label></div>
                    <div class="bm-field"><label for="bm-verify">Verify after each run</label><select class="bm-input" id="bm-verify">
                        <option value="quick" ${schedule?.verify_after_run !== 'off' ? 'selected' : ''}>Quick (size + mtime)</option>
                        <option value="off" ${schedule?.verify_after_run === 'off' ? 'selected' : ''}>Off</option>
                    </select></div>
                    <div class="bm-field full"><label for="bm-enc-key">Encryption key (per-plan AES-256)</label><input class="bm-input" id="bm-enc-key" type="password" value="${esc(schedule?.encryption_key || '')}" placeholder="Base64 32-byte key or leave empty"></div>
                    <div class="bm-field"><label class="bm-checkline"><input type="checkbox" id="bm-enc-gen" ${schedule?.encryption_key ? 'checked' : ''}> Generate random key</label></div>
                    <div class="bm-field full"><label>Retention</label><div class="bm-fields">
                        <div class="bm-field"><label for="bm-keep-last">Keep last</label><input class="bm-input" id="bm-keep-last" type="number" min="0" max="365" value="${Number(retention.keep_last || 0)}"></div>
                        <div class="bm-field"><label for="bm-keep-daily">Keep daily</label><input class="bm-input" id="bm-keep-daily" type="number" min="0" max="365" value="${Number(retention.keep_daily || 0)}"></div>
                        <div class="bm-field"><label for="bm-keep-weekly">Keep weekly</label><input class="bm-input" id="bm-keep-weekly" type="number" min="0" max="365" value="${Number(retention.keep_weekly || 0)}"></div>
                        <div class="bm-field"><label for="bm-keep-monthly">Keep monthly</label><input class="bm-input" id="bm-keep-monthly" type="number" min="0" max="365" value="${Number(retention.keep_monthly || 0)}"></div>
                    </div></div>
                    <div class="bm-field full"><label class="bm-checkline"><input type="checkbox" id="bm-remote-enabled" ${remote.enabled ? 'checked' : ''}> Copy the newest generation to an rclone remote</label></div>
                    <div class="bm-field bm-remote-only" ${remote.enabled ? '' : 'hidden'}><label for="bm-remote-name">Remote name</label><input class="bm-input" id="bm-remote-name" value="${esc(remote.remote || '')}" placeholder="gdrive"></div>
                    <div class="bm-field bm-remote-only" ${remote.enabled ? '' : 'hidden'}><label for="bm-remote-path">Remote path</label><input class="bm-input" id="bm-remote-path" value="${esc(remote.path || '')}" placeholder="ethos-backups"></div>
                    <div class="bm-field bm-remote-only" ${remote.enabled ? '' : 'hidden'}><label for="bm-remote-keep">Remote history (days)</label><input class="bm-input" id="bm-remote-keep" type="number" min="1" max="3650" value="${Number(remote.keep_days || 30)}"></div>
                    <div class="bm-field bm-remote-only" ${remote.enabled ? '' : 'hidden'}><label for="bm-remote-bw">Bandwidth limit (optional)</label><input class="bm-input" id="bm-remote-bw" value="${esc(remote.bwlimit || '')}" placeholder="10M"></div>
                </div>
            </section>
            <div class="bm-error" id="bm-form-error" role="alert"></div>
            <div class="bm-form-actions">
                <button type="button" class="bm-btn" data-action="dry-run-form">Dry run</button>
                <button type="button" class="bm-btn" data-action="cancel-form">Cancel</button>
                <button type="button" class="bm-btn primary" data-action="save-schedule">${schedule ? 'Save changes' : 'Create backup'}</button>
            </div>
            </form>`;
    }

    function readForm() {
        const name = $('#bm-name')?.value.trim() || '';
        const type = $('#bm-type')?.value || 'folder';
        const source = $('#bm-source')?.value.trim() || '';
        const destination = $('#bm-dest')?.value.trim() || '';
        const preset = $('#bm-cron-preset')?.value || '0 2 * * *';
        const cron = preset === 'custom' ? ($('#bm-cron-custom')?.value.trim() || '') : preset;
        const projectsText = $('#bm-projects')?.value.trim() || '';
        const excludeText = $('#bm-exclude')?.value.trim() || '';
        const encKeyInput = $('#bm-enc-key')?.value.trim() || '';
        const encGen = Boolean($('#bm-enc-gen')?.checked);
        let encryption_key = encKeyInput;
        if (encGen && !encryption_key) {
            const arr = new Uint8Array(32);
            crypto.getRandomValues(arr);
            encryption_key = btoa(String.fromCharCode(...arr));
        }
        // #240 — editing a plan must never silently flip its enabled state:
        // keep the stored value (new plans start enabled).
        const existingSchedule = state.form?.schedule;
        return {
            name, type, source, destination, cron,
            enabled: existingSchedule ? existingSchedule.enabled !== false : true,
            encryption_key: encryption_key || undefined,
            remote: {
                enabled: Boolean($('#bm-remote-enabled')?.checked),
                remote: $('#bm-remote-name')?.value.trim() || '',
                path: $('#bm-remote-path')?.value.trim() || '',
                keep_days: Number($('#bm-remote-keep')?.value || 30),
                bwlimit: $('#bm-remote-bw')?.value.trim() || '',
            },
            options: {
                exclude: excludeText ? excludeText.split(',').map((item) => item.trim()).filter(Boolean) : [],
                exclude_defaults: Boolean($('#bm-exclude-defaults')?.checked),
                preserve_acls: Boolean($('#bm-acls')?.checked),
                min_free_gb: Number($('#bm-min-free')?.value || 0),
                projects: projectsText ? projectsText.split(',').map((item) => item.trim()).filter(Boolean) : null,
                include_volumes: Boolean($('#bm-inc-volumes')?.checked),
                include_images: Boolean($('#bm-inc-images')?.checked),
                quiesce: Boolean($('#bm-quiesce')?.checked),
            },
            retention: {
                keep_last: Number($('#bm-keep-last')?.value || 0),
                keep_daily: Number($('#bm-keep-daily')?.value || 0),
                keep_weekly: Number($('#bm-keep-weekly')?.value || 0),
                keep_monthly: Number($('#bm-keep-monthly')?.value || 0),
            },
            verify_after_run: $('#bm-verify')?.value || 'quick',
            skip_if_missing: Boolean($('#bm-skip')?.checked),
        };
    }

    async function saveSchedule() {
        const errorBox = $('#bm-form-error');
        try {
            const payload = readForm();
            if (!payload.name) throw new Error('Name is required');
            if (!payload.source) throw new Error('Choose what to protect');
            if (!payload.destination) throw new Error('Choose a destination folder');
            if (!payload.cron) throw new Error('Choose a schedule');
            const existing = state.form?.schedule;
            if (existing) await api(`/schedules/${encodeURIComponent(existing.id)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            else await post('/schedules', payload);
            state.form = null;
            await loadAll();
            setView('schedules');
            notify(existing ? 'Backup schedule updated' : 'Backup schedule created', 'success');
        } catch (error) {
            if (errorBox) errorBox.textContent = error?.detail && typeof error.detail === 'string'
                ? error.detail : (error?.message || String(error));
        }
    }

    // ── restore ────────────────────────────────────────────────────────────
    function renderRestore() {
        notice('');
        if (!state.restoreScheduleId && state.schedules.length) {
            state.restoreScheduleId = state.schedules[0].id;
        }
        const options = state.schedules.map((schedule) => `<option value="${esc(schedule.id)}" ${schedule.id === state.restoreScheduleId ? 'selected' : ''}>${esc(schedule.name)}</option>`).join('');
        const selected = state.schedules.find((schedule) => schedule.id === state.restoreScheduleId);
        const generations = sortGenerations(state.generations || [], state.generationSort);
        const rows = generations.length ? generations.map((generation) => `<tr data-gen-row="${esc(generation.generation)}">
                <td>${esc(fmtTime(generation.created_at || generation.generation))}<div class="bm-muted">${esc(generation.generation)}</div></td>
                <td>${badge(generation.status)}${generation.legacy ? ' <span class="bm-tag is-info">legacy</span>' : ''}</td>
                <td class="num">${generation.size_bytes == null ? '—' : fmtBytes(generation.size_bytes)}<div class="bm-muted">${generation.files_total ? `${generation.files_total} file(s)` : 'not indexed'}</div></td>
                <td>${generation.verified?.status ? `<span class="bm-tag ${generation.verified.status === 'ok' ? 'is-ok' : 'is-warn'}">${esc(generation.verified.status)}</span>` : '—'}${generation.remote?.status ? `<div class="bm-muted">remote: ${esc(generation.remote.status)}</div>` : ''}</td>
                <td class="actions"><div class="bm-row" style="justify-content:flex-end">
                    <button class="bm-btn small" type="button" data-action="verify" data-id="${esc(state.restoreScheduleId)}" data-gen="${esc(generation.generation)}">Verify</button>
                    <button class="bm-btn small" type="button" data-action="replicate-pick" data-gen="${esc(generation.generation)}" data-testid="bm-replicate-${esc(generation.generation)}">Replicate…</button>
                    <button class="bm-btn small" type="button" data-action="browse-gen" data-gen="${esc(generation.generation)}" data-testid="bm-browse-${esc(generation.generation)}">Browse…</button>
                    <button class="bm-btn small" type="button" data-action="restore-pick" data-gen="${esc(generation.generation)}">Restore…</button>
                    <button class="bm-btn small" type="button" data-action="open-folder" data-path="${esc(state.genTarget)}">Open</button>
                </div></td>
            </tr>`).join('') : '';
        const pick = state.restore.generation;
        const restorePanel = pick ? `<section class="bm-panel">
            <h2>Restore generation ${esc(pick)}</h2>
            <div class="bm-fields">
                <div class="bm-field"><label for="bm-restore-mode">Put the data back</label><select class="bm-input" id="bm-restore-mode">
                    <option value="in_place" ${state.restore.mode === 'in_place' ? 'selected' : ''}>To the original location</option>
                    <option value="to_folder" ${state.restore.mode === 'to_folder' ? 'selected' : ''}>To another folder</option>
                </select></div>
                <div class="bm-field" id="bm-restore-target-wrap" ${state.restore.mode === 'to_folder' ? '' : 'hidden'}><label for="bm-restore-target">Folder</label>
                    <div class="bm-row"><input class="bm-input" id="bm-restore-target" value="${esc(state.restore.target || '')}" placeholder="/mnt/restore-test"><button type="button" class="bm-btn" data-action="browse" data-target="bm-restore-target">Browse…</button></div></div>
                <div class="bm-field full"><label class="bm-checkline"><input type="checkbox" id="bm-restore-delete" ${state.restore.delete_extra ? 'checked' : ''}> Make an exact copy (delete extra files)</label></div>
            </div>
            <p class="bm-hint">In-place restores automatically create a pre-restore snapshot first. Docker projects have their containers stopped and started again.</p>
            <div class="bm-form-actions">
                <button type="button" class="bm-btn" data-action="restore-cancel">Cancel</button>
                <button type="button" class="bm-btn primary" data-action="restore-submit" data-id="${esc(state.restoreScheduleId)}" data-gen="${esc(pick)}">Restore</button>
            </div>
        </section>` : '';

        // #241 — pick an SSH target for the chosen generation.
        const sshPick = state.replicatePick;
        const sshTargetOptions = state.sshTargets.map((target) => `<option value="${esc(target.id)}">${esc(target.name)} — ${esc(target.user)}@${esc(target.host)}</option>`).join('');
        const replicatePanel = sshPick ? `<section class="bm-panel" data-testid="bm-replicate-panel">
            <h2>Replicate generation ${esc(sshPick)}</h2>
            <div class="bm-fields">
                <div class="bm-field full"><label for="bm-ssh-rep-target">SSH target</label>
                    <select class="bm-input" id="bm-ssh-rep-target">${sshTargetOptions || '<option value="">No targets configured</option>'}</select></div>
            </div>
            <p class="bm-hint">The generation is copied to the target with rsync over SSH (key-only) and verified with sha256. The source stays untouched; connection failures retry up to 3 times.</p>
            <div class="bm-form-actions">
                <button type="button" class="bm-btn" data-action="replicate-cancel">Cancel</button>
                <button type="button" class="bm-btn primary" data-action="replicate-submit" data-gen="${esc(sshPick)}" ${state.sshTargets.length ? '' : 'disabled'}>Replicate</button>
            </div>
        </section>` : '';

        // #242 — snapshot browser panel (read-only tree + single-file restore).
        const browsePanel = renderSnapshotBrowser();

        $('#bm-view').innerHTML = `
            <section class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>Choose a backup</h2><p class="bm-muted">${selected ? `${esc(selected.source)} → ${esc(selected.destination)}` : 'No schedule selected.'}</p></div>
                    <div class="bm-row"><button class="bm-btn" type="button" data-action="refresh">Refresh</button></div>
                </div>
                <div class="bm-fields"><div class="bm-field full"><label for="bm-restore-schedule">Schedule</label>
                    <select class="bm-input" id="bm-restore-schedule">${options || '<option value="">No schedules</option>'}</select></div></div>
            </section>
            <section class="bm-panel">
                <h2>Generations</h2>
                ${generations.length ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr>${sortTh('generations', 'created', 'Created')}${sortTh('generations', 'status', 'Status')}${sortTh('generations', 'size', 'Size')}${sortTh('generations', 'verified', 'Verified')}<th></th></tr></thead>
                    <tbody>${rows}</tbody></table></div>`
                    : '<div class="bm-empty"><strong>No generations yet</strong>Run the backup once, then it appears here.</div>'}
            </section>
            ${browsePanel}
            ${restorePanel}
            ${replicatePanel}`;
        if (state.restoreScheduleId && state.genLoadedFor !== state.restoreScheduleId) {
            state.genLoadedFor = state.restoreScheduleId;
            window.setTimeout(() => loadGenerations(state.restoreScheduleId), 0);
        }
    }

    async function loadGenerations(scheduleId) {
        if (!scheduleId) return;
        state.restoreScheduleId = scheduleId;
        state.genLoadedFor = scheduleId;
        state.restore.generation = '';
        state.browse.generation = '';
        try {
            const data = await api(`/schedules/${encodeURIComponent(scheduleId)}/generations`);
            state.generations = data.generations || [];
            state.genTarget = data.target || '';
            if (data.migrated) notify(`Migrated the old backup layout into generation ${data.migrated}`, 'info');
        } catch (error) {
            state.generations = [];
            state.genTarget = '';
            notify(loadErrorText(error), 'error');
        }
        renderView();
    }

    // ── snapshot browser (#242) — files of one generation, single-file restore ──
    async function loadSnapshotFiles(generation, path = '', offset = 0) {
        if (!generation) return;
        state.browse.generation = generation;
        state.browse.path = path;
        state.browse.offset = offset;
        state.browse.loading = true;
        state.browse.error = '';
        renderView();
        try {
            const params = new URLSearchParams({
                target: state.genTarget,
                generation,
                offset: String(offset),
                limit: String(state.browse.limit || 200),
            });
            if (path) params.set('path', path);
            const data = await snapshotApi(`/files?${params.toString()}`);
            state.browse.entries = data.entries || [];
            state.browse.total = Number(data.total) || 0;
            state.browse.payload = data.payload || 'data';
            state.browse.path = data.path || '';
            state.browse.hasMore = Boolean(data.has_more);
        } catch (error) {
            state.browse.entries = [];
            state.browse.total = 0;
            state.browse.hasMore = false;
            state.browse.error = error?.status === 404
                ? 'The snapshot service is not available — update EthOS and reinstall Backup Manager.'
                : (error?.message || String(error));
        }
        state.browse.loading = false;
        renderView();
    }

    function renderSnapshotBrowser() {
        const browse = state.browse;
        if (!browse.generation) return '';
        const schedule = state.schedules.find((item) => item.id === state.restoreScheduleId);
        // Single-file restore maps onto the live backup source, which only
        // folder backups have (docker/packages payloads restore differently).
        const type = String(schedule?.type || 'folder').toLowerCase();
        const canRestore = ['folder', 'rsync', 'sync'].includes(type);
        const payloadLabel = browse.payload === 'projects' ? 'projects' : 'data';

        let crumbs = `<button class="bm-btn small" type="button" data-action="browse-nav" data-path="">${esc(payloadLabel)}</button>`;
        let acc = '';
        for (const segment of (browse.path ? browse.path.split('/') : [])) {
            acc = acc ? `${acc}/${segment}` : segment;
            crumbs += ` <span class="bm-muted">/</span> <button class="bm-btn small" type="button" data-action="browse-nav" data-path="${esc(acc)}">${esc(segment)}</button>`;
        }

        const rows = browse.entries.map((entry) => `<tr>
            <td>${entry.is_dir ? '📁' : (entry.is_symlink ? '🔗' : '📄')} ${esc(entry.name)}${entry.is_symlink ? ' <span class="bm-tag is-warn">symlink</span>' : ''}</td>
            <td class="num">${entry.is_dir ? '—' : fmtBytes(entry.size)}</td>
            <td>${esc(fmtTime(entry.mtime))}</td>
            <td class="actions"><div class="bm-row" style="justify-content:flex-end">
                ${!entry.is_dir && !entry.is_symlink && canRestore
                    ? `<button class="bm-btn small" type="button" data-action="restore-file" data-path="${esc(entry.path)}" data-testid="bm-restore-file-${esc(entry.name)}">Restore</button>`
                    : ''}
            </div></td>
        </tr>`).join('');

        const from = browse.entries.length ? browse.offset + 1 : 0;
        const to = browse.offset + browse.entries.length;
        return `<section class="bm-panel" data-testid="bm-snapshot-browser">
            <div class="bm-toolbar">
                <div><h2>Files in generation ${esc(browse.generation)}</h2>
                    <p class="bm-muted">Read-only tree. ${canRestore
                        ? 'Restore copies one file back to its current path; other generations are never touched.'
                        : 'Single-file restore is available for folder backups only.'}</p></div>
                <div class="bm-row"><button class="bm-btn" type="button" data-action="browse-close">Close</button></div>
            </div>
            <p class="bm-muted" style="margin:6px 0">${crumbs}</p>
            ${browse.loading ? '<div class="bm-empty">Loading…</div>'
                : browse.error ? `<div class="bm-empty"><strong>Could not list the generation</strong>${esc(browse.error)}</div>`
                : browse.entries.length ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr><th>Name</th><th>Size</th><th>Modified</th><th></th></tr></thead>
                    <tbody>${rows}</tbody></table></div>`
                : '<div class="bm-empty"><strong>Empty folder</strong></div>'}
            <div class="bm-row" style="margin-top:8px;justify-content:space-between">
                <span class="bm-muted">Showing ${from}–${to} of ${browse.total}</span>
                <div class="bm-row">
                    <button class="bm-btn small" type="button" data-action="browse-page" data-offset="${Math.max(0, browse.offset - (browse.limit || 200))}" ${browse.offset > 0 ? '' : 'disabled'}>Previous</button>
                    <button class="bm-btn small" type="button" data-action="browse-page" data-offset="${browse.offset + (browse.limit || 200)}" ${browse.hasMore ? '' : 'disabled'}>Next</button>
                </div>
            </div>
        </section>`;
    }

    async function restoreSnapshotFileAction(button) {
        const generation = state.browse.generation;
        const rel = button.dataset.path || '';
        if (!generation || !rel) return;
        const schedule = state.schedules.find((item) => item.id === state.restoreScheduleId);
        const sourceRoot = String(schedule?.source || '').replace(/\/+$/, '');
        const dest = sourceRoot ? `${sourceRoot}/${rel}` : rel;
        const ok = await confirmDialog('Restore this file?',
            `Restore “${rel}” from generation ${generation} to ${dest}? An existing file at that path will be overwritten. Other generations are not touched.`,
            'Restore');
        if (!ok) return;
        try {
            const result = await snapshotApi('/restore-file', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target: state.genTarget, generation, path: rel, source_root: schedule?.source || '' }),
            });
            notify(`Restored to ${result.target}`, 'success');
            await loadSnapshotFiles(generation, state.browse.path, state.browse.offset);
        } catch (error) {
            notify(error?.message || String(error), 'error');
        }
    }

    // ── activity ───────────────────────────────────────────────────────────
    function renderActivity() {
        notice('');
        $('#bm-view').innerHTML = `<section class="bm-panel">
            <div class="bm-toolbar">
                <div><h2>Run history</h2><p class="bm-muted">Newest first. Failed and skipped runs include the reason.</p></div>
                <div class="bm-row"><button class="bm-btn" type="button" data-action="refresh">Refresh</button></div>
            </div>
            ${historyTable(state.history, false)}
        </section>`;
    }

    function historyTable(items, compact) {
        // #195 — the Activity table (compact=false) is sortable; the compact
        // Overview preview (≤5 rows, backend-capped) stays unsorted by design
        // (escape hatch: fixed small list, not a data table).
        const list = compact ? items : sortHistory(items, state.historySort);
        if (!list || !list.length) {
            return '<div class="bm-empty"><strong>No runs recorded</strong>Activity appears here after the first backup.</div>';
        }
        const rows = list.map((item) => `<tr>
            <td>${badge(item.status)}<div class="bm-muted">${esc(item.kind || 'backup')} · ${esc(item.trigger || 'manual')}</div></td>
            <td><strong>${esc(item.schedule_name || item.schedule_id)}</strong>${compact ? '' : `<div class="bm-muted">${esc(item.generation || '')}</div>`}</td>
            <td>${relTime(item.finished_at)}<div class="bm-muted">${fmtTime(item.finished_at)}</div></td>
            <td class="num">${fmtDuration(item.duration_seconds)}<div class="bm-muted">${fmtBytes(item.bytes_total)}</div></td>
            ${compact ? '' : `<td class="path">${esc(item.error || item.remote_status || '')}</td>`}
        </tr>`).join('');
        return `<div class="bm-scroll"><table class="bm-table">
            <thead><tr>${compact ? '<th>Result</th><th>Backup</th><th>Finished</th><th>Duration / size</th>' : `${sortTh('history', 'result', 'Result')}${sortTh('history', 'backup', 'Backup')}${sortTh('history', 'finished', 'Finished')}${sortTh('history', 'duration', 'Duration / size')}<th>Details</th>`}</tr></thead>
            <tbody>${rows}</tbody></table></div>`;
    }

    // ── replication status & alerts (#243) ─────────────────────────────────
    function replicationStatus() {
        return computeReplicationStatus(state.schedules, state.history, state.overview, state.alertStore.thresholds);
    }

    // A breach becomes an alert-history entry once per day per type+schedule
    // (localStorage) and is pushed to the global Notification Center history
    // via ctx.notifications.emit — the one allowed notification surface.
    function recordNewAlerts(status) {
        const store = state.alertStore;
        const today = new Date().toISOString().slice(0, 10);
        const seen = new Set(store.events.map((event) => event.key));
        let added = 0;
        for (const alert of status?.alerts || []) {
            const key = `${alert.type}:${alert.ref}:${today}`;
            if (seen.has(key)) continue;
            seen.add(key);
            store.events.unshift({
                key,
                type: alert.type,
                title: alert.title,
                message: alert.message,
                schedule_id: alert.schedule_id || '',
                created_at: new Date().toISOString(),
            });
            added += 1;
            // #240 — the core NotificationIn.kind is a Literal (success/error/
            // warning/info); 'backup-alert' was rejected with 422, so alerts
            // never reached the Notification Center. The alert type stays in
            // the panel's own history; the center gets a valid kind.
            try { ctx.notifications?.emit?.({ kind: 'warning', title: alert.title, message: alert.message }); } catch { /* older cores without emit */ }
            try { ctx.log?.('warn', `Backup alert recorded: ${alert.title} — ${alert.message}`); } catch { /* best effort */ }
        }
        if (added) {
            store.events = store.events.slice(0, ALERT_EVENT_CAP);
            saveAlertStore(store);
        }
        return added;
    }

    function saveAlertThresholds() {
        const age = Number(document.getElementById('bm-alert-age')?.value);
        const free = Number(document.getElementById('bm-alert-free')?.value);
        state.alertStore.thresholds = {
            max_age_days: clampThreshold(age, 1, 3650, ALERT_DEFAULTS.max_age_days),
            min_free_gb: clampThreshold(free, 0, 100000, ALERT_DEFAULTS.min_free_gb),
        };
        saveAlertStore(state.alertStore);
        recordNewAlerts(replicationStatus());
        renderView();
        notify('Alert thresholds saved', 'success');
    }

    async function copyStatusJson() {
        const text = JSON.stringify(replicationStatus(), null, 2);
        try {
            await navigator.clipboard.writeText(text);
            notify('Status JSON copied to clipboard', 'success');
        } catch {
            // Clipboard API unavailable (insecure context) — textarea fallback.
            const area = document.createElement('textarea');
            area.value = text;
            document.body.appendChild(area);
            area.select();
            let copied = false;
            try { copied = document.execCommand('copy'); } catch { /* fall through */ }
            area.remove();
            if (copied) notify('Status JSON copied to clipboard', 'success');
            else {
                try { ctx.log?.('info', `Backup status JSON export:\n${text}`); } catch { /* best effort */ }
                notify('Clipboard unavailable — the status JSON was written to the log instead', 'error');
            }
        }
    }

    function renderReplication() {
        notice('');
        const thresholds = state.alertStore.thresholds;
        const status = replicationStatus();
        const verifyTag = (value) => {
            const kind = value === 'ok' ? 'is-ok' : value === 'failed' || value === 'differs' ? 'is-bad' : '';
            return `<span class="bm-tag ${kind}">${esc(value)}</span>`;
        };
        const replicationTag = (value) => {
            const kind = value === 'success' ? 'is-ok' : value === 'failed' ? 'is-bad' : value === 'not recorded' ? 'is-warn' : '';
            return `<span class="bm-tag ${kind}">${esc(value || '—')}</span>`;
        };
        // #241 — SSH replication run/verify tags.
        const sshRunTag = (value) => {
            const kind = value === 'ok' ? 'is-ok'
                : value === 'failed' || value === 'verify_mismatch' ? 'is-bad'
                    : value === 'running' ? '' : 'is-warn';
            return `<span class="bm-tag ${kind}">${esc(String(value || '—').replace(/_/g, ' '))}</span>`;
        };
        const sshVerifyTag = (verify) => {
            if (!verify) return '—';
            if (verify.status === 'ok') return `<span class="bm-tag is-ok">ok · ${verify.checked} file(s)</span>`;
            if (verify.status === 'mismatch') return `<span class="bm-tag is-bad">mismatch · ${verify.mismatched}/${verify.checked}</span>`;
            return `<span class="bm-tag is-warn">${esc(verify.status)}</span>`;
        };
        const rows = status.schedules.map((row) => {
            const stale = row.enabled && (row.age_days === null || row.age_days > thresholds.max_age_days);
            const lowSpace = row.target_online && row.target_free_bytes !== null
                && row.target_free_bytes < thresholds.min_free_gb * 1024 ** 3;
            return `<tr data-testid="bm-rep-row-${esc(row.id)}">
                <td><strong>${esc(row.name)}</strong>${row.enabled ? '' : '<div class="bm-muted">disabled</div>'}</td>
                <td>${esc(row.generation || '—')}<div class="bm-muted">${relTime(row.finished_at)}</div></td>
                <td>${row.age_days === null ? 'never' : `${row.age_days} d`}${stale ? ' <span class="bm-tag is-bad">stale</span>' : ''}</td>
                <td>${verifyTag(row.verify)}</td>
                <td>${replicationTag(row.replication)}</td>
                <td class="num">${row.target_free_bytes === null ? '—' : fmtBytes(row.target_free_bytes)}${lowSpace ? ' <span class="bm-tag is-bad">low</span>' : ''}</td>
            </tr>`;
        }).join('');
        const events = state.alertStore.events.slice(0, 25);
        const eventRows = events.map((event) => `<li data-testid="bm-alert-${esc(event.key)}">
            <span class="bm-tag ${event.type === 'space' ? 'is-warn' : 'is-bad'}">${esc(event.type)}</span>
            <div><strong>${esc(event.title)}</strong><div class="bm-muted">${esc(event.message)} · ${fmtTime(event.created_at)}</div></div>
        </li>`).join('');
        $('#bm-view').innerHTML = `
            <section class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>Replication status</h2><p class="bm-muted">Freshness, verify and offsite replication per schedule — the same fields a monitor reads from <code>GET /api/backup/overview</code>.</p></div>
                    <div class="bm-row">
                        <button class="bm-btn" type="button" data-action="refresh">Refresh</button>
                        <button class="bm-btn" type="button" data-action="copy-status-json" data-testid="bm-copy-status-json">Copy status JSON</button>
                    </div>
                </div>
                ${status.schedules.length ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr><th>Backup</th><th>Last generation</th><th>Age</th><th>Verify</th><th>Replication</th><th>Target free</th></tr></thead>
                    <tbody>${rows}</tbody></table></div>`
                    : '<div class="bm-empty"><strong>No schedules yet</strong>Create a backup to start tracking replication health.</div>'}
            </section>
            <section class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>Alert thresholds</h2><p class="bm-muted">A breach is recorded once per day per schedule in the alert history and pushed to the Notification Center.</p></div>
                    <div class="bm-row"><button class="bm-btn primary" type="button" data-action="save-alert-thresholds" data-testid="bm-save-alert-thresholds">Save thresholds</button></div>
                </div>
                <div class="bm-fields">
                    <div class="bm-field"><label for="bm-alert-age">Max generation age (days)</label><input class="bm-input" id="bm-alert-age" type="number" min="1" max="3650" value="${thresholds.max_age_days}"></div>
                    <div class="bm-field"><label for="bm-alert-free">Min free space on target (GB)</label><input class="bm-input" id="bm-alert-free" type="number" min="0" max="100000" value="${thresholds.min_free_gb}"></div>
                </div>
            </section>
            <section class="bm-panel">
                <h2>Alert history</h2>
                ${events.length ? `<ul class="bm-alert-list">${eventRows}</ul>` : '<div class="bm-empty"><strong>No alerts recorded</strong>Threshold breaches — stale generation, failed run or replication, low target space — appear here and in the Notification Center.</div>'}
            </section>
            <section class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>SSH replication targets</h2><p class="bm-muted">Remote NASes a generation can be replicated to (rsync over SSH, key-only auth). The private key is stored with mode 0600 in the package data directory and never leaves it.</p></div>
                </div>
                ${state.sshError ? `<div class="bm-empty" data-testid="bm-ssh-unavailable"><strong>Replication service unavailable</strong>${esc(state.sshError)}</div>` : `
                ${state.sshTargets.length ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr><th>Name</th><th>Target</th><th>Remote path</th><th>Key</th><th></th></tr></thead>
                    <tbody>${state.sshTargets.map((target) => `<tr data-testid="bm-ssh-target-row-${esc(target.id)}">
                        <td><strong>${esc(target.name)}</strong></td>
                        <td>${esc(target.user)}@${esc(target.host)}:${esc(String(target.port || 22))}</td>
                        <td class="path">${esc(target.remote_path)}</td>
                        <td>${target.has_key ? '<span class="bm-tag is-ok">stored</span>' : '<span class="bm-tag is-bad">missing</span>'}</td>
                        <td class="actions"><div class="bm-row" style="justify-content:flex-end"><button class="bm-btn small" type="button" data-action="ssh-delete-target" data-id="${esc(target.id)}">Delete</button></div></td>
                    </tr>`).join('')}</tbody></table></div>` : '<div class="bm-empty"><strong>No SSH targets yet</strong>Add a target below to replicate generations offsite.</div>'}
                <div class="bm-fields">
                    <div class="bm-field"><label for="bm-ssh-name">Name</label><input class="bm-input" id="bm-ssh-name" placeholder="offsite-nas"></div>
                    <div class="bm-field"><label for="bm-ssh-host">Host</label><input class="bm-input" id="bm-ssh-host" placeholder="192.168.1.10"></div>
                    <div class="bm-field"><label for="bm-ssh-port">Port</label><input class="bm-input" id="bm-ssh-port" type="number" min="1" max="65535" value="22"></div>
                    <div class="bm-field"><label for="bm-ssh-user">User</label><input class="bm-input" id="bm-ssh-user" placeholder="backup"></div>
                    <div class="bm-field full"><label for="bm-ssh-path">Remote path</label><input class="bm-input" id="bm-ssh-path" placeholder="/backups/ethos"></div>
                    <div class="bm-field full"><label for="bm-ssh-key">Private key (PEM)</label><textarea class="bm-input" id="bm-ssh-key" rows="4" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"></textarea></div>
                </div>
                <div class="bm-form-actions"><button type="button" class="bm-btn primary" data-action="ssh-save-target" data-testid="bm-ssh-add-target">Add target</button></div>`}
            </section>
            <section class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>SSH replication runs</h2><p class="bm-muted">On-demand generation replications with sha256 verification. A failed run never touches the source and records the attempts + error.</p></div>
                    <div class="bm-row"><button class="bm-btn" type="button" data-action="refresh-ssh">Refresh</button></div>
                </div>
                ${state.sshRuns.length ? `<div class="bm-scroll"><table class="bm-table">
                    <thead><tr><th>Generation</th><th>Target</th><th>Status</th><th>Attempts</th><th>sha256 verify</th><th>Finished</th><th>Details</th><th></th></tr></thead>
                    <tbody>${state.sshRuns.map((run) => `<tr data-testid="bm-ssh-run-row-${esc(run.id)}">
                        <td><strong>${esc(run.generation)}</strong><div class="bm-muted">${esc(run.remote || '')}</div></td>
                        <td>${esc(run.target_name || run.target_id || '')}</td>
                        <td>${sshRunTag(run.status)}</td>
                        <td class="num">${run.attempts ?? '—'}</td>
                        <td>${sshVerifyTag(run.verify)}</td>
                        <td>${relTime(run.finished_at)}<div class="bm-muted">${fmtTime(run.finished_at || run.started_at)}</div></td>
                        <td class="path">${esc(run.error || (run.verify?.detail || ''))}</td>
                        <td class="actions"><div class="bm-row" style="justify-content:flex-end">${run.status === 'running' ? `<button class="bm-btn small danger" type="button" data-action="ssh-cancel-run" data-id="${esc(run.id)}">Cancel</button>` : ''}</div></td>
                    </tr>`).join('')}</tbody></table></div>` : '<div class="bm-empty"><strong>No replications yet</strong>Use *Replicate…* on a generation in the Restore view.</div>'}
            </section>`;
    }

    // ── settings ───────────────────────────────────────────────────────────
    function renderSettings() {
        notice('');
        const settings = state.settings || {};
        const retention = settings.default_retention || { keep_last: 0, keep_daily: 7, keep_weekly: 4, keep_monthly: 6 };
        $('#bm-view').innerHTML = `
            <section class="bm-panel">
                <div class="bm-toolbar">
                    <div><h2>New-schedule defaults</h2><p class="bm-muted">Applied when a schedule does not override the value.</p></div>
                    <div class="bm-row"><button class="bm-btn primary" type="button" data-action="save-settings">Save defaults</button></div>
                </div>
                <div class="bm-fields">
                    <div class="bm-field"><label for="bm-def-last">Keep last</label><input class="bm-input" id="bm-def-last" type="number" min="0" max="365" value="${Number(retention.keep_last || 0)}"></div>
                    <div class="bm-field"><label for="bm-def-daily">Keep daily</label><input class="bm-input" id="bm-def-daily" type="number" min="0" max="365" value="${Number(retention.keep_daily || 0)}"></div>
                    <div class="bm-field"><label for="bm-def-weekly">Keep weekly</label><input class="bm-input" id="bm-def-weekly" type="number" min="0" max="365" value="${Number(retention.keep_weekly || 0)}"></div>
                    <div class="bm-field"><label for="bm-def-monthly">Keep monthly</label><input class="bm-input" id="bm-def-monthly" type="number" min="0" max="365" value="${Number(retention.keep_monthly || 0)}"></div>
                    <div class="bm-field"><label for="bm-def-verify">Verify after each run</label><select class="bm-input" id="bm-def-verify">
                        <option value="quick" ${settings.verify_after_run !== 'off' ? 'selected' : ''}>Quick</option>
                        <option value="off" ${settings.verify_after_run === 'off' ? 'selected' : ''}>Off</option>
                    </select></div>
                    <div class="bm-field"><label class="bm-checkline"><input type="checkbox" id="bm-def-digest" ${settings.digest_enabled !== false ? 'checked' : ''}> Weekly health report</label></div>
                    <div class="bm-field"><label for="bm-def-weekday">Report day</label><select class="bm-input" id="bm-def-weekday">
                        ${WEEKDAYS.map((name, index) => `<option value="${index}" ${Number(settings.digest_weekday || 0) === index ? 'selected' : ''}>${name}</option>`).join('')}
                    </select></div>
                    <div class="bm-field"><label for="bm-def-hour">Report hour</label><input class="bm-input" id="bm-def-hour" type="number" min="0" max="23" value="${Number(settings.digest_hour ?? 8)}"></div>
                </div>
            </section>
            <section class="bm-panel">
                <h2>Offsite remotes (rclone)</h2>
                <p class="bm-muted" style="margin-top:6px">Package Center installs <code>rclone</code> automatically when Backup Manager is installed or updated. Remotes are configured outside EthOS with <code>sudo -u ethos-nas rclone config</code>. Credentials never pass through the API.</p>
                <div id="bm-remotes" style="margin-top:12px"><p class="bm-muted">Loading…</p></div>
            </section>
            <section class="bm-panel">
                <h2>Package</h2>
                <div class="bm-def-grid">
                    <div><span>Package</span><strong>${esc(ctx.pkg?.name || 'EthOS Backup Manager')}</strong></div>
                    <div><span>Version</span><strong>v${esc(ctx.pkg?.version || '1.0.0')}</strong></div>
                    <div><span>API</span><strong>v2 · rsync hardlinks</strong></div>
                </div>
                <p class="bm-hint">The engine and schedules live in EthOS core. Removing the package hides this window; scheduled backups keep running.</p>
            </section>`;
        loadRemotes();
    }

    async function loadRemotes() {
        const box = $('#bm-remotes');
        if (!box) return;
        try {
            const data = await api('/remotes');
            if (!data.available) {
                box.innerHTML = `<div class="bm-startup">${esc(data.detail || 'rclone is not available — update Backup Manager in Package Center to install its dependencies')}</div>`;
                return;
            }
            if (!(data.remotes || []).length) {
                box.innerHTML = '<p class="bm-muted">No rclone remotes configured yet.</p>';
                return;
            }
            box.innerHTML = `<div class="bm-scroll"><table class="bm-table">
                <thead><tr><th>Remote</th><th>Type</th><th></th></tr></thead>
                <tbody>${data.remotes.map((remote) => `<tr>
                    <td><strong>${esc(remote.name)}</strong></td>
                    <td>${esc(remote.type || 'remote')}</td>
                    <td class="actions"><button class="bm-btn small" type="button" data-action="test-remote" data-remote="${esc(remote.name)}">Test</button></td>
                </tr>`).join('')}</tbody></table></div>`;
        } catch (error) {
            box.innerHTML = `<div class="bm-startup error">${esc(loadErrorText(error))}</div>`;
        }
    }

    async function saveSettings() {
        try {
            const payload = {
                default_retention: {
                    keep_last: Number($('#bm-def-last')?.value || 0),
                    keep_daily: Number($('#bm-def-daily')?.value || 0),
                    keep_weekly: Number($('#bm-def-weekly')?.value || 0),
                    keep_monthly: Number($('#bm-def-monthly')?.value || 0),
                },
                verify_after_run: $('#bm-def-verify')?.value || 'quick',
                digest_enabled: Boolean($('#bm-def-digest')?.checked),
                digest_weekday: Number($('#bm-def-weekday')?.value || 0),
                digest_hour: Number($('#bm-def-hour')?.value || 8),
            };
            const result = await api('/settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            state.settings = result.settings;
            notify('Defaults saved', 'success');
        } catch (error) {
            notify(loadErrorText(error), 'error');
        }
    }

    function openFolder(path) {
        if (!path) return;
        try {
            if (typeof window.openApp === 'function') window.openApp('files');
            if (typeof window.fmNavigateTo === 'function') {
                window.setTimeout(() => { try { window.fmNavigateTo(path); } catch { /* best effort */ } }, 300);
            }
        } catch {
            notify(`Open File Station and go to ${path}`, 'info');
        }
    }

    // ── events ─────────────────────────────────────────────────────────────
    async function onClick(event) {
        const nav = event.target.closest('[data-view]');
        if (nav) {
            setView(nav.dataset.view);
            return;
        }
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const action = button.dataset.action;
        const scheduleId = button.dataset.id;
        try {
            if (action === 'retry') { await boot(); return; }
            if (action === 'table-sort') {
                // #195 — sortable headers: same key toggles direction, a new
                // key starts ascending. Client-side only; re-render the view.
                const sortState = SORT_STATE[button.dataset.table]?.();
                if (!sortState) return;
                const key = button.dataset.sort;
                if (sortState.key === key) sortState.dir = sortState.dir === 1 ? -1 : 1;
                else { sortState.key = key; sortState.dir = 1; }
                renderView();
                return;
            }
            if (action === 'refresh') { await loadAll(); renderView(); return; }
            if (action === 'rollback-point') { await rollbackPoint(button); return; }
            if (action === 'save-alert-thresholds') { saveAlertThresholds(); return; }
            if (action === 'copy-status-json') { await copyStatusJson(); return; }
            if (action === 'new-schedule') { state.form = { schedule: null }; setView('schedules'); return; }
            if (action === 'edit') {
                const schedule = state.schedules.find((item) => item.id === scheduleId);
                if (schedule) { state.form = { schedule }; setView('schedules'); }
                return;
            }
            if (action === 'cancel-form') { state.form = null; renderView(); return; }
            if (action === 'save-schedule') { await saveSchedule(); return; }
            if (action === 'toggle-schedule') {
                // #240 — enable/disable a snapshot plan without deleting it.
                // The core scheduler skips schedules with enabled=false; the
                // plan (path + cron + retention) stays in the store either way.
                const schedule = state.schedules.find((item) => item.id === scheduleId);
                if (!schedule) return;
                const nextEnabled = schedule.enabled === false;
                await api(`/schedules/${encodeURIComponent(scheduleId)}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ enabled: nextEnabled }),
                });
                await loadAll();
                renderView();
                notify(nextEnabled ? 'Backup schedule enabled' : 'Backup schedule disabled', 'success');
                return;
            }
            if (action === 'run') {
                await runOperation(`/schedules/${encodeURIComponent(scheduleId)}/run`);
                notify('Backup queued', 'success');
                return;
            }
            if (action === 'gens') {
                setView('restore');
                await loadGenerations(scheduleId);
                return;
            }
            if (action === 'delete') {
                const schedule = state.schedules.find((item) => item.id === scheduleId);
                const ok = await confirmDialog('Delete backup schedule?',
                    `“${schedule?.name || scheduleId}” will stop running. Existing snapshots stay on disk.`, 'Delete');
                if (!ok) return;
                await api(`/schedules/${encodeURIComponent(scheduleId)}`, { method: 'DELETE' });
                await loadAll();
                renderView();
                notify('Backup schedule deleted', 'success');
                return;
            }
            if (action === 'browse') {
                const targetId = button.dataset.target;
                const input = root.querySelector(`#${targetId}`);
                const picked = await srcPick(input?.value || '');
                if (picked && input) input.value = picked;
                return;
            }
            if (action === 'check-dest') {
                const path = $('#bm-dest')?.value.trim();
                const note = $('#bm-dest-note');
                if (!path || !note) return;
                const check = await api(`/destinations/check?path=${encodeURIComponent(path)}`);
                note.textContent = check.exists
                    ? `${check.writable ? 'Writable' : 'Not writable'} · ${fmtBytes(check.free_bytes)} free of ${fmtBytes(check.total_bytes)}${check.is_mount ? ' · mounted' : ''}${check.hardlinks ? ' · snapshots supported' : ' · hardlinks unavailable'}`
                    : (check.error || 'Folder does not exist');
                return;
            }
            if (action === 'dry-run-form') {
                const existing = state.form?.schedule;
                if (!existing) { notify('Save the schedule first, then run a dry run', 'info'); return; }
                await runOperation(`/schedules/${encodeURIComponent(existing.id)}/dry-run`);
                notify('Dry run queued', 'info');
                return;
            }
            if (action === 'cancel-op') {
                await post('/cancel', {});
                notify('Cancellation requested', 'info');
                return;
            }
            if (action === 'verify') {
                const generation = button.dataset.gen;
                await post(`/schedules/${encodeURIComponent(scheduleId)}/generations/${encodeURIComponent(generation)}/verify`, { deep: false });
                notify('Verify queued', 'info');
                return;
            }
            if (action === 'restore-pick') {
                state.restore.generation = button.dataset.gen;
                state.restore.mode = 'in_place';
                renderView();
                return;
            }
            if (action === 'restore-cancel') {
                state.restore.generation = '';
                renderView();
                return;
            }
            if (action === 'restore-submit') {
                const mode = $('#bm-restore-mode')?.value || 'in_place';
                const target = $('#bm-restore-target')?.value.trim() || '';
                const deleteExtra = Boolean($('#bm-restore-delete')?.checked);
                if (mode === 'to_folder' && !target) throw new Error('Choose a restore folder');
                const message = mode === 'in_place'
                    ? 'The current data is snapshotted first, then overwritten with this generation. Continue?'
                    : `The generation will be copied into ${target}. Continue?`;
                const ok = await confirmDialog('Restore backup?', message, 'Restore');
                if (!ok) return;
                await runOperation(`/schedules/${encodeURIComponent(scheduleId)}/restore`, {
                    generation: button.dataset.gen,
                    mode,
                    target: mode === 'to_folder' ? target : null,
                    delete_extra: deleteExtra,
                });
                notify('Restore queued', 'info');
                return;
            }
            if (action === 'open-folder') { openFolder(button.dataset.path || state.genTarget); return; }
            // #242 — snapshot browser & single-file restore.
            if (action === 'browse-gen') {
                await loadSnapshotFiles(button.dataset.gen);
                return;
            }
            if (action === 'browse-nav') {
                await loadSnapshotFiles(state.browse.generation, button.dataset.path || '', 0);
                return;
            }
            if (action === 'browse-page') {
                await loadSnapshotFiles(state.browse.generation, state.browse.path, Number(button.dataset.offset) || 0);
                return;
            }
            if (action === 'browse-close') {
                state.browse.generation = '';
                renderView();
                return;
            }
            if (action === 'restore-file') { await restoreSnapshotFileAction(button); return; }
            // #241 — SSH snapshot replication.
            if (action === 'refresh-ssh') { await loadSshReplication(); renderView(); return; }
            if (action === 'ssh-save-target') {
                const payload = {
                    name: $('#bm-ssh-name')?.value.trim() || '',
                    host: $('#bm-ssh-host')?.value.trim() || '',
                    port: Number($('#bm-ssh-port')?.value || 22),
                    user: $('#bm-ssh-user')?.value.trim() || '',
                    remote_path: $('#bm-ssh-path')?.value.trim() || '',
                    key_pem: $('#bm-ssh-key')?.value || '',
                };
                if (!payload.name || !payload.host || !payload.user || !payload.remote_path) {
                    throw new Error('Name, host, user and remote path are required');
                }
                if (!payload.key_pem.trim()) throw new Error('Paste the SSH private key (PEM)');
                await sshApi('/targets', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                notify('SSH target added', 'success');
                await loadSshReplication();
                renderView();
                return;
            }
            if (action === 'ssh-delete-target') {
                const ok = await confirmDialog('Delete SSH target?',
                    'The target and its stored private key are removed. Run history stays.', 'Delete');
                if (!ok) return;
                await sshApi(`/targets/${encodeURIComponent(scheduleId)}`, { method: 'DELETE' });
                notify('SSH target deleted', 'success');
                await loadSshReplication();
                renderView();
                return;
            }
            if (action === 'ssh-cancel-run') {
                const runId = button.dataset.id;
                const ok = await confirmDialog('Cancel replication?',
                    'The running rsync process will be terminated and the run marked as cancelled.', 'Cancel');
                if (!ok) return;
                await sshApi(`/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
                notify('Replication cancellation requested', 'info');
                await loadSshReplication();
                renderView();
                return;
            }
            if (action === 'replicate-pick') {
                state.replicatePick = button.dataset.gen || '';
                renderView();
                return;
            }
            if (action === 'replicate-cancel') {
                state.replicatePick = '';
                renderView();
                return;
            }
            if (action === 'replicate-submit') {
                const targetId = $('#bm-ssh-rep-target')?.value || '';
                if (!targetId) throw new Error('Choose an SSH target');
                const generation = button.dataset.gen;
                // Generations live under <schedule target>/snapshots/<generation>
                // (core layout: backup_target + "snapshots"), and the service
                // re-validates that the folder is named after the generation.
                const source = `${state.genTarget.replace(/\/+$/, '')}/snapshots/${generation}`;
                await sshApi('/runs', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ target_id: targetId, source, generation }),
                });
                state.replicatePick = '';
                notify('Replication started', 'success');
                // The run happens in the background — refresh the runs panel a
                // few times so status/attempts/verify appear without a manual reload.
                for (const delay of [2_000, 8_000, 20_000]) {
                    window.setTimeout(async () => {
                        await loadSshReplication();
                        if (state.view === 'replication') renderView();
                    }, delay);
                }
                return;
            }
            if (action === 'test-remote') {
                const remote = button.dataset.remote;
                const result = await post('/remotes/test', { remote });
                notify(result.ok ? `${remote}: reachable` : `${remote}: ${result.detail}`, result.ok ? 'success' : 'error');
                return;
            }
            if (action === 'save-settings') { await saveSettings(); return; }
        } catch (error) {
            notify(loadErrorText(error), 'error');
        }
    }

    function srcPick(startPath) {
        if (typeof ctx.pickFolder !== 'function') return Promise.resolve('');
        return ctx.pickFolder({
            title: 'Choose folder',
            startPath: startPath || '/mnt',
            roots: ['/home', '/mnt', '/media'],
            acceptLabel: 'Use this folder',
        }).catch(() => '');
    }

    function onChange(event) {
        const target = event.target;
        if (target.id === 'bm-type') {
            const docker = target.value === 'docker-compose';
            root.querySelectorAll('.bm-docker-only').forEach((element) => { element.hidden = !docker; });
            const label = root.querySelector('label[for="bm-source"]');
            if (label) label.textContent = docker ? 'Folder containing compose projects' : 'Source folder';
            return;
        }
        if (target.id === 'bm-cron-preset') {
            const wrap = $('#bm-cron-custom-wrap');
            if (wrap) wrap.hidden = target.value !== 'custom';
            return;
        }
        if (target.id === 'bm-remote-enabled') {
            root.querySelectorAll('.bm-remote-only').forEach((element) => { element.hidden = !target.checked; });
            return;
        }
        if (target.id === 'bm-restore-schedule') {
            loadGenerations(target.value);
            return;
        }
        if (target.id === 'bm-restore-mode') {
            const wrap = $('#bm-restore-target-wrap');
            if (wrap) wrap.hidden = target.value !== 'to_folder';
        }
    }

    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    await boot();
    return () => {
        clearTimeout(state.timer);
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
    };
}
