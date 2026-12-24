// EthOS NAS — PhotoStation: albums, share links and the welcome screen
// (#254 — P3-05f, child 6 of 7). Moved verbatim out of app.js; live state
// through the host (#222 pattern). Loads after sidebar.js — grid-actions,
// lightbox, map and faces destructure _isSharedAlbum/_svgNode/_psToast from
// the host at factory-creation time.

export function createAlbumsModule(H) {
    const { apiFetch, _active, _svg, _escHtml, _jsArg } = H;

async function _loadAlbums() {
    try {
        const [r, sharedRes] = await Promise.all([
            apiFetch('/api/gallery/albums'),
            apiFetch('/api/sharing/incoming?kind=album').catch(() => null),
        ]);
        if (!r.ok || !_active()) return;
        const d = await r.json();
        H._albums = d.albums || [];
        if (sharedRes && sharedRes.ok) {
            const sd = await sharedRes.json().catch(() => ({}));
            H._sharedAlbums = (sd.grants || []).map(g => ({
                owner: g.owner, id: g.resource, name: g.label || g.resource,
            }));
        } else {
            H._sharedAlbums = [];
        }
    } catch (e) { /* keep the previous list */ }
}

async function _psShareAlbum(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const album = H._albums.find(x => x.id === id);
    if (!album || !H._ctx?.share) return;
    await H._ctx.share.open({ kind: 'album', resource: id, label: album.name });
    await _loadAlbums();
    H._renderSidebar();
}

// Public share link for the album (issue #5): recipients need no EthOS
// account. The core resolves the album live on every request and always
// excludes private/encrypted items; the link dies with the album.
let _shareLinkUrl = '';

// Pin the shape of a share URL before it is stored, rendered or opened:
// http(s), any host, exactly one /api/share-links/public/<token> path.
function _isShareLinkUrl(u) {
    return typeof u === 'string'
        && /^https?:\/\/[^/\s]+\/api\/share-links\/public\/[A-Za-z0-9_-]+$/.test(u);
}

function _psToast(msg, kind) {
    try { H._ctx.notifications.toast(String(msg), kind); } catch (_) { /* window closing */ }
}

async function _psShareAlbumLink(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const album = H._albums.find(x => x.id === id);
    if (!album) return;
    let d = null;
    try {
        d = await apiFetch('/api/share-links', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ album_id: id }),
        }).then(r => r.json());
    } catch (err) { /* surfaced below */ }
    if (!d || !d.token || !_isShareLinkUrl(d.url)) {
        _psToast('Could not create the public link — update EthOS NAS first', 'error');
        return;
    }
    _shareLinkUrl = d.url;
    _psShareLinkModal(d);
}

function _psShareLinkModal(link) {
    document.getElementById('ps-link-modal')?.remove();
    // Built with the DOM API (no innerHTML): every value is a text node or a
    // property assignment, so nothing here can inject markup.
    const overlay = document.createElement('div');
    overlay.id = 'ps-link-modal';
    // 9600 like the PIN/share modals: app windows stack at z ≥ 502 (core window-manager),
    // so a low z-index here renders the modal behind every other window (ethos-nas #1).
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;';
    const card = document.createElement('div');
    card.style.cssText = 'background:var(--ps-panel);border:1px solid var(--ps-border);border-radius:14px;width:min(480px,92vw);padding:16px;';

    const title = document.createElement('div');
    title.style.cssText = 'font-size:14.5px;font-weight:700;color: var(--ps-text);margin-bottom:4px;';
    title.textContent = `Public link — ${link.name}`;

    const note = document.createElement('div');
    note.style.cssText = 'font-size:12px;color: var(--ps-muted);margin-bottom:10px;';
    note.textContent = 'Anyone with this URL can view the album — no account needed. Private items are never included and the link follows the album live.';

    const input = document.createElement('input');
    input.dataset.testid = 'ps-link-url';
    input.readOnly = true;
    input.value = _shareLinkUrl;
    input.addEventListener('click', () => input.select());
    input.style.cssText = 'width:100%;box-sizing:border-box;background:var(--ps-surface);border:1px solid var(--ps-border);color: var(--ps-text);font-size:12.5px;padding:8px 10px;border-radius:8px;font-family:ui-monospace,SFMono-Regular,monospace;';

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;margin-top:12px;';
    const copyBtn = document.createElement('button');
    copyBtn.dataset.testid = 'ps-link-copy';
    copyBtn.textContent = 'Copy link';
    copyBtn.addEventListener('click', () => _psLinkCopy(copyBtn));
    copyBtn.style.cssText = 'flex:1;background:var(--ps-accent-soft);border:1px solid color-mix(in srgb,var(--ps-link) 50%,transparent);color:var(--ps-link);font-size:13px;padding:8px;border-radius:8px;cursor:pointer;';
    const openBtn = document.createElement('button');
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', _psLinkOpen);
    openBtn.style.cssText = 'background:var(--ps-panel);border:1px solid var(--ps-border);color: var(--ps-text-2);font-size:13px;padding:8px 14px;border-radius:8px;cursor:pointer;';
    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', () => overlay.remove());
    closeBtn.style.cssText = 'background:var(--ps-panel);border:1px solid var(--ps-border);color: var(--ps-text-2);font-size:13px;padding:8px 14px;border-radius:8px;cursor:pointer;';

    row.append(copyBtn, openBtn, closeBtn);
    card.append(title, note, input, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
}

async function _psLinkCopy(button) {
    try {
        await navigator.clipboard.writeText(_shareLinkUrl);
        if (button) {
            const original = button.textContent;
            button.textContent = 'Copied';
            setTimeout(() => { button.textContent = original; }, 1400);
        }
    } catch (err) {
        _psToast('Could not copy — select the URL and copy manually', 'error');
    }
}

function _psLinkOpen() {
    // Only ever opens a validated same-shape share URL, via an anchor click
    // (no window.open redirect surface).
    if (!_isShareLinkUrl(_shareLinkUrl)) return;
    const a = document.createElement('a');
    a.href = _shareLinkUrl;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
}

async function _psAlbumCreate() {
    const name = await window.showPrompt('New Album', 'Name for the new album:');
    if (!name || !String(name).trim()) return;
    const d = await apiFetch('/api/gallery/albums', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }).then(r => r.json()).catch(() => null);
    if (!d || !d.ok) return;
    await _loadAlbums();
    H._renderSidebar();
}

async function _psAlbumDelete(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const a = H._albums.find(x => x.id === id);
    if (!a) return;
    const ok = await window.showModalConfirm('Delete Album', `Delete album "${a.name}"?\nItems stay on disk and in your library.`);
    if (!ok) return;
    const d = await apiFetch(`/api/gallery/albums/${id}`, { method: 'DELETE' }).then(r => r.json()).catch(() => null);
    if (!d || !d.ok) return;
    const wasViewing = H._albumView === id;
    if (wasViewing) H._albumView = null;
    await _loadAlbums();
    if (wasViewing) H._renderShell(); else H._renderSidebar();
}

function _psAddToAlbumModal() {
    const paths = [...H._selected];
    if (!paths.length) return;
    document.getElementById('ps-album-modal')?.remove();
    const rows = H._albums.map(a => `
        <div data-testid="ps-album-pick-${a.id}" data-action="_psAlbumPick" data-args="[${_jsArg(a.id)}]" style="display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:8px;cursor:pointer;font-size:13.5px;color: var(--ps-text);">
            <span>${_svg('folder', 'width:14px;height:14px;color:var(--ps-muted);')}</span><span style="flex:1;">${_escHtml(a.name)}</span><span style="font-size:11px;color: var(--ps-muted);">${a.count}</span></div>`).join('');
    const m = document.createElement('div');
    m.id = 'ps-album-modal';
    // 9600 like the PIN/share modals — app windows stack at z ≥ 502 (ethos-nas #1).
    m.style.cssText = 'position:fixed;inset:0;z-index:9600;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;';
    m.innerHTML = `
        <div style="background:var(--ps-panel);border:1px solid var(--ps-border);border-radius:14px;width:min(380px,92vw);max-height:70vh;display:flex;flex-direction:column;padding:16px;">
            <div style="font-size:14.5px;font-weight:700;color: var(--ps-text);margin-bottom:4px;">Add to album</div>
            <div style="font-size:12px;color: var(--ps-muted);margin-bottom:10px;">${paths.length} item${paths.length === 1 ? '' : 's'} selected</div>
            <div style="overflow-y:auto;display:flex;flex-direction:column;gap:2px;margin-bottom:10px;">
                ${rows || '<div style="padding:8px;font-size:13px;color: var(--ps-muted);">No albums yet — create one below.</div>'}
            </div>
            <div style="display:flex;gap:8px;">
                <button data-testid="ps-album-modal-new" data-action="_psAlbumCreateFromModal" style="flex:1;background:var(--ps-accent-soft);border:1px solid color-mix(in srgb,var(--ps-link) 50%,transparent);color:var(--ps-link);font-size:13px;padding:8px;border-radius:8px;cursor:pointer;">＋ New album</button>
                <button data-action="_psCloseAlbumModal" style="background:var(--ps-panel);border:1px solid var(--ps-border);color: var(--ps-text-2);font-size:13px;padding:8px 14px;border-radius:8px;cursor:pointer;">Cancel</button>
            </div>
        </div>`;
    document.body.appendChild(m);
}

async function _psAlbumPick(id) {
    const paths = [...H._selected];
    const d = await apiFetch(`/api/gallery/albums/${id}/add`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) }).then(r => r.json()).catch(() => null);
    document.getElementById('ps-album-modal')?.remove();
    if (!d || !d.ok) return;
    await _loadAlbums();
    H._renderSidebar();
}

async function _psAlbumCreateFromModal() {
    const name = await window.showPrompt('New Album', 'Name for the new album:');
    if (!name || !String(name).trim()) return;
    const d = await apiFetch('/api/gallery/albums', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }).then(r => r.json()).catch(() => null);
    if (!d || !d.ok) return;
    // add the selection straight into the fresh album
    const paths = [...H._selected];
    await apiFetch(`/api/gallery/albums/${d.album.id}/add`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) }).then(r => r.json()).catch(() => null);
    document.getElementById('ps-album-modal')?.remove();
    await _loadAlbums();
    H._renderSidebar();
}

async function _psRemoveFromAlbum() {
    const paths = [...H._selected];
    if (!H._albumView || H._isSharedAlbum() || !paths.length) return;
    const d = await apiFetch(`/api/gallery/albums/${H._albumView}/remove`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) }).then(r => r.json()).catch(() => null);
    if (!d || !d.ok) return;
    H._selected.clear();
    await _loadAlbums();
    H._renderSidebar();
    H._reloadView();   // items leave the grid
}

// Icon as a DOM node (parsed, never injected) so the map/faces states can be
// built without innerHTML — file names and error messages go in via textContent.
// The map submodule (#251) consumes it through the host.
function _svgNode(name) {
    const markup = _svg(name).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const el = doc.documentElement;
    if (!el || doc.getElementsByTagName('parsererror').length) return document.createComment('icon');
    return document.importNode(el, true);
}

// Share a whole library folder as one link → Shared Links app with path pre-filled.
function _psShareFolder(i, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const f = H._cfg.folders[i];
    if (!f) return;
    window.__fmShareCtx = { path: f.path, name: f.name };
    window.openApp('shared-links');
}

function _renderWelcome() {
    if (!H._body) return;
    H._body.innerHTML = `
        <div class="ps-welcome" data-testid="ps-welcome">
            <div class="ps-welcome-ic">${_svg('camera')}</div>
            <h2>Welcome to Photos</h2>
            <p>Add a folder with photos and videos to build your personal library. Everything stays on this NAS — thumbnails, albums, favorites and a private, PIN-encrypted section included.</p>
            <div class="ps-welcome-actions">
                <button class="ps-primary-btn" data-testid="ps-welcome-add" data-action="_psShowPicker">${_svg('folderPlus')} Choose folder</button>
            </div>
        </div>`;
}

function _psCloseAlbumModal() {
    document.getElementById('ps-album-modal')?.remove();
}

    return { _loadAlbums, _psShareAlbum, _psToast, _psShareAlbumLink, _psLinkCopy, _psLinkOpen, _psAlbumCreate, _psAlbumDelete, _psAddToAlbumModal, _psAlbumPick, _psAlbumCreateFromModal, _psRemoveFromAlbum, _svgNode, _psShareFolder, _renderWelcome, _psCloseAlbumModal };
}
