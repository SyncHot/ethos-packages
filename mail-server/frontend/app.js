// EthOS native package UI — EthOS Mail Server
// Contract: export function render(container, ctx). The mail engine lives in
// the docker-mailserver container; this module only reads the package's own
// read-only directory API through ctx.proxy (EthOS forwards it to
// 127.0.0.1:8097 with the caller's JWT — same pattern as vmm).
//
// Visual contract: same shell as EthOS AntiVirus / Backup Manager / VMM —
// 218 px rail, tokens from the package-theme skill, panels, summary tiles,
// tables, tags. Light + dark.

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
.ms-btn.primary { background: var(--ms-accent); border-color: var(--ms-accent); color: #fff; }
:root.dark .ms-btn.primary { color: #08111d; }
.ms-btn.primary:hover { filter: brightness(1.08); }
.ms-btn.small { padding: 4px 9px; font-size: 10px; }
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
@media (max-width: 780px) {
    .ms-root { flex-direction: column; }
    .ms-side { width: auto; flex-direction: row; align-items: center; border-right: none; border-bottom: 1px solid var(--ms-border); padding: 12px 14px; gap: 10px; }
    .ms-nav { flex-direction: row; }
    .ms-side-note { display: none; }
    .ms-side-foot { margin-top: 0; margin-left: auto; }
    .ms-main { padding: 16px 14px 24px; }
    .ms-summary { grid-template-columns: 1fr 1fr; }
}
`;

function esc(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

export function render(container, ctx) {
    const state = {
        view: 'overview',
        config: null,
        mailboxes: [],
        status: 'starting',
        note: 'Connecting to the mail directory service…',
        error: '',
    };

    const style = document.createElement('style');
    style.textContent = STYLE;

    const root = document.createElement('div');
    root.className = 'ms-root';
    root.innerHTML = `
        <aside class="ms-side">
            <div class="ms-brand">
                <span class="ms-brand-icon" aria-hidden="true">✉️</span>
                <div><strong>EthOS Mail Server</strong><small>EthOS package · v1.0.0</small></div>
            </div>
            <nav class="ms-nav" aria-label="Mail Server sections">
                <button class="ms-nav-item is-active" type="button" data-view="overview" data-testid="ms-nav-overview">Overview</button>
                <button class="ms-nav-item" type="button" data-view="mailboxes" data-testid="ms-nav-mailboxes">Mailboxes</button>
            </nav>
            <div class="ms-side-foot">
                <span class="ms-pill starting" role="status" aria-live="polite" data-testid="ms-pill">Starting…</span>
                <span class="ms-side-note" data-testid="ms-side-note">Read-only view of the docker-mailserver instance.</span>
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
                <p class="ms-muted">Roundcube runs on port ${esc(config.webmail_port ?? 8096)} of this NAS and signs in with a mailbox address and its password. The default certificate is self-signed until you point the server at your own domain — accept the browser warning or install a real certificate first.</p>
            </section>`;
        const webmailBtn = viewEl.querySelector('[data-action="open-webmail"]');
        if (webmailBtn) {
            webmailBtn.addEventListener('click', () => {
                // Port comes from the package's own read-only API; validate it
                // anyway so a tampered response can never steer the browser.
                const port = Number(config.webmail_port);
                const target = Number.isInteger(port) && port > 0 && port < 65536 ? port : 8096;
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
        const rows = state.mailboxes.map((item) => `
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
                        <thead><tr><th>Address</th><th>Domain</th></tr></thead>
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
                This window is read-only: it lists the accounts docker-mailserver already knows.
                Add, remove or change passwords with <code>setup email …</code> inside the
                <code>ethos-mail</code> container; the list refreshes on the next load.
            </div>`;
        const refreshBtn = viewEl.querySelector('[data-action="refresh"]');
        if (refreshBtn) refreshBtn.addEventListener('click', () => load());
    }

    function renderView() {
        if (state.view === 'mailboxes') renderMailboxes();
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
            const [config, mailboxes] = await Promise.all([api('api/config'), api('api/mailboxes')]);
            state.config = config || {};
            state.mailboxes = (config && Array.isArray(mailboxes?.mailboxes)) ? mailboxes.mailboxes : (mailboxes?.mailboxes || []);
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