// EthOS native package UI — EthOS VM Manager (vmm)
// Contract: export function render(container, ctx). Every API call goes through
// ctx.proxy(), so the control plane stays bound to the NAS loopback.
//
// The browser console is a separate, ticket-gated page: EthOS's proxy forwards
// only GET/POST, so the noVNC WebSocket cannot travel through it. Docker maps the
// container's port 8094 to a free host port and the window discovers that port
// through /api/containers, so the package never squats a fixed host port.

/* #174 — window-width responsiveness: the package renders as a blob module
   inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
   layout must key on the WINDOW width, not the browser viewport. render()
   declares the mount element as a named inline-size container (`vmm-window`);
   the width breakpoint is a @container query. The height breakpoint stays
   @media — landscape phones (812×375) are fullscreen, where viewport ≈ window.
   One ruleset feeds both at-rules (no duplication). Pattern: backup-manager
   #170 (`bm-window`), documented in skill package-ui. */
const COMPACT_RULES = `
    .vmm-root { flex-direction: column; }
    .vmm-side {
        width: auto; flex: none; flex-direction: row; align-items: center; gap: 10px;
        padding: 10px 12px; overflow-x: auto; border-right: 0;
        border-bottom: 1px solid var(--vmm-border);
    }
    .vmm-brand small, .vmm-note { display: none; }
    .vmm-nav { flex-direction: row; gap: 6px; }
    .vmm-side-foot { margin-top: 0; flex-direction: row; align-items: center; }
    .vmm-two, .vmm-specs { grid-template-columns: 1fr; }
    .vmm-body { padding: 0 12px 16px; }
    .vmm-header { padding: 12px 12px 8px; }
`;

const STYLE = `
.vmm-root {
    color-scheme: light;
    --vmm-bg: #eef2f7;
    --vmm-side: rgba(255, 255, 255, 0.88);
    --vmm-panel: #ffffff;
    --vmm-surface: #f4f5f7;
    --vmm-border: #e3e5e8;
    --vmm-text: #1f2430;
    --vmm-muted: #5b6472;
    --vmm-accent: #2563eb;
    --vmm-accent-soft: rgba(37, 99, 235, 0.10);
    --vmm-green: #15803d;
    --vmm-green-soft: rgba(21, 128, 61, 0.12);
    --vmm-red: #b91c1c;
    --vmm-red-soft: rgba(185, 28, 28, 0.08);
    --vmm-amber: #b45309;
    --vmm-amber-soft: rgba(180, 83, 9, 0.10);
    --vmm-hover: rgba(15, 23, 42, 0.06);
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--vmm-bg);
    color: var(--vmm-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .vmm-root {
    color-scheme: dark;
    --vmm-bg: #08111d;
    --vmm-side: rgba(2, 6, 23, 0.55);
    --vmm-panel: rgba(148, 163, 184, 0.07);
    --vmm-surface: rgba(15, 23, 42, 0.45);
    --vmm-border: rgba(148, 163, 184, 0.22);
    --vmm-text: #e2e8f0;
    --vmm-muted: #94a3b8;
    --vmm-accent: #38bdf8;
    --vmm-accent-soft: rgba(56, 189, 248, 0.14);
    --vmm-green: #4ade80;
    --vmm-green-soft: rgba(74, 222, 128, 0.14);
    --vmm-red: #f87171;
    --vmm-red-soft: rgba(248, 113, 113, 0.14);
    --vmm-amber: #fbbf24;
    --vmm-amber-soft: rgba(251, 191, 36, 0.14);
    --vmm-hover: rgba(148, 163, 184, 0.14);
}
.vmm-root * { box-sizing: border-box; }
/* the hidden attribute must win over the panel/console display rules below */
.vmm-root [hidden] { display: none !important; }
/* Typed keyboard focus ring (#189): --vmm-accent is defined in both theme blocks. */
.vmm-root :focus-visible { outline: 2px solid var(--vmm-accent); outline-offset: 2px; }
.vmm-side {
    width: 218px; flex: 0 0 218px; padding: 20px 14px; border-right: 1px solid var(--vmm-border);
    background: var(--vmm-side); display: flex; flex-direction: column; gap: 16px; overflow-y: auto;
}
.vmm-brand { display: flex; gap: 10px; align-items: center; padding: 0 4px; }
.vmm-brand .glyph {
    width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center;
    background: var(--vmm-accent-soft); font-size: 17px;
}
.vmm-brand strong { display: block; font-size: 13px; }
.vmm-brand small { color: var(--vmm-muted); font-size: 11px; }
.vmm-nav { display: flex; flex-direction: column; gap: 4px; }
.vmm-nav button {
    text-align: left; border: 0; background: transparent; color: var(--vmm-text);
    padding: 8px 10px; border-radius: 8px; font-size: 13px; cursor: pointer;
}
.vmm-nav button:hover { background: var(--vmm-hover); }
.vmm-nav button.is-active { background: var(--vmm-accent-soft); color: var(--vmm-accent); font-weight: 600; }
.vmm-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; }
.vmm-note { font-size: 11px; color: var(--vmm-muted); line-height: 1.45; }
.vmm-main { flex: 1; min-width: 0; position: relative; display: flex; flex-direction: column; overflow: hidden; }
.vmm-header { padding: 16px 20px 10px; display: flex; align-items: flex-start; gap: 12px; }
.vmm-header h1 { margin: 0; font-size: 17px; }
.vmm-header p { margin: 4px 0 0; font-size: 12px; color: var(--vmm-muted); }
.vmm-body { flex: 1; overflow: auto; padding: 0 20px 20px; display: flex; flex-direction: column; gap: 12px; }
.vmm-panel { background: var(--vmm-panel); border: 1px solid var(--vmm-border); border-radius: 12px; padding: 14px; }
.vmm-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.vmm-toolbar h2 { margin: 0; font-size: 14px; }
.vmm-toolbar p { margin: 3px 0 0; font-size: 12px; color: var(--vmm-muted); }
.vmm-btn {
    border: 1px solid var(--vmm-border); background: var(--vmm-surface); color: var(--vmm-text);
    border-radius: 8px; padding: 6px 12px; font-size: 12px; cursor: pointer;
}
.vmm-btn:hover { background: var(--vmm-hover); }
.vmm-btn.primary { background: var(--vmm-accent); border-color: var(--vmm-accent); color: inherit; }
:root.dark .vmm-btn.primary { color: inherit; }
.vmm-btn.danger { color: var(--vmm-red); border-color: var(--vmm-red-soft); }
.vmm-btn:disabled { opacity: .5; cursor: not-allowed; }
.vmm-pill {
    display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px;
    font-size: 11px; background: var(--vmm-surface); border: 1px solid var(--vmm-border);
}
.vmm-pill.running { color: var(--vmm-green); background: var(--vmm-green-soft); border-color: transparent; }
.vmm-pill.starting { color: var(--vmm-amber); background: var(--vmm-amber-soft); border-color: transparent; }
.vmm-pill.stopped { color: var(--vmm-muted); }
.vmm-pill.paused { color: var(--vmm-amber); background: var(--vmm-amber-soft); border-color: transparent; }
.vmm-pill.error { color: var(--vmm-red); background: var(--vmm-red-soft); border-color: transparent; }
.vmm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
.vmm-card { border: 1px solid var(--vmm-border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.vmm-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.vmm-card-head strong { font-size: 13px; }
.vmm-specs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; font-size: 12px; }
.vmm-specs span { color: var(--vmm-muted); }
.vmm-specs strong { font-weight: 600; }
.vmm-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.vmm-empty { font-size: 12px; color: var(--vmm-muted); padding: 12px; text-align: center; }
.vmm-field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
.vmm-field label { font-size: 12px; font-weight: 600; }
.vmm-field small { font-size: 11px; color: var(--vmm-muted); }
.vmm-row { display: flex; gap: 8px; align-items: center; }
.vmm-input {
    width: 100%; padding: 7px 9px; border-radius: 8px; font-size: 12px;
    border: 1px solid var(--vmm-border); background: var(--vmm-surface); color: var(--vmm-text);
}
.vmm-two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.vmm-check { display: flex; gap: 8px; align-items: flex-start; font-size: 12px; margin-bottom: 10px; }
.vmm-check small { display: block; color: var(--vmm-muted); }
.vmm-status { font-size: 12px; margin: 6px 0 0; min-height: 16px; }
.vmm-status.error { color: var(--vmm-red); }
.vmm-status.ok { color: var(--vmm-green); }
.vmm-console { position: absolute; inset: 0; background: var(--vmm-bg); display: flex; flex-direction: column; z-index: 5; }
.vmm-console-bar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--vmm-border); }
.vmm-console-bar strong { font-size: 13px; }
.vmm-console iframe { flex: 1; border: 0; width: 100%; background: var(--vmm-bg); }
.vmm-list { display: flex; flex-direction: column; gap: 2px; max-height: 260px; overflow: auto; }
.vmm-list button {
    text-align: left; border: 0; background: transparent; color: var(--vmm-text);
    padding: 6px 8px; border-radius: 6px; font-size: 12px; cursor: pointer;
}
.vmm-list button:hover { background: var(--vmm-hover); }
.vmm-list .dir { color: var(--vmm-accent); }
.vmm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
.vmm-defs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.vmm-defs div span { display: block; font-size: 11px; color: var(--vmm-muted); }
.vmm-defs div strong { font-size: 13px; }

/* #174: narrow WINDOW (not viewport) → horizontal strip; short viewport
   (landscape phone, fullscreen) → same compact layout via @media. */
@container vmm-window (max-width: 780px) {${COMPACT_RULES}}
@media (max-height: 500px) {${COMPACT_RULES}}
`;

const VIEWS = {
    machines: ['Machines', 'Virtual machines on this NAS. Disks are qcow2 files on your own shares.'],
    storage: ['Storage', 'Image files the manager can boot from. Copy an ISO to a share first, then pick it here.'],
    host: ['Host', 'What the engine sees: hardware acceleration, CPU, memory and free space.'],
};

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
}

/**
 * "Reach the guest" links for forwarded ports.
 *
 * A VM runs behind QEMU user networking: without a forward nothing on the NAS
 * can open its web UI. The engine pairs each guest port with a container port
 * that compose publishes 1:1, so the address is simply <this NAS>:<host port>.
 */
function forwardLinks(vm) {
    const forwards = Array.isArray(vm.forwards) ? vm.forwards : [];
    if (!forwards.length) return '';
    const host = location.hostname;
    const links = forwards.map((item) => {
        const url = `http://${host}:${item.host}/`;
        return `<a class="vmm-btn" href="${esc(url)}" target="_blank" rel="noopener">`
            + `:${esc(item.host)} → guest ${esc(item.guest)}</a>`;
    }).join('');
    return `<div class="vmm-row" data-forwards>${links}</div>`;
}

function gb(bytes) {
    if (!bytes) return '—';
    return `${(bytes / (1024 ** 3)).toFixed(bytes > 1024 ** 3 ? 1 : 0)} GB`;
}

export function render(container, ctx) {
    container.replaceChildren();
    // #174: declare the mount element as the sizing context — a named
    // inline-size container the shell's @container rules key on (window
    // width), because @media answers to the browser viewport instead.
    container.style.containerType = 'inline-size';
    container.style.containerName = 'vmm-window';

    const style = document.createElement('style');
    style.textContent = STYLE;
    const root = document.createElement('div');
    root.className = 'vmm-root';
    root.innerHTML = `
        <aside class="vmm-side">
            <div class="vmm-brand">
                <span class="glyph" aria-hidden="true">🖥️</span>
                <div><strong>VM Manager</strong><small data-version>EthOS package</small></div>
            </div>
            <nav class="vmm-nav" aria-label="VM Manager sections">
                <button class="is-active" type="button" data-tab="machines">Machines</button>
                <button type="button" data-tab="storage">Storage</button>
                <button type="button" data-tab="host">Host</button>
            </nav>
            <div class="vmm-side-foot">
                <span class="vmm-pill" data-health role="status" aria-live="polite">Connecting…</span>
                <span class="vmm-note" data-accel-note></span>
            </div>
        </aside>
        <main class="vmm-main">
            <header class="vmm-header">
                <div>
                    <h1 data-page-title>Machines</h1>
                    <p data-page-sub></p>
                    <p class="vmm-status" role="status" aria-live="polite" data-status></p>
                </div>
            </header>
            <div class="vmm-body">
                <section data-panel="machines">
                    <div class="vmm-panel">
                        <div class="vmm-toolbar">
                            <div>
                                <h2>Virtual machines</h2>
                                <p data-machines-sub>Reading the engine…</p>
                            </div>
                            <button class="vmm-btn primary" type="button" data-action="toggle-form">+ New machine</button>
                        </div>
                        <div data-machines></div>
                    </div>
                    <div class="vmm-panel" data-form-panel hidden style="margin-top:12px;">
                        <div class="vmm-toolbar">
                            <div><h2 data-form-title>New machine</h2><p data-form-hint>The disk is created on the share you pick.</p></div>
                        </div>
                        <form data-create-form>
                            <div class="vmm-two">
                                <div class="vmm-field">
                                    <label for="vmm-name">Name</label>
                                    <input class="vmm-input" id="vmm-name" name="name" placeholder="Windows 11" maxlength="60" required>
                                </div>
                                <div class="vmm-field" data-install-field>
                                    <label for="vmm-disk">Disk size (GB)</label>
                                    <input class="vmm-input" id="vmm-disk" name="disk_gb" type="number" min="1" max="4096" value="40">
                                </div>
                            </div>
                            <div class="vmm-two">
                                <div class="vmm-field">
                                    <label for="vmm-cpu">vCPU</label>
                                    <input class="vmm-input" id="vmm-cpu" name="vcpu" type="number" min="1" max="16" value="2">
                                </div>
                                <div class="vmm-field">
                                    <label for="vmm-ram">Memory (MB)</label>
                                    <input class="vmm-input" id="vmm-ram" name="memory_mb" type="number" min="128" step="128" value="2048">
                                </div>
                            </div>
                            <div class="vmm-field" data-install-field>
                                <label for="vmm-root">Storage location</label>
                                <div class="vmm-row">
                                    <input class="vmm-input" id="vmm-root" name="root" placeholder="/vmhost/mnt/..." spellcheck="false">
                                    <button class="vmm-btn" type="button" data-action="pick-root">Browse…</button>
                                </div>
                                <small>An <code>ethos-vm/</code> folder is created inside it.</small>
                            </div>
                            <div class="vmm-field" data-install-field>
                                <label for="vmm-iso">Installer ISO or system image (optional)</label>
                                <div class="vmm-row">
                                    <select class="vmm-input" id="vmm-iso" name="iso"><option value="">None (boot the disk)</option></select>
                                    <button class="vmm-btn" type="button" data-action="pick-iso">Find ISOs…</button>
                                </div>
                                <small data-iso-hint>Pick a folder to list .iso installers or .img/.img.xz/.qcow2 images, or paste a path.</small>
                            </div>
                            <div class="vmm-two">
                                <div class="vmm-field" data-install-field>
                                    <label for="vmm-firmware">Firmware</label>
                                    <select class="vmm-input" id="vmm-firmware" name="firmware">
                                        <option value="bios">Legacy BIOS</option>
                                        <option value="uefi">UEFI</option>
                                    </select>
                                </div>
                                <div class="vmm-check" style="margin-top:22px;">
                                    <input type="checkbox" name="autostart" checked id="vmm-autostart">
                                    <label for="vmm-autostart">Start with EthOS<small>Also restarts after an update.</small></label>
                                </div>
                            </div>
                            <div class="vmm-field">
                                <label for="vmm-forwards">Forward guest ports (optional)</label>
                                <input class="vmm-input" id="vmm-forwards" name="guest_ports"
                                       placeholder="9000" spellcheck="false" inputmode="numeric">
                                <small data-forwards-hint>Comma separated. The guest sits behind its own NAT, so this is how you reach its web UI: port 9000 of an EthOS OS image becomes <code>http://this-nas:18190</code>.</small>
                            </div>
                            <p class="vmm-status" data-form-error role="alert"></p>
                            <div class="vmm-actions">
                                <button class="vmm-btn" type="button" data-action="toggle-form">Cancel</button>
                                <button class="vmm-btn primary" type="submit" data-form-submit>Create machine</button>
                            </div>
                        </form>
                    </div>
                </section>

                <section data-panel="storage" hidden>
                    <div class="vmm-panel">
                        <div class="vmm-toolbar">
                            <div><h2>Folder</h2><p data-storage-path>/vmhost</p></div>
                            <div class="vmm-row">
                                <button class="vmm-btn" type="button" data-action="storage-up">Up</button>
                                <button class="vmm-btn" type="button" data-action="storage-pick">Browse…</button>
                            </div>
                        </div>
                        <div class="vmm-list" data-storage-list></div>
                    </div>
                </section>

                <section data-panel="host" hidden>
                    <div class="vmm-panel">
                        <div class="vmm-toolbar">
                            <div><h2>Engine</h2><p>Hardware acceleration, resources and version.</p></div>
                            <button class="vmm-btn" type="button" data-action="refresh">Refresh</button>
                        </div>
                        <div class="vmm-defs" data-host-defs></div>
                    </div>
                </section>
            </div>
            <div class="vmm-console" data-console hidden>
                <div class="vmm-console-bar">
                    <strong data-console-title>Console</strong>
                    <span class="vmm-note" data-console-note></span>
                    <span style="flex:1"></span>
                    <a class="vmm-btn" data-console-link target="_blank" rel="noopener" hidden>Open in a tab</a>
                    <button class="vmm-btn" type="button" data-action="close-console">Close</button>
                </div>
                <iframe data-console-frame title="Virtual machine console" allow="clipboard-read; clipboard-write"></iframe>
            </div>
        </main>`;
    container.append(style, root);

    const $ = (selector) => root.querySelector(selector);
    const $$ = (selector) => [...root.querySelectorAll(selector)];
    const statusEl = $('[data-status]');
    const healthEl = $('[data-health]');
    const machinesEl = $('[data-machines]');
    const formPanel = $('[data-form-panel]');
    const formError = $('[data-form-error]');
    const consoleEl = $('[data-console]');
    const consoleFrame = $('[data-console-frame]');

    // ── console ticket watcher (#92) ────────────────────────────────────────
    /* The console URL carries a signed two-minute ticket. Once it expires the
     * frame can no longer (re)connect: a guest reboot plus the noVNC reconnect,
     * or simply an old link, ends in a black frame with no explanation. The
     * frame is cross-origin so the window cannot see inside it; instead it
     * watches what it owns — the ticket lifetime, load events and network
     * errors — and turns each into an actionable note instead of a dead frame. */
    let consoleSession = null; // { vmId, name, exp } while a console is open
    let consoleExpiryTimer = 0;

    function consoleNote(text) {
        const note = $('[data-console-note]');
        if (note) note.textContent = text || '';
    }

    function clearConsoleWatchers() {
        if (consoleExpiryTimer) { clearTimeout(consoleExpiryTimer); consoleExpiryTimer = 0; }
        consoleSession = null;
    }

    function watchConsoleTicket(vmId, name, exp) {
        clearConsoleWatchers();
        consoleSession = { vmId, name, exp: Number(exp) || 0 };
        if (!consoleSession.exp) return;
        // A small grace keeps the note from firing a moment before the server
        // actually rejects the ticket (client/server clock skew).
        const delayMs = Math.max(0, consoleSession.exp * 1000 - Date.now()) + 2000;
        consoleExpiryTimer = setTimeout(() => {
            consoleExpiryTimer = 0;
            if (!consoleSession || consoleEl.hidden) return;
            if (!document.body.contains(root)) { clearConsoleWatchers(); return; }
            consoleNote('Console link expired — press Console again to reconnect.');
        }, delayMs);
    }

    consoleFrame.addEventListener('error', () => {
        // Network-level failure (container restarted, port republished): the
        // frame never loaded at all.
        if (!consoleSession || consoleEl.hidden) return;
        consoleNote('Cannot reach the console — press Console again.');
    });

    consoleFrame.addEventListener('load', () => {
        if (!consoleSession || consoleEl.hidden) return;
        if (consoleSession.exp && Date.now() >= consoleSession.exp * 1000) {
            // The server answered the expired ticket with its "link has
            // expired" page — the frame looks alive but is dead.
            consoleNote('Console link expired — press Console again to reconnect.');
        } else {
            consoleNote(''); // fresh ticket loaded cleanly: drop any stale warning
        }
    });

    const state = {
        tab: 'machines',
        host: null,
        vms: [],
        health: null,
        storagePath: '/vmhost',
        busy: '',
        timer: 0,
        // vm id being edited in the form ('' = create mode)
        editing: '',
    };

    // ── plumbing ────────────────────────────────────────────────────────────
    function notify(message, kind) {
        if (typeof ctx.notify === 'function') { ctx.notify(message, kind); return; }
        // docs/packages.md: ctx.notifications is the only allowed notification
        // surface — fall back to its toast so a message is never silently dropped.
        if (ctx.notifications && typeof ctx.notifications.toast === 'function') {
            ctx.notifications.toast(message, kind);
        }
    }

    /**
     * Confirmation for anything that throws data away. The core's unified modal
     * is the canonical dialog (packages must not hand-roll their own); older
     * cores fall back to window.confirm so a delete is never silent.
     */
    function confirmAction(title, message, okText = 'Delete') {
        if (ctx.modal && typeof ctx.modal.confirm === 'function') {
            return new Promise((resolve) => {
                try {
                    ctx.modal.confirm({
                        title,
                        message,
                        okText,
                        danger: true,
                        onConfirm: () => resolve(true),
                        onCancel: () => resolve(false),
                    });
                } catch (_) { resolve(window.confirm(`${title}\n\n${message}`)); }
            });
        }
        return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }

    /**
     * Report a failure through the unified Logs app (app="pkg:vmm") so API and
     * engine errors survive a window refresh instead of vanishing with the
     * inline status line. ctx.log is the native-package contract; ctx.logger
     * is the older alias.
     */
    function logFailure(what, err) {
        const detail = failure(err);
        if (typeof ctx.log === 'function') ctx.log('error', what, detail);
        else if (ctx.logger && typeof ctx.logger.error === 'function') ctx.logger.error(`${what}: ${detail}`);
    }

    function say(text, kind = '') {
        statusEl.textContent = text || '';
        statusEl.className = 'vmm-status' + (kind ? ` ${kind}` : '');
    }

    async function api(path, body, method = 'POST') {
        if (body === undefined) return ctx.proxy(path);
        return ctx.proxy(path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    }

    function failure(err) {
        return (err && (err.detail || err.message)) || 'Request failed';
    }

    // EthOS paths (/mnt/nas) become container paths (/vmhost/mnt/nas): the
    // package mounts the three share roots under /vmhost.
    function toContainerPath(path) {
        const text = String(path || '').trim();
        if (!text) return '';
        if (text.startsWith('/vmhost')) return text;
        return `/vmhost${text.startsWith('/') ? '' : '/'}${text}`;
    }

    function toEthosPath(path) {
        return String(path || '').replace(/^\/vmhost/, '') || '/';
    }

    async function pickFolder(options) {
        if (typeof ctx.pickFolder !== 'function') {
            const typed = window.prompt('Folder path (for example /mnt/nas)', state.storagePath);
            return typed ? toContainerPath(typed) : '';
        }
        const result = await ctx.pickFolder(options || {});
        const path = typeof result === 'string' ? result : (result && result.path);
        return path ? toContainerPath(path) : '';
    }

    // ── data ────────────────────────────────────────────────────────────────
    async function refresh(quiet) {
        try {
            const [health, host, vms] = await Promise.all([
                api('api/health'),
                api('api/host'),
                api('api/vms'),
            ]);
            state.health = health;
            state.host = host;
            state.vms = vms.items || [];
            if (!state.defaultsApplied) {
                state.defaultsApplied = true;
                state.storagePath = (host.roots || [])[0] || '/vmhost/mnt';
                const rootInput = $('#vmm-root');
                if (rootInput && !rootInput.value) rootInput.value = state.storagePath;
            }
            renderAll();
            if (!quiet) say('');
        } catch (err) {
            const health = String((err && (err.detail || err.message)) || '');
            // The first start installs QEMU and noVNC inside the container; until
            // the API listens, the EthOS proxy reports 503 / a reset connection.
            // That is a normal startup state, not a failure.
            const starting = /provisioning|starting|503|connection reset|connection refused|timed out|unavailable/i.test(health);
            healthEl.className = `vmm-pill ${starting ? 'starting' : 'error'}`;
            healthEl.textContent = starting ? 'Starting engine…' : 'Engine unavailable';
            if (starting) {
                say('The engine is starting. The first run installs QEMU and noVNC — this can take a few minutes; the window refreshes automatically.', '');
            } else {
                logFailure('VM Manager refresh failed', err);
                say(failure(err), 'error');
            }
        }
    }

    // ── render ──────────────────────────────────────────────────────────────
    function statusKind(vm) {
        if (vm.status === 'running') return 'running';
        if (vm.status === 'paused') return 'paused';
        if (vm.status === 'stopped') return 'stopped';
        return 'error';
    }

    function renderChrome() {
        $('[data-page-title]').textContent = VIEWS[state.tab][0];
        $('[data-page-sub]').textContent = VIEWS[state.tab][1];
        $$('[data-tab]').forEach((button) => {
            button.classList.toggle('is-active', button.dataset.tab === state.tab);
        });
        const version = (ctx && ctx.pkg && ctx.pkg.version) || '';
        $('[data-version]').textContent = version ? `v${version}` : 'EthOS package';

        const host = state.host || {};
        healthEl.className = `vmm-pill ${state.vms.length || state.health ? 'running' : 'stopped'}`;
        healthEl.textContent = host.kvm ? 'KVM ready' : 'Software emulation';
        const accelNote = $('[data-accel-note]');
        accelNote.textContent = host.kvm
            ? 'Hardware acceleration is active.'
            : 'No /dev/kvm — VMs run in slow software emulation.';
        $('[data-machines-sub]').textContent = state.vms.length
            ? `${state.vms.length} machine${state.vms.length === 1 ? '' : 's'}, ${state.vms.filter((vm) => vm.status === 'running').length} running.`
            : 'No machines yet. Create one from an ISO.';
    }

    function renderMachines() {
        if (!state.vms.length) {
            machinesEl.innerHTML = '<div class="vmm-empty">No virtual machines yet.</div>';
            return;
        }
        machinesEl.innerHTML = `<div class="vmm-grid">${state.vms.map((vm) => {
            const disk = (vm.disks || [])[0] || {};
            const running = vm.status === 'running';
            const paused = vm.status === 'paused';
            return `
            <div class="vmm-card" data-vm="${esc(vm.id)}">
                <div class="vmm-card-head">
                    <strong>${esc(vm.name)}</strong>
                    <span class="vmm-pill ${statusKind(vm)}">${esc(vm.status)}</span>
                </div>
                <div class="vmm-specs">
                    <div><span>vCPU</span><br><strong>${esc(vm.vcpu)}</strong></div>
                    <div><span>Memory</span><br><strong>${esc(vm.memory_mb)} MB</strong></div>
                    <div><span>Disk</span><br><strong>${esc(disk.size_gb || '—')} GB</strong></div>
                    <div><span>Firmware</span><br><strong>${esc(vm.firmware)}</strong></div>
                </div>
                ${forwardLinks(vm)}
                <div class="vmm-mono">${esc(vm.mac || '')}</div>
                <div class="vmm-actions">
                    <button class="vmm-btn" type="button" data-action="console" data-vm-id="${esc(vm.id)}"${running ? '' : ' disabled'}>Console</button>
                    <button class="vmm-btn" type="button" data-action="edit" data-vm-id="${esc(vm.id)}"${running ? ' disabled title="Stop the machine to change its resources or port forwards"' : ''}>Edit</button>
                    ${running || paused
                        ? `<button class="vmm-btn" type="button" data-action="shutdown" data-vm-id="${esc(vm.id)}">Shut down</button>
                           <button class="vmm-btn danger" type="button" data-action="stop" data-vm-id="${esc(vm.id)}">Force stop</button>`
                        : `<button class="vmm-btn primary" type="button" data-action="start" data-vm-id="${esc(vm.id)}">Start</button>`}
                    <button class="vmm-btn danger" type="button" data-action="delete" data-vm-id="${esc(vm.id)}">Delete</button>
                </div>
            </div>`;
        }).join('')}</div>`;
    }

    function renderHost() {
        const host = state.host || {};
        const rows = [
            ['Acceleration', host.kvm ? 'KVM' : 'TCG (software)'],
            ['CPU cores', host.cores || '—'],
            ['Memory', host.memory_mb ? `${host.memory_mb} MB` : '—'],
            ['Free space', host.disk_free_gb ? `${host.disk_free_gb} GB` : '—'],
            ['QEMU', host.qemu || 'provisioning…'],
            ['Machines', `${host.vm_count ?? 0} / ${host.max_vms ?? 0}`],
            ['Roots', (host.roots || []).map(toEthosPath).join(', ') || '—'],
        ];
        $('[data-host-defs]').innerHTML = rows
            .map(([label, value]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`)
            .join('');
    }

    function renderStorage(payload) {
        $('[data-storage-path]').textContent = payload.path;
        const entries = payload.entries || [];
        $('[data-storage-list]').innerHTML = entries.length
            ? entries.map((entry) => `<button type="button" class="${entry.dir ? 'dir' : ''}"
                data-entry="${esc(entry.path)}" data-dir="${entry.dir ? '1' : '0'}">
                ${entry.dir ? '📁' : '💿'} ${esc(entry.name)}${entry.dir ? '' : ` <span class="vmm-note">${gb(entry.size)}</span>`}
              </button>`).join('')
            : '<div class="vmm-empty">No images or folders here.</div>';
        $$('[data-entry]').forEach((button) => {
            button.addEventListener('click', () => {
                const path = button.dataset.entry;
                if (button.dataset.dir === '1') {
                    loadStorage(path);
                } else {
                    $('#vmm-iso').value = path;
                    $('[data-iso-hint]').textContent = `Selected: ${path}`;
                    say(`Image selected: ${path}`);
                    applyImageDefaults();
                }
            });
        });

        // Make the ISO dropdown reflect the folder that is on screen, so the
        // create form never needs a hand-typed path.
        const select = $('#vmm-iso');
        if (!select.dataset.wired) {
            select.dataset.wired = '1';
            select.addEventListener('change', applyImageDefaults);
        }
        // Installers (.iso) are mounted as CD-ROM; a bootable image (.img,
        // .img.xz, .qcow2) becomes the VM's disk — the EthOS OS release ships
        // the latter, so both have to show up here.
        const isos = entries.filter((entry) => !entry.dir &&
            (/\.(iso|img|qcow2|raw)$/i.test(entry.name) || /\.img\.(xz|gz)$/i.test(entry.name)));
        const current = select.value;
        select.innerHTML = '<option value="">None (boot the disk)</option>'
            + isos.map((entry) => `<option value="${esc(entry.path)}">${esc(entry.name)}</option>`).join('');
        if (isos.some((entry) => entry.path === current)) select.value = current;
        applyImageDefaults();
        $('[data-iso-hint]').textContent = isos.length
            ? `${isos.length} image${isos.length === 1 ? '' : 's'} in this folder.`
            : 'No .iso/.img files here — copy an installer ISO or a system image first.';
    }

    // A bootable .img/.qcow2 is almost always a UEFI system (the EthOS OS image
    // is), so pre-select UEFI and say why; an installer ISO keeps the user's
    // choice, since BIOS installs are still common there.
    function applyImageDefaults() {
        const select = $('#vmm-iso');
        const firmware = $('#vmm-firmware');
        if (!select || !firmware) return;
        const picked = String(select.value || '');
        if (!/\.iso$/i.test(picked) && /\.(img|qcow2|raw)$|\.img\.(xz|gz)$/i.test(picked)) {
            firmware.value = 'uefi';
            $('[data-iso-hint]').textContent =
                `System image: it becomes the disk. UEFI is pre-selected because this kind of image boots through EFI.`;
        }
    }

    function renderAll() {
        renderChrome();
        renderMachines();
        renderHost();
    }

    async function loadStorage(path) {
        try {
            const payload = await api(`api/storage/list?path=${encodeURIComponent(path)}`);
            state.storagePath = payload.path;
            renderStorage(payload);
        } catch (err) {
            logFailure('Storage listing failed', err);
            say(failure(err), 'error');
        }
    }

    // ── actions ─────────────────────────────────────────────────────────────
    async function act(vmId, action) {
        if (state.busy) return;
        state.busy = action;
        say(action === 'stop' ? 'Stopping…' : `${action}…`);
        try {
            const result = await api(`api/vms/${encodeURIComponent(vmId)}/action`, { action });
            notify(`${result.item.name}: ${result.item.status}`, 'success');
            await refresh(true);
            say('');
        } catch (err) {
            logFailure(`VM action '${action}' failed`, err);
            say(failure(err), 'error');
            notify(failure(err), 'error');
        } finally {
            state.busy = '';
        }
    }

    /**
     * Force stop cuts the power to a running guest — the classic way to
     * corrupt its filesystem — so it goes through the same danger dialog as
     * Delete (#90). Cancel leaves the VM running.
     */
    async function forceStop(vmId, name) {
        const ok = await confirmAction(
            `Force stop ${name}?`,
            'This cuts the power to the running virtual machine. Unsaved data in the guest will be lost and its filesystem can be corrupted.',
            'Force stop');
        if (!ok) return;
        await act(vmId, 'stop');
    }

    async function removeVm(vmId, name) {
        const ok = await confirmAction(
            `Delete ${name}?`,
            'The virtual machine and its disk file will be permanently removed from the share. This cannot be undone.');
        if (!ok) return;
        try {
            await ctx.proxy(`api/vms/${encodeURIComponent(vmId)}`, { method: 'DELETE' });
            notify(`${name} deleted`, 'success');
            await refresh(true);
        } catch (err) {
            logFailure('VM delete failed', err);
            say(failure(err), 'error');
        }
    }

    /**
     * Docker assigns the console host port (the manifest publishes only the
     * container port), so ask the core which host port currently maps to 8094.
     * `/api/containers` renders the mapping as "hostPort→containerPort/proto".
     *
     * Returns 0 when the mapping is not visible yet. Falling back to the
     * container port is never an option: 8094 only exists inside the package
     * container, so on the NAS that number belongs to whatever else listens
     * there (a reverse proxy, another service) and the "console" opens a dead
     * or foreign page. Better to say "not ready" than to hand out a wrong URL.
     */
    async function consoleHostPort() {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                // `ctx` is render()'s parameter — there is no `_ctx` in this
                // module. The old name threw a ReferenceError that the catch
                // swallowed, so the console silently kept the container port.
                const res = await ctx.apiFetch('/api/containers');
                if (res.ok) {
                    const data = await res.json();
                    const box = (data.containers || []).find(c => c.name === 'ethos-vmm');
                    for (const part of String(box?.ports || '').split(',')) {
                        const match = part.match(/(\d+)\s*→\s*8094(?:\/\w+)?/);
                        // A mapping whose host side is 8094 is the container
                        // port echoed back, not a published host port.
                        if (match && Number(match[1]) !== 8094) return Number(match[1]);
                    }
                }
            } catch (_) { /* Docker may still be republishing the port */ }
            // A package update recreates the container: the first listing right
            // after it can come back without ports.
            await new Promise(resolve => setTimeout(resolve, 700));
        }
        return 0;
    }

    async function openConsole(vmId, name) {
        try {
            const ticket = await api('api/console/ticket', { vm: vmId });
            $('[data-console-title]').textContent = `${name} — console`;
            consoleEl.hidden = false;
            clearConsoleWatchers();
            const port = await consoleHostPort();
            const link = $('[data-console-link]');
            if (!port) {
                link.hidden = true;
                consoleFrame.removeAttribute('src');
                $('[data-console-note]').textContent =
                    'EthOS cannot see the console port yet — Docker is still republishing it. Press Console again in a few seconds.';
                return;
            }
            const host = location.hostname;
            // The console is served by the package container on a
            // Docker-assigned port over plain http. Inside an https page a
            // browser drops that iframe as mixed content without a single
            // request, which looks exactly like "the console is blank" — so on
            // https we open a real tab (top-level navigation is allowed) and
            // explain why. The ticket lives two minutes: this URL is for
            // opening, not for bookmarking.
            const securePage = location.protocol === 'https:';
            const url = `http://${host}:${port}${ticket.url}`;
            link.href = url;
            link.hidden = false;
            watchConsoleTicket(vmId, name, ticket.exp);
            if (securePage) {
                consoleFrame.removeAttribute('src');
                const opened = window.open(url, '_blank', 'noopener');
                $('[data-console-note]').textContent = opened
                    ? `Opened in a new tab — the console runs on http://${host}:${port}, which this https page cannot embed. Reopen it from here when it expires (links live two minutes).`
                    : `Open the console in a new tab: the browser blocked the pop-up, use the link above (http://${host}:${port}).`;
                return;
            }
            consoleFrame.src = url;
            consoleNote('');
        } catch (err) {
            logFailure('Console open failed', err);
            say(failure(err), 'error');
        }
    }

    function closeConsole() {
        consoleEl.hidden = true;
        consoleFrame.src = 'about:blank';
        clearConsoleWatchers();
        consoleNote('');
    }

    /**
     * Fill the form for a new machine (vm === null) or an edit.
     *
     * In edit mode the install-time fields (share, image, disk size, firmware)
     * are hidden: writing them a second time would re-create or re-format the
     * guest's disk, which is how people lose a machine.
     */
    function prepareForm(vm) {
        state.editing = vm ? vm.id : '';
        const form = $('[data-create-form]');
        if (form) form.reset();
        formError.textContent = '';
        const title = $('[data-form-title]');
        const hint = $('[data-form-hint]');
        const submit = $('[data-form-submit]');
        if (title) title.textContent = vm ? `Edit ${vm.name}` : 'New machine';
        if (hint) {
            hint.textContent = vm
                ? 'Resources and port forwards change on the next start.'
                : 'The disk is created on the share you pick.';
        }
        if (submit) submit.textContent = vm ? 'Save changes' : 'Create machine';
        $$('[data-install-field]').forEach((field) => { field.hidden = Boolean(vm); });
        if (vm) {
            $('#vmm-name').value = vm.name || '';
            $('#vmm-cpu').value = vm.vcpu || 1;
            $('#vmm-ram').value = vm.memory_mb || 2048;
            $('#vmm-forwards').value = (vm.forwards || []).map((item) => item.guest).join(', ');
            const autostart = $('#vmm-autostart');
            if (autostart) autostart.checked = Boolean(vm.autostart);
        }
    }

    async function saveVm(form) {
        formError.textContent = '';
        const values = new FormData(form);
        const base = {
            name: String(values.get('name') || '').trim(),
            vcpu: Number(values.get('vcpu') || 1),
            memory_mb: Number(values.get('memory_mb') || 2048),
            autostart: values.get('autostart') === 'on',
        };
        if (!base.name) {
            formError.textContent = 'A name is required.';
            return;
        }
        if (state.editing) {
            try {
                say('Saving…');
                const result = await api(
                    `api/vms/${encodeURIComponent(state.editing)}`,
                    { ...base, guest_ports: String(values.get('guest_ports') || '').trim() },
                    'PATCH');
                notify(`${result.item.name} updated`, 'success');
                prepareForm(null);
                formPanel.hidden = true;
                say('');
                await refresh(true);
            } catch (err) {
                logFailure('VM save failed', err);
                formError.textContent = failure(err);
            }
            return;
        }
        await createVm(form, base);
    }

    async function createVm(form, base = null) {
        formError.textContent = '';
        const values = new FormData(form);
        const payload = {
            ...(base || {}),
            name: String(values.get('name') || '').trim(),
            vcpu: Number(values.get('vcpu') || 1),
            memory_mb: Number(values.get('memory_mb') || 2048),
            disk_gb: Number(values.get('disk_gb') || 40),
            root: String(values.get('root') || state.storagePath || '/vmhost/mnt'),
            iso: String(values.get('iso') || ''),
            firmware: String(values.get('firmware') || 'bios'),
            autostart: values.get('autostart') === 'on',
            // "9000, 8080" — the engine validates and assigns the host side.
            guest_ports: String(values.get('guest_ports') || '').trim(),
        };
        if (!payload.name) {
            formError.textContent = 'A name is required.';
            return;
        }
        // A 40 GB qcow2 on a slow share runs for minutes: report through the
        // shared progress panel when the core exposes ctx.progress (the
        // docs/packages.md contract for long package actions); older cores
        // keep the inline status line, same fallback pattern as notify().
        const task = ctx.progress?.startTask
            ? ctx.progress.startTask({
                appId: 'pkg-vmm',
                title: `Creating ${payload.name}`,
                detail: 'Creating the disk…',
                testIdPrefix: 'vmm-create',
            })
            : null;
        try {
            if (!task) say('Creating the disk…');
            const result = await api('api/vms', payload);
            task?.finish('done', { detail: `${result.item.name} created` });
            notify(`${result.item.name} created`, 'success');
            prepareForm(null);
            formPanel.hidden = true;
            say('');
            await refresh(true);
        } catch (err) {
            task?.finish('failed', { detail: failure(err) });
            logFailure('VM create failed', err);
            formError.textContent = failure(err);
        }
    }

    // ── wiring ──────────────────────────────────────────────────────────────
    $$('[data-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            state.tab = button.dataset.tab;
            $$('[data-panel]').forEach((panel) => {
                panel.hidden = panel.dataset.panel !== state.tab;
            });
            renderChrome();
            if (state.tab === 'storage') loadStorage(state.storagePath);
        });
    });

    root.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const action = button.dataset.action;
        const vmId = button.dataset.vmId;
        const vm = state.vms.find((item) => item.id === vmId);
        if (action === 'toggle-form') {
            if (!formPanel.hidden) {
                formPanel.hidden = true;
                return;
            }
            prepareForm(null);
            formPanel.hidden = false;
            $('#vmm-name').focus();
        } else if (action === 'edit') {
            prepareForm(vm);
            formPanel.hidden = false;
            $('#vmm-name').focus();
            formPanel.scrollIntoView({ block: 'nearest' });
        } else if (action === 'refresh') {
            refresh();
            if (state.tab === 'storage') loadStorage(state.storagePath);
        } else if (action === 'start' || action === 'shutdown') {
            act(vmId, action);
        } else if (action === 'stop') {
            forceStop(vmId, vm ? vm.name : vmId);
        } else if (action === 'console') {
            openConsole(vmId, vm ? vm.name : 'VM');
        } else if (action === 'close-console') {
            closeConsole();
        } else if (action === 'delete') {
            removeVm(vmId, vm ? vm.name : vmId);
        } else if (action === 'pick-root') {
            pickFolder({ title: 'Where should the disk live?', startPath: state.storagePath, roots: ['/home', '/mnt', '/media'] })
                .then((path) => { if (path) $('#vmm-root').value = path; })
                .catch((err) => say(failure(err), 'error'));
        } else if (action === 'pick-iso') {
            pickFolder({ title: 'Folder with the ISO', startPath: state.storagePath, roots: ['/home', '/mnt', '/media'] })
                .then((path) => { if (path) loadStorage(path); })
                .catch((err) => say(failure(err), 'error'));
        } else if (action === 'storage-pick') {
            pickFolder({ title: 'Browse images', startPath: state.storagePath, roots: ['/home', '/mnt', '/media'] })
                .then((path) => { if (path) loadStorage(path); })
                .catch((err) => say(failure(err), 'error'));
        } else if (action === 'storage-up') {
            const parent = state.storagePath.replace(/\/[^/]+$/, '') || '/vmhost';
            loadStorage(parent.startsWith('/vmhost') ? parent : '/vmhost');
        }
    });

    $('[data-create-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        saveVm(event.currentTarget);
    });

    // Poll while the window is visible; stop polling once it is gone.
    state.timer = setInterval(() => {
        if (!document.body.contains(root)) {
            clearInterval(state.timer);
            return;
        }
        if (document.visibilityState === 'visible' && !state.busy && consoleEl.hidden) refresh(true);
    }, 4000);

    refresh();
}
