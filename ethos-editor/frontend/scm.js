// ── Source Control view, SCM auto-refresh and conflict resolution
// (extracted from app.js — #223, P3-04d-4) ───────────────────────────────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/scm.js`),
// imports it as a blob module and calls createScmModule(H) with the shared host
// object H: every symbol app.js owns (state, helpers, constants) plus the
// sibling modules. The function bodies below are a verbatim move of app.js
// lines 2022–2565 as of commit e151637 (#223) — no behavior change.
//
// Cross-module notes (#223): the pro-git/rebase section lives in scm-git.js,
// which is created after this module — its ten entry points (_showBranchMenu,
// _scmNewBranch, _scmAddRemote, _scmStashSave, _scmStashClear, _renderSecData,
// _scmMergeBranch, _scmMergeAbort, _scmRebaseBranch, _scmRebaseAbort) are
// called from click/refresh callbacks and resolve lazily through H. The same
// applies to _openTab/_loadTab (tabs.js/find.js) and _showTreeMenu
// (shell-menus.js). _updateStatusBar/_applyDiffMarkers come from
// editor-status.js, which is created before this module, and are destructured.

export function createScmModule(H) {
    const { _states, _el, _nameOf, _decodeBuffer, _releaseEditorState, addNotification,
        apiFetch, SCM_POLL_MS, _updateStatusBar, _applyDiffMarkers, showConfirmModal } = H;

    // ── Source Control view ────────────────────────────────────────────────────
    function _initScmView(proj) {
        const msg = proj.querySelector('[data-testid="ed-commit-msg"]');
        msg.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                _scmCommit(proj);
            }
        });
        proj.querySelector('[data-testid="ed-commit"]').onclick = () => _scmCommit(proj);
        proj.querySelector('[data-testid="ed-stage-all"]').onclick = () => _scmStageAll(proj);
        proj.querySelector('[data-testid="ed-pull"]').onclick = () => _scmSync(proj, 'pull', 'Pull');
        proj.querySelector('[data-testid="ed-push"]').onclick = () => _scmSync(proj, 'push', 'Push');
        proj.querySelector('[data-testid="ed-fetch"]').onclick = () => _scmSync(proj, 'fetch', 'Fetch');
        proj.querySelector('[data-testid="ed-scm-refresh"]').onclick = () => _refreshGit(proj);
        proj.querySelector('[data-testid="ed-scm-more"]').onclick = (e) => {
            e.stopPropagation();
            const status = proj.__git;
            const items = [
                { label: '⤓ Fetch all remotes', action: () => _scmSync(proj, 'fetch', 'Fetch') },
                { label: '⎇ Merge branch…', action: () => H._scmMergeBranch(proj) },
                { label: '⎇ Rebase onto branch…', action: () => H._scmRebaseBranch(proj) },
            ];
            if (status && status.merging) items.push({ label: '✕ Abort merge', action: () => H._scmMergeAbort(proj) });
            if (status && status.rebase_in_progress) items.push({ label: '✕ Abort rebase', action: () => H._scmRebaseAbort(proj) });
            items.push({ separator: true });
            items.push({ label: 'Stash current changes…', action: () => H._scmStashSave(proj) });
            items.push({ label: 'Clear all stashes…', action: () => H._scmStashClear(proj) });
            const rect = e.currentTarget.getBoundingClientRect();
            H._showTreeMenu(rect.left, rect.bottom + 2, items);
        };
        proj.querySelector('[data-testid="ed-branch-new"]').onclick = (e) => { e.stopPropagation(); H._scmNewBranch(proj); };
        proj.querySelector('[data-testid="ed-remote-add"]').onclick = (e) => { e.stopPropagation(); H._scmAddRemote(proj); };
        proj.querySelector('[data-testid="ed-stash-save"]').onclick = (e) => { e.stopPropagation(); H._scmStashSave(proj); };

        // Collapsible pro sections (state survives re-renders)
        proj.__scmSecs = proj.__scmSecs || { branches: false, remotes: false, stash: false };
        for (const sec of ['branches', 'remotes', 'stash']) {
            const head = proj.querySelector(`[data-testid="ed-scm-${sec}-head"]`);
            const body = proj.querySelector(`[data-testid="ed-scm-${sec}"]`);
            const caret = head.querySelector('.ed-scm-caret');
            const apply = () => {
                body.hidden = !proj.__scmSecs[sec];
                caret.textContent = proj.__scmSecs[sec] ? '▾' : '▸';
            };
            apply();
            head.onclick = (e) => {
                if (e.target.closest('button')) return;
                proj.__scmSecs[sec] = !proj.__scmSecs[sec];
                apply();
                if (proj.__scmSecs[sec]) H._renderSecData(proj, sec);
            };
        }

        // Status-bar branch chip → branch picker dropdown
        const branchEl = proj.querySelector('[data-testid="ed-sb-branch"]');
        if (branchEl) {
            branchEl.classList.add('clickable');
            branchEl.title = 'Switch branch…';
            branchEl.onclick = () => H._showBranchMenu(proj, branchEl);
        }
    }

    async function _scmStageAll(proj) {
        const root = proj.dataset.root;
        const status = proj.__git;
        if (!status || !status.is_repo) { addNotification('Not a git repository', 'warning'); return; }
        const paths = status.files.filter(f => f.status[1] !== ' ').map(f => f.path);
        if (!paths.length) { addNotification('No changes to stage', 'info'); return; }
        const btn = proj.querySelector('[data-testid="ed-stage-all"]');
        if (btn) btn.disabled = true;
        try {
            const resp = await apiFetch('/api/editor/git/stage', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ repo: root, paths }),
            });
            if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
            addNotification(`Staged ${paths.length} file(s)`, 'success');
        } catch (e) {
            addNotification(e.message, 'error');
        } finally {
            if (btn) btn.disabled = false;
            await _refreshGit(proj);
        }
    }

    async function _scmCommit(proj) {
        const msgEl = proj.querySelector('[data-testid="ed-commit-msg"]');
        const amendEl = proj.querySelector('[data-testid="ed-commit-amend"]');
        const msg = msgEl.value.trim();
        const amend = !!(amendEl && amendEl.checked);
        const root = proj.dataset.root;
        // Amend tolerates an empty message: the backend folds staged changes into
        // HEAD and/or recycles HEAD's message (#59, ethos-nas#190). A plain commit
        // always needs one.
        if (!msg && !amend) { addNotification('Enter a commit message', 'warning'); return; }
        try {
            const resp = await apiFetch('/api/editor/git/commit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ repo: root, message: msg || null, amend }),
            });
            if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
            const r = await resp.json();
            addNotification(amend
                ? `Amended ${r.hash || ''} — ${r.subject || msg}`
                : `Committed ${r.hash || ''} — ${msg}`, 'success');
            msgEl.value = '';
            if (amendEl) amendEl.checked = false;
        } catch (e) {
            addNotification(e.message, 'error');
            return;
        }
        await _refreshGit(proj);
    }

    async function _scmSync(proj, endpoint, label) {
        const root = proj.dataset.root;
        let sel = '[data-testid="ed-fetch"]';
        if (endpoint === 'pull') sel = '[data-testid="ed-pull"]';
        else if (endpoint === 'push') sel = '[data-testid="ed-push"]';
        const btn = proj.querySelector(sel);
        if (btn) btn.disabled = true;
        try {
            const resp = await apiFetch(`/api/editor/git/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ repo: root }),
            });
            if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
            const r = await resp.json();
            addNotification(`${label}: ${r.detail || (r.ok ? 'ok' : 'failed')}`, r.ok ? 'success' : 'error');
        } catch (e) {
            addNotification(e.message, 'error');
        } finally {
            if (btn) btn.disabled = false;
            await _refreshGit(proj);
        }
    }

    // ── SCM auto-refresh (#56) ────────────────────────────────────────────────
    // Poll `GET /api/editor/git/status` while the Source Control view is visible so
    // external changes (git in the integrated terminal, another client) show up
    // within ~15 s without a manual ⟳. The timer lives on the project element and
    // stops when the view is hidden/collapsed or the window closes (the element
    // leaves the DOM); while the document is hidden the fetch is skipped.
    function _scmViewVisible(proj) {
        const sidebar = proj.querySelector('[data-testid="ed-sidebar"]');
        const scm = proj.querySelector('[data-testid="ed-side-scm"]');
        return proj.__sideView === 'scm' && !!scm && !scm.hidden
            && !!sidebar && !sidebar.classList.contains('collapsed');
    }

    function _scmPollStop(proj) {
        if (proj.__scmTimer) { clearInterval(proj.__scmTimer); proj.__scmTimer = null; }
    }

    function _scmPollStart(proj) {
        _scmPollStop(proj);
        proj.__scmTimer = setInterval(() => {
            if (!proj.isConnected || !_scmViewVisible(proj)) { _scmPollStop(proj); return; }
            if (document.hidden) return;
            _refreshGit(proj);
        }, SCM_POLL_MS);
    }

    async function _refreshGit(proj) {
        if (!proj || !proj.dataset?.root) return;
        const root = proj.dataset.root;
        let status;
        try {
            const resp = await apiFetch(`/api/editor/git/status?repo=${encodeURIComponent(root)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            status = await resp.json();
        } catch {
            return;
        }
        proj.__git = status;

        const badge = proj.querySelector('[data-testid="ed-scm-badge"]');
        if (badge) {
            const n = status.files.length;
            badge.hidden = !n;
            badge.textContent = n > 99 ? '99+' : String(n);
        }
        _updateStatusBar(proj);
        _renderScmView(proj, status);
        for (const tab of proj.__tabs || []) _applyDiffMarkers(proj, tab);
        await _reloadCleanTabs(proj);
    }

    /**
     * Re-read clean tabs whose file changed on disk (git checkout/pull/discard,
     * edits from the terminal, external tools). Dirty buffers are left alone —
     * saving them surfaces the conflict dialog instead of silently clobbering.
     */
    async function _reloadCleanTabs(proj) {
        if (proj.__reloading) return;
        proj.__reloading = true;
        try {
            for (const tab of [...(proj.__tabs || [])]) {
                const st = tab.st;
                if (!st || st.binary || st.dirty || st.saving || !st.cm) continue;
                let info;
                try {
                    const resp = await apiFetch(`/api/files/stat?path=${encodeURIComponent(tab.path)}`);
                    if (!resp.ok) continue;
                    info = await resp.json();
                } catch { continue; }
                if (typeof st.mtime !== 'number' || typeof info.modified !== 'number'
                    || Math.abs(st.mtime - info.modified) < 0.001) continue;
                tab.el.replaceChildren(_el('div', 'ed-pane-loading', 'Reloading…'));
                _releaseEditorState(st);
                _states.delete(tab.el);
                tab.st = null;
                tab.dirty = false;
                await H._loadTab(proj, tab);
                addNotification(`${_nameOf(tab.path)} reloaded (changed on disk)`, 'info');
            }
        } finally {
            proj.__reloading = false;
        }
    }

    async function _renderScmView(proj, status) {
        const root = proj.dataset.root;
        const stagedBox = proj.querySelector('[data-testid="ed-scm-staged"]');
        const changesBox = proj.querySelector('[data-testid="ed-scm-changes"]');
        const historyBox = proj.querySelector('[data-testid="ed-scm-history"]');
        const stagedCount = proj.querySelector('[data-testid="ed-scm-staged-count"]');
        const changesCount = proj.querySelector('[data-testid="ed-scm-changes-count"]');
        const commitBtn = proj.querySelector('[data-testid="ed-commit"]');
        const commitMsg = proj.querySelector('[data-testid="ed-commit-msg"]');
        const amendEl = proj.querySelector('[data-testid="ed-commit-amend"]');

        // Rebase-in-progress banner (with Abort) — #59
        const warnRebase = proj.querySelector('[data-testid="ed-scm-rebase-warn"]');
        if (warnRebase) {
            if (status.is_repo && status.rebase_in_progress) {
                warnRebase.hidden = false;
                warnRebase.replaceChildren(_el('span', null, 'Rebase in progress — resolve conflicts, then continue from the terminal, or abort.'));
                const abortBtn = _el('button', 'ed-tb-btn', 'Abort');
                abortBtn.style.marginLeft = 'auto';
                abortBtn.onclick = () => H._scmRebaseAbort(proj);
                warnRebase.appendChild(abortBtn);
            } else {
                warnRebase.hidden = true;
            }
        }

        // Merge-in-progress banner (with Abort)
        const warn = proj.querySelector('[data-testid="ed-scm-merge-warn"]');
        if (warn) {
            if (status.is_repo && status.merging) {
                warn.hidden = false;
                warn.replaceChildren(_el('span', null, 'Merge in progress — resolve conflicts, then Commit.'));
                const abortBtn = _el('button', 'ed-tb-btn', 'Abort');
                abortBtn.style.marginLeft = 'auto';
                abortBtn.onclick = () => H._scmMergeAbort(proj);
                warn.appendChild(abortBtn);
            } else {
                warn.hidden = true;
            }
        }

        // Conflicted files (merge / rebase): per-file Accept Ours / Theirs / Both.
        const conflictsBox = proj.querySelector('[data-testid="ed-scm-conflicts"]');
        if (conflictsBox) {
            const conflicts = status.is_repo ? status.files.filter(f => _isConflictStatus(f.status)) : [];
            conflictsBox.hidden = !conflicts.length;
            conflictsBox.replaceChildren();
            if (conflicts.length) {
                const head = _el('div', 'ed-scm-section');
                head.appendChild(document.createTextNode('CONFLICTS '));
                head.appendChild(_el('span', 'ed-scm-count', `(${conflicts.length})`));
                conflictsBox.appendChild(head);
                for (const f of conflicts) conflictsBox.appendChild(_scmConflictRow(proj, f));
            }
        }

        if (!status.is_repo) {
            const msg = status.inside_repo
                ? `This folder is not a git repository — it is inside the parent repo ${status.inside_repo}.`
                : 'This folder is not a git repository.';
            stagedBox.replaceChildren(_el('div', 'ed-out-empty', msg));
            changesBox.replaceChildren();
            historyBox.replaceChildren();
            stagedCount.textContent = '';
            changesCount.textContent = '';
            commitBtn.disabled = true;
            commitMsg.disabled = true;
            if (amendEl) amendEl.disabled = true;
            return;
        }
        commitBtn.disabled = false;
        commitMsg.disabled = false;
        // No history surgery while a rebase is stopped (#59).
        if (amendEl) {
            amendEl.disabled = !!status.rebase_in_progress;
            amendEl.closest('label').title = status.rebase_in_progress
                ? 'Amend is unavailable while a rebase is in progress'
                : 'Amend the previous commit instead of creating a new one';
        }

        const staged = status.files.filter(f => f.status[0] !== ' ');
        const unstaged = status.files.filter(f => f.status[1] !== ' ');
        stagedCount.textContent = staged.length ? `(${staged.length})` : '';
        changesCount.textContent = unstaged.length ? `(${unstaged.length})` : '';
        commitBtn.textContent = `✓ Commit${staged.length ? ` (${staged.length})` : ''}`;

        if (staged.length) stagedBox.replaceChildren();
        else stagedBox.replaceChildren(_el('div', 'ed-out-empty', 'No staged changes'));
        for (const f of staged) stagedBox.appendChild(_scmFileRow(proj, f, true));
        if (unstaged.length) changesBox.replaceChildren();
        else changesBox.replaceChildren(_el('div', 'ed-out-empty', 'No changes'));
        for (const f of unstaged) changesBox.appendChild(_scmFileRow(proj, f, false));

        let log = [];
        try {
            const resp = await apiFetch(`/api/editor/git/log?repo=${encodeURIComponent(root)}&limit=10`);
            if (resp.ok) log = (await resp.json()).commits || [];
        } catch {}
        if (log.length) {
            historyBox.replaceChildren();
            for (const c of log) {
                const row = _el('div', 'ed-scm-log');
                row.title = c.subject;
                row.appendChild(_el('span', 'ed-scm-log-subject', c.subject));
                const meta = _el('span', 'ed-scm-log-meta');
                meta.appendChild(_el('span', null, c.hash));
                meta.appendChild(_el('span', null, c.author || ''));
                row.appendChild(meta);
                historyBox.appendChild(row);
            }
        } else {
            historyBox.replaceChildren(_el('div', 'ed-out-empty', 'No commits'));
        }
    }

    function _gitLetter(ch) {
        return (ch && ch !== ' ') ? ch : ' ';
    }

    function _scmFileRow(proj, f, staged) {
        const root = proj.dataset.root;
        const letter = _gitLetter(staged ? f.status[0] : f.status[1]);
        const idx = f.path.lastIndexOf('/');
        const dir = idx >= 0 ? f.path.slice(0, idx + 1) : '';
        const name = f.path.slice(idx + 1);
        const row = _el('div', 'ed-scm-file');
        row.dataset.path = f.path;
        row.appendChild(_el('span', `ed-scm-letter ${letter}`, letter));
        const pathEl = _el('span', 'ed-scm-path');
        pathEl.title = f.path;
        if (dir) pathEl.appendChild(_el('span', 'ed-scm-dir', dir));
        pathEl.appendChild(document.createTextNode(name));
        row.appendChild(pathEl);
        const actions = _el('span', 'ed-scm-file-actions');
        const toggleBtn = _el('button', 'ed-tb-btn', staged ? '↩' : '+');
        toggleBtn.title = staged ? 'Unstage' : 'Stage';
        actions.appendChild(toggleBtn);
        const diffBtn = _el('button', 'ed-tb-btn', '⧉');
        diffBtn.title = 'Open in Git Diff';
        actions.appendChild(diffBtn);
        const discardBtn = _el('button', 'ed-tb-btn', '🗑');
        discardBtn.title = 'Discard changes';
        actions.appendChild(discardBtn);
        row.appendChild(actions);
        row.onclick = () => {
            H._openTab(proj, `${root.replace(/\/+$/, '')}/${f.path}`);
        };
        diffBtn.onclick = (e) => {
            e.stopPropagation();
            if (typeof window.openGitDiffFor === 'function') {
                window.openGitDiffFor(root, f.path, staged ? 'staged' : 'changes');
            } else {
                addNotification('Git Diff app is not available', 'warning');
            }
        };
        toggleBtn.onclick = async (e) => {
            e.stopPropagation();
            try {
                const resp = await apiFetch(`/api/editor/git/${staged ? 'unstage' : 'stage'}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ repo: root, paths: [f.path] }),
                });
                if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
            } catch (err) {
                addNotification(err.message, 'error');
                return;
            }
            await _refreshGit(proj);
        };
        discardBtn.onclick = (e) => {
            e.stopPropagation();
            _scmDiscard(proj, f.path);
        };
        return row;
    }

    // ── Merge conflict resolution: per-file Accept Ours / Theirs / Both (#58) ──

    /** Porcelain v1 unmerged codes: DD AU UD UA DU AA UU. */
    function _isConflictStatus(status) {
        return status.includes('U') || status === 'AA' || status === 'DD';
    }

    /**
     * Resolve git conflict markers in one file's text. Pure function — unit-tested
     * through node by tests/test_scm_conflicts.py (extracted from this source).
     *
     * mode 'ours'   keeps the `<<<<<<<` side of every conflict block,
     *        'theirs' keeps the `>>>>>>>` side,
     *        'both'  concatenates ours + theirs per block (VS Code merge-editor
     *                semantics: cleanly merged hunks outside blocks are kept —
     *                unlike `git checkout --ours`, which would drop them).
     * The diff3 base section (`|||||||`) is dropped in every mode.
     * Returns { text, blocks } or null when the file has no conflict markers
     * (binary conflicts, already-resolved content) — callers must not write then.
     */
    function edResolveConflictText(text, mode) {
        const lines = text.split('\n');
        const out = [];
        let blocks = 0;
        let state = null; // null | 'ours' | 'base' | 'theirs'
        for (const line of lines) {
            if (state === null) {
                if (line.startsWith('<<<<<<<')) { state = 'ours'; blocks++; continue; }
                out.push(line);
            } else if (state === 'ours') {
                if (line.startsWith('|||||||')) { state = 'base'; continue; }
                if (line.startsWith('=======')) { state = 'theirs'; continue; }
                if (line.startsWith('>>>>>>>')) { state = null; continue; }
                if (mode === 'ours' || mode === 'both') out.push(line);
            } else if (state === 'base') {
                if (line.startsWith('=======')) { state = 'theirs'; continue; }
                if (line.startsWith('>>>>>>>')) { state = null; continue; }
                // base lines are dropped in every mode
            } else {
                if (line.startsWith('>>>>>>>')) { state = null; continue; }
                if (mode === 'theirs' || mode === 'both') out.push(line);
            }
        }
        if (!blocks) return null;
        return { text: out.join('\n'), blocks };
    }

    const _CONFLICT_MODE_LABEL = { ours: 'Accept Ours', theirs: 'Accept Theirs', both: 'Accept Both' };

    function _scmConflictRow(proj, f) {
        const root = proj.dataset.root;
        const row = _el('div', 'ed-scm-file ed-scm-conflict');
        row.dataset.path = f.path;
        row.appendChild(_el('span', 'ed-scm-letter U', 'U'));
        const pathEl = _el('span', 'ed-scm-path');
        pathEl.title = f.path;
        pathEl.appendChild(document.createTextNode(f.path));
        row.appendChild(pathEl);
        const actions = _el('span', 'ed-scm-file-actions');
        for (const [mode, label, title] of [
            ['ours', 'Ours', 'Accept our side of every conflict block'],
            ['theirs', 'Theirs', 'Accept their side of every conflict block'],
            ['both', 'Both', 'Keep both sides of every conflict block'],
        ]) {
            const btn = _el('button', 'ed-tb-btn ed-conflict-btn', label);
            btn.title = title;
            btn.dataset.testid = `ed-conflict-${mode}`;
            btn.onclick = (e) => { e.stopPropagation(); _scmResolveConflict(proj, f.path, mode); };
            actions.appendChild(btn);
        }
        row.appendChild(actions);
        row.onclick = () => {
            H._openTab(proj, `${root.replace(/\/+$/, '')}/${f.path}`);
        };
        return row;
    }

    /**
     * Resolve one conflicted file: read the worktree copy, apply the chosen side
     * of every conflict block, write it back and stage it — the file then leaves
     * the unmerged state and the merge can be committed or aborted. Uses only
     * existing EthOS APIs (no new core endpoint, no shell-out from the package).
     */
    async function _scmResolveConflict(proj, relPath, mode) {
        const root = proj.dataset.root;
        const absPath = `${root.replace(/\/+$/, '')}/${relPath}`;
        const label = _CONFLICT_MODE_LABEL[mode] || mode;
        try {
            const resp = await apiFetch(`/api/files/raw?path=${encodeURIComponent(absPath)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status} reading ${relPath}`);
            const buf = await resp.arrayBuffer();
            for (const b of new Uint8Array(buf.slice(0, 8192))) {
                if (b === 0) throw new Error(`${relPath}: binary conflict — resolve it manually`);
            }
            const { text, encoding } = _decodeBuffer(buf);
            const resolved = edResolveConflictText(text, mode);
            if (!resolved) {
                addNotification(`${relPath}: no conflict markers — resolve it manually`, 'warning');
                return;
            }
            const wr = await apiFetch('/api/files/content', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                // No mtime on purpose: we just read the file and overwriting the
                // conflicted worktree copy is the intent (a 409 would block it).
                body: JSON.stringify({ path: absPath, content: resolved.text, encoding }),
            });
            if (!wr.ok) {
                let d; try { d = await wr.json(); } catch {}
                throw new Error(d?.detail || `HTTP ${wr.status} writing ${relPath}`);
            }
            const sr = await apiFetch('/api/editor/git/stage', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ repo: root, paths: [relPath] }),
            });
            if (!sr.ok) {
                let d; try { d = await sr.json(); } catch {}
                throw new Error(d?.detail || `HTTP ${sr.status} staging ${relPath}`);
            }
            addNotification(`${label}: ${relPath} resolved + staged (${resolved.blocks} block(s))`, 'success');
        } catch (e) {
            addNotification(e.message, 'error');
        }
        await _refreshGit(proj);
    }

    async function _scmDiscard(proj, path) {
        const root = proj.dataset.root;
        // #225: EthOS confirm modal instead of the native dialog.
        if (!(await showConfirmModal('Discard changes', `Discard changes to ${path}? This cannot be undone (untracked files are deleted).`, { danger: true }))) return;
        try {
            const resp = await apiFetch('/api/editor/git/discard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ repo: root, paths: [path] }),
            });
            const r = await resp.json().catch(() => ({}));
            if (!resp.ok) throw new Error(r.detail || `HTTP ${resp.status}`);
            addNotification(`Discarded ${r.discarded ?? 1} path(s)`, 'success');
            await _refreshGit(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    return {
        _initScmView, _scmStageAll, _scmCommit, _scmSync, _scmViewVisible,
        _scmPollStop, _scmPollStart, _refreshGit, _reloadCleanTabs, _renderScmView,
        _gitLetter, _scmFileRow, _isConflictStatus, edResolveConflictText,
        _scmConflictRow, _scmResolveConflict, _scmDiscard,
    };
}
