// ── Quick Open (Ctrl+P) and the command palette (Ctrl+Shift+P)
// (extracted from app.js — #221, P3-04d-2) ───────────────────────────────────
// Same blob-module constraint as shell-menus.js: app.js fetches this file
// through the package UI asset endpoint and calls createShellPaletteModule(H)
// with the shared host object. The function bodies below are a verbatim move
// of app.js lines 4148–4313 as of commit ef1b28e (#221) — no behavior change.
// Cross-module calls (_menuDefs/_activeSt from shell-menus.js, _openTab/
// _compareWithHead from tabs.js, _findOpen from find.js) resolve lazily
// through H so the modules can be instantiated in either order.

export function createShellPaletteModule(H) {
    const { _el, apiFetch, addNotification, _fileIconEl } = H;
    // Owned by other modules and attached to the host around this one —
    // resolve lazily through H.
    const _openTab = (...args) => H._openTab(...args);
    const _compareWithHead = (...args) => H._compareWithHead(...args);
    const _findOpen = (...args) => H._findOpen(...args);
    const _menuDefs = (...args) => H._menuDefs(...args);
    const _activeSt = (...args) => H._activeSt(...args);

// ── Quick Open (Ctrl+P) ────────────────────────────────────────────────────
function _quickOpen(proj) {
    if (!proj) { addNotification('Open a folder to use Quick Open', 'info'); return; }
    for (const el of document.querySelectorAll('.ed-quickopen')) el.remove();
    const root = proj.dataset.root.replace(/\/+$/, '');
    const overlay = _el('div', 'ed-quickopen');
    const box = _el('div', 'ed-quickopen-box');
    const input = document.createElement('input');
    input.className = 'ed-quickopen-input';
    input.placeholder = 'Search files by name…';
    input.spellcheck = false;
    input.dataset.testid = 'ed-quickopen-input';
    const list = _el('div', 'ed-quickopen-list');
    box.append(input, list);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    let items = [];
    let sel = 0;
    let seq = 0;
    let timer = 0;
    const render = () => {
        list.replaceChildren();
        if (!input.value.trim()) {
            list.appendChild(_el('div', 'ed-quickopen-empty', 'Type to search files…'));
            return;
        }
        if (!items.length) { list.appendChild(_el('div', 'ed-quickopen-empty', 'No matching files')); return; }
        items.forEach((it, i) => {
            const row = _el('div', `ed-quickopen-row${i === sel ? ' active' : ''}`);
            row.appendChild(_fileIconEl(it.path));
            row.appendChild(_el('span', 'ed-quickopen-name', it.name));
            row.appendChild(_el('span', 'ed-quickopen-path',
                it.path.startsWith(`${root}/`) ? it.path.slice(root.length + 1) : it.path));
            row.onclick = () => choose(it);
            list.appendChild(row);
        });
    };
    const close = () => {
        overlay.remove();
        document.removeEventListener('keydown', onKey, true);
    };
    const choose = (it) => { close(); _openTab(proj, it.path); };
    const load = async () => {
        const my = ++seq;
        const q = input.value.trim();
        if (!q) { items = []; render(); return; }
        try {
            const resp = await apiFetch(
                `/api/files/search?q=${encodeURIComponent(q)}&path=${encodeURIComponent(root)}&limit=60`);
            if (!resp.ok || my !== seq) return;
            const d = await resp.json();
            if (my !== seq) return;
            items = (d.results || []).filter(r => !r.is_dir);
            sel = 0;
            render();
        } catch {}
    };
    const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (items.length) { sel = (sel + 1) % items.length; render(); }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (items.length) { sel = (sel - 1 + items.length) % items.length; render(); }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (items[sel]) choose(items[sel]);
        }
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 150); });
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    render();
    setTimeout(() => input.focus(), 20);
}

// ── Command Palette (Ctrl+Shift+P) ─────────────────────────────────────────
function _commandPaletteItems(ctx) {
    const items = [];
    for (const menu of _menuDefs(ctx)) {
        for (const it of menu.items) {
            if (!it || it.sep || it.separator) continue;
            if (it.enabled === false) continue;
            items.push({ label: `${menu.label} › ${it.label}`, hint: it.hint || '', action: it.action });
        }
    }
    const proj = ctx.proj;
    const st = _activeSt(ctx);
    if (proj) {
        items.push({ label: 'File › Quick Open…', hint: 'Ctrl+P', action: () => _quickOpen(proj) });
        items.push({
            label: 'Git › Compare Active File with HEAD',
            action: () => { if (proj.__active) _compareWithHead(proj, proj.__active.path); },
        });
    }
    if (st) {
        items.push({ label: 'Editor › Find in File', hint: 'Ctrl+F', action: () => _findOpen(st, false) });
        items.push({ label: 'Editor › Replace in File', hint: 'Ctrl+H', action: () => _findOpen(st, true) });
    }
    return items;
}

function _showCommandPalette(ctx) {
    for (const el of document.querySelectorAll('.ed-quickopen')) el.remove();
    const overlay = _el('div', 'ed-quickopen');
    const box = _el('div', 'ed-quickopen-box');
    const input = document.createElement('input');
    input.className = 'ed-quickopen-input';
    input.placeholder = 'Type a command…';
    input.spellcheck = false;
    input.dataset.testid = 'ed-command-input';
    const list = _el('div', 'ed-quickopen-list');
    box.append(input, list);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const all = _commandPaletteItems(ctx);
    let items = all;
    let sel = 0;

    const render = () => {
        list.replaceChildren();
        if (!items.length) {
            list.appendChild(_el('div', 'ed-quickopen-empty', 'No matching commands'));
            return;
        }
        items.forEach((it, i) => {
            const row = _el('div', `ed-quickopen-row${i === sel ? ' active' : ''}`);
            row.appendChild(_el('span', 'ed-quickopen-name', it.label));
            if (it.hint) row.appendChild(_el('span', 'ed-quickopen-hint', it.hint));
            row.onclick = () => choose(it);
            list.appendChild(row);
        });
    };
    const close = () => {
        overlay.remove();
        input.removeEventListener('keydown', onKey);
    };
    const choose = (it) => { close(); it.action(); };
    const filter = () => {
        const q = input.value.trim().toLowerCase();
        items = q ? all.filter(it => it.label.toLowerCase().includes(q)) : all;
        sel = 0;
        render();
    };
    const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (items.length) { sel = (sel + 1) % items.length; render(); }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (items.length) { sel = (sel - 1 + items.length) % items.length; render(); }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (items[sel]) choose(items[sel]);
        }
    };
    input.addEventListener('input', filter);
    input.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    render();
    setTimeout(() => input.focus(), 20);
}

    return { _quickOpen, _commandPaletteItems, _showCommandPalette };
}
