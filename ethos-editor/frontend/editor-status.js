// ── Status bar, diff gutter markers and the file-conflict dialog
// (extracted from app.js — #223, P3-04d-4) ───────────────────────────────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/editor-status.js`),
// imports it as a blob module and calls createEditorStatusModule(H) with the shared host
// object H: every symbol app.js owns (state, helpers, constants) plus the
// sibling modules. The function bodies below are a verbatim move of app.js
// lines 2929–3113 as of commit e151637 (#223) — no behavior change.
//
// Cross-module notes (#223): `_indentLabel`, `_showIndentMenu` (shell-menus)
// and `_save`, `_reloadEditor` (find.js) are created after this module, so
// those four call sites resolve lazily through H instead of being
// destructured at factory creation. Everything else is on the host before
// this factory runs.

export function createEditorStatusModule(H) {
    const { _detectMode, _el, _nameOf, _showLanguageMenu, apiFetch } = H;

    /** "File changed on disk" dialog: Reload (discard buffer) / Overwrite / Cancel. */
    function _askFileConflict(containerEl, st) {
        for (const el of document.querySelectorAll('.ed-conflict-overlay')) el.remove();
        const overlay = _el('div', 'ed-unsaved-overlay ed-conflict-overlay');
        const box = _el('div', 'ed-unsaved-box');
        box.appendChild(_el('div', 'ed-unsaved-title', 'File Changed on Disk'));
        box.appendChild(_el('div', 'ed-unsaved-msg',
            `${_nameOf(st.path)} was modified outside the editor after it was opened. Saving now would overwrite those changes.`));
        const actions = _el('div', 'ed-unsaved-actions');
        const reload = _el('button', 'ed-ask-saveclose', 'Reload from Disk');
        reload.dataset.testid = 'ed-conflict-reload';
        const overwrite = _el('button', 'ed-ask-discard', 'Overwrite');
        overwrite.dataset.testid = 'ed-conflict-overwrite';
        const cancel = _el('button', 'ed-ask-cancel', 'Cancel');
        cancel.dataset.testid = 'ed-conflict-cancel';
        actions.append(reload, overwrite, cancel);
        box.appendChild(actions);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        reload.onclick = () => { overlay.remove(); H._reloadEditor(containerEl); };
        overwrite.onclick = async () => {
            overlay.remove();
            await H._save(containerEl, { force: true });
        };
        cancel.onclick = () => overlay.remove();
    }

    // ── Status bar ─────────────────────────────────────────────────────────────
    function _updateStatusBar(proj) {
        if (!proj || !proj.dataset) return;
        const git = proj.__git;
        const branchEl = proj.querySelector('[data-testid="ed-sb-branch"]');
        if (branchEl) {
            if (git && git.is_repo) {
                let txt = `⎇ ${git.branch || 'HEAD'}`;
                if (git.ahead != null && git.behind != null) {
                    const bits = [];
                    if (git.ahead) bits.push(`↑${git.ahead}`);
                    if (git.behind) bits.push(`↓${git.behind}`);
                    if (bits.length) txt += ` ${bits.join(' ')}`;
                }
                branchEl.textContent = txt;
                branchEl.hidden = false;
            } else {
                branchEl.hidden = true;
            }
        }
        const tab = proj.__active;
        if (!tab || !tab.st) return;
        const st = tab.st;
        const roEl = proj.querySelector('[data-testid="ed-readonly"]');
        if (roEl) roEl.hidden = !st.readOnly;
        const encEl = proj.querySelector('[data-testid="ed-enc"]');
        if (encEl) encEl.textContent = st.encoding === 'utf-8' ? 'UTF-8' : 'Latin-1';
        const eolEl = proj.querySelector('[data-testid="ed-eol"]');
        if (eolEl) eolEl.textContent = st.eol === 'crlf' ? 'CRLF' : 'LF';
        const spacesEl = proj.querySelector('[data-testid="ed-spaces"]');
        if (spacesEl) {
            spacesEl.textContent = H._indentLabel();
            spacesEl.classList.add('clickable');
            spacesEl.title = 'Indentation';
            spacesEl.onclick = () => H._showIndentMenu(spacesEl);
        }
        const langEl = proj.querySelector('[data-testid="ed-lang"]');
        if (langEl) {
            const l = st.langOverride || _detectMode(st.path);
            langEl.textContent = l ? l.label : 'Plain Text';
            langEl.title = 'Change language mode';
            langEl.classList.add('clickable');
            langEl.onclick = () => _showLanguageMenu(st, langEl, () => _updateStatusBar(proj));
        }
        _updateStatusBarCursor(proj);
    }

    function _updateStatusBarCursor(proj) {
        const tab = proj.__active;
        const posEl = proj.querySelector('[data-testid="ed-pos"]');
        const selEl = proj.querySelector('[data-testid="ed-sel"]');
        if (!tab || !tab.st || !tab.st.cm || !posEl) return;
        const cm = tab.st.cm;
        const cur = cm.getCursor();
        posEl.textContent = `Ln ${cur.line + 1}, Col ${cur.ch + 1}`;
        const sel = cm.getSelection();
        if (sel) {
            selEl.hidden = false;
            selEl.textContent = `Sel ${sel.length}`;
        } else {
            selEl.hidden = true;
        }
    }

    // ── Git diff gutter markers ────────────────────────────────────────────────
    /**
     * Parse a unified diff into 0-indexed NEW-file line numbers:
     *  added   — lines that exist in the working tree but not in HEAD
     *  deleted — the line just before each deleted line (where the red mark sits)
     */
    function _parseUnifiedDiff(text) {
        const added = new Set();
        const deleted = new Set();
        let newLine = 1; // 1-based new-file line number of the next line
        for (const line of text.split('\n')) {
            const h = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
            if (h) { newLine = parseInt(h[1], 10); continue; }
            if (line.startsWith('+')) {
                added.add(newLine - 1);
                newLine++;
            } else if (line.startsWith('-')) {
                if (newLine > 1) deleted.add(newLine - 2);
            } else if (line.startsWith(' ')) {
                newLine++;
            }
        }
        return { added, deleted };
    }

    async function _applyDiffMarkers(proj, tab) {
        const cm = tab.st && tab.st.cm;
        if (!cm || !tab.el.isConnected) return;
        _clearDiffMarkers(tab);
        const git = proj.__git;
        if (!git || !git.is_repo) return;
        const root = proj.dataset.root.replace(/\/+$/, '');
        if (!tab.path.startsWith(`${root}/`)) return;
        const rel = tab.path.slice(root.length + 1);
        if (!git.files.some(f => f.path === rel)) return;

        let added = new Set();
        let deleted = new Set();
        try {
            const resp = await apiFetch(
                `/api/editor/git/diff?repo=${encodeURIComponent(proj.dataset.root)}&path=${encodeURIComponent(rel)}`);
            if (!resp.ok) return;
            const d = await resp.json();
            if (d.untracked) {
                // Untracked files would otherwise light up every line — VS Code
                // only decorates the gutter, so mark the first line as a hint.
                added = new Set([0]);
            } else {
                const parsed = _parseUnifiedDiff(d.diff || '');
                added = parsed.added;
                deleted = parsed.deleted;
            }
        } catch {
            return;
        }

        const marks = { added: [], deleted: [] };
        const mk = (cls) => {
            const s = document.createElement('span');
            s.className = `ed-diff-mark ${cls}`;
            return s;
        };
        for (const l of added) {
            if (l < 0 || l >= cm.lineCount()) continue;
            cm.setGutterMarker(l, 'ed-diff-gutter', mk('add'));
            marks.added.push(l);
        }
        for (const l of deleted) {
            if (l < 0 || l >= cm.lineCount()) continue;
            if (added.has(l + 1)) continue; // replaced line — the addition gets the green mark
            cm.setGutterMarker(l, 'ed-diff-gutter', mk('del'));
            marks.deleted.push(l);
        }
        tab.__diff = marks;
    }

    function _clearDiffMarkers(tab) {
        const cm = tab.st && tab.st.cm;
        if (!cm || !tab.__diff) return;
        for (const l of tab.__diff.added) {
            try {
                cm.removeLineClass(l, 'background', 'ed-diff-line-add');
                cm.setGutterMarker(l, 'ed-diff-gutter', null);
            } catch {}
        }
        for (const l of tab.__diff.deleted) {
            try {
                cm.removeLineClass(l, 'background', 'ed-diff-line-del');
                cm.setGutterMarker(l, 'ed-diff-gutter', null);
            } catch {}
        }
        tab.__diff = null;
    }

    return {
        _askFileConflict, _updateStatusBar, _updateStatusBarCursor,
        _parseUnifiedDiff, _applyDiffMarkers, _clearDiffMarkers,
    };
}
