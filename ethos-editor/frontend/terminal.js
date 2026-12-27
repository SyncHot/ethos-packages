// ── Bottom panel: terminal splits, Output, Problems, Debug Console
// (extracted from app.js — #220, P3-04d-1) ───────────────────────────────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/terminal.js`),
// imports it as a blob module and calls createTerminalModule(H) with the shared
// host object H: every symbol app.js owns (state, helpers, log access and the
// TERM_* constants). The function bodies below are a verbatim move of app.js
// lines 3923–4505 as of commit cdb88c4 (#220) — no behavior change; calls into
// app.js-owned code (_eventRow) resolve lazily through H so the modules can be
// instantiated in either order.
//
// Decision (#220): `_loadPanelData` (Output/Problems panel, region tail) moved
// with the terminal region and calls `_eventRow` through a lazy `H._eventRow`
// wrapper instead of staying behind in app.js — it keeps the bottom-panel code
// in one module; `_eventRow` itself stays in app.js until child B extracts it.
//
// Decision (#222): `_termFlushPendingCommand` — semantically terminal-side —
// moved here from app.js (it had stayed behind for #220); chat.js reaches it
// through a lazy `H._termFlushPendingCommand` wrapper.

export function createTerminalModule(H) {
    const {
        _el, apiFetch, addNotification, fetchLogs, _shellOnDispose,
        connectWs, resolveDefaultTerminalTarget,
        TERM_HEIGHT_KEY, TERM_MIN_H, TERM_DEFAULT_H, TERM_MAX_SPLITS, TERM_TARGET_KEY,
    } = H;
    // Owned by app.js and attached to the host after this module is created.
    const _eventRow = (...args) => H._eventRow(...args);

    // Terminal-side helper (moved from app.js in #222): types a queued command
    // into a freshly opened session shell once its socket is up. chat.js calls
    // it through a lazy `H._termFlushPendingCommand` wrapper.
    function _termFlushPendingCommand(sess) {
        const cmd = sess.pendingCommand;
        if (!cmd) return;
        sess.pendingCommand = null;
        // Give the login shell a moment to print its prompt before typing.
        setTimeout(() => {
            try {
                if (sess.ws && sess.ws.readyState === WebSocket.OPEN) sess.ws.send(`${cmd}\r`);
            } catch { /* socket went away */ }
        }, 900);
    }

    // ── Bottom panel (terminal splits, Output, Problems, Debug Console) ────────
    const _termStates = new WeakMap();

    // i18n placeholders for terminal target menu (#316)
    const I18N = {
        sshHostsHead: 'SSH hosts',
        sshHostsEmpty: 'No saved SSH hosts',
        sshPasteWarn: 'Image paste is not available for SSH terminal targets',
    };

    function _initTermPanel(winBody) {
        const shell = winBody.querySelector('.ed-shell');
        if (!shell) return;
        const panel = shell.querySelector('[data-testid="ed-panel"]');
        if (!panel) return;
        const st = {
            shell,
            panel,
            sessions: [],
            disposed: false,
            cwd: '',
            target: 'host',
            view: 'terminal',
        };
        _termStates.set(shell, st);

        for (const btn of panel.querySelectorAll('.ed-panel-tab')) {
            btn.onclick = () => _termSetView(st, btn.dataset.view);
        }
        panel.querySelector('[data-testid="ed-panel-toggle"]').onclick = () => _termToggle(st);
        panel.querySelector('[data-testid="ed-term-restart"]').onclick = () => _termRestartAll(st);
        panel.querySelector('[data-testid="ed-term-new"]').onclick = () => _termAddSession(st);
        panel.querySelector('[data-testid="ed-term-target"]').onclick = (e) => {
            e.stopPropagation();
            _termShowTargetMenu(st, e.currentTarget);
        };

        const grip = panel.querySelector('.ed-panel-resize');
        grip.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const startY = e.clientY;
            // Baseline must be the panel's *current* height — localStorage may hold a
            // stale value, which would snap the panel back on the first drag.
            const startH = panel.getBoundingClientRect().height;
            const onMove = (ev) => {
                const h = Math.max(TERM_MIN_H, Math.min(1.5 * window.innerHeight, startH + (startY - ev.clientY)));
                panel.style.height = `${h}px`;
                requestAnimationFrame(() => {
                    if (st.disposed) return;
                    for (const s of st.sessions) { try { s.fit.fit(); } catch {} _termSendResize(s); }
                });
            };
            const onUp = () => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                // Persist the height actually reached (only while the body is open —
                // a collapsed panel reports just the tab-row height).
                const body = panel.querySelector('[data-testid="ed-panel-body"]');
                if (!body.hasAttribute('hidden')) {
                    try { localStorage.setItem(TERM_HEIGHT_KEY, String(Math.round(panel.getBoundingClientRect().height))); } catch {}
                }
            };
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });

        // Ctrl+` toggles the bottom panel from anywhere in the shell (mirrors VS Code).
        const onToggleKey = (e) => {
            if (e.key !== '`' || !(e.ctrlKey || e.metaKey) || e.altKey) return;
            const winEl = shell.closest('.app-window');
            if (!winEl || !winEl.classList.contains('focused')) return;
            e.preventDefault();
            _termToggle(st);
        };
        document.addEventListener('keydown', onToggleKey);
        _shellOnDispose(shell, () => document.removeEventListener('keydown', onToggleKey));

        st.panel.style.height = `${_termHeight()}px`;
        // Always start with the 'host' shell (the server account) — no password
        // prompt on login/project open. Switching to a user account via `su` is an
        // explicit choice in the target picker.
        resolveDefaultTerminalTarget().then((target) => {
            if (st.disposed) return;
            st.target = target;
            try {
                const saved = localStorage.getItem(TERM_TARGET_KEY);
                if (saved) st.target = saved;
            } catch {}
            _termSyncTargetBtn(st);
            _termAddSession(st);
        });
        // Server account label (e.g. ethos-nas in production) for host targets.
        apiFetch('/api/terminal/options').then((r) => (r.ok ? r.json() : null)).then((opts) => {
            if (st.disposed || !opts) return;
            st.serverUser = opts.server_user || '';
            _termSyncTargetBtn(st);
        }).catch(() => {});
        // Saved SSH hosts (#314) — target-picker group + pane labels. The list
        // is refreshed every time the target menu opens (_termShowTargetMenu).
        apiFetch('/api/editor/ssh/hosts').then((r) => (r.ok ? r.json() : null)).then((data) => {
            if (st.disposed || !data) return;
            st.sshHosts = {};
            for (const h of data.hosts || []) st.sshHosts[h.id] = h;
            _termSyncTargetBtn(st);
        }).catch(() => {});
    }

    function _termSyncTargetBtn(st) {
        const btn = st.panel.querySelector('[data-testid="ed-term-target"]');
        if (btn) {
            let label = st.target;
            if (st.target === 'host') label = st.serverUser || 'host';
            else if (st.target.startsWith('container:')) label = st.target.slice(10);
            else if (st.target.startsWith('user:')) label = st.target.slice(5);
            else if (st.target.startsWith('ssh:')) label = _termSshLabel(st.target.slice(4), st.sshHosts);
            btn.textContent = label;
            btn.title = `Shell target: ${st.target} — click to change`;
        }
        for (const sess of st.sessions || []) {
            const labelEl = sess.paneEl && sess.paneEl.querySelector('.ed-term-pane-label');
            if (labelEl) labelEl.textContent = _termTargetLabel(st.target, st.serverUser, st.sshHosts);
        }
    }

    function _termHeight() {
        try {
            const v = parseInt(localStorage.getItem(TERM_HEIGHT_KEY) || '', 10);
            if (v >= TERM_MIN_H) return v;
        } catch {}
        return TERM_DEFAULT_H;
    }

    function _termToggle(st) {
        const body = st.panel.querySelector('[data-testid="ed-panel-body"]');
        if (body.hasAttribute('hidden')) {
            if (!st.sessions.length) _termAddSession(st);
            body.removeAttribute('hidden');
            st.panel.style.height = `${_termHeight()}px`;
            requestAnimationFrame(() => {
                if (st.disposed) return;
                for (const s of st.sessions) { try { s.fit.fit(); } catch {} _termSendResize(s); }
                const last = st.sessions[st.sessions.length - 1];
                if (last && last.term) last.term.focus();
            });
        } else {
            // Collapse to just the tab row (VS Code behavior).
            body.setAttribute('hidden', '');
            st.panel.style.height = '';
        }
    }

    function _termSetView(st, view) {
        if (st.view === view) return;
        st.view = view;
        const body = st.panel.querySelector('[data-testid="ed-panel-body"]');
        if (body.hasAttribute('hidden')) {
            body.removeAttribute('hidden');
            st.panel.style.height = `${_termHeight()}px`;
        }
        for (const b of st.panel.querySelectorAll('.ed-panel-tab')) b.classList.toggle('active', b.dataset.view === view);
        // Opening the panel from a collapsed state needs a re-fit.
        requestAnimationFrame(() => {
            if (st.disposed) return;
            for (const s of st.sessions) { try { s.fit.fit(); } catch {} _termSendResize(s); }
        });
        for (const v of st.panel.querySelectorAll('.ed-panel-view')) v.hidden = (v.dataset.view !== view);
        if (view === 'terminal' && !st.sessions.length) _termAddSession(st);
        if (view === 'output') _loadPanelData(st, 'output');
        if (view === 'problems') _loadPanelData(st, 'problems');
    }

    function _termTheme() {
        if (!document.documentElement.classList.contains('dark')) {
            // VS Code Light+ terminal palette
            return {
                background: '#ffffff',
                foreground: '#333333',
                cursor: '#1f2430',
                selectionBackground: '#b3d4fc',
                black: '#000000', red: '#cd3131', green: '#00bc00', yellow: '#949800',
                blue: '#0451a5', magenta: '#bc05bc', cyan: '#0598bc', white: '#555555',
                brightBlack: '#666666', brightRed: '#cd3131', brightGreen: '#14ce14',
                brightYellow: '#b5ba00', brightBlue: '#0451a5', brightMagenta: '#bc05bc',
                brightCyan: '#0598bc', brightWhite: '#a5a5a5',
            };
        }
        return {
            background: '#1E1E1E',
            foreground: '#CCCCCC',
            cursor: '#AEAFAD',
            selectionBackground: '#264F78',
            black: '#000000', red: '#CD3131', green: '#0DBC79', yellow: '#E5E510',
            blue: '#3B75FF', magenta: '#BC3FBC', cyan: '#11A8CD', white: '#E5E5E5',
            brightBlack: '#666666', brightRed: '#F14C4C', brightGreen: '#23D18B',
            brightYellow: '#F5F543', brightBlue: '#3B75FF', brightMagenta: '#B4009E',
            brightCyan: '#61D6D6', brightWhite: '#FFFFFF',
        };
    }

    // xterm keeps its palette in JS, so it needs an explicit update when the
    // topbar toggle flips `<html class="light|dark">` at runtime.
    const _termInstances = new Set();
    let _termThemeObserver = null;
    function _watchThemeChanges() {
        if (_termThemeObserver) return;
        _termThemeObserver = new MutationObserver(() => {
            if (!document.body) return;
            for (const term of _termInstances) {
                try { term.options.theme = _termTheme(); } catch (_) { /* disposed */ }
            }
        });
        _termThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }

    /** Label for a saved SSH host target (#314): name, else user@host, else the raw id. */
    function _termSshLabel(hostId, sshHosts) {
        const h = sshHosts && sshHosts[hostId];
        if (!h) return `ssh ${hostId}`;
        return h.name || `${h.user}@${h.hostname}`;
    }

    function _termTargetLabel(target, serverUser = '', sshHosts = null) {
        if (target === 'host') return serverUser ? `${serverUser} (server)` : 'host terminal';
        if (target === 'sudo') return 'sudo terminal';
        if (target.startsWith('container:')) return `container "${target.slice(10)}"`;
        if (target.startsWith('user:')) return `${target.slice(5)} (password)`;
        if (target.startsWith('ssh:')) return `${_termSshLabel(target.slice(4), sshHosts)} (SSH)`;
        return target;
    }

    function _termAddSession(st) {
        if (typeof window.Terminal === 'undefined' || typeof window.FitAddon === 'undefined') {
            const splits = st.panel.querySelector('[data-testid="ed-term-splits"]');
            splits.replaceChildren(_el('div', 'ed-term-error',
                'xterm.js failed to load from the CDN — check the internet connection.'));
            return;
        }
        if (st.sessions.length >= TERM_MAX_SPLITS) {
            addNotification(`Maximum ${TERM_MAX_SPLITS} terminal panes`, 'warning');
            return;
        }

        // SSH targets run on a remote box — the local project cwd is meaningless
        // there, so panes skip cwd tracking entirely (#314).
        const isSsh = st.target.startsWith('ssh:');
        const cwd = isSsh ? '' : _currentCwdFor(st.shell);
        st.cwd = cwd;
        _termShowCwd(st);

        const splits = st.panel.querySelector('[data-testid="ed-term-splits"]');
        const paneEl = _el('div', 'ed-term-pane');
        paneEl.appendChild(_el('div', 'ed-term-body'));
        const panebar = _el('div', 'ed-term-panebar');
        panebar.appendChild(_el('span', 'ed-term-pane-label', _termTargetLabel(st.target, st.serverUser, st.sshHosts)));
        const kill = _el('button', 'ed-term-pane-kill', '✕');
        kill.title = 'Kill terminal';
        panebar.appendChild(kill);
        paneEl.appendChild(panebar);
        splits.appendChild(paneEl);

        const bodyEl = paneEl.querySelector('.ed-term-body');
        const container = document.createElement('div');
        container.style.cssText = 'width:100%;height:100%;';
        bodyEl.appendChild(container);

        const sess = {
            st, paneEl, bodyEl,
            term: null, fit: null, ws: null,
            disposed: false, ended: false, intentionalClose: false,
            reconnectTimer: 0, attempts: 0,
            encoder: new TextEncoder(),
            cwd,
        };
        st.sessions.push(sess);

        const term = new window.Terminal({
            cursorBlink: true,
            fontSize: 13,
            fontFamily: "'Cascadia Code','JetBrains Mono',Consolas,'Courier New',monospace",
            scrollback: 1000,
            theme: _termTheme(),
        });
        const fit = new window.FitAddon.FitAddon();
        term.loadAddon(fit);
        term.open(container);
        _termInstances.add(term);
        _watchThemeChanges();
        term.attachCustomKeyEventHandler((ev) => {
            // Ctrl/Cmd+V: xterm's default handling sends \x16 to the PTY and cancels the keydown,
            // suppressing the browser's native paste event — so clipboard text never reaches
            // xterm's own `paste` listener. Returning false lets the browser run its default
            // action; the resulting `paste` event is handled by xterm itself.
            if (ev.type === 'keydown' && ev.key.toLowerCase() === 'v' && (ev.ctrlKey || ev.metaKey) && !ev.altKey) return false;
            // Ctrl/Cmd+C with a selection: xterm's default handler sends ^C to the PTY and
            // preventDefaults the keydown, so the browser's native `copy` event never fires and
            // the clipboard is never updated. Returning false lets the browser dispatch the
            // `copy` event; xterm's built-in copy listener then fills the clipboard with the
            // selected text. Without a selection, ^C still reaches the shell as usual.
            if (ev.type === 'keydown' && ev.key.toLowerCase() === 'c' && (ev.ctrlKey || ev.metaKey) && !ev.altKey && term.hasSelection()) return false;
            return true;
        });
        sess.term = term;
        sess.fit = fit;

        const body = st.panel.querySelector('[data-testid="ed-panel-body"]');
        if (!body.hasAttribute('hidden')) { try { fit.fit(); } catch {} }

        kill.onclick = () => _termKillSession(st, sess);
        container.addEventListener('mousedown', () => term.focus());

        // Clipboard image paste + drag & drop (parity with the core Terminal app /
        // frontend/static/core/terminal-paste-image.js — packages cannot import core
        // modules, so this panel keeps its own copy of the contract): capture-phase
        // `paste` listener because xterm's own handler on the helper textarea calls
        // `ev.stopPropagation()`; EVERY image in the clipboard is uploaded (text +
        // image → image wins), server-generated paths are single-quoted for the
        // shell, several images become several space-separated paths typed into the
        // prompt (never executed — the user presses Enter).
        container.addEventListener('paste', (ev) => {
            const cd = ev.clipboardData;
            if (!cd) return;
            const images = _termImageFiles(cd);
            if (!images.length) return; // no image — let xterm paste the text as usual
            ev.preventDefault();
            ev.stopPropagation();
            _termPasteImages(sess, images);
        }, true);

        // Drag & drop of image files onto the terminal (dragover must be prevented
        // for `drop` to fire at all).
        container.addEventListener('dragover', (ev) => {
            if (!_termImageFiles(ev.dataTransfer).length) return;
            ev.preventDefault();
            if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
        });
        container.addEventListener('drop', (ev) => {
            const images = _termImageFiles(ev.dataTransfer);
            if (!images.length) return;
            ev.preventDefault();
            ev.stopPropagation();
            _termPasteImages(sess, images);
        });
        term.onData((data) => {
            if (sess.ws && sess.ws.readyState === WebSocket.OPEN) sess.ws.send(sess.encoder.encode(data));
        });

        const ro = new ResizeObserver(() => {
            if (sess.disposed || !sess.term) return;
            try { sess.fit.fit(); } catch {}
            _termSendResize(sess);
        });
        ro.observe(bodyEl);
        sess.ro = ro;

        term.write(cwd
            ? `\x1b[90mStarting ${_termTargetLabel(st.target, st.serverUser, st.sshHosts)} in ${cwd}…\x1b[0m\r\n`
            : `\x1b[90mStarting ${_termTargetLabel(st.target, st.serverUser, st.sshHosts)}…\x1b[0m\r\n`);
        _termConnectWs(sess);
    }

    function _termKillSession(st, sess) {
        sess.disposed = true;
        sess.intentionalClose = true;
        if (sess.reconnectTimer) { clearTimeout(sess.reconnectTimer); sess.reconnectTimer = 0; }
        if (sess.ws) { try { sess.ws.close(); } catch {} sess.ws = null; }
        if (sess.term) { try { sess.term.dispose(); } catch {} sess.term = null; }
        if (sess.ro) { try { sess.ro.disconnect(); } catch {} }
        sess.paneEl.remove();
        st.sessions = st.sessions.filter(s => s !== sess);
        _termInstances.delete(sess.term);
        if (!st.sessions.length) {
            st.cwd = '';
            _termShowCwd(st);
            _termStatus(st, 'disconnected', '');
        }
    }

    /** Every image file in a DataTransfer/ClipboardData. */
    function _termImageFiles(dataTransfer) {
        return Array.from((dataTransfer && dataTransfer.files) || [])
            .filter((f) => f && typeof f.type === 'string' && f.type.startsWith('image/'));
    }

    /** POSIX quoting for paths with spaces/shell metacharacters (mirror of the core helper). */
    function _termQuoteShellPath(path) {
        const text = String(path ?? '');
        if (!text) return "''";
        if (!/[^A-Za-z0-9_@%+=:,./-]/.test(text)) return text;
        return `'${text.replace(/'/g, `'\\''`)}'`;
    }

    /** Upload images one by one and type their quoted server-side paths into the prompt. */
    async function _termPasteImages(sess, files) {
        const st = sess.st;
        // Image paste uploads to a LOCAL target dir (#314) — an SSH pane has no
        // server-side path to paste, so say so instead of failing obscurely.
        if (st.target.startsWith('ssh:')) {
            addNotification(I18N.sshPasteWarn, 'warning');
            return;
        }
        const paths = [];
        try {
            for (const file of files) {
                const body = new FormData();
                body.append('target', st.target);
                // The editor keeps no tmux sid, so the backend falls back to its temp dir
                // (or the container's /tmp for `container:` targets).
                body.append('sid', '');
                body.append('file', file, file.name || 'pasted-image.png');
                const res = await apiFetch('/api/terminal/paste-image', { method: 'POST', body });
                if (!res || !res.path) throw new Error('no path returned');
                paths.push(res.path);
            }
        } catch (err) {
            addNotification(`Image paste failed: ${err.detail || err.message}`, 'error');
            return;
        }
        if (sess.disposed || !sess.term) return;
        const text = paths.map(_termQuoteShellPath).join(' ');
        sess.term.focus();
        sess.term.paste(text);
        addNotification(`Image pasted: ${text}`, 'success');
    }

    function _termRestartAll(st) {
        const n = st.sessions.length;
        for (const s of [...st.sessions]) _termKillSession(st, s);
        for (let i = 0; i < Math.max(1, n); i++) _termAddSession(st);
    }

    function _termConnectWs(sess) {
        const st = sess.st;
        if (sess.disposed) return;
        // SSH targets go to the dedicated proxy endpoint (#314); local targets
        // keep /ws/terminal with its cwd param.
        const isSsh = st.target.startsWith('ssh:');
        let url = isSsh
            ? `/ws/terminal-ssh/${encodeURIComponent(st.target.slice(4))}`
            : `/ws/terminal/${encodeURIComponent(st.target)}`;
        if (!isSsh && sess.cwd) url += `?cwd=${encodeURIComponent(sess.cwd)}`;
        _termStatus(st, 'connecting', 'Connecting…');

        // Shared controller: token attachment, backoff/jitter, auth-close handling
        // and window-close teardown live in core/ws.js (TODO.md P3-08).
        const ctl = connectWs(url, (data) => {
            if (sess.disposed || sess.ws !== ctl || !sess.term) return;
            if (typeof data === 'string') sess.term.write(data);
            else sess.term.write(new Uint8Array(data));
        }, {
            appId: 'editor',
            name: 'editor-terminal',
            isJson: false,
            binaryType: 'arraybuffer',
            stopOnCodes: [4002],
            onOpen: () => {
                if (sess.disposed || sess.ws !== ctl) return;
                _termStatus(st, 'connected', '');
                try { sess.fit.fit(); } catch {}
                _termSendResize(sess);
                _termFlushPendingCommand(sess);
                // Do not steal focus: the terminal is created in the background and
                // the user is typing in the code editor. Focus happens on click.
            },
            onClose: (ev) => {
                if (sess.disposed || sess.ws !== ctl) return;
                if (sess.intentionalClose) { _termStatus(st, 'disconnected', 'disconnected'); return; }
                if (ev.code === 4001) { _termStatus(st, 'error', 'authentication failed — reload the page'); return; }
                if (ev.code === 4002) { _termStatus(st, 'error', 'target rejected — pick another target'); return; }
                if (ev.code === 4003) { _termStatus(st, 'error', 'invalid working directory'); return; }
                _termStatus(st, 'disconnected', 'disconnected — reconnecting…');
            },
            onReconnectScheduled: (delay) => {
                if (sess.disposed) return;
                _termStatus(st, 'disconnected', `reconnecting in ${Math.ceil(delay / 1000)}s…`);
            },
        });
        sess.ws = ctl;
    }

    function _termSendResize(sess) {
        if (!sess.ws || sess.ws.readyState !== WebSocket.OPEN || !sess.term) return;
        try {
            // `type: "resize"` is mandatory — the backend treats any other text
            // frame as literal PTY input (it would type the JSON into the shell).
            sess.ws.send(JSON.stringify({ type: 'resize', cols: sess.term.cols, rows: sess.term.rows }));
        } catch {}
    }

    function _termStatus(st, kind, text) {
        const el = st.panel.querySelector('[data-testid="ed-panel-status"]');
        if (el) {
            el.dataset.kind = kind;
            el.textContent = text;
        }
        const dot = st.panel.querySelector('[data-testid="ed-panel-view-terminal"] .ed-panel-tab-dot');
        if (dot) dot.dataset.kind = kind;
    }

    function _termShowCwd(st) {
        const el = st.panel.querySelector('[data-testid="ed-panel-cwd"]');
        if (el) {
            el.textContent = st.cwd ? `⌂ ${st.cwd}` : '';
            el.title = st.cwd || '';
        }
    }

    function _currentCwdFor(shellOrEl) {
        if (!shellOrEl) return '';
        const content = shellOrEl.classList && shellOrEl.classList.contains('ed-shell')
            ? shellOrEl.querySelector('.ed-content')
            : shellOrEl.closest('.ed-content');
        const proj = content ? content.querySelector('.ed-proj') : null;
        if (proj && proj.dataset.root) return proj.dataset.root;
        const single = content ? content.querySelector('[data-testid="editor-root"]') : null;
        if (single && content.dataset.editorPath) return content.dataset.editorPath.replace(/\/[^/]*$/, '') || '/';
        return '';
    }

    function _termSyncCwd(shellOrEl) {
        const shell = shellOrEl.closest ? shellOrEl.closest('.ed-shell') : null;
        if (!shell) return;
        const st = _termStates.get(shell);
        if (!st || !st.sessions.length) return;
        if (st.target.startsWith('ssh:')) return; // remote shells ignore the local project cwd
        const cwd = _currentCwdFor(shell);
        if (cwd === st.cwd) return;
        _termRestartAll(st);
    }

    function _disposeTermState(st) {
        if (st.disposed) return;
        st.disposed = true;
        for (const s of [...st.sessions]) _termKillSession(st, s);
    }

    // Terminal target menu
    async function _termShowTargetMenu(st, anchor) {
        _termHideTargetMenu();
        const menu = document.createElement('div');
        menu.className = 'ed-tree-menu';
        menu.dataset.termMenu = '1';

        const targets = ['host', 'sudo'];
        let serverUser = st.serverUser || '';
        try {
            const resp = await apiFetch('/api/terminal/options');
            if (resp.ok) {
                const opts = await resp.json();
                serverUser = opts.server_user || serverUser;
                st.serverUser = serverUser;
                if (!opts.sudo_available) targets.splice(1, 1);
                for (const u of (opts.users || [])) targets.push(`user:${u.username}`);
            }
        } catch {}
        try {
            const resp = await apiFetch('/api/docker/containers');
            if (resp.ok) {
                const data = await resp.json();
                for (const c of (data.containers || []).filter(c => c.status === 'running').slice(0, 8)) {
                    targets.push(`container:${c.name}`);
                }
            }
        } catch {}
        // Saved SSH hosts (#314) — refreshed on every menu open; also cached on
        // st for the pane labels. The backend enforces the allowlist itself.
        let sshHosts = [];
        try {
            const resp = await apiFetch('/api/editor/ssh/hosts');
            if (resp.ok) {
                const data = await resp.json();
                sshHosts = data.hosts || [];
                st.sshHosts = {};
                for (const h of sshHosts) st.sshHosts[h.id] = h;
            }
        } catch {}

        for (const t of targets) {
            const item = document.createElement('button');
            item.className = `ed-tree-menu-item${t === st.target ? ' active' : ''}`;
            let label = t;
            if (t === 'host') label = serverUser ? `host — ${serverUser}` : 'host';
            else if (t === 'sudo') label = 'sudo';
            else if (t.startsWith('container:')) label = t.slice(10);
            else if (t.startsWith('user:')) {
                const name = t.slice(5);
                label = name === serverUser ? `${name} (server)` : `${name} (password)`;
            }
            item.textContent = label + (t === st.target ? '  ✓' : '');
            item.onclick = () => { _termHideTargetMenu(); _termSetTarget(st, t); };
            menu.appendChild(item);
        }

        // SSH hosts group (#314) — saved hosts only; no arbitrary remote targets.
        const sshHead = document.createElement('div');
        sshHead.className = 'ed-tree-menu-head';
        sshHead.textContent = I18N.sshHostsHead;
        menu.appendChild(sshHead);
        if (!sshHosts.length) {
            const empty = document.createElement('div');
            empty.className = 'ed-tree-menu-empty';
            empty.textContent = I18N.sshHostsEmpty;
            menu.appendChild(empty);
        } else {
            for (const h of sshHosts) {
                const t = `ssh:${h.id}`;
                const item = document.createElement('button');
                item.className = `ed-tree-menu-item${t === st.target ? ' active' : ''}`;
                const who = `${h.user}@${h.hostname}`;
                item.textContent = `${h.name || who} — ${who}${t === st.target ? '  ✓' : ''}`;
                item.onclick = () => { _termHideTargetMenu(); _termSetTarget(st, t); };
                menu.appendChild(item);
            }
        }
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        menu.style.left = `${Math.max(4, r.left - 130)}px`;
        menu.style.top = `${r.bottom + 4}px`;
        // Keyboard navigation for the target menu (#316)
        const items = Array.from(menu.querySelectorAll('.ed-tree-menu-item'));
        if (items.length) {
            items[0].tabIndex = 0;
            for (let i = 1; i < items.length; i++) items[i].tabIndex = -1;
            const onKey = (e) => {
                const idx = items.indexOf(document.activeElement);
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = items[(idx + 1) % items.length];
                    next.focus();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prev = items[(idx - 1 + items.length) % items.length];
                    prev.focus();
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (document.activeElement && document.activeElement.classList.contains('ed-tree-menu-item')) {
                        document.activeElement.click();
                    }
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    _termHideTargetMenu();
                }
            };
            menu.addEventListener('keydown', onKey);
            // Remove key handler when menu is hidden
            const origHide = _termHideTargetMenu;
            const hideWithCleanup = () => {
                menu.removeEventListener('keydown', onKey);
                origHide();
            };
            // Override hide for this instance
            const onDoc = (e) => {
                if (!menu.contains(e.target)) { hideWithCleanup(); document.removeEventListener('mousedown', onDoc, true); }
            };
            document.addEventListener('mousedown', onDoc, true);
            // Focus first item for immediate keyboard use
            setTimeout(() => items[0]?.focus(), 0);
        } else {
            setTimeout(() => {
                const onDoc = (e) => {
                    if (!menu.contains(e.target)) { _termHideTargetMenu(); document.removeEventListener('mousedown', onDoc, true); }
                };
                document.addEventListener('mousedown', onDoc, true);
            }, 0);
        }
    }

    function _termHideTargetMenu() {
        for (const el of document.querySelectorAll('[data-term-menu="1"]')) el.remove();
    }

    function _termSetTarget(st, target) {
        if (st.disposed || st.target === target) return;
        try { localStorage.setItem(TERM_TARGET_KEY, target); } catch {}
        st.target = target;
        _termSyncTargetBtn(st);
        // Reconnect existing sessions in place instead of killing panes
        for (const sess of st.sessions) {
            if (sess.ws) { try { sess.ws.close(); } catch {} sess.ws = null; }
            if (sess.reconnectTimer) { clearTimeout(sess.reconnectTimer); sess.reconnectTimer = 0; }
            _termConnectWs(sess);
        }
    }

    // Output / Problems panel data (App Events store)
    async function _loadPanelData(st, view) {
        const body = st.panel.querySelector(view === 'output' ? '[data-testid="ed-out-body"]' : '[data-testid="ed-problems-body"]');
        if (!body) return;
        body.replaceChildren(_el('div', 'ed-pane-loading', 'Loading…'));
        let events = [];
        try {
            events = (await fetchLogs({ limit: 100 })).entries || [];
        } catch (_) { /* the panel keeps its empty state when logs are unavailable */ }
        const scroll = _el('div', 'ed-out-scroll');
        if (view === 'problems') {
            const probs = events.filter(e => e.level === 'error' || e.level === 'warning');
            const errs = probs.filter(e => e.level === 'error').length;
            const warns = probs.length - errs;
            const sb = st.shell.querySelector('[data-testid="ed-sb-problems"]');
            if (sb) sb.textContent = `⊘ ${errs}  ⚠ ${warns}`;
            if (probs.length) for (const e of probs) scroll.appendChild(_eventRow(e));
            else scroll.appendChild(_el('div', 'ed-out-empty', 'No problems detected.'));
        } else {
            if (events.length) for (const e of events) scroll.appendChild(_eventRow(e));
            else scroll.appendChild(_el('div', 'ed-out-empty', 'No output yet.'));
        }
        body.replaceChildren(scroll);
    }

    return {
        _termStates, _initTermPanel, _termSyncCwd, _termSetView, _termToggle,
        _termAddSession, _termRestartAll, _disposeTermState, _termShowTargetMenu,
        _termFlushPendingCommand,
        _termConnectWs,
    };
}
