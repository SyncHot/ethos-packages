// EthOS VPN — native package window.
//
// Contract: export function render(container, ctx). Every service call goes
// through ctx.proxy(), so the control plane stays bound to loopback and is
// never reachable from the LAN. The window only ever shows public peer data:
// private and preshared keys exist in the package volume and in the .conf the
// operator downloads, never in the state payload.

/* #174 — window-width responsiveness: the package renders as a blob module
   inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
   layout must key on the WINDOW width, not the browser viewport. render()
   declares the mount element as a named inline-size container (`vp-window`);
   the width breakpoint is a @container query. The height breakpoint stays
   @media — landscape phones (812×375) are fullscreen, where viewport ≈ window.
   One ruleset feeds both at-rules (no duplication). Pattern: backup-manager
   #170 (`bm-window`), documented in skill package-ui. */
const COMPACT_RULES = `
    .vp-root { flex-direction: column; }
    .vp-side {
        width: 100%; flex-direction: row; align-items: center; gap: 10px;
        padding: 10px 12px; border-right: 0; border-bottom: 1px solid var(--pkg-border);
        overflow-x: auto;
    }
    .vp-brand small { display: none; }
    .vp-nav { flex-direction: row; gap: 4px; }
    .vp-side-foot { margin-top: 0; flex-direction: row; align-items: center; padding: 0; }
    .vp-side-note { display: none; }
    .vp-main { padding: 18px 14px 24px; }
    .vp-summary, .vp-cards, .vp-fields { grid-template-columns: minmax(0, 1fr); }
    .vp-table { font-size: 10px; }
`;

const STYLE = `
.vp-root {
    color-scheme: light;
    --pkg-bg: #eef2f7;
    --pkg-side-bg: rgba(255, 255, 255, 0.88);
    --pkg-panel: #ffffff;
    --pkg-surface: #f4f5f7;
    --pkg-input-bg: #ffffff;
    --pkg-border: #e3e5e8;
    --pkg-text: #1f2430;
    --pkg-muted: #5b6472;
    --pkg-accent: #2563eb;
    --pkg-accent-soft: rgba(37, 99, 235, 0.10);
    --pkg-accent-border: rgba(37, 99, 235, 0.45);
    --pkg-green: #15803d;
    --pkg-green-soft: rgba(21, 128, 61, 0.12);
    --pkg-green-border: rgba(21, 128, 61, 0.35);
    --pkg-red: #b91c1c;
    --pkg-red-soft: rgba(185, 28, 28, 0.08);
    --pkg-red-border: rgba(185, 28, 28, 0.32);
    --pkg-amber: #b45309;
    --pkg-amber-soft: rgba(180, 83, 9, 0.10);
    --pkg-amber-border: rgba(180, 83, 9, 0.30);
    --pkg-hover: rgba(15, 23, 42, 0.06);
    --pkg-glow-1: rgba(15, 118, 110, 0.10);
    --pkg-glow-2: rgba(37, 99, 235, 0.07);
    display: flex;
    height: 100%;
    overflow: hidden;
    background:
        radial-gradient(circle at 8% 4%, var(--pkg-glow-1), transparent 42%),
        radial-gradient(circle at 92% 96%, var(--pkg-glow-2), transparent 42%),
        var(--pkg-bg);
    color: var(--pkg-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .vp-root {
    color-scheme: dark;
    --pkg-bg: #08111d;
    --pkg-side-bg: rgba(2, 6, 23, 0.45);
    --pkg-panel: rgba(148, 163, 184, 0.07);
    --pkg-surface: rgba(15, 23, 42, 0.45);
    --pkg-input-bg: rgba(2, 6, 23, 0.55);
    --pkg-border: rgba(148, 163, 184, 0.22);
    --pkg-text: #e2e8f0;
    --pkg-muted: #94a3b8;
    --pkg-accent: #38bdf8;
    --pkg-accent-soft: rgba(56, 189, 248, 0.14);
    --pkg-accent-border: rgba(56, 189, 248, 0.55);
    --pkg-green: #4ade80;
    --pkg-green-soft: rgba(74, 222, 128, 0.14);
    --pkg-green-border: rgba(74, 222, 128, 0.45);
    --pkg-red: #f87171;
    --pkg-red-soft: rgba(248, 113, 113, 0.12);
    --pkg-red-border: rgba(248, 113, 113, 0.45);
    --pkg-amber: #fbbf24;
    --pkg-amber-soft: rgba(251, 191, 36, 0.10);
    --pkg-amber-border: rgba(251, 191, 36, 0.45);
    --pkg-hover: rgba(148, 163, 184, 0.09);
}
.vp-root, .vp-root * { box-sizing: border-box; }
.vp-root [hidden] { display: none !important; }
.vp-root button, .vp-root input, .vp-root select, .vp-root textarea { font-family: inherit; }
.vp-side {
    flex: none; width: 218px; display: flex; flex-direction: column; gap: 16px;
    padding: 20px 14px; border-right: 1px solid var(--pkg-border);
    background: var(--pkg-side-bg); overflow-y: auto;
}
.vp-brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; }
.vp-brand-icon { font-size: 26px; line-height: 1; }
.vp-brand strong { display: block; font-size: 14px; letter-spacing: -0.01em; }
.vp-brand small { display: block; color: var(--pkg-muted); font-size: 10px; }
.vp-nav { display: flex; flex-direction: column; gap: 2px; }
.vp-nav-item {
    display: block; width: 100%; padding: 9px 11px; border: 0; border-radius: 9px;
    background: transparent; color: var(--pkg-muted); font-size: 12px; font-weight: 600;
    text-align: left; cursor: pointer;
}
.vp-nav-item:hover { background: var(--pkg-hover); color: var(--pkg-text); }
.vp-nav-item.is-active { background: var(--pkg-accent-soft); color: var(--pkg-text); }
.vp-nav-item:focus-visible { outline: 2px solid var(--pkg-accent); outline-offset: 1px; }
.vp-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding: 0 8px; }
.vp-side-note { color: var(--pkg-muted); font-size: 10px; line-height: 1.6; }
.vp-main { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 28px 32px; }
.vp-main h1 { margin: 0; font-size: clamp(22px, 3.4vw, 30px); letter-spacing: -0.02em; }
.vp-page-sub { margin: 4px 0 0; color: var(--pkg-muted); font-size: 12px; line-height: 1.5; }
.vp-pill { align-self: flex-start; padding: 5px 10px; border-radius: 999px; font-size: 10px; font-weight: 700; border: 1px solid var(--pkg-border); white-space: nowrap; }
.vp-pill.ready { color: var(--pkg-green); border-color: var(--pkg-green-border); background: var(--pkg-green-soft); }
.vp-pill.starting { color: var(--pkg-amber); border-color: var(--pkg-amber-border); background: var(--pkg-amber-soft); }
.vp-pill.offline { color: var(--pkg-red); border-color: var(--pkg-red-border); background: var(--pkg-red-soft); }
.vp-status { min-height: 18px; margin: 12px 0 0; color: var(--pkg-accent); font-size: 12px; font-weight: 600; }
.vp-status.error { color: var(--pkg-red); }
.vp-status.warn { color: var(--pkg-amber); }
.vp-callout { margin: 10px 0 0; padding: 9px 11px; border: 1px solid var(--pkg-amber-border); border-radius: 9px; background: var(--pkg-amber-soft); color: var(--pkg-muted); font-size: 11px; line-height: 1.55; }
.vp-callout.error { border-color: var(--pkg-red-border); background: var(--pkg-red-soft); color: var(--pkg-red); }
.vp-callout.info { border-color: var(--pkg-accent-border); background: var(--pkg-accent-soft); color: var(--pkg-muted); }
.vp-view { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }
.vp-view[hidden] { display: none; }
.vp-panel { padding: 17px 18px; border: 1px solid var(--pkg-border); border-radius: 15px; background: var(--pkg-panel); }
.vp-panel h2 { margin: 0 0 3px; font-size: 13px; }
.vp-muted { margin: 0; color: var(--pkg-muted); font-size: 11px; line-height: 1.55; }
.vp-ready { display: flex; align-items: center; gap: 14px; }
.vp-check { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: var(--pkg-green-soft); color: var(--pkg-green); font-size: 17px; font-weight: 700; }
.vp-check.waiting { background: var(--pkg-amber-soft); color: var(--pkg-amber); }
.vp-check.bad { background: var(--pkg-red-soft); color: var(--pkg-red); }
.vp-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 11px; }
.vp-summary > div { padding: 13px 14px; border: 1px solid var(--pkg-border); border-radius: 13px; background: var(--pkg-panel); }
.vp-summary span { display: block; color: var(--pkg-muted); font-size: 9px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.vp-summary strong { display: block; margin-top: 4px; font-size: 20px; font-variant-numeric: tabular-nums; }
.vp-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 11px; }
.vp-card-btn {
    display: flex; flex-direction: column; align-items: flex-start; gap: 5px;
    padding: 16px; border: 1px solid var(--pkg-border); border-radius: 14px;
    background: var(--pkg-surface); color: var(--pkg-text); font-size: 12px; font-weight: 600;
    cursor: pointer; text-align: left;
}
.vp-card-btn small { color: var(--pkg-muted); font-size: 10px; font-weight: 400; line-height: 1.5; }
.vp-card-btn:hover { border-color: var(--pkg-accent-border); }
.vp-card-btn:focus-visible { outline: 2px solid var(--pkg-accent); outline-offset: 1px; }
.vp-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.vp-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vp-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.vp-table th {
    padding: 8px 9px; border-bottom: 1px solid var(--pkg-border); color: var(--pkg-muted);
    font-size: 9px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
    text-align: left; white-space: nowrap;
}
/* package-ui table sorting standard (#193/#202): .vp-sort copies the
   ethos-cleaner .dc-sort reference — inherit header typography, typed
   :focus-visible ring on the package accent token. */
.vp-table th .vp-sort { border: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; padding: 0; }
.vp-table th .vp-sort:focus-visible { outline: 2px solid var(--pkg-accent); outline-offset: 2px; }
.vp-table th[aria-sort="ascending"] .vp-sort::after { content: ' ↑'; }
.vp-table th[aria-sort="descending"] .vp-sort::after { content: ' ↓'; }
.vp-table td { padding: 8px 9px; border-bottom: 1px solid var(--pkg-border); vertical-align: middle; }
.vp-table tr:last-child td { border-bottom: 0; }
.vp-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.vp-table .actions { text-align: right; white-space: nowrap; }
.vp-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
.vp-btn {
    padding: 8px 13px; border: 1px solid var(--pkg-border); border-radius: 9px;
    background: var(--pkg-panel); color: var(--pkg-text); font-size: 11px; font-weight: 600;
    cursor: pointer; white-space: nowrap;
}
.vp-btn:hover { background: var(--pkg-hover); }
.vp-btn:focus-visible { outline: 2px solid var(--pkg-accent); outline-offset: 1px; }
.vp-btn.primary { border-color: var(--pkg-accent-border); background: var(--pkg-accent-soft); color: var(--pkg-text); }
.vp-btn.danger { border-color: var(--pkg-red-border); color: var(--pkg-red); }
.vp-btn.small { padding: 4px 9px; font-size: 10px; }
.vp-btn:disabled { opacity: 0.55; cursor: default; }
.vp-field { display: flex; flex-direction: column; gap: 6px; }
.vp-field label { color: var(--pkg-muted); font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
.vp-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.vp-fields .full { grid-column: 1 / -1; }
.vp-input {
    padding: 9px 11px; border: 1px solid var(--pkg-border); border-radius: 9px;
    background: var(--pkg-input-bg); color: var(--pkg-text); font-size: 12px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.vp-input:focus-visible { outline: 2px solid var(--pkg-accent); outline-offset: 0; }
.vp-hint { margin: 0; color: var(--pkg-muted); font-size: 10px; line-height: 1.5; }
.vp-hint code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.vp-checkline { display: flex; align-items: flex-start; gap: 8px; font-size: 11px; line-height: 1.5; }
.vp-checkline small { display: block; color: var(--pkg-muted); font-size: 10px; }
.vp-tag {
    display: inline-block; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--pkg-border);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; white-space: nowrap;
}
.vp-tag.is-ok { color: var(--pkg-green); border-color: var(--pkg-green-border); background: var(--pkg-green-soft); }
.vp-tag.is-bad { color: var(--pkg-red); border-color: var(--pkg-red-border); background: var(--pkg-red-soft); }
.vp-tag.is-warn { color: var(--pkg-amber); border-color: var(--pkg-amber-border); background: var(--pkg-amber-soft); }
.vp-tag.is-info { color: var(--pkg-accent); border-color: var(--pkg-accent-border); background: var(--pkg-accent-soft); }
.vp-empty { padding: 24px; border: 1px dashed var(--pkg-border); border-radius: 12px; color: var(--pkg-muted); font-size: 11px; text-align: center; }
.vp-def-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.vp-def-grid > div { padding: 11px 12px; border: 1px solid var(--pkg-border); border-radius: 12px; background: var(--pkg-surface); }
.vp-def-grid span { display: block; color: var(--pkg-muted); font-size: 9px; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; }
.vp-def-grid strong { display: block; margin-top: 4px; font-size: 11px; font-weight: 600; word-break: break-all; }
.vp-form-actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 12px; margin-top: 4px; border-top: 1px solid var(--pkg-border); }
.vp-pre {
    margin: 0; padding: 11px 12px; border: 1px solid var(--pkg-border); border-radius: 11px;
    background: var(--pkg-surface); color: var(--pkg-text); font-size: 10px; line-height: 1.6;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; overflow: auto; max-height: 260px;
    white-space: pre-wrap; word-break: break-word;
}
/* #174: narrow WINDOW (not viewport) → horizontal strip; short viewport
   (landscape phone, fullscreen) → same compact layout via @media. */
@container vp-window (max-width: 780px) {${COMPACT_RULES}}
@media (max-height: 500px) {${COMPACT_RULES}}
`;

const TABS = [
    ['overview', 'Overview'],
    ['peers', 'Peers'],
    ['settings', 'Settings'],
    ['diagnostics', 'Diagnostics'],
];

const SUBS = {
    overview: 'Tunnel state, peers and the one thing to check before you travel.',
    peers: 'Each peer is one device. Download its configuration and import it into the WireGuard app.',
    settings: 'Endpoint, addressing and DNS defaults used for new peer configurations.',
    diagnostics: 'Watcher state, the apply log and the live WireGuard dump.',
};

function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function bytes(value) {
    const n = Number(value) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MiB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GiB`;
}

function ago(seconds) {
    const n = Number(seconds) || 0;
    if (n <= 0) return 'never';
    if (n < 60) return `${n}s ago`;
    if (n < 3600) return `${Math.round(n / 60)} min ago`;
    if (n < 86400) return `${Math.round(n / 3600)} h ago`;
    return `${Math.round(n / 86400)} d ago`;
}

// ---------------------------------------------------------------------------
// Client-side sorting over the loaded peer rows (package-ui table sorting
// standard, ethos-packages#193/#202): sortable headers with aria-sort;
// .vp-sort copies the ethos-cleaner .dc-sort style. Pure comparator so the
// guard test can drive it through a Node hook without touching the DOM.
// The peers table is user-generated data, so it is never an escape hatch.
// ---------------------------------------------------------------------------
function peerStateRank(peer) {
    const live = (peer && peer.live) || {};
    if (live.online) return 0;
    if (live.last_handshake) return 1;
    return 2;
}
function peerTransferBytes(peer) {
    const live = (peer && peer.live) || {};
    return (Number(live.rx) || 0) + (Number(live.tx) || 0);
}
function sortPeers(rows, sort) {
    const list = [...(rows || [])];
    list.sort((a, b) => {
        let cmp;
        if (sort.key === 'name') cmp = String(a.name || '').localeCompare(String(b.name || ''));
        else if (sort.key === 'address') cmp = String(a.address || '').localeCompare(String(b.address || ''));
        else if (sort.key === 'mode') cmp = String(a.mode || '').localeCompare(String(b.mode || ''));
        else if (sort.key === 'state') cmp = peerStateRank(a) - peerStateRank(b);
        else if (sort.key === 'transfer') cmp = peerTransferBytes(a) - peerTransferBytes(b);
        else cmp = 0;
        return cmp * sort.dir;
    });
    return list;
}

export function render(container, ctx) {
    container.replaceChildren();
    // #174: declare the mount element as the sizing context — a named
    // inline-size container the shell's @container rules key on (window
    // width), because @media answers to the browser viewport instead.
    container.style.containerType = 'inline-size';
    container.style.containerName = 'vp-window';

    const style = document.createElement('style');
    style.textContent = STYLE;
    const root = document.createElement('div');
    root.className = 'vp-root';
    // Static markup only — no user data is interpolated here. Parsed as a
    // fragment rather than string-assigned markup so the window never builds
    // HTML from data (every dynamic value below goes through esc() or
    // textContent).
    root.append(document.createRange().createContextualFragment(`
        <aside class="vp-side">
            <div class="vp-brand">
                <span class="vp-brand-icon" aria-hidden="true">🛡️</span>
                <div><strong>WireGuard VPN</strong><small data-version>EthOS package</small></div>
            </div>
            <nav class="vp-nav" aria-label="VPN sections">
                ${TABS.map(([id, label], index) => `
                    <button class="vp-nav-item${index === 0 ? ' is-active' : ''}" type="button"
                        data-tab="${id}" data-testid="vp-nav-${id}">${label}</button>`).join('')}
            </nav>
            <div class="vp-side-foot">
                <span class="vp-pill starting" role="status" aria-live="polite" data-health>Connecting…</span>
                <span class="vp-pill" data-counts>—</span>
                <span class="vp-side-note">WireGuard on UDP 51820. Every connection is peer-to-peer from your phone to this NAS.</span>
            </div>
        </aside>
        <main class="vp-main">
            <header>
                <h1 data-page-title>Overview</h1>
                <p class="vp-page-sub" data-page-sub>${esc(SUBS.overview)}</p>
                <p class="vp-status" role="status" aria-live="polite" data-status></p>
                <p class="vp-callout" data-notice hidden></p>
            </header>

            <section class="vp-view" data-panel="overview">
                <div class="vp-panel vp-ready">
                    <span class="vp-check waiting" data-ready-icon aria-hidden="true">•</span>
                    <div>
                        <h2 data-ready-title>Connecting to the VPN service…</h2>
                        <p class="vp-muted" data-ready-text>The package service is starting. This page refreshes itself.</p>
                    </div>
                </div>
                <div class="vp-summary">
                    <div><span>Peers</span><strong data-stat-peers>0</strong></div>
                    <div><span>Online now</span><strong data-stat-online>0</strong></div>
                    <div><span>Full tunnel</span><strong data-stat-full>0</strong></div>
                    <div><span>Split tunnel</span><strong data-stat-split>0</strong></div>
                </div>
                <div class="vp-cards">
                    <button class="vp-card-btn" type="button" data-action="add-peer" data-testid="vp-card-add">
                        <span aria-hidden="true">＋</span><span>Add a peer</span>
                        <small>One per phone or laptop</small>
                    </button>
                    <button class="vp-card-btn" type="button" data-action="restart" data-testid="vp-card-restart">
                        <span aria-hidden="true">↻</span><span>Restart the tunnel</span>
                        <small>Recreate the WireGuard container</small>
                    </button>
                    <button class="vp-card-btn" type="button" data-action="diagnostics" data-testid="vp-card-diagnostics">
                        <span aria-hidden="true">⌘</span><span>Diagnostics</span>
                        <small>Apply log and live counters</small>
                    </button>
                </div>
                <div data-overview-callouts></div>
            </section>

            <section class="vp-view" data-panel="peers" hidden>
                <div class="vp-panel">
                    <div class="vp-toolbar">
                        <div>
                            <h2>Peers</h2>
                            <p class="vp-muted">A peer is one device with its own keypair and preshared key. Delete it to revoke access immediately.</p>
                        </div>
                        <button class="vp-btn primary" type="button" data-action="add-peer" data-testid="vp-add-peer">+ Add peer</button>
                    </div>
                </div>
                <section class="vp-panel" data-form-panel hidden>
                    <div class="vp-toolbar">
                        <div>
                            <h2 data-form-title>New peer</h2>
                            <p class="vp-muted" data-form-sub>Keys are generated on the NAS; the configuration is shown once and can be downloaded again later.</p>
                        </div>
                    </div>
                    <form data-peer-form data-testid="vp-peer-form" novalidate>
                        <div class="vp-fields">
                            <div class="vp-field">
                                <label for="vp-f-name">Name</label>
                                <input class="vp-input" id="vp-f-name" name="name" placeholder="Pixel 9" autocomplete="off" spellcheck="false">
                            </div>
                            <div class="vp-field">
                                <label for="vp-f-mode">Tunnel mode</label>
                                <select class="vp-input" id="vp-f-mode" name="mode">
                                    <option value="split">Split — home LAN + NAS only</option>
                                    <option value="full">Full — all IPv4 traffic through home</option>
                                </select>
                            </div>
                            <div class="vp-field full">
                                <label for="vp-f-dns">DNS (optional)</label>
                                <input class="vp-input" id="vp-f-dns" name="dns" placeholder="1.1.1.1, 9.9.9.9" autocomplete="off" spellcheck="false">
                                <p class="vp-hint">Up to three IPv4 resolvers. Leave empty to use the default for the selected mode.</p>
                            </div>
                        </div>
                        <details class="vp-advanced">
                            <summary class="vp-hint">Advanced</summary>
                            <div class="vp-fields" style="margin-top:10px">
                                <div class="vp-field">
                                    <label for="vp-f-address">Address (optional)</label>
                                    <input class="vp-input" id="vp-f-address" name="address" placeholder="auto" autocomplete="off" spellcheck="false">
                                </div>
                                <div class="vp-field">
                                    <label for="vp-f-psk">Preshared key</label>
                                    <label class="vp-checkline" for="vp-f-psk">
                                        <input type="checkbox" id="vp-f-psk" name="psk" checked>
                                        <span>Add an extra symmetric key
                                            <small>Recommended. Both sides must use it, and the downloaded config already does.</small>
                                        </span>
                                    </label>
                                </div>
                            </div>
                        </details>
                        <p class="vp-status error" data-form-error data-testid="vp-form-error" hidden></p>
                        <div class="vp-form-actions">
                            <button class="vp-btn" type="button" data-action="cancel-form">Cancel</button>
                            <button class="vp-btn primary" type="submit" data-testid="vp-save-peer" data-save-label="Save peer">Save peer</button>
                        </div>
                    </form>
                </section>
                <section class="vp-panel" data-config-panel hidden>
                    <div class="vp-toolbar">
                        <div>
                            <h2 data-config-title>Peer configuration</h2>
                            <p class="vp-muted">Import this into the WireGuard app: on Android, <em>＋ → Import from file or archive</em>; on iOS, <em>Add a tunnel → Create from file or archive</em>.</p>
                        </div>
                        <div class="vp-row">
                            <button class="vp-btn small" type="button" data-action="copy-config" data-testid="vp-copy-config">Copy</button>
                            <button class="vp-btn small primary" type="button" data-action="download-config" data-testid="vp-download-config">Download .conf</button>
                            <button class="vp-btn small" type="button" data-action="close-config">Close</button>
                        </div>
                    </div>
                    <pre class="vp-pre" data-config-out data-testid="vp-config-out" style="margin-top:12px"></pre>
                </section>
                <section class="vp-panel">
                    <table class="vp-table" data-testid="vp-peers-table">
                        <thead data-peers-head>
                            <tr>
                                <th aria-sort="ascending" data-testid="vp-peers-th-name"><button class="vp-sort" type="button" data-action="table-sort" data-sort="name" data-testid="vp-peers-sort-name">Name</button></th>
                                <th aria-sort="none" data-testid="vp-peers-th-address"><button class="vp-sort" type="button" data-action="table-sort" data-sort="address" data-testid="vp-peers-sort-address">Address</button></th>
                                <th aria-sort="none" data-testid="vp-peers-th-mode"><button class="vp-sort" type="button" data-action="table-sort" data-sort="mode" data-testid="vp-peers-sort-mode">Mode</button></th>
                                <th aria-sort="none" data-testid="vp-peers-th-state"><button class="vp-sort" type="button" data-action="table-sort" data-sort="state" data-testid="vp-peers-sort-state">State</button></th>
                                <th class="num" aria-sort="none" data-testid="vp-peers-th-transfer"><button class="vp-sort" type="button" data-action="table-sort" data-sort="transfer" data-testid="vp-peers-sort-transfer">Transfer</button></th>
                                <th class="actions">Actions</th>
                            </tr>
                        </thead>
                        <tbody data-peers-body></tbody>
                    </table>
                    <div class="vp-empty" data-peers-empty data-testid="vp-peers-empty" hidden>
                        No peers yet. Add one, download its configuration and import it into the WireGuard app on your phone.
                    </div>
                </section>
            </section>

            <section class="vp-view" data-panel="settings" hidden>
                <form class="vp-panel" data-settings-form data-testid="vp-settings-form" novalidate>
                    <div class="vp-toolbar">
                        <div>
                            <h2>Endpoint</h2>
                            <p class="vp-muted">What client configurations point at. The tunnel itself is published on UDP, so this name is not served by Caddy.</p>
                        </div>
                    </div>
                    <div class="vp-fields" style="margin-top:12px">
                        <div class="vp-field">
                            <label for="vp-s-host">Endpoint host</label>
                            <input class="vp-input" id="vp-s-host" name="endpoint_host" placeholder="vpn.myserver.pl" autocomplete="off" spellcheck="false">
                        </div>
                        <div class="vp-field">
                            <label for="vp-s-engine">Engine</label>
                            <select class="vp-input" id="vp-s-engine" name="vpn_type">
                                <option value="wireguard">WireGuard</option>
                                <option value="openvpn">OpenVPN</option>
                                <option value="l2tp">L2TP/IPsec</option>
                            </select>
                        </div>
                        <div class="vp-field">
                            <label for="vp-s-port">WireGuard port</label>
                            <input class="vp-input" id="vp-s-port" name="wg_port" inputmode="numeric" placeholder="51820" autocomplete="off">
                        </div>
                        <div class="vp-field">
                            <label for="vp-s-lan">Home LAN subnet</label>
                            <input class="vp-input" id="vp-s-lan" name="lan_subnet" placeholder="192.168.0.0/16" autocomplete="off" spellcheck="false">
                            <p class="vp-hint">What split-tunnel peers can reach besides the NAS.</p>
                        </div>
                        <div class="vp-field">
                            <label for="vp-s-mtu">MTU</label>
                            <input class="vp-input" id="vp-s-mtu" name="mtu" inputmode="numeric" placeholder="1420" autocomplete="off">
                        </div>
                        <div class="vp-field">
                            <label for="vp-s-dns-full">Full-tunnel DNS</label>
                            <input class="vp-input" id="vp-s-dns-full" name="dns_full" placeholder="1.1.1.1, 9.9.9.9" autocomplete="off" spellcheck="false">
                        </div>
                        <div class="vp-field">
                            <label for="vp-s-dns-split">Split-tunnel DNS</label>
                            <input class="vp-input" id="vp-s-dns-split" name="dns_split" placeholder="192.168.1.1, 1.1.1.1" autocomplete="off" spellcheck="false">
                        </div>
                    </div>
                    <p class="vp-status error" data-settings-error data-testid="vp-settings-error" hidden></p>
                    <div class="vp-form-actions">
                        <button class="vp-btn primary" type="submit" data-testid="vp-save-settings">Save settings</button>
                    </div>
                </form>
                <section class="vp-panel">
                    <h2>Tunnel facts</h2>
                    <p class="vp-muted">Read-only. The WireGuard subnet is created when the package is installed, and the server address is its first host.</p>
                    <div class="vp-def-grid" style="margin-top:12px">
                        <div><span>WireGuard subnet</span><strong data-fact-subnet>—</strong></div>
                        <div><span>Server address</span><strong data-fact-server>—</strong></div>
                        <div><span>Listen port</span><strong data-fact-port>—</strong></div>
                        <div><span>Server public key</span><strong class="vp-mono" data-fact-key>—</strong></div>
                    </div>
                </section>
            </section>

            <section class="vp-view" data-panel="diagnostics" hidden>
                <div class="vp-panel">
                    <div class="vp-toolbar">
                        <div>
                            <h2>Watcher</h2>
                            <p class="vp-muted">A small script inside the WireGuard container applies the peer list and writes the live status back.</p>
                        </div>
                        <button class="vp-btn small" type="button" data-action="reload-logs" data-testid="vp-reload-logs">Refresh</button>
                    </div>
                    <div class="vp-def-grid" style="margin-top:12px">
                        <div><span>Watcher</span><strong data-fact-watcher>—</strong></div>
                        <div><span>Last apply</span><strong data-fact-last-apply>—</strong></div>
                        <div><span>Status age</span><strong data-fact-age>—</strong></div>
                        <div><span>Listen port</span><strong data-fact-port2>—</strong></div>
                    </div>
                </div>
                <section class="vp-panel">
                    <h2>Apply log</h2>
                    <p class="vp-muted">The last lines the watcher wrote after applying peers.</p>
                    <pre class="vp-pre" data-apply-out data-testid="vp-apply-out" style="margin-top:12px"></pre>
                </section>
                <section class="vp-panel">
                    <h2>WireGuard dump</h2>
                    <p class="vp-muted">Raw <code>wg show wg0 dump</code>: private keys are never printed.</p>
                    <pre class="vp-pre" data-dump-out data-testid="vp-dump-out" style="margin-top:12px"></pre>
                </section>
            </section>
        </main>
    `));

    container.append(style, root);

    const $ = (selector) => root.querySelector(selector);
    const statusEl = $('[data-status]');
    const noticeEl = $('[data-notice]');
    const healthEl = $('[data-health]');
    const countsEl = $('[data-counts]');
    const titleEl = $('[data-page-title]');
    const subEl = $('[data-page-sub]');
    const versionEl = $('[data-version]');
    const form = $('[data-peer-form]');
    const formPanel = $('[data-form-panel]');
    const formTitle = $('[data-form-title]');
    const formSub = $('[data-form-sub]');
    const formError = $('[data-form-error]');
    const configPanel = $('[data-config-panel]');
    const configOut = $('[data-config-out]');
    const configTitle = $('[data-config-title]');
    const settingsForm = $('[data-settings-form]');
    const settingsError = $('[data-settings-error]');
    const peersBody = $('[data-peers-body]');
    const peersEmpty = $('[data-peers-empty]');
    const peersHead = $('[data-peers-head]');
    const applyOut = $('[data-apply-out]');
    const dumpOut = $('[data-dump-out]');
    const callouts = $('[data-overview-callouts]');

    const state = {
        tab: 'overview',
        data: null,
        editingId: '',
        busy: false,
        notice: null,
        config: null,
        logLimit: 120,
        // package-ui table sorting standard (#193/#202): client-side sort
        // state for the peers table; same key toggles direction on re-click.
        peersSort: { key: 'name', dir: 1 },
    };

    // ── Plumbing ────────────────────────────────────────────────────────────
    function notify(message, type = 'info') {
        if (ctx.notifications && typeof ctx.notifications.toast === 'function') {
            ctx.notifications.toast(message, type);
        } else if (typeof ctx.notify === 'function') {
            ctx.notify(message, type);
        }
    }

    function proxyError(err) {
        return (err && (err.detail || err.message)) || 'Request failed';
    }

    function call(path, body) {
        if (body === undefined) return ctx.proxy(path);
        return ctx.proxy(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    }

    function setStatus(text, kind = '') {
        statusEl.textContent = text;
        statusEl.className = 'vp-status' + (kind ? ` ${kind}` : '');
    }

    function showNotice(text, kind = '') {
        state.notice = text ? { text, kind } : null;
        noticeEl.hidden = !state.notice;
        noticeEl.className = 'vp-callout' + (state.notice && state.notice.kind ? ` ${state.notice.kind}` : '');
        noticeEl.textContent = state.notice ? state.notice.text : '';
    }

    const data = () => state.data || {};
    const peers = () => data().peers || [];
    const watcherOk = () => !!(data().watcher && data().watcher.alive);
    const keyReady = () => !!(data().server && data().server.key_ready);

    // ── Chrome ──────────────────────────────────────────────────────────────
    function renderChrome() {
        if (!state.data) {
            healthEl.className = 'vp-pill starting';
            healthEl.textContent = 'Connecting…';
            countsEl.textContent = '—';
            return;
        }
        const up = watcherOk() && keyReady();
        healthEl.className = `vp-pill ${up ? 'ready' : 'offline'}`;
        healthEl.textContent = up ? 'Tunnel ready' : watcherOk() ? 'Key missing' : 'Watcher down';
        const used = state.data.usage || {};
        countsEl.textContent = `${used.peers || 0} peers`;
        versionEl.textContent = `EthOS package · v${state.data.version || '1.0.0'}`;
    }

    function renderTabs() {
        root.querySelectorAll('.vp-nav-item').forEach((button) => {
            const active = button.dataset.tab === state.tab;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-current', active ? 'page' : 'false');
        });
        root.querySelectorAll('[data-panel]').forEach((panel) => {
            panel.hidden = panel.dataset.panel !== state.tab;
        });
        const label = TABS.find(([id]) => id === state.tab);
        titleEl.textContent = label ? label[1] : 'Overview';
        subEl.textContent = SUBS[state.tab] || '';
    }

    // ── Overview ────────────────────────────────────────────────────────────
    function renderOverview() {
        const readyIcon = $('[data-ready-icon]');
        const readyTitle = $('[data-ready-title]');
        const readyText = $('[data-ready-text]');
        const used = data().usage || {};
        const online = peers().filter((peer) => peer.live && peer.live.online).length;
        $('[data-stat-peers]').textContent = used.peers || 0;
        $('[data-stat-online]').textContent = online;
        $('[data-stat-full]').textContent = used.full || 0;
        $('[data-stat-split]').textContent = used.split || 0;

        if (!state.data) {
            readyIcon.className = 'vp-check waiting';
            readyIcon.textContent = '•';
            readyTitle.textContent = 'Connecting to the VPN service…';
            readyText.textContent = 'The package service is starting. This page refreshes itself.';
        } else if (!keyReady()) {
            readyIcon.className = 'vp-check waiting';
            readyIcon.textContent = '…';
            readyTitle.textContent = 'Waiting for the WireGuard container';
            readyText.textContent = 'Its server key is not written yet. If this lasts, start the package in Packages.';
        } else if (!watcherOk()) {
            readyIcon.className = 'vp-check bad';
            readyIcon.textContent = '!';
            readyTitle.textContent = 'The peer watcher is not running';
            readyText.textContent = 'Peer changes will not reach the tunnel until it is back. Restart the tunnel.';
        } else {
            const endpoint = data().settings.endpoint_host;
            readyIcon.className = 'vp-check';
            readyIcon.textContent = '✓';
            readyTitle.textContent = 'Tunnel is up';
            readyText.textContent = `Listening on UDP ${data().server.listen_port}. Client configurations point at ${endpoint}.`;
        }

        const notes = [];
        if (state.data && !watcherOk()) {
            notes.push(['error', 'The watcher stopped writing status. Peer edits are queued until the container is restarted.']);
        }
        if (state.data && !peers().length) {
            notes.push(['info', 'No peers yet. Add one per device, then import its configuration into the WireGuard app before you travel.']);
        }
        if (state.data && peers().length && !peers().some((peer) => peer.live && peer.live.online)) {
            notes.push(['', 'No peer has handshaked recently. Check the router forwards UDP ' + data().settings.wg_port + ' to this NAS and the firewall allows it.']);
        }
        callouts.replaceChildren();
        for (const [kind, text] of notes) {
            const note = document.createElement('p');
            note.className = `vp-callout${kind ? ` ${kind}` : ''}`;
            note.textContent = text;
            callouts.append(note);
        }
    }

    // ── Peers ───────────────────────────────────────────────────────────────
    function cell(text, className = '') {
        const td = document.createElement('td');
        if (className) td.className = className;
        td.textContent = text;
        return td;
    }

    function tagCell(label, tone) {
        const td = document.createElement('td');
        const tag = document.createElement('span');
        tag.className = `vp-tag${tone ? ` ${tone}` : ''}`;
        tag.textContent = label;
        td.append(tag);
        return td;
    }

    function rowButton(label, attribute, peerId, tone = '') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `vp-btn small${tone ? ` ${tone}` : ''}`;
        button.textContent = label;
        button.dataset[attribute] = peerId;
        button.dataset.testid = `vp-${attribute}-${peerId}`;
        return button;
    }

    function renderPeers() {
        const rows = sortPeers(peers(), state.peersSort);
        // Keep aria-sort on the headers in sync with the sort state.
        if (peersHead) {
            peersHead.querySelectorAll('th[data-testid]').forEach((th) => {
                const key = th.dataset.testid.replace(/^vp-peers-th-/, '');
                const active = state.peersSort.key === key;
                th.setAttribute('aria-sort', active ? (state.peersSort.dir === 1 ? 'ascending' : 'descending') : 'none');
            });
        }
        peersEmpty.hidden = rows.length > 0;
        peersBody.replaceChildren();
        for (const peer of rows) {
            const live = peer.live || {};
            const tr = document.createElement('tr');
            tr.dataset.testid = `vp-peer-${peer.id}`;
            const nameCell = cell(peer.name);
            if (peer.preshared) {
                const psk = document.createElement('span');
                psk.className = 'vp-tag';
                psk.title = 'Preshared key';
                psk.textContent = 'psk';
                nameCell.append(' ', psk);
            }
            tr.append(nameCell, cell(peer.address, 'vp-mono'));
            tr.append(peer.mode === 'full' ? tagCell('full', 'is-info') : tagCell('split', ''));
            if (live.online) {
                tr.append(tagCell('online', 'is-ok'));
            } else if (live.last_handshake) {
                tr.append(tagCell(ago(Math.round(Date.now() / 1000 - live.last_handshake)), 'is-warn'));
            } else {
                tr.append(tagCell('never', ''));
            }
            tr.append(cell(`${bytes(live.rx)} ↓ · ${bytes(live.tx)} ↑`, 'num'));
            const actions = document.createElement('td');
            actions.className = 'actions';
            actions.append(
                rowButton('Config', 'config', peer.id),
                ' ',
                rowButton('Edit', 'edit', peer.id),
                ' ',
                rowButton('Delete', 'delete', peer.id, 'danger'),
            );
            tr.append(actions);
            peersBody.append(tr);
        }
    }

    function openForm(peer) {
        state.editingId = peer ? peer.id : '';
        formTitle.textContent = peer ? `Edit ${peer.name}` : 'New peer';
        formSub.textContent = peer
            ? 'Changing the mode or the DNS only alters the client configuration; download it again afterwards.'
            : 'Keys are generated on the NAS; the configuration is shown once and can be downloaded again later.';
        form.elements.name.value = peer ? peer.name : '';
        form.elements.mode.value = peer ? peer.mode : 'split';
        form.elements.dns.value = peer ? (peer.dns || []).join(', ') : '';
        form.elements.address.value = '';
        form.elements.address.disabled = !!peer;
        form.elements.psk.checked = peer ? !!peer.preshared : true;
        formError.hidden = true;
        formPanel.hidden = false;
        form.elements.name.focus();
    }

    function closeForm() {
        state.editingId = '';
        formPanel.hidden = true;
    }

    async function savePeer(event) {
        event.preventDefault();
        if (state.busy) return;
        const payload = {
            name: form.elements.name.value.trim(),
            mode: form.elements.mode.value,
            dns: form.elements.dns.value.trim(),
            psk: form.elements.psk.checked,
        };
        if (!payload.name) {
            formError.hidden = false;
            formError.textContent = 'A peer needs a name.';
            return;
        }
        if (!state.editingId && form.elements.address.value.trim()) {
            payload.address = form.elements.address.value.trim();
        }
        state.busy = true;
        formError.hidden = true;
        try {
            if (state.editingId) {
                await call('/api/peers/update', { ...payload, id: state.editingId });
                notify('Peer updated', 'success');
                closeForm();
            } else {
                const result = await call('/api/peers', payload);
                notify(`Peer ${payload.name} created`, 'success');
                closeForm();
                if (result && result.config) {
                    showConfig({ name: payload.name, filename: `${payload.name}.conf`, config: result.config });
                }
            }
            await refresh();
        } catch (err) {
            formError.hidden = false;
            formError.textContent = proxyError(err);
        } finally {
            state.busy = false;
        }
    }

    function showConfig(payload) {
        state.config = payload;
        configTitle.textContent = `${payload.name} configuration`;
        configOut.textContent = payload.config;
        configPanel.hidden = false;
        configPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async function openConfig(peerId) {
        try {
            const payload = await call('/api/peers/config', { id: peerId });
            showConfig(payload);
        } catch (err) {
            notify(proxyError(err), 'error');
        }
    }

    async function downloadConfig() {
        if (!state.config) return;
        const blob = new Blob([state.config.config], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = state.config.filename || 'peer.conf';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    async function copyConfig() {
        if (!state.config) return;
        try {
            await navigator.clipboard.writeText(state.config.config);
            notify('Configuration copied', 'success');
        } catch {
            notify('Copy failed — use Download instead', 'error');
        }
    }

    async function deletePeer(peer) {
        const confirmed = ctx.modal && typeof ctx.modal.confirm === 'function'
            ? await ctx.modal.confirm({
                title: `Delete ${peer.name}?`,
                message: 'Its key is removed from the tunnel immediately and the configuration stops working.',
                confirmLabel: 'Delete peer',
            })
            : window.confirm(`Delete ${peer.name}?`);
        if (!confirmed) return;
        try {
            await call('/api/peers/delete', { id: peer.id });
            notify('Peer deleted', 'success');
            await refresh();
        } catch (err) {
            notify(proxyError(err), 'error');
        }
    }

    // ── Settings & diagnostics ──────────────────────────────────────────────
    function renderSettings() {
        const settings = data().settings;
        if (!settings) return;
        if (document.activeElement && settingsForm.contains(document.activeElement)) {
            // Never overwrite a field the operator is typing in.
        } else {
            settingsForm.elements.endpoint_host.value = settings.endpoint_host || '';
            settingsForm.elements.vpn_type.value = settings.vpn_type || 'wireguard';
            settingsForm.elements.wg_port.value = settings.wg_port || 51820;
            settingsForm.elements.lan_subnet.value = settings.lan_subnet || '';
            settingsForm.elements.mtu.value = settings.mtu || 1420;
            settingsForm.elements.dns_full.value = (settings.dns_full || []).join(', ');
            settingsForm.elements.dns_split.value = (settings.dns_split || []).join(', ');
        }
        $('[data-fact-subnet]').textContent = settings.wg_subnet || '—';
        const network = String(settings.wg_subnet || '').split('/')[0];
        const parts = network.split('.').map(Number);
        const serverAddress = parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3] + 1}` : '—';
        $('[data-fact-server]').textContent = serverAddress;
        $('[data-fact-port]').textContent = String(data().server ? data().server.listen_port : settings.wg_port);
        $('[data-fact-key]').textContent = (data().server && data().server.public_key) || 'not written yet';
    }

    function renderDiagnostics(logs) {
        const watcher = data().watcher || {};
        $('[data-fact-watcher]').textContent = watcher.alive ? 'running' : 'not running';
        $('[data-fact-last-apply]').textContent = watcher.last_apply || '—';
        $('[data-fact-age]').textContent = watcher.age_seconds === null || watcher.age_seconds === undefined
            ? 'no status yet'
            : `${watcher.age_seconds}s`;
        $('[data-fact-port2]').textContent = String(data().server ? data().server.listen_port : '—');
        if (logs) {
            applyOut.textContent = (logs.apply || []).join('\n') || 'No entries yet.';
            dumpOut.textContent = (logs.status || []).join('\n') || 'No dump yet.';
        }
    }

    async function saveSettings(event) {
        event.preventDefault();
        if (state.busy) return;
        state.busy = true;
        settingsError.hidden = true;
        const payload = {
            endpoint_host: settingsForm.elements.endpoint_host.value.trim(),
            vpn_type: settingsForm.elements.vpn_type.value,
            wg_port: settingsForm.elements.wg_port.value.trim(),
            lan_subnet: settingsForm.elements.lan_subnet.value.trim(),
            mtu: settingsForm.elements.mtu.value.trim(),
            dns_full: settingsForm.elements.dns_full.value.trim(),
            dns_split: settingsForm.elements.dns_split.value.trim(),
        };
        try {
            await call('/api/settings', payload);
            notify('Settings saved', 'success');
            await refresh();
            setStatus('Saved. Peers picked up the new defaults; download their configurations again to apply them.');
        } catch (err) {
            settingsError.hidden = false;
            settingsError.textContent = proxyError(err);
        } finally {
            state.busy = false;
        }
    }

    async function loadLogs() {
        try {
            const logs = await call(`/api/logs?limit=${state.logLimit}`);
            renderDiagnostics(logs);
        } catch (err) {
            notify(proxyError(err), 'error');
        }
    }

    // ── Restart ─────────────────────────────────────────────────────────────
    async function restartTunnel() {
        const endpoint = `/api/packages/${encodeURIComponent((ctx.pkg && ctx.pkg.id) || 'ethos-vpn')}/action`;
        let task = null;
        try {
            if (ctx.progress && typeof ctx.progress.startTask === 'function') {
                task = ctx.progress.startTask({ title: 'Restarting the VPN tunnel', detail: 'Recreating the WireGuard container' });
            }
            await ctx.apiJsonFetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'restart' }),
            });
            if (task) task.update({ detail: 'Waiting for the tunnel to come back' });
            setStatus('Restart requested. The tunnel reconnects in a few seconds.');
            notify('VPN tunnel restarting', 'info');
            setTimeout(() => { refresh(); loadLogs(); }, 4000);
            if (task) task.finish({ detail: 'Container recreated' });
        } catch (err) {
            if (task) task.finish({ error: proxyError(err) });
            notify(proxyError(err), 'error');
        }
    }

    // ── Wiring ──────────────────────────────────────────────────────────────
    async function refresh() {
        try {
            state.data = await call('/api/state');
            renderChrome();
            renderOverview();
            renderPeers();
            renderSettings();
            if (state.tab === 'diagnostics') renderDiagnostics();
            if (!watcherOk()) {
                setStatus('The watcher is not reporting yet.', 'warn');
            } else {
                setStatus('');
            }
        } catch (err) {
            state.data = null;
            renderChrome();
            healthEl.className = 'vp-pill offline';
            healthEl.textContent = 'Service unreachable';
            setStatus(proxyError(err), 'error');
            showNotice('The package service is not answering. If it was just installed, give it a few seconds.', 'error');
        }
    }

    function switchTab(tab) {
        state.tab = tab;
        if (tab === 'diagnostics') loadLogs();
        renderTabs();
    }

    root.querySelectorAll('.vp-nav-item').forEach((button) => {
        button.addEventListener('click', () => switchTab(button.dataset.tab));
    });

    root.addEventListener('click', (event) => {
        const target = event.target.closest('[data-action], [data-config], [data-edit], [data-delete]');
        if (!target) return;
        if (target.dataset.config) return void openConfig(target.dataset.config);
        if (target.dataset.edit) {
            const peer = peers().find((item) => item.id === target.dataset.edit);
            if (peer) openForm(peer);
            return;
        }
        if (target.dataset.delete) {
            const peer = peers().find((item) => item.id === target.dataset.delete);
            if (peer) deletePeer(peer);
            return;
        }
        switch (target.dataset.action) {
            case 'add-peer':
                switchTab('peers');
                openForm(null);
                break;
            case 'cancel-form':
                closeForm();
                break;
            case 'close-config':
                configPanel.hidden = true;
                state.config = null;
                break;
            case 'download-config':
                downloadConfig();
                break;
            case 'copy-config':
                copyConfig();
                break;
            case 'restart':
                restartTunnel();
                break;
            case 'diagnostics':
                switchTab('diagnostics');
                break;
            case 'reload-logs':
                loadLogs();
                break;
            case 'table-sort': {
                // package-ui table sorting standard (#193/#202): same key
                // toggles direction, a new key starts ascending.
                const key = target.dataset.sort;
                if (state.peersSort.key === key) state.peersSort.dir *= -1;
                else { state.peersSort.key = key; state.peersSort.dir = 1; }
                renderPeers();
                break;
            }
            default:
                break;
        }
    });

    form.addEventListener('submit', savePeer);
    settingsForm.addEventListener('submit', saveSettings);

    renderTabs();
    refresh();
    const timer = setInterval(refresh, 10000);
    // The window unmounts with its DOM; stopping the poll keeps a closed window quiet.
    const observer = new MutationObserver(() => {
        if (!root.isConnected) {
            clearInterval(timer);
            observer.disconnect();
        }
    });
    observer.observe(container, { childList: true });
}
