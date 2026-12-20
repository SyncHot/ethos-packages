// ── Editor mount, find/replace, multi-cursor and save (extracted from
// app.js — #218). Same blob-module constraint as tabs.js: the core imports
// the package entry as a blob, so app.js fetches this file through the
// package UI asset endpoint and calls createFindModule(H) with the shared
// host object. The function bodies below are a verbatim move of app.js lines
// 4046–4635 as of commit 47265b0 (#218, P3-04c) — no behavior change.

export function createFindModule(H) {
    const {
        _states, _editorSettings, _el, _frag, _nameOf, _detectMode, _loadFile,
        _persistSettings, _refreshGit, _releaseEditorState, _updateWindowTitle,
        _askFileConflict, apiFetch, addNotification, escapeHtml, showFormModal,
        TAB_SPACES, WRAP_STORAGE_KEY,
    } = H;
    // Owned by tabs.js and attached to the host after this module is created.
    const _openTab = (...args) => H._openTab(...args);
    const _loadTab = (...args) => H._loadTab(...args);
    const _renderTabs = (...args) => H._renderTabs(...args);

    function _togglePreview(containerEl, st, btn) {
        const existing = containerEl.querySelector('.ed-md-preview');
        if (existing) {
            existing.remove();
            st.__preview = false;
            if (st.cm && st.__previewHandler) {
                try { st.cm.off('change', st.__previewHandler); } catch {}
                delete st.__previewHandler;
            }
            if (st.cm) { try { st.cm.refresh(); } catch {} }
            if (btn) btn.textContent = 'Preview';
            return;
        }
        if (!st.cm) return;
        const wrap = _el('div', 'ed-md-preview');
        const body = _el('div', 'ed-md-body');
        wrap.appendChild(body);
        const render = () => {
            if (window.marked && window.DOMPurify) {
                try {
                    body.innerHTML = window.DOMPurify.sanitize(
                        window.marked.parse(st.getValue(), { gfm: true, breaks: false }));
                } catch (e) {
                    body.textContent = `Markdown render failed: ${e.message}`;
                }
            } else {
                body.textContent = 'Markdown preview library failed to load from the CDN.';
            }
        };
        render();
        containerEl.appendChild(wrap);
        st.__preview = true;
        let timer = 0;
        st.__previewHandler = () => { clearTimeout(timer); timer = setTimeout(render, 200); };
        st.cm.on('change', st.__previewHandler);
        if (btn) btn.textContent = 'Editor';
    }

    // ── Editor mounting (CodeMirror + fallback) ────────────────────────────────
    function _mountEditor(containerEl, st, handlers) {
        const lang = _detectMode(st.path);
        const useCM = typeof CodeMirror !== 'undefined';
        if (useCM) {
            const d = _el('div', 'ed-cm');
            d.dataset.testid = 'ed-textarea';
            containerEl.replaceChildren(d);
        } else {
            const ta = document.createElement('textarea');
            ta.className = 'ed-textarea-fb';
            ta.dataset.testid = 'ed-textarea';
            ta.spellcheck = false;
            containerEl.replaceChildren(ta);
        }

        let cm = null, ta = null;
        st.wrap = _editorSettings.wrap;

        if (useCM) {
            const crlf = st.eol === 'crlf';
            cm = CodeMirror(containerEl.querySelector('.ed-cm'), {
                value: st.original,
                mode: lang ? lang.mode : 'text/plain',
                lineNumbers: true,
                theme: 'ed-vscode',
                matchBrackets: true,
                autoCloseBrackets: _editorSettings.autoCloseBrackets,
                foldGutter: true,
                gutters: ['CodeMirror-linenumbers', 'ed-diff-gutter', 'CodeMirror-foldgutter'],
                styleActiveLine: true,
                lineWrapping: st.wrap,
                indentUnit: _editorSettings.tabSize,
                tabSize: _editorSettings.tabSize,
                indentWithTabs: !!_editorSettings.useTabs,
                lineSeparator: crlf ? '\r\n' : '\n',
            });
            try { cm.getWrapperElement().style.fontSize = `${_editorSettings.fontSize}px`; } catch {}
        } else {
            ta = containerEl.querySelector('.ed-textarea-fb');
            ta.value = st.original;
            ta.wrap = st.wrap ? 'soft' : 'off';
        }
        st.cm = cm;
        st.__container = containerEl;
        st.getValue = () => (cm ? cm.getValue() : ta.value);

        const updateDirty = () => {
            const dirty = st.original !== null && st.getValue() !== st.original;
            if (dirty === st.dirty) return;
            st.dirty = dirty;
            if (handlers.onDirty) handlers.onDirty(dirty);
            clearTimeout(st.__autosaveTimer);
            if (dirty && _editorSettings.autoSave && handlers.onSave) {
                st.__autosaveTimer = setTimeout(() => {
                    if (st.dirty && !st.saving && !st.binary) handlers.onSave();
                }, 1200);
            }
        };

        const updateCursor = () => { if (handlers.onCursor) handlers.onCursor(); };

        if (cm) {
            cm.on('change', updateDirty);
            cm.on('cursorActivity', updateCursor);
            st.__findChange = () => {
                const f = st.__find;
                if (!f || !f.open) return;
                clearTimeout(st.__findTimer);
                st.__findTimer = setTimeout(() => _findRefresh(st, false), 120);
            };
            cm.on('change', st.__findChange);
            cm.setOption('extraKeys', {
                'Ctrl-S': () => handlers.onSave(),
                'Cmd-S': () => handlers.onSave(),
                // CM5 extraKeys are matched by exact property name against the
                // event-built key name — modifiers concatenate Alt, Ctrl, Cmd, Shift
                // in that order, so Ctrl+Shift+S arrives as "Shift-Ctrl-S".
                'Shift-Ctrl-S': () => { if (handlers.onSaveAs) handlers.onSaveAs(); },
                'Shift-Cmd-S': () => { if (handlers.onSaveAs) handlers.onSaveAs(); },
                'Alt-Z': () => handlers.onWrap(),
                'Ctrl-F': () => _findOpen(st, false),
                'Cmd-F': () => _findOpen(st, false),
                'Ctrl-H': () => _findOpen(st, true),
                'Cmd-H': () => _findOpen(st, true),
                'F3': () => _findStep(st, 1),
                'Shift-F3': () => _findStep(st, -1),
                'Esc': () => {
                    if (st.__find && st.__find.open) { _findClose(st); return; }
                    return CodeMirror.Pass;
                },
                'Ctrl-G': () => { if (CodeMirror.commands.jumpToLine) CodeMirror.commands.jumpToLine(cm); },
                'Alt-G': () => { if (CodeMirror.commands.jumpToLine) CodeMirror.commands.jumpToLine(cm); },
                'Ctrl-D': () => _selectNextOccurrence(cm),
                'Cmd-D': () => _selectNextOccurrence(cm),
                'Shift-Ctrl-L': () => _selectAllOccurrences(cm),
                'Shift-Cmd-L': () => _selectAllOccurrences(cm),
            });
            // CM5 does not re-layout when its container resizes (window drag,
            // maximize, snap) — refresh on size change, rAF-throttled.
            if (typeof ResizeObserver !== 'undefined') {
                const d = containerEl.querySelector('.ed-cm');
                let lastW = 0, lastH = 0, raf = 0;
                const ro = new ResizeObserver(() => {
                    const w = d.offsetWidth, h = d.offsetHeight;
                    if (w === lastW && h === lastH) return;
                    lastW = w; lastH = h;
                    if (raf) return;
                    raf = requestAnimationFrame(() => {
                        raf = 0;
                        try { if (st.cm) st.cm.refresh(); } catch {}
                    });
                });
                ro.observe(d);
                st.resizeObserver = ro;
            }
        } else {
            ta.addEventListener('input', updateDirty);
            ta.addEventListener('keyup', updateCursor);
            ta.addEventListener('click', updateCursor);
            ta.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    handlers.onSave();
                    return;
                }
                if (e.altKey && e.key.toLowerCase() === 'z') {
                    e.preventDefault();
                    handlers.onWrap();
                    return;
                }
                if (e.key === 'Tab' && !e.shiftKey) {
                    e.preventDefault();
                    const s = ta.selectionStart, en = ta.selectionEnd;
                    ta.value = ta.value.slice(0, s) + TAB_SPACES + ta.value.slice(en);
                    ta.selectionStart = ta.selectionEnd = s + TAB_SPACES.length;
                    updateDirty();
                    updateCursor();
                }
            });
        }
    }

    function _toggleWrap(containerEl, st) {
        if (!st) return;
        st.wrap = !st.wrap;
        _persistSettings({ wrap: st.wrap });
        try { localStorage.setItem(WRAP_STORAGE_KEY, st.wrap ? '1' : '0'); } catch {}
        if (st.cm) {
            st.cm.setOption('lineWrapping', st.wrap);
        } else {
            const ta = containerEl.querySelector('.ed-textarea-fb');
            if (ta) ta.wrap = st.wrap ? 'soft' : 'off';
        }
    }

    // ── In-file Find / Replace bar ─────────────────────────────────────────────
    // Our own VS Code-style widget (the CodeMirror dialog is functional but
    // visually inconsistent and has no match counter).
    const FIND_MAX_MATCHES = 10000;

    function _findState(st) {
        if (!st.__find) {
            st.__find = { open: false, replace: false, caseSensitive: false, regex: false, matches: [], index: -1 };
        }
        return st.__find;
    }

    function _findBuildBar(st) {
        if (st.__findBar && st.__findBar.isConnected) return st.__findBar;
        const bar = _el('div', 'ed-findbar');
        bar.dataset.testid = 'ed-findbar';
        bar.hidden = true;
        bar.appendChild(_frag(`
            <div class="ed-findbar-row">
                <input class="ed-findbar-input ed-findbar-query" placeholder="Find" spellcheck="false" autocomplete="off">
                <span class="ed-findbar-count" data-testid="ed-findbar-count"></span>
                <button class="ed-tb-btn" data-find="prev" title="Previous match (Shift+F3)">↑</button>
                <button class="ed-tb-btn" data-find="next" title="Next match (F3)">↓</button>
                <button class="ed-findbar-opt" data-opt="case" title="Match Case">Aa</button>
                <button class="ed-findbar-opt" data-opt="regex" title="Use Regular Expression">.*</button>
                <button class="ed-tb-btn" data-find="toggle-replace" title="Toggle Replace (Ctrl+H)">↔</button>
                <button class="ed-tb-btn" data-find="close" title="Close (Esc)">×</button>
            </div>
            <div class="ed-findbar-replace-row" hidden>
                <input class="ed-findbar-input ed-findbar-replace" placeholder="Replace" spellcheck="false" autocomplete="off">
                <button class="ed-tb-btn" data-find="replace" title="Replace">Replace</button>
                <button class="ed-tb-btn" data-find="replace-all" title="Replace All">All</button>
            </div>`));
        st.__container.appendChild(bar);
        st.__findBar = bar;

        const query = bar.querySelector('.ed-findbar-query');
        const replaceInp = bar.querySelector('.ed-findbar-replace');
        query.addEventListener('input', () => { _findState(st).index = -1; _findRefresh(st, true); });
        query.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); _findStep(st, e.shiftKey ? -1 : 1); }
            else if (e.key === 'Escape') { e.preventDefault(); _findClose(st); }
        });
        replaceInp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); _findReplace(st); }
            else if (e.key === 'Escape') { e.preventDefault(); _findClose(st); }
        });
        bar.querySelector('[data-find="prev"]').onclick = () => _findStep(st, -1);
        bar.querySelector('[data-find="next"]').onclick = () => _findStep(st, 1);
        bar.querySelector('[data-find="close"]').onclick = () => _findClose(st);
        bar.querySelector('[data-find="toggle-replace"]').onclick = () => _findToggleReplace(st);
        bar.querySelector('[data-find="replace"]').onclick = () => _findReplace(st);
        bar.querySelector('[data-find="replace-all"]').onclick = () => _findReplaceAll(st);
        for (const opt of bar.querySelectorAll('.ed-findbar-opt')) {
            opt.onclick = () => {
                const f = _findState(st);
                if (opt.dataset.opt === 'case') f.caseSensitive = !f.caseSensitive;
                else f.regex = !f.regex;
                opt.classList.toggle('on', opt.dataset.opt === 'case' ? f.caseSensitive : f.regex);
                f.index = -1;
                _findRefresh(st, true);
                query.focus();
            };
        }
        return bar;
    }

    function _findOpen(st, replace = false) {
        if (!st || !st.cm) return;
        const bar = _findBuildBar(st);
        const f = _findState(st);
        f.open = true;
        if (replace) f.replace = true;
        bar.hidden = false;
        bar.querySelector('.ed-findbar-replace-row').hidden = !f.replace;
        const query = bar.querySelector('.ed-findbar-query');
        const sel = st.cm.getSelection();
        if (sel && !sel.includes('\n') && document.activeElement !== query) {
            query.value = sel;
            f.index = -1;
        }
        _findRefresh(st, true);
        query.focus();
        query.select();
    }

    function _findClose(st) {
        if (!st || !st.__findBar) return;
        st.__findBar.hidden = true;
        _findState(st).open = false;
        if (st.cm) { try { st.cm.focus(); } catch {} }
    }

    function _findToggleReplace(st) {
        const f = _findState(st);
        f.replace = !f.replace;
        st.__findBar.querySelector('.ed-findbar-replace-row').hidden = !f.replace;
        if (f.replace) st.__findBar.querySelector('.ed-findbar-replace').focus();
    }

    /** Recompute matches; jump to the nearest one. Returns null on a bad regex. */
    function _findMatches(st) {
        const f = _findState(st);
        const query = st.__findBar.querySelector('.ed-findbar-query').value;
        f.matches = [];
        if (!query) return f.matches;
        let cursor;
        try {
            cursor = st.cm.getSearchCursor(query, { line: 0, ch: 0 },
                { caseFold: !f.caseSensitive, regex: f.regex });
        } catch {
            return null;
        }
        while (cursor.findNext()) {
            f.matches.push({ from: cursor.from(), to: cursor.to() });
            if (f.matches.length >= FIND_MAX_MATCHES) break;
        }
        return f.matches;
    }

    function _findRefresh(st, jump = false) {
        const bar = st.__findBar;
        if (!bar || bar.hidden) return;
        const f = _findState(st);
        const countEl = bar.querySelector('.ed-findbar-count');
        const matches = _findMatches(st);
        if (matches === null) {
            f.index = -1;
            countEl.textContent = 'Bad regex';
            countEl.classList.add('bad');
            return;
        }
        countEl.classList.remove('bad');
        if (!matches.length) {
            f.index = -1;
            countEl.textContent = bar.querySelector('.ed-findbar-query').value ? 'No results' : '';
            return;
        }
        if (f.index < 0 || f.index >= matches.length) {
            const cur = st.cm.getCursor();
            let i = matches.findIndex(m =>
                CodeMirror.cmpPos(m.from, cur) >= 0 || CodeMirror.cmpPos(m.to, cur) >= 0);
            if (i < 0) i = 0;
            f.index = i;
        }
        countEl.textContent = `${f.index + 1} of ${matches.length}`;
        if (jump) _findSelect(st, f.index);
    }

    function _findSelect(st, index) {
        const m = _findState(st).matches[index];
        if (!m) return;
        st.cm.setSelection(m.from, m.to);
        st.cm.scrollIntoView({ from: m.from, to: m.to }, 80);
    }

    function _findStep(st, dir) {
        if (!st || !st.cm) return;
        if (!st.__findBar || st.__findBar.hidden) { _findOpen(st, false); return; }
        const f = _findState(st);
        if (!f.matches.length) _findRefresh(st, false);
        if (!f.matches.length) return;
        f.index = (f.index + dir + f.matches.length) % f.matches.length;
        st.__findBar.querySelector('.ed-findbar-count').textContent = `${f.index + 1} of ${f.matches.length}`;
        _findSelect(st, f.index);
    }

    function _findReplace(st) {
        const f = _findState(st);
        if (!f.matches.length) return;
        const replacement = st.__findBar.querySelector('.ed-findbar-replace').value;
        if (f.index < 0 || f.index >= f.matches.length) f.index = 0;
        const m = f.matches[f.index];
        st.cm.replaceRange(replacement, m.from, m.to);
        _findRefresh(st, false);
        if (f.matches.length) _findSelect(st, Math.min(f.index, f.matches.length - 1));
        setTimeout(() => _findRefresh(st, false), 0);
    }

    function _findReplaceAll(st) {
        const f = _findState(st);
        if (!f.matches.length) { _findRefresh(st, false); return; }
        const replacement = st.__findBar.querySelector('.ed-findbar-replace').value;
        const total = f.matches.length;
        st.cm.operation(() => {
            for (let i = f.matches.length - 1; i >= 0; i--) {
                st.cm.replaceRange(replacement, f.matches[i].from, f.matches[i].to);
            }
        });
        addNotification(`Replaced ${total} occurrence(s)`, 'success');
        _findRefresh(st, false);
        setTimeout(() => _findRefresh(st, false), 0);
    }

    // ── Multi-cursor selection (Ctrl+D / Ctrl+Shift+L) ───────────────────────
    // CodeMirror 5 has no native multi-cursor; both commands rebuild the whole
    // selection list through cm.setSelections(). Collapsed cursors expand to the
    // word under them first (VS Code behaviour). Replace-all stays in the find
    // bar (_findReplaceAll) — these only extend the selection.
    const MULTI_SELECT_CAP = 2000;

    function _multiCursorSelections(cm) {
        return cm.listSelections().map((s) => {
            if (CodeMirror.cmpPos(s.anchor, s.head) === 0) return cm.findWordAt(s.head);
            return CodeMirror.cmpPos(s.anchor, s.head) <= 0 ? s : { anchor: s.head, head: s.anchor };
        });
    }

    function _multiCursorNeedle(cm, sels) {
        const last = sels[sels.length - 1];
        if (!last) return '';
        return cm.getValue().slice(cm.indexFromPos(last.anchor), cm.indexFromPos(last.head));
    }

    /** Ctrl+D — add the next occurrence of the current selection/word. */
    function _selectNextOccurrence(cm) {
        if (!cm) return;
        const doc = cm.getValue();
        const sels = _multiCursorSelections(cm);
        const needle = _multiCursorNeedle(cm, sels);
        if (!needle || !needle.trim()) return;
        let idx = doc.indexOf(needle, cm.indexFromPos(sels[sels.length - 1].head));
        while (idx !== -1) {
            const to = idx + needle.length;
            const overlaps = sels.some((s) => {
                const a = cm.indexFromPos(s.anchor), b = cm.indexFromPos(s.head);
                return idx < b && to > a;
            });
            if (!overlaps) break;
            idx = doc.indexOf(needle, to);
        }
        if (idx === -1) { addNotification('No more occurrences of the selection', 'info'); return; }
        sels.push({ anchor: cm.posFromIndex(idx), head: cm.posFromIndex(idx + needle.length) });
        cm.setSelections(sels);
        cm.scrollIntoView(sels[sels.length - 1].head);
        try { cm.focus(); } catch {}
    }

    /** Ctrl+Shift+L — select every occurrence of the current selection/word. */
    function _selectAllOccurrences(cm) {
        if (!cm) return;
        const doc = cm.getValue();
        const sels = _multiCursorSelections(cm);
        const needle = _multiCursorNeedle(cm, sels);
        if (!needle || !needle.trim()) return;
        const out = [];
        let idx = doc.indexOf(needle);
        while (idx !== -1 && out.length < MULTI_SELECT_CAP) {
            out.push({ anchor: cm.posFromIndex(idx), head: cm.posFromIndex(idx + needle.length) });
            idx = doc.indexOf(needle, idx + needle.length);
        }
        if (!out.length) return;
        cm.setSelections(out);
        if (out.length >= MULTI_SELECT_CAP) addNotification(`Capped at ${MULTI_SELECT_CAP} selections`, 'info');
        try { cm.focus(); } catch {}
    }

    // ── Save As ───────────────────────────────────────────────────────────────
    /** Save As (Ctrl+Shift+S): write the active buffer to a new path, then open it. */
    async function _saveAsActive(ctx) {
        if (ctx.proj) {
            const t = ctx.proj.__active;
            if (t && t.st) await _saveAs(t.el, t.st);
        } else {
            const st = _states.get(ctx.content);
            if (st) await _saveAs(ctx.content, st);
        }
    }

    async function _saveAs(containerEl, st) {
        if (!st || st.binary || !st.cm || typeof st.getValue !== 'function') return;
        const values = await showFormModal({
            title: 'Save As',
            confirmLabel: 'Save As',
            bodyHtml: `
                <div class="ed-np-form">
                    <label>Save the current buffer as</label>
                    <input class="ethos-modal-input" name="path" value="${escapeHtml(st.path)}" spellcheck="false">
                </div>`,
        });
        if (!values) return;
        const newPath = String(values.path || '').trim();
        if (!newPath) return;
        if (newPath === st.path) { await _save(containerEl); return; }
        try {
            // PUT /api/files/content only writes existing files (404 otherwise), so
            // a new target is created empty first via POST /api/files/touch.
            let exists = false;
            const statResp = await apiFetch(`/api/files/stat?path=${encodeURIComponent(newPath)}`);
            if (statResp.ok) {
                exists = true;
                const conf = await showFormModal({
                    title: 'Overwrite file?',
                    confirmLabel: 'Overwrite',
                    bodyHtml: `<div class="ed-np-form"><label>${escapeHtml(newPath)} already exists. Overwrite it?</label></div>`,
                });
                if (!conf) return;
            } else if (statResp.status !== 404) {
                let d; try { d = await statResp.json(); } catch {}
                throw new Error(d?.detail || `HTTP ${statResp.status}`);
            }
            if (!exists) {
                const touchResp = await apiFetch('/api/files/touch', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: newPath }),
                });
                if (!touchResp.ok) {
                    let d; try { d = await touchResp.json(); } catch {}
                    throw new Error(d?.detail || `HTTP ${touchResp.status}`);
                }
            }
            const resp = await apiFetch('/api/files/content', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: newPath, content: st.getValue(), encoding: st.encoding }),
            });
            if (!resp.ok) {
                let d; try { d = await resp.json(); } catch {}
                throw new Error(d?.detail || `HTTP ${resp.status}`);
            }
            addNotification(`Saved as ${_nameOf(newPath)}`, 'success');
            const proj = containerEl.closest ? containerEl.closest('.ed-proj') : null;
            if (proj && proj.dataset && proj.dataset.root) _openTab(proj, newPath);
            else await _loadFile(containerEl, newPath);
        } catch (e) {
            addNotification(e.message || 'Save As failed', 'error');
        }
    }

    // ── Save ───────────────────────────────────────────────────────────────────
    async function _save(containerEl, opts = {}) {
        const st = _states.get(containerEl);
        if (!st || st.binary || st.readOnly || st.saving || typeof st.getValue !== 'function') return false;
        st.saving = true;
        try {
            const payload = { path: st.path, content: st.getValue(), encoding: st.encoding };
            // Conflict detection: only send the baseline mtime when we actually
            // have one (files created after opening a tab report null).
            if (!opts.force && st.mtime != null) payload.mtime = st.mtime;
            const resp = await apiFetch('/api/files/content', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (resp.status === 409) {
                _askFileConflict(containerEl, st);
                return false;
            }
            if (!resp.ok) {
                let d; try { d = await resp.json(); } catch {}
                throw new Error(d?.detail || `HTTP ${resp.status}`);
            }
            const r = await resp.json().catch(() => ({}));
            if (typeof r.mtime === 'number') st.mtime = r.mtime;
            st.original = st.getValue();
            st.dirty = false;
            addNotification(`Saved ${_nameOf(st.path)}`, 'success');
            _updateWindowTitle(containerEl);
            const proj = containerEl.closest ? containerEl.closest('.ed-proj') : null;
            if (proj && proj.dataset?.root) {
                const tab = (proj.__tabs || []).find(t => t.el === containerEl);
                if (tab) { tab.dirty = false; _renderTabs(proj); }
                await _refreshGit(proj);
            }
            return true;
        } catch (e) {
            addNotification(e.message || 'Save failed', 'error');
            return false;
        } finally {
            st.saving = false;
        }
    }

    /** Reload an editor from disk (used by the conflict dialog and manual reload). */
    function _reloadEditor(containerEl) {
        const st = _states.get(containerEl);
        if (!st) return;
        const proj = containerEl.closest ? containerEl.closest('.ed-proj') : null;
        if (proj) {
            const tab = (proj.__tabs || []).find(t => t.el === containerEl);
            if (!tab) return;
            _releaseEditorState(st);
            _states.delete(tab.el);
            tab.st = null;
            tab.dirty = false;
            tab.el.replaceChildren(_el('div', 'ed-pane-loading', 'Reloading…'));
            _renderTabs(proj);
            _loadTab(proj, tab);
        } else {
            _releaseEditorState(st);
            _loadFile(containerEl, st.path);
        }
    }


    return {
        _togglePreview, _mountEditor, _toggleWrap,
        _findState, _findBuildBar, _findOpen, _findClose, _findToggleReplace,
        _findMatches, _findRefresh, _findSelect, _findStep, _findReplace,
        _findReplaceAll, _multiCursorSelections, _multiCursorNeedle,
        _selectNextOccurrence, _selectAllOccurrences,
        _saveAsActive, _saveAs, _save, _reloadEditor,
    };
}
