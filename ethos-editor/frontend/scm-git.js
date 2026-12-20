// ── Pro git: branches / remotes / stash / merge / rebase
// (extracted from app.js — #223, P3-04d-4) ───────────────────────────────────
// The EthOS core imports a native package entry as a blob module, so static
// relative imports cannot resolve here. app.js fetches this file through the
// package UI asset endpoint (`/api/packages/<id>/ui/frontend/scm-git.js`),
// imports it as a blob module and calls createScmGitModule(H) with the shared host
// object H: every symbol app.js owns (state, helpers, constants) plus the
// sibling modules. The function bodies below are a verbatim move of app.js
// lines 2567–2921 as of commit e151637 (#223) — no behavior change.
//
// Cross-module notes (#223): `_refreshGit` comes from scm.js, created before
// this module, and is destructured; `_showTreeMenu` (shell-menus.js) is
// created later and resolves lazily through H. The native confirm()/prompt()
// calls that moved with the code were converted to EthOS modal flows in #225
// (P3-04d-6) via the app.js-owned showConfirmModal/promptModal helpers.

export function createScmGitModule(H) {
    const { _el, addNotification, apiFetch, showFormModal, showConfirmModal,
            promptModal, _refreshGit } = H;

    // ── Pro git: branches / remotes / stash / merge ───────────────────────────

    function _secAction(icon, title, fn) {
        const b = _el('button', 'ed-tb-btn ed-scm-row-btn', icon);
        b.title = title;
        b.onclick = (e) => { e.stopPropagation(); fn(); };
        return b;
    }

    async function _scmGitApi(proj, path, body, okMsg) {
        const resp = await apiFetch(`/api/editor/git/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ repo: proj.dataset.root, ...body }),
        });
        const r = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(r.detail || `HTTP ${resp.status}`);
        if (okMsg) addNotification(okMsg, 'success');
        return r;
    }

    function _refreshBranchSections(proj) {
        for (const sec of ['branches', 'remotes', 'stash']) {
            if (proj.__scmSecs && proj.__scmSecs[sec]) _renderSecData(proj, sec);
        }
    }

    function _renderSecData(proj, sec) {
        if (sec === 'branches') _renderBranchSection(proj);
        else if (sec === 'remotes') _renderRemotesSection(proj);
        else _renderStashSection(proj);
    }

    async function _renderBranchSection(proj) {
        const box = proj.querySelector('[data-testid="ed-scm-branches"]');
        const count = proj.querySelector('[data-testid="ed-scm-branches-count"]');
        if (!box) return;
        let d;
        try {
            const resp = await apiFetch(`/api/editor/git/branches?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            d = await resp.json();
        } catch (e) {
            box.replaceChildren(_el('div', 'ed-out-empty', e.message));
            return;
        }
        if (count) count.textContent = d.branches.length ? `(${d.branches.length})` : '';
        box.replaceChildren();
        for (const b of d.branches) {
            const row = _el('div', `ed-scm-file${b.name === d.current ? ' ed-scm-file-current' : ''}`);
            const name = _el('span', 'ed-scm-path', (b.name === d.current ? '✓ ' : '') + b.name);
            name.title = b.subject || b.name;
            row.appendChild(name);
            const actions = _el('span', 'ed-scm-file-actions');
            actions.appendChild(_secAction('⎇', 'Checkout', () => _scmCheckout(proj, b.name)));
            actions.appendChild(_secAction('✎', 'Rename', () => _scmRenameBranch(proj, b.name)));
            if (b.name !== d.current) actions.appendChild(_secAction('🗑', 'Delete', () => _scmDeleteBranch(proj, b.name)));
            row.appendChild(actions);
            box.appendChild(row);
        }
        if (d.remote_branches.length) {
            box.appendChild(_el('div', 'ed-scm-sublabel', 'REMOTE'));
            for (const r of d.remote_branches) {
                const row = _el('div', 'ed-scm-file');
                row.appendChild(_el('span', 'ed-scm-path', r));
                const actions = _el('span', 'ed-scm-file-actions');
                actions.appendChild(_secAction('⎇', 'Checkout', () => _scmCheckout(proj, r)));
                row.appendChild(actions);
                box.appendChild(row);
            }
        }
        if (!d.branches.length && !d.remote_branches.length) {
            box.appendChild(_el('div', 'ed-out-empty', 'No branches'));
        }
    }

    async function _scmCheckout(proj, ref) {
        try {
            const r = await _scmGitApi(proj, 'checkout', { ref });
            addNotification(`Switched to ${r.branch || ref}`, 'success');
            await _refreshGit(proj);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmNewBranch(proj) {
        const name = await promptModal('New branch', 'New branch name (created from current):', 'new-branch');
        if (!name || !name.trim()) return;
        try {
            const r = await _scmGitApi(proj, 'branch', { name: name.trim(), check_out: true });
            addNotification(`Created and switched to ${r.branch || name.trim()}`, 'success');
            await _refreshGit(proj);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmRenameBranch(proj, name) {
        const newName = await promptModal('Rename branch', `Rename branch ${name}:`, name);
        if (!newName || !newName.trim() || newName.trim() === name) return;
        try {
            const r = await _scmGitApi(proj, 'branch/rename', { name, new_name: newName.trim() });
            addNotification(`Renamed to ${r.branch || newName.trim()}`, 'success');
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmDeleteBranch(proj, name) {
        if (!(await showConfirmModal('Delete branch', `Delete branch '${name}'? (git branch -d — unmerged branches are refused)`, { danger: true }))) return;
        try {
            await _scmGitApi(proj, 'branch/delete', { name }, `Deleted branch ${name}`);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _renderRemotesSection(proj) {
        const box = proj.querySelector('[data-testid="ed-scm-remotes"]');
        const count = proj.querySelector('[data-testid="ed-scm-remotes-count"]');
        if (!box) return;
        let d;
        try {
            const resp = await apiFetch(`/api/editor/git/remotes?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            d = await resp.json();
        } catch (e) {
            box.replaceChildren(_el('div', 'ed-out-empty', e.message));
            return;
        }
        if (count) count.textContent = d.remotes.length ? `(${d.remotes.length})` : '';
        box.replaceChildren();
        for (const r of d.remotes) {
            const row = _el('div', 'ed-scm-file');
            const label = _el('span', 'ed-scm-path ed-scm-url', `${r.name}  ·  ${r.fetch_url || r.push_url || ''}`);
            label.title = r.fetch_url || r.push_url || '';
            row.appendChild(label);
            const actions = _el('span', 'ed-scm-file-actions');
            actions.appendChild(_secAction('✎', 'Change URL', () => _scmSetRemoteUrl(proj, r.name)));
            actions.appendChild(_secAction('🗑', 'Remove', () => _scmRemoveRemote(proj, r.name)));
            row.appendChild(actions);
            box.appendChild(row);
        }
        const status = proj.__git;
        if (status && status.is_repo && status.branch && status.ahead == null && status.behind == null && d.remotes.length) {
            const row = _el('div', 'ed-scm-file');
            row.appendChild(_el('span', 'ed-scm-path', `Track upstream for ${status.branch}…`));
            row.onclick = () => _scmSetUpstream(proj);
            box.appendChild(row);
        }
        if (!d.remotes.length) box.appendChild(_el('div', 'ed-out-empty', 'No remotes configured'));
    }

    async function _scmAddRemote(proj) {
        const pending = showFormModal({
            title: 'Add Remote',
            confirmLabel: 'Add',
            bodyHtml: `
                <div class="ed-np-form">
                    <label>Name</label>
                    <input class="ethos-modal-input" name="name" value="origin" spellcheck="false" autocomplete="off">
                    <label>URL</label>
                    <input class="ethos-modal-input" name="url" placeholder="/path/to/remote.git or https://…" spellcheck="false" autocomplete="off">
                </div>`,
        });
        const values = await pending;
        if (!values) return;
        try {
            await _scmGitApi(proj, 'remote/add', { name: (values.name || '').trim(), url: (values.url || '').trim() }, 'Remote added');
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmSetRemoteUrl(proj, name) {
        const url = await promptModal('Set remote URL', `Set fetch URL for remote '${name}':`);
        if (!url || !url.trim()) return;
        try {
            await _scmGitApi(proj, 'remote/set-url', { name, url: url.trim() }, 'Remote URL updated');
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmRemoveRemote(proj, name) {
        if (!(await showConfirmModal('Remove remote', `Remove remote '${name}'?`, { danger: true }))) return;
        try {
            await _scmGitApi(proj, 'remote/remove', { name }, `Removed remote ${name}`);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmSetUpstream(proj) {
        let names = [];
        try {
            const resp = await apiFetch(`/api/editor/git/remotes?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (resp.ok) names = ((await resp.json()).remotes || []).map(r => r.name);
        } catch {}
        const def = names.includes('origin') ? 'origin' : (names[0] || '');
        const remote = await promptModal('Track upstream', 'Remote name to track upstream from:', def);
        if (!remote || !remote.trim()) return;
        try {
            await _scmGitApi(proj, 'upstream', { remote: remote.trim() }, 'Upstream tracking set');
            await _refreshGit(proj);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _renderStashSection(proj) {
        const box = proj.querySelector('[data-testid="ed-scm-stash"]');
        const count = proj.querySelector('[data-testid="ed-scm-stash-count"]');
        if (!box) return;
        let d;
        try {
            const resp = await apiFetch(`/api/editor/git/stash?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            d = await resp.json();
        } catch (e) {
            box.replaceChildren(_el('div', 'ed-out-empty', e.message));
            return;
        }
        if (count) count.textContent = d.stashes.length ? `(${d.stashes.length})` : '';
        box.replaceChildren();
        for (const s of d.stashes) {
            const row = _el('div', 'ed-scm-file');
            row.appendChild(_el('span', 'ed-scm-path', `#${s.index}  ${s.message}`));
            const actions = _el('span', 'ed-scm-file-actions');
            actions.appendChild(_secAction('Apply', 'Apply (keep)', () => _scmStashOp(proj, 'apply', s.index)));
            actions.appendChild(_secAction('Pop', 'Pop (drop after)', () => _scmStashOp(proj, 'pop', s.index)));
            actions.appendChild(_secAction('🗑', 'Drop', () => _scmStashDrop(proj, s.index)));
            row.appendChild(actions);
            box.appendChild(row);
        }
        if (d.stashes.length) {
            const clearRow = _el('div', 'ed-scm-file ed-scm-stash-clear', 'Clear all stashes…');
            clearRow.onclick = () => _scmStashClear(proj);
            box.appendChild(clearRow);
        } else {
            box.appendChild(_el('div', 'ed-out-empty', 'No stashes'));
        }
    }

    async function _scmStashSave(proj) {
        // #225: one form modal replaces the old prompt() + confirm() pair —
        // message (optional) plus an "include untracked" checkbox.
        const values = await showFormModal({
            title: 'Stash changes',
            confirmLabel: 'Stash',
            bodyHtml: `
            <div class="ed-np-form">
                <label>Message (optional)</label>
                <input class="ethos-modal-input" name="message" data-testid="ed-stash-message" spellcheck="false" autocomplete="off">
                <label class="ed-np-check"><input type="checkbox" name="untracked" data-testid="ed-stash-untracked"> Include untracked files</label>
            </div>`,
        });
        if (!values) return;
        try {
            const r = await _scmGitApi(proj, 'stash', { message: (values.message || '').trim(), include_untracked: !!values.untracked });
            addNotification(r.detail || 'Stashed', 'success');
            await _refreshGit(proj);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmStashOp(proj, op, index) {
        try {
            await _scmGitApi(proj, `stash/${op}`, { index }, `Stash ${op}ped`);
            await _refreshGit(proj);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmStashDrop(proj, index) {
        if (!(await showConfirmModal('Drop stash', `Drop stash #${index}?`, { danger: true }))) return;
        try {
            await _scmGitApi(proj, 'stash/drop', { index }, `Dropped stash #${index}`);
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmStashClear(proj) {
        if (!(await showConfirmModal('Drop all stashes', 'Drop ALL stashes? This cannot be undone.', { danger: true }))) return;
        try {
            await _scmGitApi(proj, 'stash/clear', {}, 'All stashes cleared');
            _refreshBranchSections(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmMergeBranch(proj) {
        let d;
        try {
            const resp = await apiFetch(`/api/editor/git/branches?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            d = await resp.json();
        } catch (e) { addNotification(e.message, 'error'); return; }
        const others = d.branches.filter(b => b.name !== d.current);
        if (!others.length) { addNotification('No other branches to merge', 'warning'); return; }
        const name = await promptModal('Merge branch', `Merge which branch into ${d.current}?`, others[0].name);
        if (!name || !name.trim()) return;
        try {
            const r = await _scmGitApi(proj, 'merge', { branch: name.trim() });
            addNotification(r.ok ? `Merged ${name.trim()}: ${r.detail}` : `Merge conflict: ${r.detail}`, r.ok ? 'success' : 'warning');
            await _refreshGit(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmMergeAbort(proj) {
        if (!(await showConfirmModal('Abort merge', 'Abort the in-progress merge?'))) return;
        try {
            const r = await _scmGitApi(proj, 'merge/abort', {});
            addNotification(r.ok ? 'Merge aborted' : r.detail, r.ok ? 'success' : 'error');
            await _refreshGit(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    // ── Rebase (#59) ───────────────────────────────────────────────────────────
    // Non-interactive only: start onto a branch picked from the branch list, or
    // abort a stopped rebase. Continue-on-conflict is out of scope (the conflict
    // actions cover resolution; finishing happens in the terminal).
    async function _scmRebaseBranch(proj) {
        const status = proj.__git;
        if (status && status.rebase_in_progress) {
            addNotification('A rebase is already in progress — abort it first', 'warning');
            return;
        }
        let d;
        try {
            const resp = await apiFetch(`/api/editor/git/branches?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            d = await resp.json();
        } catch (e) { addNotification(e.message, 'error'); return; }
        const others = d.branches.filter(b => b.name !== d.current);
        if (!others.length) { addNotification('No other branches to rebase onto', 'warning'); return; }
        const name = await promptModal('Rebase onto branch', `Rebase ${d.current} onto which branch?`, others[0].name);
        if (!name || !name.trim()) return;
        try {
            const r = await _scmGitApi(proj, 'rebase', { onto: name.trim() });
            addNotification(r.ok
                ? `Rebased ${d.current} onto ${name.trim()}: ${r.detail}`
                : `Rebase stopped (conflict): ${r.detail}`, r.ok ? 'success' : 'warning');
            await _refreshGit(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _scmRebaseAbort(proj) {
        if (!(await showConfirmModal('Abort rebase', 'Abort the in-progress rebase?'))) return;
        try {
            const r = await _scmGitApi(proj, 'rebase/abort', {});
            addNotification(r.ok ? 'Rebase aborted' : r.detail, r.ok ? 'success' : 'error');
            await _refreshGit(proj);
        } catch (e) { addNotification(e.message, 'error'); }
    }

    async function _showBranchMenu(proj, anchor) {
        let d = { current: proj.__git?.branch, branches: [], remote_branches: [] };
        try {
            const resp = await apiFetch(`/api/editor/git/branches?repo=${encodeURIComponent(proj.dataset.root)}`);
            if (resp.ok) d = await resp.json();
        } catch {}
        const items = [];
        for (const b of d.branches) {
            items.push({ label: `${b.name === d.current ? '✓ ' : ''}${b.name}`, action: () => _scmCheckout(proj, b.name) });
        }
        if (d.remote_branches.length) items.push({ separator: true });
        for (const r of d.remote_branches) items.push({ label: r, action: () => _scmCheckout(proj, r) });
        items.push({ separator: true });
        items.push({ label: '＋ Create new branch…', action: () => _scmNewBranch(proj) });
        const rect = anchor.getBoundingClientRect();
        H._showTreeMenu(rect.left, rect.top - 4, items, { up: true });
    }

    return {
        _secAction, _scmGitApi, _refreshBranchSections, _renderSecData,
        _renderBranchSection, _scmCheckout, _scmNewBranch, _scmRenameBranch,
        _scmDeleteBranch, _renderRemotesSection, _scmAddRemote, _scmSetRemoteUrl,
        _scmRemoveRemote, _scmSetUpstream, _renderStashSection, _scmStashSave,
        _scmStashOp, _scmStashDrop, _scmStashClear, _scmMergeBranch, _scmMergeAbort,
        _scmRebaseBranch, _scmRebaseAbort, _showBranchMenu,
    };
}
