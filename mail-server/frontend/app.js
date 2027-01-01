// EthOS native package UI — EthOS Mail Server
// Contract: export function render(container, ctx). The mail engine lives in
// the docker-mailserver container; this module only reads the package's own
// read-only directory API through ctx.proxy (EthOS forwards it to
// 127.0.0.1:8097 with the caller's JWT — same pattern as vmm).
//
// Visual contract: same shell as EthOS AntiVirus / Backup Manager / VMM —
// 218 px rail, tokens from the package-theme skill, panels, summary tiles,
// tables, tags. Light + dark.

/* #174 — window-width responsiveness: the package renders as a blob module
   inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
   layout must key on the WINDOW width, not the browser viewport. render()
   declares the mount element as a named inline-size container (`ms-window`);
   the width breakpoint is a @container query. The height breakpoint stays
   @media — landscape phones (812×375) are fullscreen, where viewport ≈ window.
   One ruleset feeds both at-rules (no duplication). Pattern: backup-manager
   #170 (`bm-window`), documented in skill package-ui. */
const COMPACT_RULES = `
    .ms-root { flex-direction: column; }
    .ms-side { width: auto; flex-direction: row; align-items: center; border-right: none; border-bottom: 1px solid var(--ms-border); padding: 12px 14px; gap: 10px; }
    .ms-nav { flex-direction: row; }
    .ms-side-note { display: none; }
    .ms-side-foot { margin-top: 0; margin-left: auto; }
    .ms-main { padding: 16px 14px 24px; }
    .ms-summary { grid-template-columns: 1fr 1fr; }
`;

const STYLE = `
.ms-root {
    color-scheme: light;
    --ms-bg: #eef2f7;
    --ms-side-bg: rgba(255, 255, 255, 0.88);
    --ms-panel: #ffffff;
    --ms-surface: #f4f5f7;
    --ms-input-bg: #ffffff;
    --ms-border: #e3e5e8;
    --ms-text: #1f2430;
    --ms-muted: #5b6472;
    --ms-accent: #2563eb;
    --ms-accent-soft: rgba(37, 99, 235, 0.10);
    --ms-accent-border: rgba(37, 99, 235, 0.45);
    --ms-green: #15803d;
    --ms-green-soft: rgba(21, 128, 61, 0.12);
    --ms-green-border: rgba(21, 128, 61, 0.35);
    --ms-red: #b91c1c;
    --ms-red-soft: rgba(185, 28, 28, 0.08);
    --ms-red-border: rgba(185, 28, 28, 0.32);
    --ms-amber: #b45309;
    --ms-amber-soft: rgba(180, 83, 9, 0.10);
    --ms-amber-border: rgba(180, 83, 9, 0.30);
    --ms-hover: rgba(15, 23, 42, 0.06);
    --ms-glow-1: rgba(37, 99, 235, 0.08);
    --ms-glow-2: rgba(21, 128, 61, 0.06);
    display: flex;
    height: 100%;
    overflow: hidden;
    background:
        radial-gradient(circle at 8% 4%, var(--ms-glow-1), transparent 40%),
        radial-gradient(circle at 92% 96%, var(--ms-glow-2), transparent 40%),
        var(--ms-bg);
    color: var(--ms-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .ms-root {
    color-scheme: dark;
    --ms-bg: #08111d;
    --ms-side-bg: rgba(2, 6, 23, 0.45);
    --ms-panel: rgba(148, 163, 184, 0.07);
    --ms-surface: rgba(15, 23, 42, 0.45);
    --ms-input-bg: rgba(2, 6, 23, 0.55);
    --ms-border: rgba(148, 163, 184, 0.22);
    --ms-text: #e2e8f0;
    --ms-muted: #94a3b8;
    --ms-accent: #38bdf8;
    --ms-accent-soft: rgba(56, 189, 248, 0.14);
    --ms-accent-border: rgba(56, 189, 248, 0.55);
    --ms-green: #4ade80;
    --ms-green-soft: rgba(74, 222, 128, 0.14);
    --ms-green-border: rgba(74, 222, 128, 0.45);
    --ms-red: #f87171;
    --ms-red-soft: rgba(248, 113, 113, 0.12);
    --ms-red-border: rgba(248, 113, 113, 0.45);
    --ms-amber: #fbbf24;
    --ms-amber-soft: rgba(251, 191, 36, 0.10);
    --ms-amber-border: rgba(251, 191, 36, 0.45);
    --ms-hover: rgba(148, 163, 184, 0.09);
}
.ms-side {
    flex: none;
    width: 218px;
    padding: 20px 14px;
    border-right: 1px solid var(--ms-border);
    background: var(--ms-side-bg);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.ms-brand { display: flex; align-items: center; gap: 10px; }
.ms-brand-icon { font-size: 26px; line-height: 1; }
.ms-brand strong { display: block; font-size: 13px; }
.ms-brand small { display: block; font-size: 11px; color: var(--ms-muted); margin-top: 2px; }
.ms-nav { display: flex; flex-direction: column; gap: 4px; }
.ms-nav-item {
    text-align: left;
    padding: 9px 11px;
    border-radius: 9px;
    border: none;
    background: transparent;
    color: var(--ms-text);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
}
.ms-nav-item:hover { background: var(--ms-hover); }
.ms-nav-item.is-active { background: var(--ms-accent-soft); color: var(--ms-accent); }
.ms-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; }
.ms-pill {
    align-self: flex-start;
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    border: 1px solid var(--ms-border);
    color: var(--ms-muted);
    background: var(--ms-surface);
}
.ms-pill.ready { color: var(--ms-green); background: var(--ms-green-soft); border-color: var(--ms-green-border); }
.ms-pill.starting { color: var(--ms-amber); background: var(--ms-amber-soft); border-color: var(--ms-amber-border); }
.ms-pill.offline { color: var(--ms-red); background: var(--ms-red-soft); border-color: var(--ms-red-border); }
.ms-side-note { font-size: 11px; color: var(--ms-muted); line-height: 1.45; }
.ms-main { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 28px 32px; }
.ms-main header h1 {
    margin: 0;
    font-size: clamp(22px, 3.4vw, 30px);
    font-weight: 700;
    letter-spacing: -0.3px;
}
.ms-page-sub { margin: 6px 0 0; font-size: 12px; color: var(--ms-muted); }
.ms-status { margin: 8px 0 0; min-height: 18px; font-size: 12px; font-weight: 600; color: var(--ms-accent); }
.ms-status.error { color: var(--ms-red); }
.ms-status.warn { color: var(--ms-amber); }
.ms-view { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }
.ms-panel {
    padding: 17px 18px;
    border-radius: 15px;
    border: 1px solid var(--ms-border);
    background: var(--ms-panel);
}
.ms-panel h2 { margin: 0 0 4px; font-size: 13px; font-weight: 700; }
.ms-panel .ms-muted, .ms-muted { color: var(--ms-muted); font-size: 12px; line-height: 1.5; }
.ms-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.ms-tile {
    padding: 12px 13px;
    border-radius: 12px;
    border: 1px solid var(--ms-border);
    background: var(--ms-surface);
}
.ms-tile-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--ms-muted); font-weight: 700; }
.ms-tile-value { margin-top: 5px; font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ms-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.ms-toolbar h2 { margin: 0; font-size: 13px; font-weight: 700; }
.ms-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ms-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.ms-table th {
    text-align: left;
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: var(--ms-muted);
    padding: 8px 9px;
    border-bottom: 1px solid var(--ms-border);
}
/* package-ui table sorting standard (#193/#203): .ms-sort copies the
   ethos-cleaner .dc-sort reference — inherit header typography, typed
   :focus-visible ring on the package accent token. */
.ms-table th .ms-sort { border: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; padding: 0; }
.ms-table th .ms-sort:focus-visible { outline: 2px solid var(--ms-accent); outline-offset: 2px; }
.ms-table th[aria-sort="ascending"] .ms-sort::after { content: ' ↑'; }
.ms-table th[aria-sort="descending"] .ms-sort::after { content: ' ↓'; }
.ms-table td { padding: 8px 9px; border-bottom: 1px solid var(--ms-border); vertical-align: top; }
.ms-table tr:last-child td { border-bottom: none; }
.ms-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.ms-table .path { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.ms-btn {
    padding: 8px 13px;
    border-radius: 9px;
    border: 1px solid var(--ms-border);
    background: var(--ms-panel);
    color: var(--ms-text);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
}
.ms-btn:hover { background: var(--ms-hover); }
.ms-btn.primary { background: var(--ms-accent); border-color: var(--ms-accent); color: inherit; }
:root.dark .ms-btn.primary { color: inherit; }
.ms-btn.primary:hover { filter: brightness(1.08); }
.ms-btn.small { padding: 4px 9px; font-size: 10px; }
.ms-btn.danger { border-color: var(--ms-red-border); color: var(--ms-red); }
.ms-btn.danger:hover { background: var(--ms-red-soft); }
.ms-tag {
    display: inline-block;
    padding: 3px 8px;
    border-radius: 999px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10px;
    border: 1px solid var(--ms-border);
    color: var(--ms-muted);
}
.ms-tag.is-ok { color: var(--ms-green); background: var(--ms-green-soft); border-color: var(--ms-green-border); }
.ms-tag.is-info { color: var(--ms-accent); background: var(--ms-accent-soft); border-color: var(--ms-accent-border); }
.ms-tag.is-warn { color: var(--ms-amber); background: var(--ms-amber-soft); border-color: var(--ms-amber-border); }
.ms-empty {
    border: 1px dashed var(--ms-border);
    border-radius: 12px;
    padding: 24px;
    text-align: center;
    font-size: 11px;
    color: var(--ms-muted);
    line-height: 1.6;
}
.ms-startup {
    padding: 9px 11px;
    border-radius: 9px;
    font-size: 11px;
    line-height: 1.55;
    color: var(--ms-amber);
    background: var(--ms-amber-soft);
    border: 1px solid var(--ms-amber-border);
}
.ms-startup code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
.ms-def-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 10px; }
.ms-def { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--ms-border); background: var(--ms-surface); }
.ms-def-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--ms-muted); font-weight: 700; }
.ms-def-value { margin-top: 4px; font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
.ms-wizard-steps { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 4px 0 16px; }
.ms-wizard-step { display: flex; align-items: center; gap: 6px; padding: 5px 9px; border-radius: 999px; border: 1px solid var(--ms-border); background: var(--ms-surface); color: var(--ms-muted); font-size: 10px; font-weight: 700; }
.ms-wizard-step.is-current { color: var(--ms-accent); border-color: var(--ms-accent-border); background: var(--ms-accent-soft); }
.ms-wizard-step.is-done { color: var(--ms-green); border-color: var(--ms-green-border); background: var(--ms-green-soft); }
.ms-wizard-dot { width: 17px; height: 17px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; border: 1px solid currentColor; }
.ms-field-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-top: 10px; }
.ms-field { display: flex; flex-direction: column; gap: 5px; }
.ms-field label { font-size: 11px; font-weight: 700; color: var(--ms-text); }
.ms-input, .ms-select { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--ms-border); background: var(--ms-input-bg); color: var(--ms-text); font: inherit; font-size: 12px; }
.ms-input:focus, .ms-select:focus { outline: 2px solid var(--ms-accent-border); outline-offset: 1px; }
.ms-input:disabled, .ms-select:disabled { opacity: 0.6; cursor: not-allowed; }
.ms-help { margin: 8px 0 0; color: var(--ms-muted); font-size: 11px; line-height: 1.55; }
.ms-notice { margin-top: 10px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--ms-border); background: var(--ms-surface); font-size: 11px; line-height: 1.55; }
.ms-notice.is-ok { color: var(--ms-green); background: var(--ms-green-soft); border-color: var(--ms-green-border); }
.ms-notice.is-warn { color: var(--ms-amber); background: var(--ms-amber-soft); border-color: var(--ms-amber-border); }
.ms-notice.is-error { color: var(--ms-red); background: var(--ms-red-soft); border-color: var(--ms-red-border); }
.ms-guide { margin-top: 10px; padding: 13px 15px; border-radius: 12px; border: 1px solid var(--ms-border); background: var(--ms-surface); }
.ms-guide h3 { margin: 0 0 4px; font-size: 12px; }
.ms-guide p { margin: 0 0 8px; color: var(--ms-muted); font-size: 11px; line-height: 1.55; }
.ms-guide ol { margin: 0; padding-left: 20px; color: var(--ms-text); font-size: 11px; line-height: 1.65; }
.ms-guide li + li { margin-top: 4px; }
.ms-records { margin-top: 10px; }
.ms-records .ms-code { display: block; max-width: 320px; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; line-height: 1.45; }
.ms-step-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--ms-border); }
.ms-step-actions .ms-btn[disabled] { opacity: 0.5; cursor: not-allowed; }
.ms-step-actions .ms-btn.primary { min-width: 120px; }
.ms-review { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; margin-top: 10px; }
.ms-review-item { padding: 9px 11px; border-radius: 9px; border: 1px solid var(--ms-border); background: var(--ms-surface); }
.ms-review-item span { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--ms-muted); font-weight: 700; }
.ms-review-item strong { display: block; margin-top: 3px; font-size: 12px; overflow-wrap: anywhere; }
/* #174: narrow WINDOW (not viewport) → horizontal strip; short viewport
   (landscape phone, fullscreen) → same compact layout via @media. */
@container ms-window (max-width: 780px) {${COMPACT_RULES}}
@media (max-height: 500px) {${COMPACT_RULES}}
`;

function esc(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// ---------------------------------------------------------------------------
// Client-side sorting over the loaded rows (package-ui table sorting
// standard, ethos-packages#193/#203): sortable headers with aria-sort;
// .ms-sort copies the ethos-cleaner .dc-sort style. Pure comparators so the
// guard test can drive them through a Node hook without touching the DOM.
// Escape hatches (fixed small system lists, per the SKILL): the Ports table
// is the 5-row PORTS constant in server/api.py, and the wizard DNS checklist
// is a system-generated template — both stay unsorted on purpose.
// ---------------------------------------------------------------------------
function sortMailboxes(mailboxes, sort) {
    const list = [...(mailboxes || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'address') cmp = String(a.address || '').localeCompare(String(b.address || ''));
        else if (sort.key === 'domain') cmp = String(a.domain || '').localeCompare(String(b.domain || ''));
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}
function sortAccounts(accounts, sort) {
    const list = [...(accounts || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'address') cmp = String(a.address || '').localeCompare(String(b.address || ''));
        else if (sort.key === 'kind') cmp = String(a.kind || '').localeCompare(String(b.kind || ''));
        else if (sort.key === 'nas_user') cmp = String(a.nas_user || '').localeCompare(String(b.nas_user || ''));
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}
function sortAliases(aliases, sort) {
    const list = [...(aliases || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'source') cmp = String(a.source || '').localeCompare(String(b.source || ''));
        else if (sort.key === 'destinations') cmp = String((a.destinations || []).join(', ')).localeCompare(String((b.destinations || []).join(', ')));
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}
function sortCatchallRows(domains, catchall, sort) {
    const map = catchall || {};
    const list = [...(domains || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'domain') cmp = String(a).localeCompare(String(b));
        else if (sort.key === 'destination') cmp = String(map[a] || '').localeCompare(String(map[b] || ''));
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}
function sortTh(table, key, label, activeKey, dir) {
    const active = activeKey === key;
    const aria = active ? (dir === 1 ? 'ascending' : 'descending') : 'none';
    return `<th aria-sort="${aria}"><button class="ms-sort" type="button"
        data-action="table-sort" data-table="${table}" data-sort="${key}"
        data-testid="ms-${table}-sort-${key}">${label}</button></th>`;
}

export function render(container, ctx) {
    // #174: declare the mount element as the sizing context — a named
    // inline-size container the shell's @container rules key on (window
    // width), because @media answers to the browser viewport instead.
    container.style.containerType = 'inline-size';
    container.style.containerName = 'ms-window';
    const state = {
        view: 'wizard',
        config: null,
        mailboxes: [],
        // Hybrid account management (#179): loaded lazily when the Konta view
        // opens; passwords live only in form fields and are never stored here.
        accounts: null,
        accountsError: '',
        accountsMessage: '',
        accountsDirty: false,
        pwFor: '',
        restarting: false,
        nasUsers: [],
        // package-ui table sorting standard (#193/#203): client-side sort
        // state per data table; same key toggles direction on re-click.
        mailboxesSort: { key: 'address', dir: 1 },
        accountsSort: { key: 'address', dir: 1 },
        aliasesSort: { key: 'source', dir: 1 },
        catchallSort: { key: 'domain', dir: 1 },
        status: 'starting',
        note: 'Connecting to the mail directory service…',
        error: '',
        wizardLoaded: false,
        wizard: {
            step: 1,
            domain: '',
            hostname: '',
            provider: 'selfhosted',
            relay_host: '',
            relay_port: '587',
            relay_user: '',
            relay_password: '',
            public_ip: '',
            has_proxy: false,
            providers: [],
            dns: null,
            dnsLoading: false,
            settings: null,
            values: {},
            admin: true,
            adminError: '',
            saving: false,
            saveMessage: '',
            saveError: '',
            validation: '',
        },
    };
    try {
        state.wizard.has_proxy = localStorage.getItem('ms-has-proxy') === '1';
    } catch { /* private mode / test env */ }

    const style = document.createElement('style');
    style.textContent = STYLE;

    const root = document.createElement('div');
    root.className = 'ms-root';
    root.innerHTML = `
        <aside class="ms-side">
            <div class="ms-brand">
                <span class="ms-brand-icon" aria-hidden="true">✉️</span>
                <div><strong>EthOS Mail Server</strong><small>EthOS package · v1.2.0</small></div>
            </div>
            <nav class="ms-nav" aria-label="Mail Server sections">
                <button class="ms-nav-item is-active" type="button" data-view="wizard" data-testid="ms-nav-wizard">Setup wizard</button>
                <button class="ms-nav-item" type="button" data-view="overview" data-testid="ms-nav-overview">Overview</button>
                <button class="ms-nav-item" type="button" data-view="accounts" data-testid="ms-nav-accounts">Konta</button>
                <button class="ms-nav-item" type="button" data-view="mailboxes" data-testid="ms-nav-mailboxes">Mailboxes</button>
            </nav>
            <div class="ms-side-foot">
                <span class="ms-pill starting" role="status" aria-live="polite" data-testid="ms-pill">Starting…</span>
                <span class="ms-side-note" data-testid="ms-side-note">Accounts, aliases and setup wizard for docker-mailserver.</span>
            </div>
        </aside>
        <main class="ms-main">
            <header>
                <h1 data-testid="ms-title">Overview</h1>
                <p class="ms-page-sub" data-testid="ms-subtitle">Mail services, ports and webmail on this NAS.</p>
                <p class="ms-status" role="status" aria-live="polite" data-testid="ms-status">Connecting…</p>
            </header>
            <div class="ms-view" data-testid="ms-view"></div>
        </main>`;

    container.append(style, root);

    const $ = (selector) => root.querySelector(selector);
    const viewEl = $('[data-testid="ms-view"]');
    const pillEl = $('[data-testid="ms-pill"]');
    const statusEl = $('[data-testid="ms-status"]');
    const titleEl = $('[data-testid="ms-title"]');
    const subtitleEl = $('[data-testid="ms-subtitle"]');

    function setViewMarkup(html) {
        // Wizard markup is built from esc()'d values; parse it in an inert range
        // and mount the nodes instead of assigning innerHTML directly.
        viewEl.replaceChildren(document.createRange().createContextualFragment(html));
    }

    function wireTableSort() {
        // package-ui table sorting standard (#193/#203): same key toggles
        // direction, a new key starts ascending.
        viewEl.querySelectorAll('[data-action="table-sort"]').forEach((btn) =>
            btn.addEventListener('click', () => {
                const sortState = state[`${btn.dataset.table}Sort`];
                if (!sortState) return;
                const key = btn.dataset.sort;
                if (sortState.key === key) sortState.dir *= -1;
                else { sortState.key = key; sortState.dir = 1; }
                renderView();
            }));
    }

    function setStatus(kind, text) {
        state.status = kind;
        pillEl.className = `ms-pill ${kind === 'ready' ? 'ready' : kind === 'offline' ? 'offline' : 'starting'}`;
        pillEl.textContent = kind === 'ready' ? 'Ready' : kind === 'offline' ? 'Offline' : 'Starting…';
        statusEl.className = `ms-status${kind === 'offline' ? ' error' : kind === 'starting' ? ' warn' : ''}`;
        statusEl.textContent = text;
    }

    async function api(path) {
        // ctx.proxy forwards to the package's loopback service (127.0.0.1:8097)
        // through EthOS's authenticated endpoint; it rejects when the service
        // is not up yet (503) — that is the "starting" state, not a failure.
        return ctx.proxy(path);
    }

    function renderOverview() {
        const config = state.config || {};
        const ports = config.ports || [];
        const domains = (config.domains || []).join(', ') || '—';
        // Every interpolated value below passes through esc(); the static shell
        // markup follows the package-ui skill skeleton (same pattern as the
        // backup-manager / vmm reference windows).
        titleEl.textContent = 'Overview';
        subtitleEl.textContent = 'Mail services, ports and webmail on this NAS.';
        viewEl.innerHTML = `
            <section class="ms-panel">
                <div class="ms-summary" data-testid="ms-summary">
                    <div class="ms-tile">
                        <div class="ms-tile-label">Service</div>
                        <div class="ms-tile-value">${state.status === 'ready' ? '<span class="ms-tag is-ok">running</span>' : `<span class="ms-tag is-warn">${esc(state.status)}</span>`}</div>
                    </div>
                    <div class="ms-tile">
                        <div class="ms-tile-label">Hostname</div>
                        <div class="ms-tile-value" data-testid="ms-hostname">${esc(config.hostname || '—')}</div>
                    </div>
                    <div class="ms-tile">
                        <div class="ms-tile-label">Domains</div>
                        <div class="ms-tile-value" data-testid="ms-domains">${esc(domains)}</div>
                    </div>
                    <div class="ms-tile">
                        <div class="ms-tile-label">Mailboxes</div>
                        <div class="ms-tile-value" data-testid="ms-mailbox-count">${state.status === 'ready' ? state.mailboxes.length : '—'}</div>
                    </div>
                </div>
            </section>
            <section class="ms-panel">
                <div class="ms-toolbar"><h2>Ports</h2></div>
                <!-- package-ui sorting escape hatch (#203): fixed 5-row PORTS
                     constant from server/api.py — a system list, not user data. -->
                <table class="ms-table" data-testid="ms-ports-table">
                    <thead><tr><th>Port</th><th>Service</th><th>Description</th></tr></thead>
                    <tbody>
                        ${ports.map((item) => `
                            <tr>
                                <td class="num path">${esc(item.port)}</td>
                                <td><span class="ms-tag is-info">${esc(item.service)}</span></td>
                                <td>${esc(item.description)}</td>
                            </tr>`).join('')}
                    </tbody>
                </table>
            </section>
            <section class="ms-panel">
                <div class="ms-toolbar">
                    <h2>Webmail</h2>
                    <div class="ms-row">
                        <button class="ms-btn primary" type="button" data-testid="ms-open-webmail" data-action="open-webmail">Open webmail</button>
                    </div>
                </div>
                <p class="ms-muted">Roundcube runs on port ${esc(config.webmail_port ?? 8200)} of this NAS and signs in with a mailbox address and its password. The default certificate is self-signed until you point the server at your own domain — accept the browser warning or install a real certificate first.</p>
            </section>`;
        const webmailBtn = viewEl.querySelector('[data-action="open-webmail"]');
        if (webmailBtn) {
            webmailBtn.addEventListener('click', () => {
                // Port comes from the package's own read-only API; validate it
                // anyway so a tampered response can never steer the browser.
                const port = Number(config.webmail_port);
                const target = Number.isInteger(port) && port > 0 && port < 65536 ? port : 8200;
                window.open(`http://${location.hostname}:${target}/`, '_blank', 'noopener');
            });
        }
    }

    function renderMailboxes() {
        titleEl.textContent = 'Mailboxes';
        subtitleEl.textContent = 'Accounts found in the mail server configuration.';
        // One-shot generated first-account note (ethos-packages#89): shown
        // while the credentials file exists in the mail config volume, so a
        // fresh install's login is discoverable here instead of container logs.
        const firstAccount = state.config?.first_account;
        const rows = sortMailboxes(state.mailboxes, state.mailboxesSort).map((item) => `
            <tr>
                <td class="path" data-testid="ms-mailbox-address">${esc(item.address)}</td>
                <td>${esc(item.domain)}</td>
            </tr>`).join('');
        viewEl.innerHTML = `
            <section class="ms-panel">
                <div class="ms-toolbar">
                    <h2>Accounts (${state.mailboxes.length})</h2>
                    <div class="ms-row">
                        <button class="ms-btn small" type="button" data-testid="ms-refresh" data-action="refresh">Refresh</button>
                    </div>
                </div>
                ${state.mailboxes.length === 0 ? `
                    <div class="ms-empty" data-testid="ms-empty">
                        No mailboxes yet.<br>
                        Create one from the EthOS Terminal (or any SSH session on the NAS):<br>
                        <code>docker exec ethos-mail setup email add alice@example.com 'strong-password'</code>
                    </div>` : `
                    <table class="ms-table" data-testid="ms-mailboxes-table">
                        <thead><tr>${sortTh('mailboxes', 'address', 'Address', state.mailboxesSort.key, state.mailboxesSort.dir)}${sortTh('mailboxes', 'domain', 'Domain', state.mailboxesSort.key, state.mailboxesSort.dir)}</tr></thead>
                        <tbody>${rows}</tbody>
                    </table>`}
            </section>
            ${firstAccount ? `
            <div class="ms-startup" data-testid="ms-first-account">
                First account provisioned at install:
                <code data-testid="ms-first-account-address">${esc(firstAccount.address)}</code>
                · password <code data-testid="ms-first-account-password">${esc(firstAccount.password)}</code><br>
                Sign in to the webmail and change it — EthOS stops showing this note once the
                credentials file is removed from the mail config volume.
            </div>` : ''}
            <div class="ms-startup" data-testid="ms-hint">
                This view lists every address docker-mailserver knows. To add accounts,
                change passwords, manage aliases or set a per-domain catch-all use the
                <strong>Konta</strong> view — changes are written to the mail config and
                applied with one restart, no <code>docker exec</code> needed.
            </div>`;
        const refreshBtn = viewEl.querySelector('[data-action="refresh"]');
        if (refreshBtn) refreshBtn.addEventListener('click', () => load());
        wireTableSort();
    }

    // -----------------------------------------------------------------------
    // Konta — hybrid account management (ethos-packages#179)
    // -----------------------------------------------------------------------

    async function loadAccounts() {
        try {
            const data = await api('api/accounts');
            state.accounts = (data && Array.isArray(data.accounts))
                ? data
                : { accounts: [], aliases: [], catchall: {} };
            state.accountsError = '';
        } catch (error) {
            state.accountsError = String(error?.detail || error?.message || error || 'błąd');
        }
    }

    async function loadNasUsers() {
        if (state.nasUsers.length || !ctx || typeof ctx.apiJsonFetch !== 'function') return;
        try {
            const info = await ctx.apiJsonFetch('/api/users');
            state.nasUsers = ((info && Array.isArray(info.users) ? info.users : [])
                .map((item) => String(item?.username || ''))
                .filter(Boolean));
        } catch { /* the picker is a convenience — free text still works */ }
    }

    function confirmDialog(title, message, okText) {
        if (ctx.modal && typeof ctx.modal.confirm === 'function') {
            return new Promise((resolve) => {
                ctx.modal.confirm({ title, message, okText: okText || 'OK',
                    onConfirm: () => resolve(true), onCancel: () => resolve(false) });
            });
        }
        return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }

    async function mutateAccounts(path, payload) {
        state.accountsError = '';
        try {
            await ctx.proxy(`api/${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            state.accountsMessage = 'Zapisano. Restart stosu pocztowego jest wymagany, aby zmiany zaczęły obowiązywać.';
            state.accountsDirty = true;
            await loadAccounts();
        } catch (error) {
            if (ctx && ctx.notifications && typeof ctx.notifications.toast === 'function') {
                ctx.notifications.toast(String(error?.detail || error?.message || error || 'błąd zapisu'), 'error');
            }
        }
        renderAccounts();
    }

    async function restartMailStack() {
        if (state.restarting) return;
        if (!ctx || typeof ctx.apiJsonFetch !== 'function') return;
        state.restarting = true;
        state.accountsError = '';
        renderAccounts();
        try {
            const pkgId = encodeURIComponent((ctx.pkg && ctx.pkg.id) || 'mail-server');
            await ctx.apiJsonFetch(`/api/packages/${pkgId}/action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'restart' }),
            });
            state.accountsMessage = 'Restart stosu pocztowego wystartował — lista kont odświeży się za chwilę.';
            state.accountsDirty = false;
            // The api container is recreated too; give the stack a bounded wait
            // before pulling the fresh account list.
            setTimeout(async () => {
                await loadAccounts();
                state.restarting = false;
                renderAccounts();
            }, 8000);
        } catch (error) {
            state.restarting = false;
            if (ctx && ctx.notifications && typeof ctx.notifications.toast === 'function') {
                ctx.notifications.toast(String(error?.detail || error?.message || error || 'błąd restartu'), 'error');
            }
            renderAccounts();
        }
    }

    function kindBadge(kind) {
        if (kind === 'nas') return '<span class="ms-tag is-info" data-testid="ms-kind-nas">NAS</span>';
        if (kind === 'mail') return '<span class="ms-tag is-ok" data-testid="ms-kind-mail">mail</span>';
        return '<span class="ms-tag is-warn" data-testid="ms-kind-external">external</span>';
    }

    function renderAccounts() {
        titleEl.textContent = 'Konta';
        subtitleEl.textContent = 'Konta hybrydowe: powiązane z NAS, tylko mailowe, aliasy i catch-all.';
        const data = state.accounts || { accounts: [], aliases: [], catchall: {} };
        const accounts = data.accounts || [];
        const aliases = data.aliases || [];
        const catchall = data.catchall || {};
        const domains = (state.config && Array.isArray(state.config.domains) && state.config.domains.length)
            ? state.config.domains
            : [...new Set(accounts.map((item) => item.domain).filter(Boolean))];

        const rows = sortAccounts(accounts, state.accountsSort).map((item) => `
            <tr>
                <td class="path" data-testid="ms-account-address">${esc(item.address)}${item.managed && item.has_password === false ? ' <span class="ms-tag is-warn" data-testid="ms-account-no-password">brak hasła poczty</span>' : ''}</td>
                <td>${kindBadge(item.kind)}</td>
                <td>${item.kind === 'nas' ? esc(item.nas_user || '—') : '—'}</td>
                <td class="num">
                    ${item.managed ? `<button class="ms-btn small" type="button" data-testid="ms-account-pw" data-action="pw" data-address="${esc(item.address)}">${item.has_password === false ? 'Ustaw hasło' : 'Zmień hasło'}</button>` : ''}
                    ${item.managed ? ` <button class="ms-btn small danger" type="button" data-testid="ms-account-delete" data-action="delete-account" data-address="${esc(item.address)}">Usuń</button>` : ''}
                    ${!item.managed ? '<span class="ms-muted">tylko podgląd</span>' : ''}
                </td>
            </tr>`).join('');

        const aliasRows = sortAliases(aliases, state.aliasesSort).map((item) => `
            <tr>
                <td class="path" data-testid="ms-alias-source">${esc(item.source)}</td>
                <td class="path">${(item.destinations || []).map(esc).join(', ')}</td>
                <td class="num"><button class="ms-btn small danger" type="button" data-testid="ms-alias-delete" data-action="delete-alias" data-source="${esc(item.source)}">Usuń</button></td>
            </tr>`).join('');

        const catchRows = sortCatchallRows(domains, catchall, state.catchallSort).map((domain) => `
            <tr>
                <td class="path" data-testid="ms-catchall-domain">${esc(domain)}</td>
                <td class="path">${catchall[domain] ? esc(catchall[domain]) : '<span class="ms-muted">—</span>'}</td>
                <td class="num">
                    ${catchall[domain] ? `<button class="ms-btn small danger" type="button" data-testid="ms-catchall-remove" data-action="remove-catchall" data-domain="${esc(domain)}">Wyłącz</button>` : ''}
                </td>
            </tr>`).join('');

        viewEl.innerHTML = `
            ${state.accountsMessage ? `<div class="ms-startup" data-testid="ms-accounts-message">${esc(state.accountsMessage)}</div>` : ''}
            ${state.accountsError ? `<div class="ms-startup error" data-testid="ms-accounts-error">${esc(state.accountsError)}</div>` : ''}
            ${state.accountsDirty ? `
            <div class="ms-startup" data-testid="ms-restart-banner">
                Zmiany kont są zapisane w konfiguracji, ale jeszcze nieaktywne.
                <button class="ms-btn primary small" type="button" data-testid="ms-accounts-restart" data-action="restart" ${state.restarting ? 'disabled' : ''}>${state.restarting ? 'Restartuję…' : 'Zastosuj — restart stosu pocztowego'}</button>
            </div>` : ''}
            <section class="ms-panel">
                <div class="ms-toolbar">
                    <h2>Konta (${accounts.length})</h2>
                    <div class="ms-row">
                        <button class="ms-btn small" type="button" data-testid="ms-accounts-refresh" data-action="refresh-accounts">Odśwież</button>
                    </div>
                </div>
                ${state.accounts === null ? '<div class="ms-empty" data-testid="ms-accounts-loading">Ładowanie kont…</div>'
                    : accounts.length === 0 ? '<div class="ms-empty" data-testid="ms-accounts-empty">Brak kont — dodaj pierwsze poniżej.</div>' : `
                <table class="ms-table" data-testid="ms-accounts-table">
                    <thead><tr>${sortTh('accounts', 'address', 'Adres', state.accountsSort.key, state.accountsSort.dir)}${sortTh('accounts', 'kind', 'Typ', state.accountsSort.key, state.accountsSort.dir)}${sortTh('accounts', 'nas_user', 'Konto NAS', state.accountsSort.key, state.accountsSort.dir)}<th>Akcje</th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>`}
            </section>
            ${state.pwFor ? `
            <section class="ms-panel">
                <div class="ms-toolbar"><h2>Zmiana hasła — ${esc(state.pwFor)}</h2></div>
                <div class="ms-field-grid">
                    <div class="ms-field">
                        <label for="ms-pw-new">Nowe hasło (min. 10 znaków)</label>
                        <input class="ms-input" id="ms-pw-new" type="password" autocomplete="new-password" data-testid="ms-pw-new">
                    </div>
                </div>
                <div class="ms-row" style="margin-top:10px">
                    <button class="ms-btn primary" type="button" data-testid="ms-pw-save" data-action="save-password">Zapisz hasło</button>
                    <button class="ms-btn" type="button" data-testid="ms-pw-cancel" data-action="cancel-password">Anuluj</button>
                </div>
            </section>` : ''}
            <section class="ms-panel">
                <div class="ms-toolbar"><h2>Nowe konto</h2></div>
                <form data-testid="ms-account-add-form" autocomplete="off">
                    <div class="ms-field-grid">
                        <div class="ms-field">
                            <label for="ms-new-address">Adres e-mail</label>
                            <input class="ms-input" id="ms-new-address" name="address" type="text" placeholder="ala@domena.pl" data-testid="ms-new-address" required>
                        </div>
                        <div class="ms-field">
                            <label for="ms-new-kind">Typ konta</label>
                            <select class="ms-select" id="ms-new-kind" name="kind" data-testid="ms-new-kind">
                                <option value="mail" selected>Tylko mailowe (własne hasło)</option>
                                <option value="nas">Powiązane z kontem NAS (osobne hasło poczty)</option>
                            </select>
                        </div>
                        <div class="ms-field" data-testid="ms-new-password-field">
                            <label for="ms-new-password">Hasło poczty (min. 10 znaków)</label>
                            <input class="ms-input" id="ms-new-password" name="password" type="password" autocomplete="new-password" data-testid="ms-new-password" required>
                        </div>
                        <div class="ms-field" hidden data-testid="ms-new-nasuser-field">
                            <label for="ms-new-nasuser">Użytkownik NAS</label>
                            <input class="ms-input" id="ms-new-nasuser" name="nas_user" type="text" list="ms-nas-users" placeholder="np. marcin" data-testid="ms-new-nasuser">
                            <datalist id="ms-nas-users">${state.nasUsers.map((name) => `<option value="${esc(name)}"></option>`).join('')}</datalist>
                        </div>
                    </div>
                    <div class="ms-row" style="margin-top:10px">
                        <button class="ms-btn primary" type="submit" data-testid="ms-account-add">Dodaj konto</button>
                    </div>
                </form>
                <p class="ms-muted" data-testid="ms-accounts-note">Konta powiązane z NAS są tylko oznaczone jako należące do użytkownika NAS (brak PAM/LDAP) — do logowania w webmailu/IMAP/SMTP mają własne hasło poczty (min. 10 znaków), inne niż hasło do NAS. Wszystkie hasła są zapisywane wyłącznie jako hash SHA512-CRYPT.</p>
            </section>
            <section class="ms-panel">
                <div class="ms-toolbar"><h2>Aliasy (${aliases.length})</h2></div>
                ${aliases.length === 0 ? '<div class="ms-empty" data-testid="ms-aliases-empty">Brak aliasów.</div>' : `
                <table class="ms-table" data-testid="ms-aliases-table">
                    <thead><tr>${sortTh('aliases', 'source', 'Alias', state.aliasesSort.key, state.aliasesSort.dir)}${sortTh('aliases', 'destinations', 'Docelowe', state.aliasesSort.key, state.aliasesSort.dir)}<th>Akcje</th></tr></thead>
                    <tbody>${aliasRows}</tbody>
                </table>`}
                <form data-testid="ms-alias-add-form" autocomplete="off" style="margin-top:10px">
                    <div class="ms-field-grid">
                        <div class="ms-field">
                            <label for="ms-alias-source">Adres aliasu</label>
                            <input class="ms-input" id="ms-alias-source" name="source" type="text" placeholder="biuro@domena.pl" data-testid="ms-alias-source" required>
                        </div>
                        <div class="ms-field">
                            <label for="ms-alias-targets">Docelowe adresy (po przecinku)</label>
                            <input class="ms-input" id="ms-alias-targets" name="destinations" type="text" placeholder="ala@domena.pl, eve@domena.pl" data-testid="ms-alias-targets" required>
                        </div>
                    </div>
                    <div class="ms-row" style="margin-top:10px">
                        <button class="ms-btn primary" type="submit" data-testid="ms-alias-add">Dodaj alias</button>
                    </div>
                </form>
            </section>
            <section class="ms-panel">
                <div class="ms-toolbar"><h2>Catch-all na domenę</h2></div>
                <table class="ms-table" data-testid="ms-catchall-table">
                    <thead><tr>${sortTh('catchall', 'domain', 'Domena', state.catchallSort.key, state.catchallSort.dir)}${sortTh('catchall', 'destination', 'Przekierowanie do', state.catchallSort.key, state.catchallSort.dir)}<th>Akcje</th></tr></thead>
                    <tbody>${catchRows || '<tr><td colspan="3" class="ms-muted">Brak skonfigurowanych domen.</td></tr>'}</tbody>
                </table>
                <form data-testid="ms-catchall-add-form" autocomplete="off" style="margin-top:10px">
                    <div class="ms-field-grid">
                        <div class="ms-field">
                            <label for="ms-catchall-domain">Domena</label>
                            <select class="ms-select" id="ms-catchall-domain" name="domain" data-testid="ms-catchall-domain-input">
                                ${domains.map((domain) => `<option value="${esc(domain)}">${esc(domain)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="ms-field">
                            <label for="ms-catchall-target">Adres docelowy (w tej domenie)</label>
                            <input class="ms-input" id="ms-catchall-target" name="destination" type="text" placeholder="admin@domena.pl" data-testid="ms-catchall-target">
                        </div>
                    </div>
                    <div class="ms-row" style="margin-top:10px">
                        <button class="ms-btn primary" type="submit" data-testid="ms-catchall-set">Ustaw catch-all</button>
                    </div>
                </form>
            </section>`;

        // --- wiring -------------------------------------------------------
        viewEl.querySelectorAll('[data-action="refresh-accounts"]').forEach((btn) =>
            btn.addEventListener('click', async () => { await loadAccounts(); renderAccounts(); }));
        viewEl.querySelectorAll('[data-action="restart"]').forEach((btn) =>
            btn.addEventListener('click', () => restartMailStack()));
        viewEl.querySelectorAll('[data-action="pw"]').forEach((btn) =>
            btn.addEventListener('click', () => { state.pwFor = btn.dataset.address; renderAccounts(); }));
        viewEl.querySelectorAll('[data-action="cancel-password"]').forEach((btn) =>
            btn.addEventListener('click', () => { state.pwFor = ''; renderAccounts(); }));
        const pwSave = viewEl.querySelector('[data-action="save-password"]');
        if (pwSave) pwSave.addEventListener('click', async () => {
            const input = viewEl.querySelector('[data-testid="ms-pw-new"]');
            const password = input ? input.value : '';
            await mutateAccounts('accounts/password', { address: state.pwFor, password });
            state.pwFor = '';
            renderAccounts();
        });
        viewEl.querySelectorAll('[data-action="delete-account"]').forEach((btn) =>
            btn.addEventListener('click', async () => {
                const address = btn.dataset.address;
                const ok = await confirmDialog('Usunąć konto?', `Konto ${address} zostanie usunięte z serwera poczty po restarcie stosu.`, 'Usuń');
                if (ok) await mutateAccounts('accounts/delete', { address });
            }));
        viewEl.querySelectorAll('[data-action="delete-alias"]').forEach((btn) =>
            btn.addEventListener('click', async () => {
                const ok = await confirmDialog('Usunąć alias?', `Alias ${btn.dataset.source} zostanie usunięty.`, 'Usuń');
                if (ok) await mutateAccounts('aliases/delete', { source: btn.dataset.source });
            }));
        viewEl.querySelectorAll('[data-action="remove-catchall"]').forEach((btn) =>
            btn.addEventListener('click', async () => {
                const ok = await confirmDialog('Wyłączyć catch-all?', `Catch-all dla ${btn.dataset.domain} zostanie wyłączony.`, 'Wyłącz');
                if (ok) await mutateAccounts('catchall', { domain: btn.dataset.domain, destination: '' });
            }));

        const kindSelect = viewEl.querySelector('[data-testid="ms-new-kind"]');
        const pwField = viewEl.querySelector('[data-testid="ms-new-password-field"]');
        const nasField = viewEl.querySelector('[data-testid="ms-new-nasuser-field"]');
        if (kindSelect && pwField && nasField) {
            const syncKindFields = () => {
                const isNas = kindSelect.value === 'nas';
                // Both kinds need a mail password in docker-mailserver; the NAS
                // link is metadata only (no PAM/LDAP bridge).
                pwField.hidden = false;
                nasField.hidden = !isNas;
            };
            kindSelect.addEventListener('change', syncKindFields);
            syncKindFields();
        }

        const addForm = viewEl.querySelector('[data-testid="ms-account-add-form"]');
        if (addForm) addForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const payload = {
                address: String(new FormData(addForm).get('address') || '').trim(),
                kind: String(new FormData(addForm).get('kind') || 'mail'),
            };
            payload.password = String(new FormData(addForm).get('password') || '');
            if (payload.kind === 'nas') {
                payload.nas_user = String(new FormData(addForm).get('nas_user') || '').trim();
            }
            await mutateAccounts('accounts', payload);
        });

        const aliasForm = viewEl.querySelector('[data-testid="ms-alias-add-form"]');
        if (aliasForm) aliasForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const form = new FormData(aliasForm);
            await mutateAccounts('aliases', {
                source: String(form.get('source') || '').trim(),
                destinations: String(form.get('destinations') || ''),
            });
        });

        const catchForm = viewEl.querySelector('[data-testid="ms-catchall-add-form"]');
        if (catchForm) catchForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const form = new FormData(catchForm);
            await mutateAccounts('catchall', {
                domain: String(form.get('domain') || '').trim(),
                destination: String(form.get('destination') || '').trim(),
            });
        });

        wireTableSort();
        if (state.accounts === null) loadNasUsers();
    }

    function providerById(id) {
        const providers = (state.wizard.providers || []);
        return providers.find((item) => item.id === id) || providers[0] || {
            id: 'selfhosted', label: 'Własny serwer (bez relay)', host: '', port: 587,
            spf_include: '', imap: '',
            note: 'Poczta wysyłana bezpośrednio z NAS. Wymaga publicznego IP, otwartego portu 25 i rekordu PTR.',
        };
    }

    function onProviderChange(value) {
        const w = state.wizard;
        const previous = providerById(w.provider);
        const next = providerById(value);
        w.provider = next.id;
        if (next.id === 'selfhosted') {
            w.relay_host = '';
            w.relay_user = '';
            w.relay_password = '';
            w.relay_port = '587';
            return;
        }
        if (next.host) {
            w.relay_host = next.host;
        } else if (previous.host && w.relay_host === previous.host) {
            w.relay_host = '';
        }
        w.relay_port = String(next.port || 587);
    }

    function applyWizardDefaults(payload) {
        const w = state.wizard;
        const cfg = (payload && payload.config) || {};
        const relay = cfg.relay || {};
        const values = w.values || {};
        const pick = (key, fallback) => {
            const value = values[key];
            return value !== undefined && value !== null && String(value).trim() !== '' ? String(value) : fallback;
        };
        w.domain = pick('mail_domain', cfg.domain || 'ethos.lan');
        w.hostname = pick('mail_hostname', cfg.hostname || `mail.${w.domain}`);
        w.provider = pick('mail_relay_provider', relay.provider || 'selfhosted');
        w.relay_host = pick('mail_relay_host', relay.host || '');
        w.relay_port = pick('mail_relay_port', String(relay.port || 587));
        w.relay_user = pick('mail_relay_user', relay.user || '');
        w.relay_password = '';
        w.public_ip = pick('mail_public_ip', cfg.public_ip || '');
        if (Array.isArray(payload && payload.providers)) w.providers = payload.providers;
        if (!w.providers.length) {
            w.providers = [{ id: 'selfhosted', label: 'Własny serwer (bez relay)', host: '', port: 587, spf_include: '', imap: '', note: '' }];
        }
        if (!providerById(w.provider) || providerById(w.provider).id !== w.provider) w.provider = 'selfhosted';
        w.dns = null;
        w.validation = '';
    }

    async function loadCoreSettings() {
        const w = state.wizard;
        if (!ctx || typeof ctx.apiJsonFetch !== 'function') {
            w.admin = false;
            w.adminError = 'Brak połączenia z API ustawień EthOS — konfigurację można zapisać w Package Center → Settings.';
            return;
        }
        try {
            const pkgId = encodeURIComponent((ctx.pkg && ctx.pkg.id) || 'mail-server');
            const info = await ctx.apiJsonFetch(`/api/packages/${pkgId}/settings`);
            w.settings = (info && Array.isArray(info.settings)) ? info.settings : [];
            w.values = (info && info.values && typeof info.values === 'object') ? info.values : {};
            w.admin = true;
            w.adminError = '';
        } catch (error) {
            w.admin = false;
            w.settings = null;
            w.values = {};
            const message = String(error?.detail || error?.message || error || '');
            const status = Number(error?.status);
            w.adminError = (status === 403 || /403|forbidden|admin|uprawnie/i.test(message))
                ? 'Tylko administrator może zapisać konfigurację. Możesz obejrzeć checklistę DNS i instrukcje poniżej.'
                : `Nie udało się odczytać ustawień pakietu: ${message}`;
        }
    }

    async function fetchWizardData() {
        try {
            return await api('api/wizard');
        } catch (error) {
            const config = await api('api/config');
            return { config, providers: [], records: [], reverse_proxy: {}, dkim: [] };
        }
    }

    async function loadDnsPreview() {
        const w = state.wizard;
        const key = [w.domain, w.hostname, w.provider, w.public_ip].join('|');
        if (w.dns && w.dns.key === key) return;
        w.dnsLoading = true;
        try {
            const params = new URLSearchParams({
                domain: w.domain.trim().toLowerCase(),
                hostname: w.hostname.trim().toLowerCase(),
                provider: w.provider,
                public_ip: w.public_ip.trim(),
            });
            const data = await api(`api/dns?${params.toString()}`);
            w.dns = {
                key,
                records: Array.isArray(data?.records) ? data.records : [],
                reverse_proxy: data?.reverse_proxy || {},
            };
        } catch (error) {
            w.dns = { key, records: [], reverse_proxy: {}, error: String(error?.message || error || 'unknown error') };
        } finally {
            w.dnsLoading = false;
        }
        if (state.view === 'wizard' && (state.wizard.step === 3 || state.wizard.step === 4)) renderWizard();
    }

    function validateWizardStep(step) {
        const w = state.wizard;
        const domain = w.domain.trim().toLowerCase();
        const hostname = w.hostname.trim().toLowerCase();
        const fqdn = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
        if (step === 1) {
            if (!domain || !fqdn.test(domain)) return 'Podaj poprawną domenę poczty, np. example.com.';
            if (!hostname || !fqdn.test(hostname)) return 'Podaj poprawny FQDN serwera poczty, np. mail.example.com.';
        }
        if (step === 2 && w.provider !== 'selfhosted') {
            if (!w.relay_host.trim()) return 'Podaj host SMTP relay wybranego providera.';
            const port = Number(w.relay_port);
            if (!Number.isInteger(port) || port < 1 || port > 65535) return 'Port relay musi być liczbą z zakresu 1–65535.';
            if (!w.relay_user.trim()) return 'Podaj użytkownika SMTP relay (zwykle pełny adres e-mail).';
        }
        return '';
    }

    async function saveWizard() {
        const w = state.wizard;
        for (let step = 1; step <= 2; step += 1) {
            const error = validateWizardStep(step);
            if (error) {
                w.step = step;
                w.validation = error;
                renderWizard();
                return;
            }
        }
        if (!w.admin) {
            w.saveError = 'Tylko administrator może zapisać konfigurację pakietu.';
            renderWizard();
            return;
        }
        if (!ctx || typeof ctx.apiJsonFetch !== 'function') {
            w.saveError = 'Brak połączenia z API ustawień EthOS — użyj Package Center → Settings.';
            renderWizard();
            return;
        }
        const values = {
            mail_domain: w.domain.trim().toLowerCase(),
            mail_hostname: w.hostname.trim().toLowerCase(),
            mail_relay_provider: w.provider,
            mail_relay_host: w.provider === 'selfhosted' ? '' : w.relay_host.trim(),
            mail_relay_port: w.provider === 'selfhosted' ? '587' : String(w.relay_port).trim(),
            mail_relay_user: w.provider === 'selfhosted' ? '' : w.relay_user.trim(),
            mail_relay_password: w.provider !== 'selfhosted' ? w.relay_password.trim() : '',
            mail_public_ip: w.public_ip.trim(),
        };
        if (!values.mail_relay_password) delete values.mail_relay_password;
        w.saving = true;
        w.saveError = '';
        w.saveMessage = '';
        w.validation = '';
        renderWizard();
        try {
            const pkgId = encodeURIComponent((ctx.pkg && ctx.pkg.id) || 'mail-server');
            const result = await ctx.apiJsonFetch(`/api/packages/${pkgId}/settings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ values }),
            });
            w.saving = false;
            w.relay_password = '';
            w.dns = null;
            w.saveMessage = (result && result.changed)
                ? `Zapisano ustawienia${result.recreated ? ' — kontenery są odtwarzane' : ''}.`
                : 'Ustawienia bez zmian.';
            await load();
            renderWizard();
        } catch (error) {
            w.saving = false;
            w.saveError = String(error?.detail || error?.message || error || 'unknown error');
            renderWizard();
        }
    }

    function renderWizard() {
        const w = state.wizard;
        const step = Math.max(1, Math.min(4, Number(w.step) || 1));
        w.step = step;
        const providers = (w.providers && w.providers.length) ? w.providers : [providerById('selfhosted')];
        const provider = providerById(w.provider);
        const titles = ['Domena i hostname', 'Dostarczanie i relay', 'Checklista DNS', 'Reverse proxy'];
        titleEl.textContent = 'Setup wizard';
        subtitleEl.textContent = `Krok ${step} z 4 — ${titles[step - 1]}`;

        const stepBar = [
            { n: 1, label: 'Domena' },
            { n: 2, label: 'Dostarczanie' },
            { n: 3, label: 'DNS' },
            { n: 4, label: 'Reverse proxy' },
        ].map((item) => `
            <span class="ms-wizard-step${step === item.n ? ' is-current' : ''}${step > item.n ? ' is-done' : ''}">
                <span class="ms-wizard-dot">${step > item.n ? '✓' : item.n}</span>${esc(item.label)}
            </span>`).join('');

        let body = '';
        if (step === 1) {
            body = `
                <div class="ms-field-grid">
                    <div class="ms-field">
                        <label for="ms-w-domain">Domena poczty</label>
                        <input id="ms-w-domain" class="ms-input" data-w-field="mail_domain" data-testid="ms-w-domain" value="${esc(w.domain)}" placeholder="example.com" autocomplete="off">
                    </div>
                    <div class="ms-field">
                        <label for="ms-w-hostname">FQDN serwera poczty</label>
                        <input id="ms-w-hostname" class="ms-input" data-w-field="mail_hostname" data-testid="ms-w-hostname" value="${esc(w.hostname)}" placeholder="mail.example.com" autocomplete="off">
                    </div>
                    <div class="ms-field">
                        <label for="ms-w-public-ip">Publiczny IP NAS (opcjonalnie)</label>
                        <input id="ms-w-public-ip" class="ms-input" data-w-field="mail_public_ip" data-testid="ms-w-public-ip" value="${esc(w.public_ip)}" placeholder="203.0.113.10" autocomplete="off">
                    </div>
                </div>
                <p class="ms-help">Pierwsza skrzynka instalacyjna: <code>admin@${esc(w.domain || 'twoja-domena')}</code>. Domena i hostname trafiają do Postfix/Dovecot po zapisie (recreate kontenerów).</p>`;
        } else if (step === 2) {
            body = `
                <div class="ms-field-grid">
                    <div class="ms-field">
                        <label for="ms-w-provider">Tryb dostarczania</label>
                        <select id="ms-w-provider" class="ms-select" data-w-field="mail_relay_provider" data-testid="ms-w-provider">
                            ${providers.map((item) => `<option value="${esc(item.id)}"${item.id === w.provider ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
                        </select>
                    </div>
                    ${w.provider !== 'selfhosted' ? `
                    <div class="ms-field">
                        <label for="ms-w-relay-host">Host SMTP relay</label>
                        <input id="ms-w-relay-host" class="ms-input" data-w-field="mail_relay_host" data-testid="ms-w-relay-host" value="${esc(w.relay_host)}" placeholder="ssl0.ovh.net" autocomplete="off">
                    </div>
                    <div class="ms-field">
                        <label for="ms-w-relay-port">Port SMTP relay</label>
                        <input id="ms-w-relay-port" class="ms-input" data-w-field="mail_relay_port" data-testid="ms-w-relay-port" value="${esc(w.relay_port)}" placeholder="587" inputmode="numeric">
                    </div>
                    <div class="ms-field">
                        <label for="ms-w-relay-user">Użytkownik SMTP relay</label>
                        <input id="ms-w-relay-user" class="ms-input" data-w-field="mail_relay_user" data-testid="ms-w-relay-user" value="${esc(w.relay_user)}" placeholder="twoj@adres.tld" autocomplete="off">
                    </div>
                    <div class="ms-field">
                        <label for="ms-w-relay-password">Hasło SMTP relay</label>
                        <input id="ms-w-relay-password" type="password" class="ms-input" data-w-field="mail_relay_password" data-testid="ms-w-relay-password" value="" placeholder="zostaw puste, aby zachować" autocomplete="new-password">
                    </div>` : ''}
                </div>
                <p class="ms-help" data-testid="ms-w-provider-note">${esc(provider.note || '')}</p>
                ${w.provider !== 'selfhosted' ? `<p class="ms-help">Relay obsługuje tylko wysyłkę przez providera; odbiór nadal wymaga MX na NAS (albo MX u providera). Zalecany port 587 (STARTTLS).</p>` : '<p class="ms-help">Bez relay poczta wychodzi bezpośrednio z NAS — upewnij się, że masz publiczny IP, otwarty port 25 i PTR.</p>'}`;
        } else if (step === 3) {
            const dns = w.dns;
            const records = (dns && Array.isArray(dns.records)) ? dns.records : [];
            body = `
                ${dns && dns.error ? `<div class="ms-notice is-warn" data-testid="ms-w-dns-error">Nie udało się pobrać checklisty DNS: ${esc(dns.error)}</div>` : ''}
                ${w.dnsLoading ? `<div class="ms-empty" data-testid="ms-w-dns-loading">Ładowanie checklisty DNS…</div>` : ''}
                ${records.length > 0 ? `
                <div class="ms-records">
                    <!-- package-ui sorting escape hatch (#203): system-generated
                         DNS checklist template (~8 rows, type order is meaningful)
                         — not user data, stays unsorted on purpose. -->
                    <table class="ms-table" data-testid="ms-w-dns-table">
                        <thead><tr><th>Typ</th><th>Nazwa</th><th>Wartość</th><th>Uwagi</th><th></th></tr></thead>
                        <tbody>${records.map((record, index) => `
                            <tr data-testid="ms-w-dns-row">
                                <td><span class="ms-tag is-info">${esc(record.type)}</span></td>
                                <td class="path">${esc(record.name)}</td>
                                <td><span class="ms-code">${record.priority ? `${esc(record.priority)} ` : ''}${esc(record.value)}</span></td>
                                <td>${esc(record.note || '')}</td>
                                <td><button class="ms-btn small" type="button" data-w-action="copy" data-copy-index="${index}" data-testid="ms-w-copy-${index}">Kopiuj</button></td>
                            </tr>`).join('')}</tbody>
                    </table>
                </div>` : (!w.dnsLoading && !dns ? '<div class="ms-empty">Checklista DNS pojawi się po sprawdzeniu domeny.</div>' : '')}
                <p class="ms-help">Rekordy generowane dla domeny <code>${esc(w.domain)}</code> i trybu <code>${esc(w.provider)}</code>. DKIM wygenerujesz po pierwszym starcie: <code>docker exec ethos-mail setup config dkim domain ${esc(w.domain)}</code>.</p>`;
        } else {
            const guideSet = (w.dns && w.dns.reverse_proxy) || {};
            const guide = w.has_proxy ? guideSet.with_proxy : guideSet.without_proxy;
            const guideTitle = guide?.title || (w.has_proxy ? 'Mam reverse proxy' : 'Nie mam reverse proxy');
            const guideSummary = guide?.summary || '';
            const guideSteps = Array.isArray(guide?.steps) ? guide.steps : [];
            body = `
                <div class="ms-field">
                    <label for="ms-w-proxy">Reverse proxy / HTTPS dla webmaila</label>
                    <select id="ms-w-proxy" class="ms-select" data-w-field="has_proxy" data-testid="ms-w-proxy">
                        <option value="no"${!w.has_proxy ? ' selected' : ''}>Nie mam reverse proxy — pokaż co zrobić</option>
                        <option value="yes"${w.has_proxy ? ' selected' : ''}>Mam reverse proxy (Caddy / Domains)</option>
                    </select>
                </div>
                <div class="ms-guide" data-testid="ms-w-proxy-guide">
                    <h3>${esc(guideTitle)}</h3>
                    ${guideSummary ? `<p>${esc(guideSummary)}</p>` : ''}
                    ${guideSteps.length ? `<ol>${guideSteps.map((item) => `<li>${esc(item)}</li>`).join('')}</ol>` : '<p>Ładowanie instrukcji…</p>'}
                </div>
                <div class="ms-review" data-testid="ms-w-review">
                    <div class="ms-review-item"><span>Domena</span><strong>${esc(w.domain)}</strong></div>
                    <div class="ms-review-item"><span>Hostname</span><strong>${esc(w.hostname)}</strong></div>
                    <div class="ms-review-item"><span>Dostarczanie</span><strong>${esc(provider.label || w.provider)}</strong></div>
                    <div class="ms-review-item"><span>Publiczny IP</span><strong>${esc(w.public_ip || '—')}</strong></div>
                </div>
                ${w.provider !== 'selfhosted' ? `<p class="ms-help">Relay: <code>${esc(w.relay_host || '—')}:${esc(w.relay_port || '587')}</code> · użytkownik <code>${esc(w.relay_user || '—')}</code>. Hasło zostanie zaktualizowane tylko jeśli wpiszesz nowe.</p>` : ''}
                <p class="ms-help">Zapis idzie przez EthOS Package settings i odtwarza kontenery, aby nowe wartości środowiska zadziałały.</p>`;
        }

        const disabledAttr = !w.admin || w.saving ? ' disabled' : '';
        const adminNote = !w.admin && w.adminError
            ? `<div class="ms-notice is-warn" data-testid="ms-w-admin-note">${esc(w.adminError)}</div>` : '';
        setViewMarkup(`
            <section class="ms-panel">
                <div class="ms-wizard-steps" data-testid="ms-wizard-steps" aria-label="Kroki konfiguracji">${stepBar}</div>
                ${adminNote}
                ${body}
                ${w.validation ? `<p class="ms-status error" data-testid="ms-w-validation">${esc(w.validation)}</p>` : ''}
                ${w.saveMessage ? `<div class="ms-notice is-ok" data-testid="ms-w-saved">${esc(w.saveMessage)}</div>` : ''}
                ${w.saveError ? `<div class="ms-notice is-error" data-testid="ms-w-save-error">${esc(w.saveError)}</div>` : ''}
                <div class="ms-step-actions">
                    ${step > 1 ? `<button class="ms-btn" type="button" data-w-action="back" data-testid="ms-w-back">Wstecz</button>` : ''}
                    ${step < 4 ? `<button class="ms-btn primary" type="button" data-w-action="next" data-testid="ms-w-next">Dalej</button>` : `<button class="ms-btn primary" type="button" data-w-action="save" data-testid="ms-w-save"${disabledAttr}>${w.saving ? 'Zapisywanie…' : 'Zapisz i zastosuj'}</button>`}
                </div>
            </section>`);

        viewEl.querySelectorAll('[data-w-field]').forEach((input) => {
            const field = input.dataset.wField;
            const eventName = input.tagName === 'SELECT' ? 'change' : 'input';
            input.addEventListener(eventName, () => {
                const value = input.value;
                w.validation = '';
                if (field === 'mail_domain') {
                    const oldDefault = `mail.${w.domain}`;
                    w.domain = value;
                    if (!w.hostname || w.hostname === oldDefault) {
                        w.hostname = `mail.${value.trim().toLowerCase()}`;
                        const hostInput = viewEl.querySelector('[data-w-field="mail_hostname"]');
                        if (hostInput) hostInput.value = w.hostname;
                    }
                    w.dns = null;
                } else if (field === 'mail_hostname') {
                    w.hostname = value;
                    w.dns = null;
                } else if (field === 'mail_public_ip') {
                    w.public_ip = value;
                    w.dns = null;
                } else if (field === 'mail_relay_provider') {
                    onProviderChange(value);
                    w.dns = null;
                    renderWizard();
                    return;
                } else if (field === 'mail_relay_host') {
                    w.relay_host = value;
                    w.dns = null;
                } else if (field === 'mail_relay_port') {
                    w.relay_port = value;
                    w.dns = null;
                } else if (field === 'mail_relay_user') {
                    w.relay_user = value;
                } else if (field === 'mail_relay_password') {
                    w.relay_password = value;
                } else if (field === 'has_proxy') {
                    w.has_proxy = value === 'yes';
                    try { localStorage.setItem('ms-has-proxy', w.has_proxy ? '1' : '0'); } catch { /* ignore */ }
                    renderWizard();
                }
            });
        });

        viewEl.querySelectorAll('[data-w-action="copy"]').forEach((button) => {
            button.addEventListener('click', async () => {
                const records = (w.dns && Array.isArray(w.dns.records)) ? w.dns.records : [];
                const record = records[Number(button.dataset.copyIndex)];
                if (!record) return;
                try {
                    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                        await navigator.clipboard.writeText(String(record.value || ''));
                    }
                    button.textContent = 'Skopiowano';
                    setTimeout(() => { button.textContent = 'Kopiuj'; }, 1200);
                } catch (error) {
                    button.textContent = 'Błąd kopiowania';
                }
            });
        });

        viewEl.querySelectorAll('[data-w-action]').forEach((button) => {
            const action = button.dataset.wAction;
            if (action === 'copy') return;
            button.addEventListener('click', async () => {
                if (action === 'back') {
                    w.validation = '';
                    w.step = Math.max(1, step - 1);
                    renderWizard();
                } else if (action === 'next') {
                    const error = validateWizardStep(step);
                    if (error) {
                        w.validation = error;
                        renderWizard();
                        return;
                    }
                    w.validation = '';
                    w.step = Math.min(4, step + 1);
                    renderWizard();
                } else if (action === 'save') {
                    await saveWizard();
                }
            });
        });

        if ((step === 3 || step === 4) && !w.dns && !w.dnsLoading) loadDnsPreview();
    }

    function renderView() {
        if (state.view === 'wizard') renderWizard();
        else if (state.view === 'accounts') {
            if (!state.accounts) loadAccounts();
            renderAccounts();
        }
        else if (state.view === 'mailboxes') renderMailboxes();
        else renderOverview();
    }

    root.querySelectorAll('.ms-nav-item').forEach((button) => {
        button.addEventListener('click', () => {
            state.view = button.dataset.view;
            root.querySelectorAll('.ms-nav-item').forEach((item) => item.classList.toggle('is-active', item === button));
            renderView();
        });
    });

    async function load() {
        try {
            const [wizardData, mailboxes] = await Promise.all([fetchWizardData(), api('api/mailboxes')]);
            state.config = (wizardData && wizardData.config) || {};
            state.mailboxes = (mailboxes && Array.isArray(mailboxes.mailboxes)) ? mailboxes.mailboxes : [];
            if (wizardData && Array.isArray(wizardData.providers)) state.wizard.providers = wizardData.providers;
            await loadCoreSettings();
            if (!state.wizardLoaded) {
                applyWizardDefaults(wizardData || {});
                state.wizardLoaded = true;
            }
            state.error = '';
            setStatus('ready', 'Mail directory service is up.');
        } catch (error) {
            // 503/reset while the stack boots => starting; repeated failure => offline.
            const message = String(error?.message || error || 'unknown error');
            const starting = /503|not responding|reset|fetch/i.test(message);
            setStatus(starting ? 'starting' : 'offline', starting
                ? 'The mail stack is still starting — this window retries on the next load.'
                : `Cannot reach the mail directory service: ${message}`);
        }
        renderView();
    }

    load();
}
