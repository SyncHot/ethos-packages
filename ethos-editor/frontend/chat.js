// ── AI chat dock (extracted from app.js — #222, P3-04d-3) ────────────────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/chat.js`),
// imports it as a blob module and calls createChatModule(H) with the shared
// host object H: every symbol app.js or a sibling module owns (state, helpers,
// terminal access). The bodies below are a verbatim move of app.js lines
// 1314–2173 as of commit 1dcd43c (#222), minus the provider/settings block
// that went to chat-settings.js and `_termFlushPendingCommand`, which is
// terminal-side and moved to terminal.js. Cross-module calls resolve lazily
// through H so the modules can be instantiated in either order.

export function createChatModule(H) {
    const { apiFetch, _termStates, _termToggle, _termAddSession } = H;
    // Owned by app.js / sibling modules and attached to the host after this
    // module is created — resolved lazily so instantiation order is free.
    const _termFlushPendingCommand = (...args) => H._termFlushPendingCommand(...args);
    const _ensureChatProviders = (...args) => H._ensureChatProviders(...args);
    const _chatLoadModels = (...args) => H._chatLoadModels(...args);
    const _chatRemember = (...args) => H._chatRemember(...args);
    const _chatSettings = (...args) => H._chatSettings(...args);
    // `_ctx` is reassigned on every render() call (one editor window per
    // render), so it is read through a live forwarding alias instead of being
    // destructured — the bodies below keep referring to `_ctx` verbatim.
    const _ctx = new Proxy({}, { get: (_t, prop) => H._ctx[prop] });


    /* ── Chat dock ────────────────────────────────────────────────────────────────
       A VS Code style assistant panel: pick a provider and a model, attach the
       active file or a selection, stream the answer and insert any code block back
       into the editor. The model call goes through this package's own service (see
       `server/main.py`), reachable at `<proxy>/chat`; the core relays the SSE frames
       unbuffered, so tokens arrive while the model is still talking. */
    const CHAT_BASE = '/api/packages/ethos-editor/proxy';
    const CHAT_WIDTH_KEY = 'ed-chat-width';

    function _chatToggle(proj) {
        const st = proj.__chat;
        _chatSetOpen(proj, !(st && st.open));
    }

    function _chatSetOpen(proj, open) {
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        const grip = proj.querySelector('[data-testid="ed-chat-resize"]');
        const ab = proj.querySelector('[data-testid="ed-ab-chat"]');
        const st = proj.__chat;
        if (!dock || !st) return;
        st.open = !!open;
        dock.hidden = !st.open;
        if (grip) grip.hidden = !st.open;
        if (ab) ab.classList.toggle('on', st.open);
        if (st.open) {
            _chatRestoreWidth(proj);
            _ensureChatProviders(proj);
            const input = dock.querySelector('[data-testid="ed-chat-input"]');
            setTimeout(() => { input?.focus(); _chatRefreshEditors(proj); }, 30);
        } else {
            _chatRefreshEditors(proj);
        }
    }

    function _chatRefreshEditors(proj) {
        for (const t of proj.__tabs || []) { try { t.st?.cm?.refresh(); } catch { /* detached */ } }
    }

    function _chatRestoreWidth(proj) {
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        if (!dock || dock.style.width) return;
        try {
            // #169: narrow windows render the dock as a CSS overlay drawer
            // (@container ed-window max-width:780px in app.js). An inline width
            // restored from localStorage would defeat the container query and
            // could overflow the window, so stay on the CSS default there.
            if (proj.getBoundingClientRect().width <= 780) return;
            const v = parseInt(localStorage.getItem(CHAT_WIDTH_KEY) || '', 10);
            if (v >= 260) dock.style.width = `${v}px`;
        } catch { /* storage disabled */ }
    }

    function _chatToken() {
        try { return localStorage.getItem('token') || ''; } catch { return ''; }
    }

    async function _chatJson(proj, path, options) {
        return _ctx.proxy(path, options);
    }

    function _chatHint(proj, text, kind = '') {
        const el = proj.querySelector('[data-chat-hint]');
        if (!el) return;
        el.textContent = text || '';
        // Error colour comes from the --ed-error token via .ed-chat-hint.error
        // (package-theme contract — no literal colours in JS, ethos-packages#140).
        el.classList.toggle('error', kind === 'error');
    }

    function _initChat(proj) {
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        const grip = proj.querySelector('[data-testid="ed-chat-resize"]');
        if (!dock) return;
        proj.__chat = {
            open: false, provider: '', model: '', messages: [], conversationId: '',
            streaming: false, abort: null, context: [], view: 'chat',
            auto: _chatAutoPref(), autoInfo: null,
        };
        const st = proj.__chat;

        dock.addEventListener('click', (ev) => {
            const btn = ev.target.closest('[data-chat]');
            if (!btn || !dock.contains(btn)) return;
            const action = btn.dataset.chat;
            if (action === 'send') _chatSend(proj);
            else if (action === 'stop') _chatStop(proj);
            else if (action === 'close') _chatSetOpen(proj, false);
            else if (action === 'new') _chatNew(proj);
            else if (action === 'history') _chatHistory(proj);
            else if (action === 'settings') _chatSettings(proj);
            else if (action === 'pi') _chatToPi(proj);
            else if (action === 'models') _chatLoadModels(proj, st.provider, true).catch(() => {});
            else if (action === 'ctx-auto') {
                st.auto = !st.auto;
                _chatAutoPref(st.auto);
                _chatRenderContext(proj);
                _chatHint(proj, st.auto ? 'Auto context on — tree, tabs and the active file go with every message' : 'Auto context off');
            }
            else if (action === 'ctx-file') _chatAttach(proj, 'file');
            else if (action === 'ctx-sel') _chatAttach(proj, 'selection');
            else if (action === 'ctx-clear') { st.context = []; _chatRenderContext(proj); }
        });

        const providerSel = dock.querySelector('[data-chat-provider]');
        providerSel?.addEventListener('change', () => {
            st.provider = providerSel.value;
            st.model = '';
            _chatRemember(proj);
            _chatLoadModels(proj, st.provider, false).catch(() => {});
            if (st.view === 'settings') _chatSettings(proj);
        });
        const modelSel = dock.querySelector('[data-chat-model]');
        modelSel?.addEventListener('change', () => { st.model = modelSel.value; _chatRemember(proj); });

        const input = dock.querySelector('[data-testid="ed-chat-input"]');
        input?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); _chatSend(proj); }
        });

        if (grip) {
            grip.addEventListener('mousedown', (ev) => {
                ev.preventDefault();
                const startX = ev.clientX;
                const startW = dock.getBoundingClientRect().width;
                const maxW = Math.max(320, Math.floor(proj.getBoundingClientRect().width * 0.7));
                const move = (e) => {
                    const w = Math.min(maxW, Math.max(260, startW - (e.clientX - startX)));
                    dock.style.width = `${Math.round(w)}px`;
                };
                const up = () => {
                    document.removeEventListener('mousemove', move);
                    document.removeEventListener('mouseup', up);
                    document.body.classList.remove('ed-chat-dragging');
                    grip.classList.remove('active');
                    try { localStorage.setItem(CHAT_WIDTH_KEY, String(Math.round(dock.getBoundingClientRect().width))); } catch { /* ignore */ }
                    _chatRefreshEditors(proj);
                };
                document.body.classList.add('ed-chat-dragging');
                grip.classList.add('active');
                document.addEventListener('mousemove', move);
                document.addEventListener('mouseup', up);
            });
        }

        proj.__chatKeys = (ev) => {
            if (!proj.isConnected) { document.removeEventListener('keydown', proj.__chatKeys); return; }
            if (ev.ctrlKey && ev.altKey && (ev.key === 'i' || ev.key === 'I')) {
                ev.preventDefault();
                _chatToggle(proj);
            }
        };
        document.addEventListener('keydown', proj.__chatKeys);
    }

    function _chatNew(proj) {
        const st = proj.__chat;
        _chatStop(proj);
        st.messages = [];
        st.conversationId = '';
        st.context = [];
        st.view = 'chat';
        _chatRender(proj);
        _chatRenderContext(proj);
        const set = proj.querySelector('[data-testid="ed-chat-settings"]');
        if (set) { set.hidden = true; set.replaceChildren(); }
        _chatHint(proj, '');
    }

    function _chatInline(parent, text) {
        const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
        let last = 0;
        let m;
        while ((m = re.exec(text)) !== null) {
            if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
            const node = document.createElement(m[1] ? 'code' : 'strong');
            node.textContent = m[1] || m[2];
            parent.appendChild(node);
            last = re.lastIndex;
        }
        if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
    }

    function _chatRenderBody(proj, container, text) {
        container.replaceChildren();
        const fence = /```([\w+#.\-]*)[^\n]*\n?([\s\S]*?)(?:```|$)/g;
        let last = 0;
        let m;
        const addText = (chunk) => {
            if (!chunk) return;
            const div = document.createElement('div');
            div.className = 'ed-chat-body';
            _chatInline(div, chunk);
            container.appendChild(div);
        };
        while ((m = fence.exec(text)) !== null) {
            addText(text.slice(last, m.index).trim());
            const lang = (m[1] || '').trim();
            const code = (m[2] || '').replace(/\n$/, '');
            const box = document.createElement('div');
            box.className = 'ed-chat-code';
            const head = document.createElement('div');
            head.className = 'ed-chat-code-head';
            const langEl = document.createElement('span');
            langEl.className = 'ed-chat-lang';
            langEl.textContent = lang || 'code';
            const copy = document.createElement('button');
            copy.className = 'ed-tb-btn';
            copy.textContent = 'Copy';
            copy.onclick = () => {
                const done = () => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1200); };
                if (!navigator.clipboard) { _ctx.notifications.toast('Clipboard is not available here', 'warning'); return; }
                navigator.clipboard.writeText(code).then(done).catch(() => _ctx.notifications.toast('Copy failed', 'error'));
            };
            const insert = document.createElement('button');
            insert.className = 'ed-tb-btn';
            insert.textContent = 'Insert';
            insert.title = 'Insert at the cursor of the active editor';
            insert.onclick = () => {
                if (!_chatInsert(proj, code)) _ctx.notifications.toast('Open a file in the editor first', 'warning');
            };
            head.append(langEl, copy, insert);
            const pre = document.createElement('pre');
            const codeEl = document.createElement('code');
            codeEl.textContent = code;
            pre.appendChild(codeEl);
            box.append(head, pre);
            container.appendChild(box);
            last = fence.lastIndex;
        }
        addText(text.slice(last).trim());
    }

    function _chatTurnEl(role, text, meta) {
        const wrap = document.createElement('div');
        wrap.className = `ed-chat-turn ${role}`;
        const label = document.createElement('div');
        label.className = 'ed-chat-role';
        label.textContent = role === 'user' ? 'you' : role === 'error' ? 'error' : 'assistant';
        const body = document.createElement('div');
        body.className = 'ed-chat-body';
        body.textContent = text || '';
        wrap.append(label, body);
        if (meta) {
            const metaEl = document.createElement('div');
            metaEl.className = 'ed-chat-meta';
            metaEl.textContent = meta;
            wrap.appendChild(metaEl);
        }
        return { wrap, body };
    }

    function _chatRender(proj) {
        const st = proj.__chat;
        const list = proj.querySelector('[data-testid="ed-chat-msgs"]');
        if (!list) return;
        list.replaceChildren();
        if (!st.messages.length) {
            const empty = document.createElement('div');
            empty.className = 'ed-chat-empty';
            empty.textContent = 'Ask about the code. Attach the active file or a selection, then send. Ctrl+Alt+I toggles this panel.';
            list.appendChild(empty);
            return;
        }
        for (const msg of st.messages) {
            const isAssistant = msg.role === 'assistant';
            const meta = msg.usage ? `${msg.model || ''} · ${msg.usage.output_tokens ?? msg.usage.completion_tokens ?? '?'} tok · ${msg.seconds ?? '?'}s` : '';
            const turn = _chatTurnEl(msg.role, isAssistant ? '' : (msg.display ?? msg.content), meta);
            if (isAssistant) {
                turn.body.remove();
                _chatRenderBody(proj, turn.wrap, msg.content);
            }
            list.appendChild(turn.wrap);
        }
        list.scrollTop = list.scrollHeight;
    }

    const CHAT_AUTO_KEY = 'ed-chat-auto';
    const CHAT_AUTO_SKIP = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', 'target']);

    function _chatAutoPref(value) {
        try {
            if (value === undefined) return localStorage.getItem(CHAT_AUTO_KEY) !== '0';
            localStorage.setItem(CHAT_AUTO_KEY, value ? '1' : '0');
        } catch { /* private mode */ }
        return Boolean(value);
    }

    /** Breadth-first listing of the project, small enough to send with every message. */
    async function _chatTree(proj, maxDepth = 2, maxEntries = 128) {
        const root = proj.dataset.root;
        if (!root) return '';
        const lines = [];
        let budget = maxEntries;
        let level = [{ dir: root, depth: 0, indent: 0 }];
        while (level.length && budget > 0) {
            const next = [];
            for (const node of level) {
                if (budget <= 0) break;
                let files = [];
                try {
                    const resp = apiFetch(`/api/files?path=${encodeURIComponent(node.dir)}`);
                    const data = await resp.then((r) => (r.ok ? r.json() : { files: [] }));
                    files = data.files || [];
                } catch { files = []; }
                files = files
                    .filter((f) => !f.name.startsWith('.git') && !CHAT_AUTO_SKIP.has(f.name))
                    .sort((a, b) => (b.is_dir - a.is_dir) || a.name.localeCompare(b.name, undefined, { numeric: true }));
                for (const f of files) {
                    if (budget <= 0) break;
                    budget -= 1;
                    lines.push(`${'  '.repeat(node.indent)}${f.name}${f.is_dir ? '/' : ''}`);
                    if (f.is_dir && node.depth + 1 < maxDepth) next.push({ dir: f.path, depth: node.depth + 1, indent: node.indent + 1 });
                }
            }
            level = next;
        }
        return lines.join('\n');
    }

    /** What the chat sends automatically: tree + open tabs + active file. */
    async function _chatAutoContext(proj) {
        const root = proj.dataset.root || '';
        const tabs = (proj.__tabs || []).map((t) => `${t.path}${t.dirty ? ' (unsaved)' : ''}`);
        const active = proj.__active;
        const activeText = active?.st?.getValue ? active.st.getValue() : '';
        const parts = [`[project ${root || '(none)'}]`];
        const tree = await _chatTree(proj);
        if (tree) parts.push(`[tree]\n${tree}`);
        if (tabs.length) parts.push(`[open tabs]\n${tabs.join('\n')}`);
        if (activeText) {
            const cut = activeText.slice(0, 12000);
            parts.push(`[active file ${active.path}${activeText.length > cut.length ? ' (head 12k)' : ''}]\n\`\`\`\n${cut}\n\`\`\``);
        }
        const text = parts.join('\n\n');
        const info = {
            label: `${root.split('/').filter(Boolean).pop() || 'project'} · ${tabs.length} tab(s)` +
                (active ? ` · ${active.path.split('/').pop()}` : '') + ` · ${text.length} znaków`,
        };
        proj.__chat.autoInfo = info;
        return { text, label: info.label };
    }

    function _chatAttach(proj, kind) {
        const st = proj.__chat;
        const tab = proj.__active;
        const text = tab?.st?.getValue ? tab.st.getValue() : '';
        if (!tab || !text) { _ctx.notifications.toast('Open a file first', 'warning'); return; }
        if (kind === 'selection') {
            const sel = tab.st.cm ? tab.st.cm.getSelection() : '';
            if (!sel || !sel.trim()) { _ctx.notifications.toast('Select some code first', 'warning'); return; }
            st.context.push({ kind: 'selection', path: tab.path, text: sel });
        } else {
            const label = `${tab.path}${text.length > 20000 ? ' (head 20k)' : ''}`;
            st.context.push({ kind: 'file', path: tab.path, text: text.slice(0, 20000), label });
            if (text.length > 20000) _ctx.notifications.toast('File attached truncated to 20 000 characters', 'warning');
        }
        _chatRenderContext(proj);
    }

    function _chatRenderContext(proj) {
        const st = proj.__chat;
        const box = proj.querySelector('[data-chat-ctx]');
        if (!box) return;
        box.replaceChildren();
        if (st.auto) {
            const autoChip = document.createElement('span');
            autoChip.className = 'ed-chat-chip ed-chat-chip-auto';
            autoChip.textContent = `⚡ ${st.autoInfo?.label || 'auto context'}`;
            autoChip.title = 'Sent automatically with every message';
            box.appendChild(autoChip);
        }
        box.hidden = !st.auto && !st.context.length;
        st.context.forEach((item, index) => {
            const chip = document.createElement('span');
            chip.className = 'ed-chat-chip';
            const name = document.createElement('span');
            name.textContent = `${item.kind === 'selection' ? '✂' : '📄'} ${item.path}`;
            name.title = item.path;
            const x = document.createElement('button');
            x.textContent = '✕';
            x.title = 'Remove';
            x.onclick = () => { st.context.splice(index, 1); _chatRenderContext(proj); };
            chip.append(name, x);
            box.appendChild(chip);
        });
    }

    function _chatInsert(proj, code) {
        const tab = proj.__active;
        const st = tab?.st;
        if (!st) return false;
        if (st.cm) {
            st.cm.replaceSelection(code, 'end');
            st.cm.focus();
            return true;
        }
        const ta = st.__container?.querySelector('.ed-textarea-fb');
        if (!ta) return false;
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? start;
        ta.value = ta.value.slice(0, start) + code + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = start + code.length;
        ta.focus();
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
    }

    function _chatPrompt(proj, auto) {
        const st = proj.__chat;
        const body = []
            .concat(auto ? [auto.text] : [])
            .concat(st.context.map((c) => (c.kind === 'selection'
                ? `[selection from ${c.path}]\n\`\`\`\n${c.text}\n\`\`\``
                : `[file ${c.path}]\n\`\`\`\n${c.text}\n\`\`\``)))
            .concat([st.draft]);
        return body.join('\n\n');
    }

    function _chatShellQuote(text) {
        return `'${String(text).replace(/'/g, `'\\''`)}'`;
    }

    /** Hand the draft (or the last question) to pi in a terminal pane of this project. */
    function _chatToPi(proj) {
        const st = proj.__chat;
        const shell = proj.closest('.ed-shell');
        const tst = shell ? _termStates.get(shell) : null;
        if (!tst) { _ctx.notifications.toast('Open the terminal panel first', 'warning'); return; }
        const draft = (st.draft || '').trim();
        const last = [...st.messages].reverse().find((m) => m.role === 'user');
        // `display` is the text the user typed; `content` carries the injected context.
        const prompt = draft || String(last?.display || '').trim();
        if (tst.panel.querySelector('[data-testid="ed-panel-body"]').hasAttribute('hidden')) _termToggle(tst);
        _termAddSession(tst);
        const sess = tst.sessions[tst.sessions.length - 1];
        if (!sess) return;
        // pi takes the first message as its opening prompt; without one it just runs.
        sess.pendingCommand = prompt ? `pi ${_chatShellQuote(prompt)}` : 'pi';
        if (sess.ws && sess.ws.readyState === WebSocket.OPEN) _termFlushPendingCommand(sess);
        _ctx.notifications.toast(prompt ? 'Starting pi with this prompt…' : 'Starting pi…', 'info');
    }

    function _chatStop(proj) {
        const st = proj.__chat;
        if (st?.abort) { try { st.abort.abort(); } catch { /* already gone */ } }
        st.streaming = false;
        st.abort = null;
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        const send = dock?.querySelector('[data-chat="send"]');
        const stop = dock?.querySelector('[data-chat="stop"]');
        if (send) send.disabled = false;
        if (stop) stop.hidden = true;
    }

    async function _chatSend(proj) {
        const st = proj.__chat;
        if (!st || st.streaming) return;
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        const input = dock?.querySelector('[data-testid="ed-chat-input"]');
        const text = (input?.value || '').trim();
        if (!text) return;
        if (!st.provider || !st.model) {
            _chatHint(proj, 'Pick a provider and a model first (⚙ for keys)', 'error');
            return;
        }
        const display = text;
        st.draft = text;
        const auto = st.auto ? await _chatAutoContext(proj).catch(() => null) : null;
        _chatRenderContext(proj);
        const content = _chatPrompt(proj, auto);
        const userMsg = { role: 'user', content, display };
        st.messages.push(userMsg);
        st.context = [];
        _chatRenderContext(proj);
        if (input) input.value = '';
        const list = dock.querySelector('[data-testid="ed-chat-msgs"]');
        const userEl = _chatTurnEl('user', display);
        if (list?.querySelector('.ed-chat-empty')) list.replaceChildren();
        list?.appendChild(userEl.wrap);
        const assistant = _chatTurnEl('assistant', '');
        list?.appendChild(assistant.wrap);
        if (list) list.scrollTop = list.scrollHeight;

        st.streaming = true;
        st.abort = new AbortController();
        const send = dock.querySelector('[data-chat="send"]');
        const stop = dock.querySelector('[data-chat="stop"]');
        if (send) send.disabled = true;
        if (stop) stop.hidden = false;
        _chatHint(proj, `Streaming from ${st.provider}/${st.model}…`);

        let collected = '';
        let usage = null;
        let seconds = null;
        try {
            const res = await fetch(`${CHAT_BASE}/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'text/event-stream',
                    Authorization: `Bearer ${_chatToken()}`,
                },
                body: JSON.stringify({
                    provider: st.provider,
                    model: st.model,
                    conversation_id: st.conversationId,
                    messages: st.messages.map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })),
                }),
                signal: st.abort.signal,
            });
            if (!res.ok) {
                let detail = `HTTP ${res.status}`;
                try { const data = await res.json(); detail = data.detail || data.error || detail; } catch { /* not json */ }
                throw new Error(detail);
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let cut;
                while ((cut = buffer.indexOf('\n\n')) !== -1) {
                    const frame = buffer.slice(0, cut).trim();
                    buffer = buffer.slice(cut + 2);
                    if (!frame.startsWith('data:')) continue;
                    let event = null;
                    try { event = JSON.parse(frame.slice(5).trim()); } catch { continue; }
                    if (event.conversation_id) st.conversationId = event.conversation_id;
                    if (typeof event.delta === 'string') {
                        collected += event.delta;
                        assistant.body.textContent = collected;
                        if (list) list.scrollTop = list.scrollHeight;
                    }
                    if (event.usage) usage = event.usage;
                    if (event.seconds) seconds = event.seconds;
                    if (event.error) throw new Error(event.error);
                    if (event.done) {
                        if (event.conversation_id) st.conversationId = event.conversation_id;
                        if (event.chars != null && !collected) collected = '';
                    }
                }
            }
            const msg = { role: 'assistant', content: collected, usage, seconds, model: st.model };
            st.messages.push(msg);
            _chatRenderBody(proj, assistant.wrap, collected);
            if (usage || seconds) {
                const meta = document.createElement('div');
                meta.className = 'ed-chat-meta';
                const out = usage?.output_tokens ?? usage?.completion_tokens ?? '?';
                meta.textContent = `${st.model} · ${out} tok · ${seconds ?? '?'}s`;
                assistant.wrap.appendChild(meta);
            }
            _chatHint(proj, '');
        } catch (err) {
            if (err?.name === 'AbortError') {
                if (collected) st.messages.push({ role: 'assistant', content: collected, display: `${collected}\n\n[stopped]` });
                assistant.body.textContent = `${collected}\n\n[stopped]`;
                _chatHint(proj, 'Stopped');
            } else {
                const reason = err?.message || String(err);
                const errEl = _chatTurnEl('error', reason);
                assistant.wrap.replaceWith(errEl.wrap);
                _chatHint(proj, reason, 'error');
            }
        } finally {
            st.streaming = false;
            st.abort = null;
            if (send) send.disabled = false;
            if (stop) stop.hidden = true;
            if (list) list.scrollTop = list.scrollHeight;
        }
    }

    async function _chatHistory(proj) {
        const st = proj.__chat;
        const list = proj.querySelector('[data-testid="ed-chat-msgs"]');
        if (!list) return;
        list.replaceChildren();
        const head = document.createElement('div');
        head.className = 'ed-chat-empty';
        head.textContent = 'Conversations on this NAS — click one to continue it.';
        list.appendChild(head);
        let items = [];
        try {
            const data = await _chatJson(proj, '/conversations');
            items = data.conversations || [];
        } catch (err) {
            _chatHint(proj, `History unavailable: ${err?.detail || err?.message || err}`, 'error');
            return;
        }
        if (!items.length) {
            const none = document.createElement('div');
            none.className = 'ed-chat-empty';
            none.textContent = 'No conversations yet.';
            list.appendChild(none);
            return;
        }
        for (const item of items) {
            const row = document.createElement('button');
            row.className = 'ed-tree-menu-item';
            row.style.textAlign = 'left';
            row.textContent = `${item.title || '(untitled)'} — ${item.model || ''} · ${item.messages} msgs`;
            row.onclick = async () => {
                try {
                    const convo = await _chatJson(proj, `/conversations/${encodeURIComponent(item.id)}`);
                    st.conversationId = convo.id;
                    st.provider = convo.provider || st.provider;
                    st.model = convo.model || st.model;
                    st.messages = (convo.messages || []).map((m) => ({
                        role: m.role,
                        content: m.content,
                        display: m.role === 'user' ? (m.display || m.content) : undefined,
                        usage: m.usage,
                        seconds: m.seconds,
                        model: m.model,
                    }));
                    _chatRender(proj);
                    const ps = proj.querySelector('[data-chat-provider]');
                    if (ps && convo.provider) ps.value = convo.provider;
                    await _chatLoadModels(proj, convo.provider || st.provider, false);
                } catch (err) {
                    _chatHint(proj, `Cannot open: ${err?.detail || err?.message || err}`, 'error');
                }
            };
            list.appendChild(row);
        }
    }


    return {
        _chatToggle, _chatSetOpen, _initChat,
    };
}
