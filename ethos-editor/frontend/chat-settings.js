// ── AI chat dock — provider configuration & settings view (#222, P3-04d-3) ───
// Second half of the chat-dock extraction: everything that owns or configures
// the provider list (`_chatProviders` state, model loading, the remembered
// pick and the settings form) lives here so that mutable state stays in one
// module; chat.js keeps the dock UI. Same blob-module pattern as terminal.js
// (#220): app.js fetches this file through the package UI asset endpoint,
// imports it and calls createChatSettingsModule(H). The bodies below are a
// verbatim move of app.js lines 1463–1534 and 2024–2173 (plus the CHAT_PICK_KEY
// / _chatProviders declarations) as of commit 1dcd43c (#222) — no behavior
// change. `_chatJson`/`_chatHint` belong to chat.js and resolve lazily through
// H so the two chat modules can be instantiated in either order.

export function createChatSettingsModule(H) {
    // Owned by chat.js and attached to the host after this module is created.
    const _chatJson = (...args) => H._chatJson(...args);
    const _chatHint = (...args) => H._chatHint(...args);


    const CHAT_PICK_KEY = 'ed-chat-pick';
    let _chatProviders = null;

    function _chatRemember(proj) {
        const st = proj.__chat;
        try { localStorage.setItem(CHAT_PICK_KEY, JSON.stringify({ provider: st.provider, model: st.model })); } catch { /* ignore */ }
    }

    async function _chatLoadProviders(proj, force = false) {
        if (_chatProviders && !force) { _chatApplyProviders(proj); return _chatProviders; }
        const data = await _chatJson(proj, '/providers');
        _chatProviders = data;
        _chatApplyProviders(proj);
        return data;
    }

    function _chatApplyProviders(proj) {
        const st = proj.__chat;
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        const sel = dock?.querySelector('[data-chat-provider]');
        if (!sel || !_chatProviders) return;
        const list = _chatProviders.providers || [];
        let remembered = null;
        try { remembered = JSON.parse(localStorage.getItem(CHAT_PICK_KEY) || 'null'); } catch { /* ignore */ }
        const preferred = st.provider || remembered?.provider || '';
        sel.replaceChildren(...list.map((p) => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.has_key || /local|ollama/.test(p.id) ? p.label : `${p.label} (no key)`;
            return opt;
        }));
        const chosen = list.find((p) => p.id === preferred) || list[0];
        if (!chosen) return;
        st.provider = chosen.id;
        sel.value = chosen.id;
        _chatLoadModels(proj, chosen.id, false).catch(() => {});
    }

    async function _chatLoadModels(proj, providerId, refresh) {
        const st = proj.__chat;
        const dock = proj.querySelector('[data-testid="ed-chat"]');
        const sel = dock?.querySelector('[data-chat-model]');
        if (!sel || !providerId) return;
        const conf = _chatProviders?.providers?.find((p) => p.id === providerId);
        let models = conf?.models || [];
        if (refresh || !models.length) {
            try {
                const data = await _chatJson(proj, `/models?provider=${encodeURIComponent(providerId)}${refresh ? '&refresh=1' : ''}`);
                models = data.models || models;
            } catch (err) {
                _chatHint(proj, `Model list failed: ${err?.detail || err?.message || err}`, 'error');
            }
        }
        let remembered = null;
        try { remembered = JSON.parse(localStorage.getItem(CHAT_PICK_KEY) || 'null'); } catch { /* ignore */ }
        const preferred = st.model || (remembered?.provider === providerId ? remembered.model : '') || conf?.default_model || '';
        sel.replaceChildren(...models.map((m) => {
            const opt = document.createElement('option');
            opt.value = m;
            opt.textContent = m;
            return opt;
        }));
        if (!models.length) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = '(no models — refresh or add one in settings)';
            sel.appendChild(opt);
        }
        const chosen = models.includes(preferred) ? preferred : (models[0] || '');
        st.model = chosen;
        sel.value = chosen;
        const conn = dock.querySelector('[data-chat-conn]');
        if (conn) conn.className = `ed-chat-conn ${models.length ? 'ok' : 'bad'}`;
        _chatRemember(proj);
    }

    function _chatSettings(proj) {
        const st = proj.__chat;
        const box = proj.querySelector('[data-testid="ed-chat-settings"]');
        const msgs = proj.querySelector('[data-testid="ed-chat-msgs"]');
        if (!box) return;
        if (st.view === 'settings') {
            st.view = 'chat';
            box.hidden = true;
            box.replaceChildren();
            if (msgs) msgs.hidden = false;
            return;
        }
        st.view = 'settings';
        box.hidden = false;
        if (msgs) msgs.hidden = true;
        const conf = _chatProviders?.providers?.find((p) => p.id === st.provider) || {};
        const field = (labelText, name, value, type = 'text', placeholder = '') => {
            const label = document.createElement('label');
            label.textContent = labelText;
            const input = document.createElement('input');
            input.type = type;
            input.dataset.field = name;
            input.value = value || '';
            if (placeholder) input.placeholder = placeholder;
            label.appendChild(input);
            return label;
        };
        const kindLabel = document.createElement('label');
        kindLabel.textContent = 'Provider type';
        const kindSel = document.createElement('select');
        kindSel.dataset.field = 'kind';
        for (const kind of (_chatProviders?.kinds || ['openai', 'anthropic', 'google', 'ollama'])) {
            const opt = document.createElement('option');
            opt.value = kind;
            opt.textContent = kind;
            kindSel.appendChild(opt);
        }
        kindSel.value = conf.kind || 'openai';
        kindLabel.appendChild(kindSel);

        const hint = document.createElement('div');
        hint.className = 'ed-chat-set-hint';
        hint.textContent = 'API keys stay in the package service on this NAS (assistant.json, mode 0600) and never reach the browser again. Leave the key field empty to keep the stored one.';

        const actions = document.createElement('div');
        actions.className = 'ed-chat-set-actions';
        const save = document.createElement('button');
        save.className = 'ed-chat-send';
        save.textContent = 'Save';
        const test = document.createElement('button');
        test.className = 'ed-tb-btn';
        test.textContent = 'Refresh models';
        const del = document.createElement('button');
        del.className = 'ed-tb-btn';
        del.textContent = 'Delete';
        del.classList.add('danger'); // --ed-error via .ed-tb-btn.danger (#140)
        const add = document.createElement('button');
        add.className = 'ed-tb-btn';
        add.textContent = '＋ provider';
        actions.append(save, test, del, add);

        const newIdField = field('New provider id (openai, deepseek, gemini, …)', 'id', '', 'text', 'my-provider');

        const fields = document.createElement('div');
        fields.className = 'ed-chat-set-fields';
        fields.append(
            field('Label', 'label', conf.label, 'text', 'OpenAI'),
            kindLabel,
            field('Base URL', 'base_url', conf.base_url, 'text', 'https://api.openai.com/v1'),
            field('API key', 'api_key', '', 'password', conf.has_key ? `stored (${conf.key_hint})` : 'sk-…'),
            field('Models (comma separated)', 'models', (conf.models || []).join(', '), 'text', 'gpt-5.4, gpt-5.4-mini'),
            field('Default model', 'default_model', conf.default_model, 'text', 'gpt-5.4'),
            field('New provider id (openai, deepseek, gemini, …)', 'id', '', 'text', 'my-provider'),
        );
        fields.style.display = 'flex';
        fields.style.flexDirection = 'column';
        fields.style.gap = '8px';
        box.replaceChildren(fields, hint, actions);

        const readFields = () => {
            const out = {};
            for (const input of box.querySelectorAll('[data-field]')) out[input.dataset.field] = input.value;
            return out;
        };
        save.onclick = async () => {
            const values = readFields();
            const payload = {
                id: st.provider,
                label: values.label,
                kind: values.kind,
                base_url: values.base_url,
                models: values.models.split(',').map((m) => m.trim()).filter(Boolean),
                default_model: values.default_model,
            };
            if (values.api_key.trim()) payload.api_key = values.api_key.trim();
            try {
                await _chatJson(proj, '/providers', { method: 'POST', body: JSON.stringify(payload) });
                await _chatLoadProviders(proj, true);
                _chatHint(proj, 'Saved');
                _chatSettings(proj);
            } catch (err) {
                _chatHint(proj, `Save failed: ${err?.detail || err?.message || err}`, 'error');
            }
        };
        test.onclick = () => {
            const values = readFields();
            _chatJson(proj, '/providers', { method: 'POST', body: JSON.stringify({ id: st.provider, models: values.models.split(',').map((m) => m.trim()).filter(Boolean) }) })
                .then(() => _chatLoadModels(proj, st.provider, true))
                .then(() => _chatHint(proj, 'Model list refreshed'))
                .catch((err) => _chatHint(proj, `Refresh failed: ${err?.detail || err?.message || err}`, 'error'));
        };
        del.onclick = async () => {
            try {
                await _chatJson(proj, `/providers/${encodeURIComponent(st.provider)}`, { method: 'DELETE' });
                _chatProviders = null;
                st.provider = '';
                st.model = '';
                await _chatLoadProviders(proj, true);
                _chatSettings(proj);
                _chatHint(proj, 'Provider deleted');
            } catch (err) {
                _chatHint(proj, `Delete failed: ${err?.detail || err?.message || err}`, 'error');
            }
        };
        add.onclick = async () => {
            const id = (fields.querySelector('[data-field="id"]')?.value || '').trim();
            if (!id) { _chatHint(proj, 'Type the id of the new provider first', 'error'); return; }
            const values = readFields();
            try {
                await _chatJson(proj, '/providers', {
                    method: 'POST',
                    body: JSON.stringify({
                        id,
                        label: values.label || id,
                        kind: values.kind || 'openai',
                        base_url: values.base_url || '',
                        models: values.models.split(',').map((m) => m.trim()).filter(Boolean),
                        default_model: values.default_model || '',
                        api_key: values.api_key.trim() || undefined,
                    }),
                });
                st.provider = id;
                await _chatLoadProviders(proj, true);
                _chatHint(proj, `Provider ${id} created`);
                _chatSettings(proj);
            } catch (err) {
                _chatHint(proj, `Create failed: ${err?.detail || err?.message || err}`, 'error');
            }
        };
    }

    /** Extracted verbatim from `_chatSetOpen` (#222): the dock preloads
     *  providers only when none is cached yet. Lives here because the
     *  `_chatProviders` state it reads belongs to this module. */
    function _ensureChatProviders(proj) {
        if (!_chatProviders) _chatLoadProviders(proj).catch(() => {});
    }

    return {
        _chatRemember, _chatLoadProviders, _chatApplyProviders, _chatLoadModels,
        _chatSettings, _ensureChatProviders,
    };
}
