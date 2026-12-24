// EthOS NAS — Music app (Spotify-style) — Package Center app
// Visual 1:1 with the ethos-music Android app: bottom nav
// (Start / Search / Podcasts / Library / Settings), mini-player bar and a
// full-screen player. Light and dark palettes follow the EthOS theme toggle; the
// full-screen player keeps a dark immersion surface. Library state (liked tracks,
// playlists, history, podcast subscriptions) is synced server-side with the
// Android app via /api/music/state.
//
// The /api/music/* API stays in the EthOS core (the Android app uses it); this
// package owns the desktop UI. Search/stream/download need the separate
// `ethos-music-engine` package.

// ── Native-module shim ────────────────────────────────────────────────────────
let _ctx = null;

function getToken() {
    return localStorage.getItem('token') || '';
}

async function apiJsonFetch(path, options = {}) {
    const res = await _ctx.apiFetch(path, options);
    if (!res.ok) {
        let detail = '';
        try {
            const payload = await res.clone().json();
            detail = payload?.detail || payload?.error || '';
        } catch (_) { /* non-JSON error body */ }
        const err = new Error(detail || `HTTP ${res.status}`);
        err.status = res.status;
        err.detail = detail;
        throw err;
    }
    if (res.status === 204) return null;
    return res.json();
}

// ── Palette (ethos-music Theme.kt) ───────────────────────────────────
// Theme-aware tokens: light is the default (matching EthOS), `:root.dark`
// overrides them. The full-screen player keeps its own dark immersion palette.
const C = {
    black: 'var(--em-bg)', nav: 'var(--em-nav)', card: 'var(--em-card)',
    elevated: 'var(--em-elevated)', green: '#1DB954', greenDark: '#169C46',
    secondary: 'var(--em-muted)', white: 'var(--em-text)',
};

// Search category tiles (SearchScreen.kt). Queries are Polish on purpose: the
// NAS re-ranks YouTube results after folding diacritics. Diacritics inside
// queries are written as \u escapes so the source stays ASCII for the language check.
const CATEGORIES = [
    { name: 'Polish hits', query: 'polskie hity 2025', color: '#E13300' },
    { name: 'Polish rap', query: 'polski rap', color: '#D80073' },
    { name: 'Disco polo', query: 'disco polo klasyki', color: '#8D67AB' },
    { name: 'Rock', query: 'polski rock klasyka', color: '#DA2B60' },
    { name: 'Electronic', query: 'polska muzyka elektroniczna', color: '#148A08' },
    { name: 'Jazz', query: 'polski jazz', color: '#F5A800' },
    { name: 'Classical', query: 'muzyka klasyczna chopin', color: '#537EEC' },
    { name: 'Podcasts', query: 'krymina\u0142', color: '#B0C4DE' },
];

// Podcast discovery is served by the NAS (`/api/music/podcasts/catalog`, built by
// scripts/build_podcast_catalog.py) — the old hardcoded 20-entry list is gone so
// the web and the Android app always see the same catalog.

// ── Icons (Material-style, 24dp viewBox) ────────────────────────────
const ICONS = {
    home: '<path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><line x1="15.5" y1="15.5" x2="21" y2="21" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    rss: '<circle cx="6" cy="18" r="3"/><path d="M3 9.5a9.5 9.5 0 0 1 9.5 9.5H3z"/><path d="M3 2.5A16.5 16.5 0 0 1 19.5 19V2.5z"/>',
    library: '<rect x="4" y="4" width="3" height="16" rx="1"/><rect x="9.5" y="7" width="3" height="13" rx="1"/><rect x="15" y="10" width="3" height="10" rx="1"/>',
    settings: '<circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2.6"/>' + [0, 45, 90, 135].map(a => `<rect x="10.7" y="1.5" width="2.6" height="4.4" rx="1.2" transform="rotate(${a} 12 12)"/>`).join(''),
    radio: '<path d="M12 3a9 9 0 0 0-9 9h2a7 7 0 0 1 14 0h2a9 9 0 0 0-9-9zm0 4a5 5 0 0 0-5 5h2a3 3 0 0 1 6 0h2a5 5 0 0 0-5-5zm0 4a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z"/>',
    play: '<path d="M8 5v14l11-7z"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    next: '<path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>',
    prev: '<path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/>',
    shuffle: '<path d="M10.59 9.17L5.42 4 4 5.42l5.17 5.17 1.42-1.42zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/>',
    repeat: '<path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>',
    more: '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>',
    heart: '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>',
    close: '<line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    chevronDown: '<polyline points="6,9 12,15 18,9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    queue: '<path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/>',
    add: '<line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    del: '<path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>',
    note: '<path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>',
    check: '<polyline points="5,13 9,17 19,7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    download: '<path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/>',
    timer: '<path d="M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.96 8.96 0 0 0 12 4a9 9 0 1 0 9 9c0-2.12-.74-4.07-1.97-5.61z"/>',
    edit: '<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>',
    volHigh: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.47 4.47 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z"/>',
    volLow: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.47 4.47 0 0 0 16.5 12z"/>',
    volOff: '<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zM19 12c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>',
};

function icon(name, size = 24) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// ── Scoped styles (injected once into <head>) ────────────────────────
let _stylesInjected = false;
function ensureStyles() {
    if (_stylesInjected) return;
    _stylesInjected = true;
    const st = document.createElement('style');
    st.id = 'em-music-styles';
    st.textContent = `
.em-root, .em-menu {
    --em-bg: #f6f6f6;
    --em-nav: #ffffff;
    --em-card: #ffffff;
    --em-elevated: #ececec;
    --em-elevated-hover: #e2e2e2;
    --em-panel: #ffffff;
    --em-text: #121212;
    --em-muted: #5c5c5c;
    --em-thumb: #e2e2e2;
    --em-hover: rgba(0, 0, 0, 0.07);
    --em-stroke: rgba(0, 0, 0, 0.09);
    --em-track: rgba(0, 0, 0, 0.16);
    --em-chip-active-bg: #121212;
    --em-chip-active-fg: #ffffff;
    --em-play-bg: #121212;
    --em-play-fg: #ffffff;
    --em-error: #d92d20;
    --em-shadow: 0 14px 44px rgba(15, 23, 42, 0.18);
}
:root.dark .em-root, :root.dark .em-menu {
    --em-bg: #121212;
    --em-nav: #181818;
    --em-card: #1F1F1F;
    --em-elevated: #2A2A2A;
    --em-elevated-hover: #333333;
    --em-panel: #1a1a1a;
    --em-text: #ffffff;
    --em-muted: #A7A7A7;
    --em-thumb: #3a3a3a;
    --em-hover: rgba(255, 255, 255, 0.1);
    --em-stroke: rgba(255, 255, 255, 0.08);
    --em-track: rgba(255, 255, 255, 0.2);
    --em-chip-active-bg: #ffffff;
    --em-chip-active-fg: #121212;
    --em-play-bg: #ffffff;
    --em-play-fg: #000000;
    --em-error: #f97066;
    --em-shadow: 0 14px 44px rgba(0, 0, 0, 0.55);
}
.em-root{position:relative;display:flex;flex-direction:column;height:100%;background:var(--em-bg);color:var(--em-text);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;overflow:hidden;user-select:none;color-scheme:light;}
.em-playerror{margin-top:10px;padding:9px 12px;border-radius:10px;background:color-mix(in srgb, var(--em-error) 14%, transparent);color:var(--em-error);font-size:12.5px;font-weight:600;line-height:1.4}
.em-mini-sub.em-mini-error{color:var(--em-error);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
:root.dark .em-root{color-scheme:dark;}
.em-content{flex:1;overflow-y:auto;padding:24px 28px 16px;scrollbar-width:thin;scrollbar-color:var(--em-thumb) transparent;}
.em-content::-webkit-scrollbar{width:9px}
.em-content::-webkit-scrollbar-thumb{background:var(--em-thumb);border-radius:5px}
.em-h1{font-size:28px;font-weight:700;margin-bottom:20px;letter-spacing:-.3px}
.em-section-title{font-size:16px;font-weight:600;color:${C.white};margin:22px 0 12px}
.em-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(158px,1fr));gap:14px}
.em-shelf{grid-auto-flow:column;grid-auto-columns:132px;grid-template-columns:none;overflow-x:auto;padding-bottom:6px;scrollbar-width:thin}
.em-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:6px;max-width:640px}
.em-stat{display:flex;flex-direction:column;gap:2px;background:${C.card};border-radius:10px;padding:12px 14px;cursor:pointer}
.em-stat:hover{background:${C.elevated}}
.em-stat-value{font-size:22px;font-weight:800;color:${C.white};font-variant-numeric:tabular-nums}
.em-stat-label{font-size:11.5px;font-weight:600;color:${C.secondary};text-transform:uppercase;letter-spacing:.5px}
.em-card{background:${C.card};border-radius:10px;padding:12px;cursor:pointer;transition:background .15s;min-width:0}
.em-card:hover{background:${C.elevated}}
.em-card{position:relative}
.em-card-heart{position:absolute;top:8px;right:8px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;border:none;border-radius:999px;background:rgba(0,0,0,.45);color:#fff;cursor:pointer;opacity:0;transition:opacity .12s;z-index:2}
.em-card:hover .em-card-heart, .em-card:focus-within .em-card-heart, .em-card-heart[aria-pressed="true"]{opacity:1}
@media (hover: none) { .em-card-heart{opacity:.9} }
.em-card{content-visibility:auto;contain-intrinsic-size:auto 214px}
.em-card-cover{width:100%;aspect-ratio:1/1;border-radius:8px;object-fit:cover;display:block;background:var(--em-thumb);margin-bottom:10px}
.em-card-label{font-size:13.5px;font-weight:600;color:${C.white};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-card-sub{font-size:12px;color:${C.secondary};margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-tile{border-radius:12px;height:96px;display:flex;align-items:flex-end;padding:14px;font-weight:700;font-size:15px;color:#fff;cursor:pointer;position:relative;overflow:hidden}
.em-tile:hover::after{content:'';position:absolute;inset:0;background:rgba(255,255,255,.08)}
.em-searchfield{width:100%;box-sizing:border-box;background:${C.elevated};border:none;border-radius:999px;padding:14px 22px;font-size:15px;color:${C.white};outline:none;margin-bottom:6px}
.em-searchfield::placeholder{color:${C.secondary}}
.em-chips{display:flex;gap:8px;flex-wrap:wrap;padding:10px 0 4px}
.em-chip{background:${C.elevated};border:none;color:${C.white};border-radius:999px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;white-space:nowrap}
.em-chip:hover{background:var(--em-elevated-hover)}
.em-chip.active{background:var(--em-chip-active-bg);color:var(--em-chip-active-fg)}
.em-suggest{margin:2px 0 6px;display:flex;flex-direction:column;gap:2px}
.em-suggest-item{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;cursor:pointer;background:var(--em-hover)}
.em-suggest-item:hover{background:var(--em-elevated-hover)}
.em-suggest-kind{font-size:10.5px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:${C.secondary};width:66px;flex:none}
.em-suggest-thumb{width:30px;height:30px;border-radius:5px;object-fit:cover;background:var(--em-thumb);flex:none;display:block}
.em-suggest-main{min-width:0;flex:1}
.em-suggest-title{font-size:13.5px;font-weight:600;color:${C.white};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-suggest-sub{font-size:11.5px;color:${C.secondary};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-more{display:block;width:100%;margin:14px 0 4px;background:${C.elevated};border:none;color:${C.white};padding:11px;border-radius:8px;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit}
.em-more:hover{background:var(--em-elevated-hover)}
.em-row-logo{width:48px;height:48px;border-radius:6px;object-fit:contain;background:var(--em-thumb);flex:none;padding:5px;box-sizing:border-box}
.em-row{display:flex;align-items:center;gap:14px;padding:7px 10px;border-radius:8px;cursor:pointer;min-width:0}
/* Swipe shell: the strip sits behind the row and is revealed by translating it. */
.em-swipe{position:relative;overflow:hidden;border-radius:8px;content-visibility:auto;contain-intrinsic-size:auto 62px;touch-action:pan-y}
.em-swipe-actions{position:absolute;inset:0 0 0 auto;display:flex;align-items:stretch;background:transparent}
.em-swipe-action{width:56px;min-width:56px;border:none;background:var(--em-elevated);color:var(--em-text);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;font-family:inherit}
.em-swipe-action:hover{background:var(--em-elevated-hover)}
.em-swipe-action.danger{color:#f87171}
.em-swipe .em-row{background:var(--em-bg);position:relative;z-index:1;will-change:transform}
.em-swipe img, .em-swipe .em-card-cover{ -webkit-user-drag: none; user-select: none; }
[data-drag-handle]{cursor:grab;touch-action:none;opacity:0;transition:opacity .12s;font-size:13px;letter-spacing:1px}
.em-row:hover [data-drag-handle], .em-row:focus-within [data-drag-handle], .em-swipe:hover [data-drag-handle]{opacity:.85}
@media (hover: none) { [data-drag-handle]{opacity:.7} }
.em-dragging{position:relative;z-index:5;border-radius:8px;box-shadow:var(--em-shadow);background:var(--em-elevated)}
[data-reorder-list], .em-queuelist{position:relative}
.em-drop-line{position:absolute;left:6px;right:6px;height:2px;border-radius:2px;background:${C.green};pointer-events:none;z-index:4}
.em-dragging [data-drag-handle]{cursor:grabbing}
.em-row-heart{opacity:0;transition:opacity .12s}
.em-row:hover .em-row-heart, .em-row:focus-within .em-row-heart, .em-row-heart[aria-pressed="true"]{opacity:1}
@media (hover: none) { .em-row-heart{opacity:.85} }
/* Touch devices: 44 px nav hit-targets, ≥32 px row hearts (desktop-first keeps
   the compact desktop metrics; see .github/skills/package-ui — mobile polish). */
@media (hover: none) { .em-navitem{min-height:44px} .em-row-heart{min-width:32px;min-height:32px;display:inline-flex;align-items:center;justify-content:center} }
.em-row:hover{background:var(--em-hover)}
.em-row-idx{width:18px;text-align:center;font-size:13px;color:${C.secondary};flex:none;font-variant-numeric:tabular-nums}
.em-row-thumb{width:48px;height:48px;border-radius:6px;object-fit:cover;background:var(--em-thumb);flex:none;display:block}
.em-row-main{flex:1;min-width:0}
.em-row-badge{margin-left:auto;font-size:10.5px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:${C.green};background:rgba(29,185,84,.12);border-radius:999px;padding:3px 8px;flex:none}
.em-row-title{font-size:14.5px;font-weight:600;color:${C.white};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-row-sub{font-size:12.5px;color:${C.secondary};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-row-dur{font-size:12.5px;color:${C.secondary};flex:none;font-variant-numeric:tabular-nums;padding-right:4px}
.em-iconbtn{background:none;border:none;color:${C.white};cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:6px;border-radius:999px;opacity:.85;flex:none}
.em-iconbtn:hover{background:var(--em-hover);opacity:1}
.em-iconbtn.hidden-idx{visibility:hidden}
.em-row:hover .hidden-idx{visibility:visible}
.em-mini{margin:0 10px 6px;background:${C.elevated};border-radius:10px;padding:9px 12px;display:flex;align-items:center;gap:12px;position:relative;overflow:hidden;cursor:pointer;flex:none}
.em-mini:hover{background:var(--em-elevated-hover)}
.em-mini-progress{position:absolute;top:0;left:0;height:2.5px;background:${C.green};width:0%}
.em-mini-thumb{width:42px;height:42px;border-radius:6px;object-fit:cover;background:var(--em-thumb);flex:none;display:block}
.em-mini-main{flex:1;min-width:0}
.em-mini-title{font-size:13.5px;font-weight:600;color:${C.white};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-mini-sub{font-size:12px;color:${C.secondary};margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-nav{display:flex;background:${C.nav};padding:6px 14px calc(8px + env(safe-area-inset-bottom));gap:0;flex:none;order:2}
.em-navitem{flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;background:none;border:none;color:${C.secondary};cursor:pointer;padding:4px 0;font-size:11px;font-weight:600;font-family:inherit}
/* The mini bar and the content share a column; the nav is a bottom bar on narrow
   windows and a 218 px text rail (the package-UI metric) on a desktop window. */
.em-body{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
@media (min-width: 900px) {
    .em-root{flex-direction:row}
    .em-nav{order:0;flex-direction:column;width:218px;box-sizing:border-box;padding:16px 12px;gap:2px;border-right:1px solid var(--em-stroke);overflow-y:auto}
    .em-navitem{flex:none;flex-direction:row;justify-content:flex-start;align-items:center;width:100%;gap:12px;padding:9px 11px;border-radius:9px;font-size:12.5px}
    .em-navitem:hover{background:var(--em-hover)}
    .em-navitem.active{background:var(--em-elevated)}
}
.em-navitem.active{color:${C.white}}
.em-full{position:absolute;inset:0;z-index:40;display:flex;flex-direction:column;background:#121212;color:#fff;overflow:hidden;--em-text:#fff;--em-muted:#A7A7A7;--em-elevated:rgba(255,255,255,.12);--em-elevated-hover:rgba(255,255,255,.18);--em-thumb:#3a3a3a;--em-panel:#1a1a1a;--em-hover:rgba(255,255,255,.12);--em-track:rgba(255,255,255,.2);--em-play-bg:#fff;--em-play-fg:#000;}
.em-full-bg{position:absolute;inset:-60px;background-size:cover;background-position:center;filter:blur(52px) brightness(.5);transform:scale(1.3)}
.em-full-inner{position:relative;z-index:1;display:flex;flex-direction:column;height:100%;padding:calc(14px + env(safe-area-inset-top)) 28px calc(26px + env(safe-area-inset-bottom))}
.em-full-head{display:flex;align-items:center;justify-content:space-between;padding-bottom:10px}
.em-full-label{font-size:11.5px;font-weight:700;color:${C.secondary};letter-spacing:.8px;text-transform:uppercase}
.em-art-wrap{flex:1;display:flex;align-items:center;justify-content:center;min-height:0;padding:6px 0}
.em-art{-webkit-user-drag:none;user-select:none}
.em-art{width:min(320px,58%);aspect-ratio:1/1;border-radius:14px;object-fit:cover;background:var(--em-thumb);box-shadow:0 18px 60px rgba(0,0,0,.6)}
.em-trackline{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 4px}
.em-track-title{font-size:19px;font-weight:700;color:${C.white};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-track-sub{font-size:13.5px;color:${C.secondary};margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-sliderrow{display:flex;align-items:center;gap:10px;padding:2px 4px}
.em-time{font-size:11.5px;color:${C.secondary};width:40px;font-variant-numeric:tabular-nums}
.em-time.right{text-align:right}
input[type=range].em-range{-webkit-appearance:none;appearance:none;flex:1;height:4px;border-radius:2px;background:var(--em-track);outline:none;cursor:pointer}
input[type=range].em-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:12px;height:12px;border-radius:50%;background:var(--em-text);border:none;box-shadow:0 1px 4px rgba(0,0,0,.5)}
input[type=range].em-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:var(--em-text);border:none}
.em-controls{display:flex;align-items:center;justify-content:center;gap:26px;padding-top:14px}
.em-ctl{background:none;border:none;color:${C.secondary};cursor:pointer;display:inline-flex;padding:6px;border-radius:999px}
.em-ctl:hover{color:${C.white}}
.em-ctl.on{color:${C.green}}
.em-playbig{width:62px;height:62px;border-radius:50%;background:var(--em-play-bg);border:none;color:var(--em-play-fg);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.em-playbig:hover{transform:scale(1.04)}
.em-live{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.em-nas-artist{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:16px 0 6px}
.em-nas-artist-name{font-size:13.5px;font-weight:700;color:var(--em-text)}
.em-volrow{display:flex;align-items:center;gap:10px;margin-top:10px}
.em-volrow .em-range{flex:1}
.em-queuepanel{position:absolute;top:0;right:0;bottom:0;width:min(360px,85%);background:var(--em-panel);z-index:2;display:flex;flex-direction:column;border-left:1px solid var(--em-stroke)}
.em-queuehead{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;font-weight:700;font-size:15px}
.em-queuelist{flex:1;overflow-y:auto;padding:0 10px 20px}
.em-menu{position:fixed;z-index:9000;background:var(--em-panel);border-radius:10px;padding:6px 0;min-width:210px;box-shadow:var(--em-shadow);border:1px solid var(--em-stroke)}
.em-menuitem{display:flex;align-items:center;gap:10px;width:100%;background:none;border:none;color:var(--em-text);font-size:13.5px;padding:9px 16px;cursor:pointer;text-align:left;font-family:inherit}
.em-menuitem:hover{background:var(--em-hover)}
.em-dialog-backdrop{position:absolute;inset:0;background:rgba(0,0,0,.7);z-index:60;display:flex;align-items:center;justify-content:center}
.em-dialog{background:var(--em-panel);border:1px solid var(--em-stroke);border-radius:14px;width:min(380px,90%);max-height:80%;display:flex;flex-direction:column;padding:20px}
.em-dialog h3{margin:0 0 14px;font-size:16.5px}
.em-dialog input[type=text]{width:100%;box-sizing:border-box;background:${C.card};border:none;border-radius:8px;padding:11px 14px;color:${C.white};font-size:13.5px;outline:none;margin-bottom:12px}
.em-dialog-list{overflow-y:auto;display:flex;flex-direction:column;gap:2px;margin-bottom:14px}
.em-dialog-btnrow{display:flex;justify-content:flex-end;gap:10px}
.em-btn{background:${C.green};color:#fff;border:none;border-radius:999px;padding:10px 22px;font-size:13.5px;font-weight:700;cursor:pointer;font-family:inherit}
.em-btn:hover{background:${C.greenDark}}
.em-btn.ghost{background:transparent;color:${C.white}}
.em-btn.ghost:hover{text-decoration:underline;background:transparent}
.em-detail-head{display:flex;align-items:flex-end;gap:20px;margin-bottom:18px}
.em-detail-cover{width:164px;height:164px;border-radius:10px;object-fit:cover;background:var(--em-thumb);flex:none;box-shadow:0 12px 40px rgba(0,0,0,.5)}
.em-detail-label{font-size:11.5px;font-weight:700;color:${C.secondary};letter-spacing:.8px;text-transform:uppercase}
.em-detail-title{font-size:34px;font-weight:800;margin:6px 0 8px;letter-spacing:-.5px;line-height:1.05}
.em-detail-meta{font-size:13px;color:${C.secondary}}
.em-detail-actions{display:flex;align-items:center;gap:14px;margin-bottom:20px}
.em-playcircle{width:48px;height:48px;border-radius:50%;background:${C.green};border:none;color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.em-playcircle:hover{background:${C.greenDark};transform:scale(1.03)}
.em-smcircle{width:36px;height:36px;border-radius:50%;background:var(--em-elevated);border:none;color:var(--em-text);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.em-smcircle:hover{background:var(--em-elevated-hover)}
.em-empty{color:${C.secondary};font-size:14px;padding:30px 6px;text-align:center;line-height:1.7}
.em-spin{width:26px;height:26px;border:3px solid var(--em-track);border-top-color:${C.green};border-radius:50%;animation:emrot .8s linear infinite;margin:0 auto}
@keyframes emrot{to{transform:rotate(360deg)}}
.em-settings-card{background:${C.card};border-radius:12px;padding:18px 20px;max-width:560px;margin-bottom:14px}
.em-settings-card h4{margin:0 0 4px;font-size:14.5px}
.em-settings-card p{margin:0 0 12px;font-size:12.5px;color:${C.secondary};line-height:1.6}
.em-settings-inputrow{display:flex;gap:10px}
.em-settings-inputrow input[type=text]{flex:1;background:${C.elevated};border:none;border-radius:8px;padding:10px 13px;color:${C.white};font-size:13px;outline:none;font-family:ui-monospace,Menlo,monospace}
/* Visible keyboard focus (#184): the base rules above set outline:none, so every
   input/search/range gets an explicit :focus-visible ring. The green is a fixed
   brand color present in both palettes, so the ring works in light and dark. */
.em-searchfield:focus-visible,.em-dialog input[type=text]:focus-visible,.em-settings-inputrow input[type=text]:focus-visible{outline:2px solid ${C.green};outline-offset:2px}
input[type=range].em-range:focus-visible{outline:2px solid ${C.green};outline-offset:4px}
.em-root input:focus-visible,.em-menu input:focus-visible{outline:2px solid ${C.green};outline-offset:2px}
@media (prefers-reduced-motion: reduce) { .em-root *, .em-menu * { transition: none !important; animation: none !important; } }
`;
    document.head.appendChild(st);
}

// ── DOM helpers ──────────────────────────────────────────────────────
function el(tag, attrs = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else if (v === true) n.setAttribute(k, '');
        else n.setAttribute(k, v);
    }
    // Icon-only buttons get their accessible name from the tooltip, so a screen
    // reader announces “Play / pause” instead of an empty button.
    if ((n.tagName === 'BUTTON' || n.tagName === 'A') && n.title && !n.getAttribute('aria-label') && !n.textContent.trim()) {
        n.setAttribute('aria-label', n.title);
    }
    // Form fields (#184): placeholder-only inputs need an accessible name too —
    // fall back to title, then placeholder, when no aria-label was set.
    if ((n.tagName === 'INPUT' || n.tagName === 'SELECT' || n.tagName === 'TEXTAREA') && !n.getAttribute('aria-label')) {
        const fallback = n.title || n.getAttribute('placeholder');
        if (fallback) n.setAttribute('aria-label', fallback);
    }
    for (const c of children.flat()) {
        if (c == null || c === false) continue;
        if (typeof c === 'string') {
            // icon() zwraca string SVG — wstawiamy go jako element, nie tekst.
            if (/^<svg viewBox="0 0 24 24"/.test(c)) n.appendChild(svgNode(c));
            else n.appendChild(document.createTextNode(c));
        } else n.appendChild(c);
    }
    return n;
}

/** Parse one icon snippet into an SVG node — no innerHTML, no HTML parsing. */
function svgNode(markup) {
    try {
        const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
        const root = doc.documentElement;
        if (root && root.nodeName.toLowerCase() === 'svg') return document.importNode(root, true);
    } catch (e) { /* parse failure — fall through */ }
    return document.createTextNode('');
}

/**
 * Clickable `div` rows/cards become real buttons for the keyboard: role, tab stop
 * and Enter/Space. Nested buttons (the ⋮ menu) keep their own handler because a
 * row ignores key events whose target is not the row itself.
 */
function activate(node, handler) {
    node.setAttribute('role', 'button');
    node.tabIndex = 0;
    node.addEventListener('click', handler);
    node.addEventListener('keydown', (e) => {
        if (e.target !== node) return;
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            handler(e);
        }
    });
    return node;
}

function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

/** Bytes → "12,3 MB" (the settings card reports saved space). */
function fmtBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    const units = ['KB', 'MB', 'GB'];
    let size = value / 1024;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return `${size.toFixed(1).replace('.', ',')} ${units[unit]}`;
}

function fmtDate(epochSec) {
    if (!epochSec) return '';
    const d = new Date(Number(epochSec) * 1000);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
}

function tkey(t) { return `${t.id}|${t.title}`; }

// ── Audio engine (module-level singleton — playback survives re-renders)
const SESSION_QUEUE_LIMIT = 120;
// A track has to play this long before it enters the shared history.
const HISTORY_MIN_PLAY_MS = 5000;
const RATE_KEY = 'ethos.music.rate';
const VOLUME_KEY = 'ethos.music.volume';
const POSITIONS_KEY = 'ethos.music.positions';
const NAS_SORT_KEY = 'ethos.music.nasSort';
const LIKED_SORT_KEY = 'ethos.music.likedSort';
const PLAYLIST_SORT_KEY = 'ethos.music.playlistSort';
const FINISHED_KEY = 'ethos.music.finished';
const FINISHED_MAX = 500;
const STATE_CACHE_KEY = 'ethos.music.stateCache';
const STATE_CACHE_VERSION = 1;
const STATE_CACHE_MAX_BYTES = 1_500_000;
const STATE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const POSITION_MIN_S = 15;
const POSITION_MAX_ENTRIES = 300;
const MUTE_KEY = 'ethos.music.muted';
const PODCAST_RATE_KEY = 'ethos.music.podcastRate';
const RATES = [1, 1.25, 1.5, 2, 0.75];

class Engine {
    constructor() {
        this.audio = new Audio();
        this.queue = [];
        this.index = -1;
        this.shuffle = false;
        this.repeat = 'off'; // off | all | one
        this._retried = false;
        this.playError = null;   // { key, message } — set when playback fails for good (#123)
        this._subs = {};
        this.rate = 1;
        this._effectiveRate = 1;
        this.podcastRates = {};
        this.volume = 1;
        this.muted = false;
        this.positions = {};
        this.finished = {};
        try {
            const savedFinished = JSON.parse(localStorage.getItem(FINISHED_KEY) || '{}');
            if (savedFinished && typeof savedFinished === 'object') this.finished = savedFinished;
        } catch (e) { /* private mode / corrupt */ }
        this.notify = null;   // the UI installs its toast function here
        try {
            const saved = JSON.parse(localStorage.getItem(POSITIONS_KEY) || '{}');
            if (saved && typeof saved === 'object') this.positions = saved;
        } catch (e) { /* private mode / corrupt */ }
        try {
            const savedVolume = Number(localStorage.getItem(VOLUME_KEY));
            if (Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1) this.volume = savedVolume;
            this.muted = localStorage.getItem(MUTE_KEY) === '1';
        } catch (e) { /* private mode */ }
        this.audio.volume = this.volume;
        this.audio.muted = this.muted;
        try {
            const saved = Number(localStorage.getItem(RATE_KEY));
            if (RATES.includes(saved)) this.rate = saved;
            const perPodcast = JSON.parse(localStorage.getItem(PODCAST_RATE_KEY) || '{}');
            if (perPodcast && typeof perPodcast === 'object') this.podcastRates = perPodcast;
        } catch (e) { /* private mode */ }
        // Sesja przywrócona z localStorage czeka na pierwsze „play” — nie pobieramy
        // wtedy strumienia (i nie odpalamy yt-dlp na NAS) tylko po to, by pokazać mini-pasek.
        this._restoredPending = false;
        this._restoredPos = 0;
        this._lastSessionSave = 0;
        this.audio.addEventListener('timeupdate', () => {
            this._emit('time', { pos: this.audio.currentTime || 0, dur: this.audio.duration || 0 });
            if (Date.now() - this._lastSessionSave > 5000) {
                this._lastSessionSave = Date.now();
                this.saveSession();
                this._savePosition();
            }
        });
        this.audio.addEventListener('play', () => { this.playError = null; this._emit('playing'); this._updateMediaSession(); this.saveSession(); });
        this.audio.addEventListener('pause', () => {
            this._emit('playing');
            this._updateMediaSession();
            this.saveSession();
            this._savePosition();
        });
        // Closing the window or hiding it must not lose the spot in a podcast.
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => { if (document.hidden) this._savePosition(); });
            window.addEventListener('pagehide', () => this._savePosition());
        }
        this.audio.addEventListener('ended', () => this._onEnded());
        this.audio.addEventListener('error', () => this._onError());
        this._setupMediaSession();
    }

    /** Media keys / ekran blokady / pilot — to samo, co robi MediaSession w apce Android. */
    _setupMediaSession() {
        if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
        const ms = navigator.mediaSession;
        const set = (action, handler) => {
            try { ms.setActionHandler(action, handler); } catch (e) { /* akcja nieobsługiwana */ }
        };
        set('play', () => { if (this.current) this.toggle(); });
        set('pause', () => this.audio.pause());
        set('previoustrack', () => { if (this.current) this.prev(); });
        set('nexttrack', () => { if (this.current) this.next(); });
        set('seekbackward', (d) => this.seek(Math.max(0, (this.audio.currentTime || 0) - (d?.seekOffset || 10))));
        set('seekforward', (d) => this.seek((this.audio.currentTime || 0) + (d?.seekOffset || 10)));
        set('seekto', (d) => { if (d && Number.isFinite(d.seekTime)) this.seek(d.seekTime); });
        set('stop', () => this.audio.pause());
    }

    _updateMediaSession() {
        if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
        const t = this.current;
        try {
            navigator.mediaSession.metadata = t ? new MediaMetadata({
                title: t.title || 'EthOS Music',
                artist: t.artist || '',
                album: 'EthOS Music',
                artwork: t.thumb ? [{ src: t.thumb, sizes: '512x512', type: 'image/jpeg' }] : [],
            }) : null;
            navigator.mediaSession.playbackState = this.isPlaying ? 'playing' : 'paused';
            // A real scrubber in the OS media panel; browsers throw on bad values.
            if (typeof navigator.mediaSession.setPositionState === 'function') {
                const duration = Number(this.audio.duration);
                if (Number.isFinite(duration) && duration > 0) {
                    navigator.mediaSession.setPositionState({
                        duration,
                        position: Math.min(duration, Math.max(0, Number(this.audio.currentTime) || 0)),
                        playbackRate: this.effectiveRate || 1,
                    });
                }
            }
        } catch (e) { /* MediaMetadata / setPositionState niedostępne (starsza przeglądarka) */ }
    }

    // ── Sesja odtwarzania (przetrwa odświeżenie strony) ──────────────────
    saveSession() {
        if (!this.current) return;
        // Persist a window around the current track, not the whole queue: a
        // 2 000-track playlist serialised every 5 s is ~400 KB of blocking
        // JSON + localStorage work on the main thread.
        const total = this.queue.length;
        let queue = this.queue;
        let index = this.index;
        if (total > SESSION_QUEUE_LIMIT) {
            const start = Math.max(0, Math.min(this.index - 20, total - SESSION_QUEUE_LIMIT));
            queue = this.queue.slice(start, start + SESSION_QUEUE_LIMIT);
            index = this.index - start;
        }
        try {
            localStorage.setItem('ethos.music.session', JSON.stringify({
                queue,
                index,
                pos: Number(this.audio.currentTime) || 0,
                shuffle: this.shuffle,
                repeat: this.repeat,
            }));
        } catch (e) { /* tryb prywatny / brak miejsca */ }
    }

    restoreSession() {
        try {
            if (this.queue.length || this.current) return; // trwa odtwarzanie — nie nadpisujemy
            const raw = JSON.parse(localStorage.getItem('ethos.music.session') || 'null');
            if (!raw || !Array.isArray(raw.queue) || !raw.queue.length) return;
            this.queue = raw.queue;
            this.index = Math.min(Math.max(0, Number(raw.index) || 0), raw.queue.length - 1);
            this.shuffle = !!raw.shuffle;
            this.repeat = raw.repeat || 'off';
            if (!this.current) return;
            this._restoredPending = true;
            this._restoredPos = Number(raw.pos) || 0;
            this._emit('track');
            this._updateMediaSession();
        } catch (e) { /* uszkodzony zapis — start od zera */ }
    }

    get current() { return this.queue[this.index] || null; }
    get isPlaying() { return !this.audio.paused && !this.audio.ended; }

    // Keyed subscriptions: re-adding with the same key replaces the old handler.
    on(evt, fn, key = null) {
        const arr = this._subs[evt] || (this._subs[evt] = []);
        if (key != null) for (let i = arr.length - 1; i >= 0; i--) if (arr[i].key === key) arr.splice(i, 1);
        arr.push({ fn, key });
    }

    off(evt, key) {
        const arr = this._subs[evt] || [];
        for (let i = arr.length - 1; i >= 0; i--) if (arr[i].key === key) arr.splice(i, 1);
    }

    _emit(evt, data) { (this._subs[evt] || []).forEach(s => s.fn(data)); }

    playQueue(tracks, start = 0) {
        if (!tracks.length) return;
        this.queue = tracks.slice();
        this.index = Math.min(start, this.queue.length - 1);
        this._playCurrent();
    }

    _pickNext() {
        const n = this.queue.length;
        if (n <= 1) return this.index;
        if (this.shuffle) {
            let i; do { i = Math.floor(Math.random() * n); } while (i === this.index);
            return i;
        }
        return (this.index + 1) % n;
    }

    /** Play one track from a given offset (used by podcast chapters). */
    playFrom(track, seconds) {
        if (!track) return;
        this.queue = [track];
        this.index = 0;
        this._pendingSeek = Math.max(0, Number(seconds) || 0);
        this._playCurrent();
    }

    _playCurrent() {
        const t = this.current;
        if (!t) return;
        this._retried = false;
        this.playError = null;   // a new track clears the last failure (#123)
        this._restoredPending = false;
        this.audio.src = streamUrl(t);
        this.effectiveRate = this.rateFor(t);
        this.applyRate();
        // An explicit seek (chapter, playFrom) wins over the stored position.
        const explicit = this._pendingSeek || 0;
        this._pendingSeek = 0;
        const resume = explicit > 0 ? 0 : this.positionFor(t);
        const seekTo = explicit > 0 ? explicit : resume;
        if (seekTo > 0) {
            this.audio.addEventListener('loadedmetadata', () => {
                try { this.audio.currentTime = seekTo; } catch (e) { /* seek unsupported */ }
            }, { once: true });
        }
        if (resume > 0 && typeof this.notify === 'function') this.notify(`Resuming “${t.title}” from ${fmtDur(resume)}`);
        this.audio.play().catch(() => {});
        this._emit('track');
        this._updateMediaSession();
        this.saveSession();
        this._queueHistory(t);
    }

    /**
     * Playback history (shared with the phone) is only worth recording for a
     * track somebody actually listened to: skipping through 20 results used to
     * fire 20 POSTs and 20 whole-state writes on the NAS, and filled the history
     * with one-second entries.
     */
    _queueHistory(t) {
        if (this._historyTimer) clearTimeout(this._historyTimer);
        this._historyTimer = null;
        if (!t || t.is_live) return;   // radio is live, not history
        this._historyTimer = setTimeout(() => {
            this._historyTimer = null;
            if (this.current !== t) return;
            apiJsonFetch('/api/music/history', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ track: t }),
            }).catch(() => {});
        }, HISTORY_MIN_PLAY_MS);
    }

    /** Playback rate survives track changes and reloads (podcasts at 1,5× etc.). */
    applyRate() {
        try { this.audio.playbackRate = this.effectiveRate; } catch (e) { /* unsupported */ }
    }

    /** Podcasts remember their own speed; everything else uses the global one. */
    rateFor(track) {
        const pid = track && track.podcast_id;
        if (pid && this.podcastRates[pid]) return this.podcastRates[pid];
        return this.rate;
    }

    setRate(rate) {
        const pid = this.current && this.current.podcast_id;
        if (pid) {
            this.podcastRates[pid] = rate;
            try { localStorage.setItem(PODCAST_RATE_KEY, JSON.stringify(this.podcastRates)); } catch (e) { /* private mode */ }
        } else {
            this.rate = rate;
            try { localStorage.setItem(RATE_KEY, String(rate)); } catch (e) { /* private mode */ }
        }
        this.effectiveRate = this.rateFor(this.current);
        this.applyRate();
        this._emit('rate');
    }

    /** Stored spot for a track (0 when unknown or already finished). */
    positionFor(track) {
        if (!track) return 0;
        const entry = this.positions[tkey(track)];
        const pos = Number(entry && entry.pos) || 0;
        return pos > POSITION_MIN_S ? pos : 0;
    }

    _writePositions() {
        try { localStorage.setItem(POSITIONS_KEY, JSON.stringify(this.positions)); } catch (e) { /* private mode */ }
    }

    /** Remember where the current track is; finished tracks forget their spot. */
    _savePosition() {
        const t = this.current;
        if (!t || t.is_live) return;
        const pos = Number(this.audio.currentTime) || 0;
        const dur = Number(this.audio.duration) || Number(t.dur) || 0;
        const key = tkey(t);
        if (dur > 0 && dur - pos <= POSITION_MIN_S) {
            if (this.positions[key]) { delete this.positions[key]; this._writePositions(); }
            this.markFinished(t);
            return;
        }
        if (pos <= POSITION_MIN_S) return;
        this.positions[key] = { pos, at: Date.now() };
        const keys = Object.keys(this.positions);
        if (keys.length > POSITION_MAX_ENTRIES) {
            keys.sort((a, b) => (Number(this.positions[a].at) || 0) - (Number(this.positions[b].at) || 0));
            keys.slice(0, keys.length - POSITION_MAX_ENTRIES).forEach(k => { delete this.positions[k]; });
        }
        this._writePositions();
    }

    clearPosition(track) {
        if (!track) return;
        delete this.positions[tkey(track)];
        this._writePositions();
        this.clearFinished(track);
    }

    _writeFinished() {
        try { localStorage.setItem(FINISHED_KEY, JSON.stringify(this.finished)); } catch (e) { /* private mode */ }
    }

    /** Remember that a track was played to its end (drives the “przesłuchane” badge). */
    markFinished(track) {
        if (!track) return;
        this.finished[tkey(track)] = Date.now();
        const keys = Object.keys(this.finished);
        if (keys.length > FINISHED_MAX) {
            keys.sort((a, b) => (Number(this.finished[a]) || 0) - (Number(this.finished[b]) || 0));
            keys.slice(0, keys.length - FINISHED_MAX).forEach(k => { delete this.finished[k]; });
        }
        this._writeFinished();
    }

    clearFinished(track) {
        if (!track) return;
        const key = tkey(track);
        if (this.finished[key]) { delete this.finished[key]; this._writeFinished(); }
    }

    /**
     * True when the track is done: either the position is within the last 15 s or
     * the finished set says so. The set matters because the save path drops the
     * position of a played-through track exactly when it becomes “finished”.
     */
    isFinished(track) {
        if (!track) return false;
        const key = tkey(track);
        const dur = Number(track.dur || track.duration) || 0;
        const entry = this.positions[key];
        if (dur && entry && dur - (Number(entry.pos) || 0) <= POSITION_MIN_S) return true;
        return !!this.finished[key];
    }

    setVolume(value) {
        this.volume = Math.min(1, Math.max(0, Number(value) || 0));
        this.audio.volume = this.volume;
        if (this.volume > 0 && this.muted) this.setMuted(false);
        try { localStorage.setItem(VOLUME_KEY, String(this.volume)); } catch (e) { /* private mode */ }
        this._emit('volume');
    }

    setMuted(muted) {
        this.muted = !!muted;
        this.audio.muted = this.muted;
        try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch (e) { /* private mode */ }
        this._emit('volume');
    }

    toggleMute() { this.setMuted(!this.muted); }

    /** Rate the chip should show for the current track. */
    get effectiveRate() { return this._effectiveRate || this.rate; }
    set effectiveRate(v) { this._effectiveRate = v; }

    _onEnded() {
        // Order matters: clearPosition() drops both the spot and the finished flag,
        // so it has to run before the track is marked as played.
        this.clearPosition(this.current);
        this.markFinished(this.current);
        // Sleep “end of track” / “after N tracks” stops here, before the next one starts.
        if (this._sleepEndOfTrack) { this._sleepStop(); return; }
        if (this._sleepTracks) {
            this._sleepTracks -= 1;
            this._emit('sleep');
            if (this._sleepTracks <= 0) { this._sleepStop(); return; }
        }
        if (this.repeat === 'one') { this.audio.currentTime = 0; this.audio.play().catch(() => {}); return; }
        const n = this.queue.length;
        if (!n) return;
        if (!this.shuffle && this.index === n - 1 && this.repeat !== 'all') { this._emit('playing'); return; }
        this.index = this._pickNext();
        this._playCurrent();
    }

    _onError() {
        if (!this.current) return;
        // Stream URLs expire — retry once with a fresh load.
        if (!this._retried) {
            const wasPlaying = !this.audio.paused;
            this._retried = true;
            setTimeout(() => {
                try { this.audio.load(); } catch (e) { /* noop */ }
                if (wasPlaying) this.audio.play().catch(() => {});
            }, 600);
            return;
        }
        // Second failure: never end in silence (#123, parity with ethos-nas#378).
        this._reportFailure();
    }

    /**
     * Playback failed after the retry — surface it instead of pretending to
     * play. The stream goes through the NAS proxy: probe it once so a missing
     * Music Engine (503 ENGINE_MISSING) shows its install instruction rather
     * than a generic "check your connection" (#123).
     */
    async _reportFailure() {
        const t = this.current;
        if (!t) return;
        const key = t.id || t.file_url || '';
        if (this.playError && this.playError.key === key) return; // already reported
        let message = `Could not play “${t.title || 'the track'}” — check the connection and try again.`;
        if (t.id && !t.file_url) {
            try {
                const probe = await fetch(streamUrl(t), { method: 'HEAD' });
                if (probe.status === 503) {
                    const body = await probe.json().catch(() => null);
                    if (body && typeof body.detail === 'string' && body.detail) message = body.detail;
                }
            } catch (_) { /* probe unavailable — keep the generic message */ }
        }
        if (this.current !== t) return; // the user moved on while probing
        this.playError = { key, message };
        this._emit('error', { track: t, message });
    }

    next() { if (!this.queue.length) return; this.index = this._pickNext(); this._playCurrent(); }
    prev() {
        if (!this.queue.length) return;
        if ((this.audio.currentTime || 0) > 3) { this.audio.currentTime = 0; return; }
        const n = this.queue.length;
        this.index = (this.index - 1 + n) % n;
        this._playCurrent();
    }

    toggle() {
        if (!this.current) return;
        if (this._restoredPending) {
            // Przywrócona sesja: ładujemy strumień dopiero teraz (patrz restoreSession).
            const t = this.current;
            const pos = this._restoredPos || 0;
            this._restoredPending = false;
            this.audio.src = streamUrl(t);
            if (pos > 1) {
                this.audio.addEventListener('loadedmetadata', () => {
                    try { this.audio.currentTime = pos; } catch (e) { /* live */ }
                }, { once: true });
            }
            this.audio.play().catch(() => {});
            return;
        }
        if (this.isPlaying) this.audio.pause(); else this.audio.play().catch(() => {});
    }

    seek(sec) { try { this.audio.currentTime = sec; } catch (e) { /* noop */ } }

    addToQueue(t) { this.queue.push(t); this._emit('queue'); }
    playNext(t) { this.queue.splice(this.index + 1, 0, t); this._emit('queue'); }
    jumpTo(i) { if (i < 0 || i >= this.queue.length) return; this.index = i; this._playCurrent(); }

    /** Drop one queue row; removing the playing track starts the one after it. */
    removeFromQueue(i) {
        if (i < 0 || i >= this.queue.length) return;
        const removingCurrent = i === this.index;
        this.queue.splice(i, 1);
        if (!this.queue.length) {
            this.index = -1;
            try { this.audio.pause(); this.audio.removeAttribute('src'); } catch (e) { /* noop */ }
            this.saveSession();
            this._emit('queue');
            this._emit('track');
            return;
        }
        if (i < this.index) this.index -= 1;
        else if (this.index >= this.queue.length) this.index = this.queue.length - 1;
        this.saveSession();
        this._emit('queue');
        if (removingCurrent) this._playCurrent();
    }

    /** Move a queue row by `delta` (−1 up, +1 down) and keep the playing row current. */
    moveQueueItem(i, delta) {
        const j = i + delta;
        if (i < 0 || j < 0 || i >= this.queue.length || j >= this.queue.length) return;
        const [item] = this.queue.splice(i, 1);
        this.queue.splice(j, 0, item);
        if (this.index === i) this.index = j;
        else if (i < this.index && j >= this.index) this.index -= 1;
        else if (i > this.index && j <= this.index) this.index += 1;
        this.saveSession();
        this._emit('queue');
    }

    /** Move a queue row to an arbitrary position (drag and drop). */
    reorderQueue(from, to) {
        if (from === to || from < 0 || to < 0 || from >= this.queue.length) return;
        const [item] = this.queue.splice(from, 1);
        const at = Math.max(0, Math.min(to, this.queue.length));
        this.queue.splice(at, 0, item);
        if (this.index === from) this.index = at;
        else if (from < this.index && at >= this.index) this.index -= 1;
        else if (from > this.index && at <= this.index) this.index += 1;
        this.saveSession();
        this._emit('queue');
    }

    /** Keep the playing track, drop everything else from the queue. */
    clearQueue() {
        const t = this.current;
        if (!t) return;
        this.queue = [t];
        this.index = 0;
        this.saveSession();
        this._emit('queue');
    }

    toggleShuffle() { this.shuffle = !this.shuffle; this._emit('mode'); }
    cycleRepeat() { this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off'; this._emit('mode'); }

    // ── Wyłącznik czasowy (15 → 30 → 60 → wył.) ──────────────────────
    setSleepTimer(mode) {
        if (this._sleepTimer) { clearTimeout(this._sleepTimer); this._sleepTimer = null; }
        this._sleepMinutes = 0;
        this._sleepEndsAt = 0;
        this._sleepEndOfTrack = false;
        this._sleepTracks = 0;
        const opts = mode || {};
        if (opts.endOfTrack) {
            this._sleepEndOfTrack = true;
        } else if (Number(opts.tracks) > 0) {
            this._sleepTracks = Math.min(20, Math.max(1, Math.round(Number(opts.tracks))));
        } else if (Number(opts.minutes) > 0) {
            this._sleepMinutes = Number(opts.minutes);
            this._sleepEndsAt = Date.now() + this._sleepMinutes * 60_000;
        }
        this._emit('sleep');
        if (!this._sleepMinutes) return;
        const tick = () => {
            if (Date.now() >= this._sleepEndsAt) {
                this._sleepStop();
                return;
            }
            this._emit('sleep');
            this._sleepTimer = setTimeout(tick, 1000);
        };
        this._sleepTimer = setTimeout(tick, 1000);
    }

    /** Sleep timer fired — pause and clear the mode. */
    _sleepStop() {
        this.audio.pause();
        if (this._sleepTimer) { clearTimeout(this._sleepTimer); this._sleepTimer = null; }
        this._sleepMinutes = 0;
        this._sleepEndsAt = 0;
        this._sleepEndOfTrack = false;
        this._sleepTracks = 0;
        this._emit('sleep');
    }

    /** Human label for the active sleep mode ('' when off). */
    sleepLabel() {
        if (this._sleepEndOfTrack) return 'after this track';
        if (this._sleepTracks) return `after ${this._sleepTracks} tracks`;
        if (this._sleepMinutes) {
            const sec = Math.ceil(this.sleepLeftMs / 1000);
            return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
        }
        return '';
    }

    get sleepActive() { return !!(this._sleepEndOfTrack || this._sleepTracks || this._sleepMinutes); }
    get sleepMinutes() { return this._sleepMinutes || 0; }
    get sleepLeftMs() { return this._sleepEndsAt ? Math.max(0, this._sleepEndsAt - Date.now()) : 0; }
}

function streamUrl(t) {
    const url = t.file_url || `/api/music/stream?video_id=${encodeURIComponent(t.id)}`;
    if (!url.startsWith('/')) return url; // external podcast enclosure — public URL
    // Local NAS URLs: <audio> can't send an Authorization header, so pass the JWT
    // as a query param (accepted by the auth middleware), like video-station does.
    const token = encodeURIComponent(getToken() || '');
    return `${url}${url.includes('?') ? '&' : '?'}token=${token}`;
}

const engine = new Engine();

// ── Library state (server-synced with the Android app) ───────────────
const store = {
    liked: [], playlists: [], history: [], podcasts: { subscribed: [], episodes: {} },
    sharedPlaylists: [],
    loaded: false,
    _likeIndex: null,   // Set<`id|title`> — invalidated on every liked mutation

    /** Apply a `/api/music/state` payload to the in-memory store. */
    apply(st) {
        this.liked = st.liked || [];
        this._likeIndex = null;
        this.playlists = st.playlists || [];
        this.history = st.history || [];
        this.podcasts = st.podcasts || { subscribed: [], episodes: {} };
        this.loaded = true;
        if (this._likeSubs.length) this._emitLikes();
    },

    /**
     * Last successful state, kept so the window can paint before the NAS answers.
     * Large libraries skip the cache instead of risking the storage quota.
     */
    readCache() {
        try {
            const raw = localStorage.getItem(STATE_CACHE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || parsed.v !== STATE_CACHE_VERSION || !parsed.state) return null;
            if (Date.now() - (Number(parsed.at) || 0) > STATE_CACHE_MAX_AGE_MS) return null;
            const tracks = (parsed.state.liked || []).length + (parsed.state.playlists || []).length;
            if (!tracks && !(parsed.state.podcasts && (parsed.state.podcasts.subscribed || []).length)) return null;
            return parsed.state;
        } catch (e) { return null; }
    },

    writeCache(st) {
        try {
            const payload = JSON.stringify({ v: STATE_CACHE_VERSION, at: Date.now(), state: st });
            if (payload.length > STATE_CACHE_MAX_BYTES) {
                localStorage.removeItem(STATE_CACHE_KEY);
                return;
            }
            localStorage.setItem(STATE_CACHE_KEY, payload);
        } catch (e) { /* quota / private mode — the cache is optional */ }
    },

    async load() {
        // Both requests go out together — sharing is an independent endpoint and
        // waiting for /state first cost a full round-trip on every window open.
        const shared = this.loadShared();
        try {
            const st = await apiJsonFetch('/api/music/state');
            this.apply(st);
            this.fromCache = false;
            this.networkFailed = false;
            this.writeCache(st);
        } catch (e) {
            this.networkFailed = true;
        }
        await shared;
    },

    async loadShared() {
        try {
            const d = await apiJsonFetch('/api/sharing/incoming?kind=playlist');
            this.sharedPlaylists = d.grants || [];
        } catch (e) { this.sharedPlaylists = []; }
    },

    _likeSubs: [],

    /** Subscribe to like/unlike. Returns an unsubscribe function. */
    onLikes(fn) {
        this._likeSubs.push(fn);
        return () => { this._likeSubs = this._likeSubs.filter((f) => f !== fn); };
    },

    _emitLikes() {
        this._likeSubs.slice().forEach((fn) => {
            try { fn(); } catch (e) { /* a broken listener must not stop the rest */ }
        });
    },

    _likeSet() {
        if (!this._likeIndex) this._likeIndex = new Set(this.liked.map(tkey));
        return this._likeIndex;
    },

    isLiked(t) {
        // A Set keeps this O(1): the old `some()` walked the whole liked list for
        // every row, so a big library plus a long playlist was quadratic.
        return this._likeSet().has(tkey(t));
    },

    isKeyLiked(key) { return this._likeSet().has(String(key || '')); },

    async toggleLike(t, toastFn) {
        const liked = this.isLiked(t);
        try {
            if (liked) await apiJsonFetch('/api/music/liked', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: tkey(t) }) });
            else await apiJsonFetch('/api/music/liked', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ track: t }) });
        } catch (e) { toastFn('Likes not synced — no connection'); return; }
        if (liked) {
            this.liked = this.liked.filter(x => tkey(x) !== tkey(t));
            this._likeIndex = null;
        } else {
            this.liked.push(t);
            this._likeIndex = null;
        }
        this._emitLikes();
    },

    async createPlaylist(name, toastFn) {
        try {
            const pl = await apiJsonFetch('/api/music/playlists', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
            this.playlists.push(pl);
            return pl;
        } catch (e) { toastFn('Could not create the playlist'); return null; }
    },

    async deletePlaylist(pid, toastFn) {
        try { await apiJsonFetch(`/api/music/playlists/${pid}`, { method: 'DELETE' }); }
        catch (e) { toastFn('Could not delete the playlist'); return false; }
        this.playlists = this.playlists.filter(p => p.id !== pid);
        return true;
    },

    async renamePlaylist(pid, name, toastFn) {
        try { await apiJsonFetch(`/api/music/playlists/${pid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }); }
        catch (e) { toastFn('Could not rename the playlist'); return false; }
        const pl = this.playlists.find(p => p.id === pid);
        if (pl) pl.name = name;
        return true;
    },

    async addToPlaylist(pid, t, toastFn) {
        try { await apiJsonFetch(`/api/music/playlists/${pid}/tracks`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ track: t }) }); }
        catch (e) { toastFn('Could not add to the playlist'); return false; }
        const pl = this.playlists.find(p => p.id === pid);
        if (pl && !pl.tracks.some(x => tkey(x) === tkey(t))) pl.tracks.push(t);
        return true;
    },

    async removeFromPlaylist(pid, key, toastFn) {
        try { await apiJsonFetch(`/api/music/playlists/${pid}/tracks`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }); }
        catch (e) { toastFn('Could not remove from the playlist'); return false; }
        const pl = this.playlists.find(p => p.id === pid);
        if (pl) pl.tracks = pl.tracks.filter(x => tkey(x) !== key);
        return true;
    },

    async subscribe(pod, toastFn) {
        try { await apiJsonFetch('/api/music/podcasts/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ podcast: pod }) }); }
        catch (e) { toastFn('Could not add the subscription'); return false; }
        if (!this.podcasts.subscribed.some(s => s.rss_url === pod.rss_url)) this.podcasts.subscribed.push(pod);
        return true;
    },

    async unsubscribe(pid, toastFn) {
        try { await apiJsonFetch(`/api/music/podcasts/${pid}`, { method: 'DELETE' }); }
        catch (e) { toastFn('Could not remove the subscription'); return false; }
        this.podcasts.subscribed = this.podcasts.subscribed.filter(s => s.id !== pid);
        delete this.podcasts.episodes[pid];
        return true;
    },

    async saveEpisodes(pid, episodes) {
        // Stamp the subscription id so the player can remember this podcast's speed.
        const stamped = episodes.map(ep => ({ ...ep, podcast_id: ep.podcast_id || pid }));
        try { await apiJsonFetch(`/api/music/podcasts/${pid}/episodes`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ episodes: stamped }) }); }
        catch (e) { return false; }
        if (stamped.length) this.podcasts.episodes[pid] = stamped; else delete this.podcasts.episodes[pid];
        return true;
    },

    async fetchFeed(rssUrl, toastFn) {
        const res = await apiJsonFetch(`/api/music/podcast-feed?url=${encodeURIComponent(rssUrl)}&limit=25`);
        const pod = { id: await sha16(rssUrl), title: res.title || 'Podcast', desc: res.description || '', rss_url: rssUrl, cover: res.cover_url || '' };
        await this.subscribe(pod, toastFn);
        // Adopt the server-authoritative subscription (its id is computed from
        // the RSS URL) so episode storage keys match across clients.
        try {
            const st = await apiJsonFetch('/api/music/state');
            this.podcasts.subscribed = st.podcasts.subscribed || [];
            if (st.podcasts && st.podcasts.episodes) this.podcasts.episodes = st.podcasts.episodes;
        } catch (e) { /* keep local copy */ }
        const sub = this.podcasts.subscribed.find(s => s.rss_url === rssUrl);
        if (sub) {
            pod.id = sub.id; pod.title = sub.title || pod.title; pod.desc = sub.desc || pod.desc;
            if (sub.cover) pod.cover = sub.cover;
        }
        await this.saveEpisodes(pod.id, res.episodes || []);
        return pod;
    },
};

// ── Radio (live stations) — mirror of ethos-music RadioScreen.kt ──────
// Catalog comes from the NAS (`/api/music/radio/stations`) so the browser and
// the phone share one list. Favourites/recently played are stored on the NAS
// per user (`/api/music/radio/state`); localStorage is only an offline cache.
const radioStore = {
    key: 'ethos.music.radio',
    favorites: [],
    recent: [],

    load() {
        try {
            const raw = JSON.parse(localStorage.getItem(this.key) || '{}');
            this.favorites = Array.isArray(raw.favorites) ? raw.favorites : [];
            this.recent = Array.isArray(raw.recent) ? raw.recent : [];
        } catch (e) { this.favorites = []; this.recent = []; }
    },

    save() {
        try {
            localStorage.setItem(this.key, JSON.stringify({ favorites: this.favorites, recent: this.recent }));
        } catch (e) { /* private mode — favourites just won't persist */ }
    },

    isFavorite(id) { return this.favorites.includes(id); },

    toggleFavorite(id) {
        this.favorites = this.isFavorite(id) ? this.favorites.filter(x => x !== id) : [id, ...this.favorites];
        this.save();
        pushRadioState();
    },

    markPlayed(id) {
        this.recent = [id, ...this.recent.filter(x => x !== id)].slice(0, 8);
        this.save();
        pushRadioState();
    },

    /** Merge the server document with the local cache (union, server first). */
    applyServer(state) {
        const favs = Array.isArray(state?.favorites) ? state.favorites : [];
        const recents = Array.isArray(state?.recents) ? state.recents : [];
        this.favorites = [...new Set([...favs, ...this.favorites])];
        this.recent = [...new Set([...recents, ...this.recent])].slice(0, 8);
        this.save();
    },

    async syncFromServer() {
        try {
            const state = await apiJsonFetch('/api/music/radio/state');
            const empty = !(state?.favorites || []).length && !(state?.recents || []).length;
            this.applyServer(state);
            if (empty && (this.favorites.length || this.recent.length)) pushRadioState();
        } catch (e) { /* offline — local cache is enough */ }
    },
};
radioStore.load();

let radioPushTimer = null;
function pushRadioState() {
    clearTimeout(radioPushTimer);
    radioPushTimer = setTimeout(() => {
        apiJsonFetch('/api/music/radio/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ favorites: radioStore.favorites, recents: radioStore.recent }),
        }).catch(() => { /* offline — retried on the next change */ });
    }, 700);
}

const radioCatalog = {
    data: null,
    loading: false,
    error: '',

    async ensure(reload = false) {
        if (reload) this.data = null;
        if (this.data || this.loading) return this.data;
        this.loading = true;
        this.error = '';
        try {
            const res = await apiJsonFetch('/api/music/radio/stations');
            this.data = { categories: res.categories || [], stations: res.stations || [] };
        } catch (e) {
            this.error = 'Could not load the radio stations';
        } finally {
            this.loading = false;
        }
        return this.data;
    },

    station(id) { return (this.data?.stations || []).find(s => s.id === id) || null; },
};

// ── Podcast discovery catalog (served by the NAS) ────────────────────
const podcastCatalog = {
    data: null,
    loading: false,
    error: '',

    async ensure(reload = false) {
        if (reload) this.data = null;
        if (this.data || this.loading) return this.data;
        this.loading = true;
        this.error = '';
        try {
            const res = await apiJsonFetch('/api/music/podcasts/catalog?limit=0');
            this.data = {
                categories: res.categories || [],
                items: res.items || [],
                total: res.total || 0,
                generatedAt: res.generated_at || '',
            };
        } catch (e) {
            this.error = 'Could not load the podcast catalog';
        } finally {
            this.loading = false;
        }
        return this.data;
    },
};

// Downloaded tracks on the NAS (`/api/music/library`). Cached per window so
// switching tabs does not re-scan the folder; refreshed on demand.
const nasLibrary = {
    data: null,
    loading: false,
    error: '',

    async ensure(reload = false) {
        if (reload) this.data = null;
        if (this.data || this.loading) return this.data;
        this.loading = true;
        this.error = '';
        try {
            const res = await apiJsonFetch('/api/music/library?limit=2000');
            this.data = res.items || [];
        } catch (e) {
            this.error = 'Could not load tracks from the NAS';
        } finally {
            this.loading = false;
        }
        return this.data;
    },

    forget(name) {
        if (this.data) this.data = this.data.filter(it => it.name !== name);
    },

    /** A download finished somewhere — the next visit re-reads the folder. */
    invalidate() { this.data = null; },
};

// Polish folding — must match backend/services/music_search.fold().
const _readSort = (key, fallback) => {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
};
const _writeSort = (key, value) => {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
};

/** Sort a copy of `tracks` by the chosen mode ('recent' keeps the stored order). */
function sortTracks(tracks, mode) {
    const list = tracks.slice();
    if (mode === 'title') list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'pl'));
    else if (mode === 'artist') {
        list.sort((a, b) => String(a.artist || '').localeCompare(String(b.artist || ''), 'pl')
            || String(a.title || '').localeCompare(String(b.title || ''), 'pl'));
    }
    return list;
}

function foldPl(value) {
    return String(value || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/\u0142/g, 'l').replace(/\u0141/g, 'l')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// The catalog lists are static between reloads, so the folded haystack of an
// item is computed once and reused — filtering 200+ stations on every keystroke
// used to re-fold (and normalise) every name.
const _foldCache = new WeakMap();
// Only the newest mounted Music window reacts to window-level shortcuts.
let shortcutOwner = null;
function foldItem(item, text) {
    let folded = _foldCache.get(item);
    if (folded === undefined) {
        folded = foldPl(text);
        _foldCache.set(item, folded);
    }
    return folded;
}

// ── Search history (local, capped) ───────────────────────────────────
const SEARCH_HISTORY_KEY = 'ethos.music.search.history';
const SEARCH_HISTORY_CAP = 8;

function loadSearchHistory() {
    try {
        const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
        return Array.isArray(raw) ? raw.filter(x => typeof x === 'string').slice(0, SEARCH_HISTORY_CAP) : [];
    } catch (e) { return []; }
}

function pushSearchHistory(query) {
    const q = String(query || '').trim();
    if (!q) return;
    const next = [q, ...loadSearchHistory().filter(x => x.toLowerCase() !== q.toLowerCase())]
        .slice(0, SEARCH_HISTORY_CAP);
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
}

function clearSearchHistory() {
    try { localStorage.removeItem(SEARCH_HISTORY_KEY); } catch (e) { /* private mode */ }
}

async function sha16(s) {    // Stable 16-hex id for a feed URL — mirrors PodcastCatalog.idFor (SHA-256 prefix).
    try {
        if (window.crypto && window.crypto.subtle) {
            const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s.trim()));
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
        }
    } catch (e) { /* insecure context — fall through */ }
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8) + '0000';
}

// ── App instance (per window) ────────────────────────────────────────
export function renderMusicPage(body) {
    ensureStyles();

    const app = {
        tab: 0, // 0 Start | 1 Search | 2 Podcasts | 3 Radio | 4 Library | 5 Settings
        detail: null, // {type:'playlist',id} | {type:'podcast',id}
        fullPlayer: false,
        queuePanel: false,
        searchQ: '',
        searchData: null,   // /api/music/search?type=all response
        searchFilter: 'all',
        searchError: false,
        searching: false,
        sharedDetail: null,   // payload of /api/music/playlists/shared
    };

    const root = el('div', { class: 'em-root' });
    body.appendChild(root);

    const content = el('div', { class: 'em-content' });
    const miniBar = el('div', { class: 'em-mini', style: 'display:none' });
    const navEl = buildNav();
    // Screen readers hear the track changes; visually hidden, throttled by the caller.
    const liveRegion = el('div', { class: 'em-live', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-testid': 'em-live' });
    const bodyBox = el('div', { class: 'em-body' }, content, miniBar, liveRegion);
    root.append(navEl, bodyBox);

    // A swipe must never become a tap: swallow the click that follows a gesture.
    root.addEventListener('click', (e) => {
        if (Date.now() >= clickGuardUntil) return;
        if (e.target.closest('.em-swipe-actions')) return;   // strip buttons stay tappable
        e.preventDefault();
        e.stopPropagation();
    }, true);
    // Any press outside an open action strip closes it.
    root.addEventListener('pointerdown', (e) => {
        if (openSwipe && !openSwipe.contains(e.target)) closeSwipe();
    }, true);

    // Any like change repaints every mounted heart from the store, so a row, a card
    // and the mini bar can never disagree.
    store.onLikes(() => {
        document.querySelectorAll('[data-like-key]').forEach((node) => {
            const on = store.isKeyLiked(node.getAttribute('data-like-key'));
            node.style.color = on ? C.green : '';
            node.setAttribute('aria-pressed', String(on));
        });
        const tile = root.querySelector('[data-testid=em-stat-liked] .em-stat-value');
        if (tile) tile.textContent = String(store.liked.length);
    });

    // One swipe per window: the content follows the finger and commits to the next tab.
    // Moves are tracked on the document (no pointer capture — capturing would retarget
    // clicks on the buttons inside the content).
    (function enableTabSwipe() {
        let startX = 0, startY = 0, axis = null, active = false;

        const detach = () => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onCancel);
        };
        const reset = () => { active = false; content.style.transform = ''; content.style.opacity = ''; detach(); };

        const onMove = (e) => {
            if (!active) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (axis === null) {
                if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
                axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
                if (axis === 'y') { reset(); return; }
            }
            content.style.transform = `translateX(${Math.max(-90, Math.min(90, dx))}px)`;
            content.style.opacity = String(1 - Math.min(0.3, Math.abs(dx) / 700));
        };
        const onUp = (e) => {
            if (!active) return;
            const dx = e.clientX - startX;
            const moved = axis === 'x';
            reset();
            if (!moved) return;
            if (dx <= -60 && app.tab < 5) { suppressNextClick(); setTab(app.tab + 1); return; }
            if (dx >= 60 && app.tab > 0) { suppressNextClick(); setTab(app.tab - 1); return; }
            if (Math.abs(dx) > 12) suppressNextClick();
        };
        const onCancel = () => reset();

        content.addEventListener('pointerdown', (e) => {
            if (app.detail || e.button) return;
            if (e.target.closest('[data-swipe], .em-shelf, input, select, textarea, .em-chips, .em-queuepanel, .em-full, .em-dialog-backdrop')) return;
            startX = e.clientX;
            startY = e.clientY;
            axis = null;
            active = true;
            document.addEventListener('pointermove', onMove);
            document.addEventListener('pointerup', onUp);
            document.addEventListener('pointercancel', onCancel);
        });
    })();

    let lastLiveAt = 0;
    function announce(message) {
        const now = Date.now();
        if (now - lastLiveAt < 500) return;
        lastLiveAt = now;
        liveRegion.textContent = String(message || '');
    }

    // Radio favourites are stored per user on the NAS (web + Android share them);
    // localStorage is only the offline cache. Pull once per window.
    radioStore.syncFromServer().then(() => { if (!app.detail && app.tab === 3) renderApp(); });

    // Feedback goes through the global Notification Center (docs/notifications.md);
    // the package must not render its own toast stack.
    function toast(msg, kind = 'info') {
        try { _ctx.notifications.toast(String(msg), kind); } catch (_) { /* window closing */ }
    }

    // The engine lives outside this closure; give it a way to speak to the user.
    engine.notify = (msg) => toast(msg);

    /**
     * Confirmation for anything that throws data away. The core's modal is the
     * canonical dialog (packages must not build their own); older cores fall back
     * to window.confirm so a delete is never silent.
     */
    function confirmAction({ title, message, okText = 'Delete' }) {
        if (_ctx.modal && typeof _ctx.modal.confirm === 'function') {
            return new Promise((resolve) => {
                try {
                    _ctx.modal.confirm({
                        title, message, okText, danger: true,
                        onConfirm: () => resolve(true),
                        onCancel: () => resolve(false),
                    });
                } catch (e) { resolve(window.confirm(`${title}\n\n${message}`)); }
            });
        }
        return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }

    // ── View rendering ───────────────────────────────────────────────
    function renderApp() {
        paintNavActive();
        content.replaceChildren();
        if (app.detail) {
            if (app.detail.type === 'playlist') content.appendChild(viewPlaylistDetail(app.detail.id));
            else if (app.detail.type === 'shared-playlist') content.appendChild(viewSharedPlaylist(app.sharedDetail));
            else content.appendChild(viewPodcastDetail(app.detail.id));
        } else {
            [viewHome, viewSearch, viewPodcasts, viewRadio, viewLibrary, viewSettings][app.tab](content);
        }
        renderMiniBar();
    }

    let epFilter = 'all';   // podcast episode filter: all | unplayed | played
    let epLikedOnly = false;
    function openDetail(d) {
        if (d && d.type === 'podcast') { epFilter = 'all'; epLikedOnly = false; }
        app.detail = d;
        app.queuePanel = false;
        renderApp();
    }
    function closeDetail() { app.detail = null; renderApp(); }
    function setTab(i) {
        app.tab = i;
        app.detail = null;
        app.queuePanel = false;
        // The rail/bottom bar has to show where we are — it used to stay on Start.
        navEl.querySelectorAll('.em-navitem').forEach((b, index) => b.classList.toggle('active', index === i));
        renderApp();
    }
    function paintNavActive() {
        navEl.querySelectorAll('.em-navitem').forEach((b, index) => b.classList.toggle('active', index === app.tab));
    }

    // ── Shared search/podcast/radio pieces ───────────────────────────
    function playStation(s) {
        radioStore.markPlayed(s.id);
        engine.playQueue([{
            id: 'radio-' + s.id, title: s.name, artist: 'Live radio',
            thumb: s.logo || '', dur: 0, is_live: true, file_url: s.stream_url,
        }], 0);
        toast(`Radio: ${s.name}`);
    }

    function stationRow(s, withFavorite = true) {
        const row = el('div', { class: 'em-row', 'data-station-id': String(s.id || '') });
        if (s.logo) {
            const img = el('img', { class: 'em-row-logo', src: s.logo, alt: '', loading: 'lazy' });
            img.addEventListener('error', () => img.replaceWith(stationFallback(s)), { once: true });
            row.appendChild(img);
        } else {
            row.appendChild(stationFallback(s));
        }
        const meta = [s.category, s.city].filter(Boolean).join(' · ');
        row.appendChild(el('div', { class: 'em-row-main' },
            el('div', { class: 'em-row-title' }, s.name),
            el('div', { class: 'em-row-sub' }, `${meta || 'Radio'} · live`)));
        if (withFavorite) {
            const paintFav = (button) => {
                const on = radioStore.isFavorite(s.id);
                button.style.color = on ? C.green : '';
                button.setAttribute('aria-pressed', String(on));
            };
            const favB = el('button', { class: 'em-iconbtn', title: 'Favorites', 'data-testid': 'em-radio-fav' }, icon('heart', 20));
            paintFav(favB);
            favB.addEventListener('click', (e) => {
                e.stopPropagation();
                radioStore.toggleFavorite(s.id);
                // Patch this button and the “Ulubione” list — never rebuild 180 rows.
                document.querySelectorAll(`[data-station-id="${s.id}"] [data-testid=em-radio-fav]`).forEach(paintFav);
                const existing = document.querySelector(`[data-radio-favs] [data-fav-id="${s.id}"]`);
                if (radioStore.isFavorite(s.id)) {
                    let favList = document.querySelector('[data-radio-favs]');
                    if (!favList) {
                        const host = document.querySelector('[data-radio-list]')?.parentElement;
                        if (host) {
                            favList = el('div', { 'data-radio-favs': '' });
                            host.prepend(el('div', { class: 'em-section-title' }, 'Favorites'), favList);
                        }
                    }
                    if (favList && !existing) {
                        const added = stationRow(s);
                        added.dataset.favId = String(s.id);
                        favList.prepend(added);
                    }
                } else if (existing) {
                    existing.remove();
                }
            });
            row.appendChild(favB);
        }
        const playB = el('button', { class: 'em-iconbtn', title: 'Play' }, icon('play', 22));
        playB.addEventListener('click', (e) => { e.stopPropagation(); playStation(s); });
        row.appendChild(playB);
        activate(row, () => playStation(s));
        return swipeRow(row, {
            name: 'station',
            onPrimary: () => { radioStore.toggleFavorite(s.id); renderApp(); },
            actions: [
                { label: 'Favorites', icon: 'heart', act: 'fav', run: () => { radioStore.toggleFavorite(s.id); renderApp(); } },
                { label: 'Play', icon: 'play', act: 'play', run: () => playStation(s) },
            ],
        });
    }

    function stationFallback(s) {
        return el('div', {
            class: 'em-row-thumb',
            style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(s.name)}`,
        }, icon('radio', 22));
    }

    function podcastCard(entry) {
        const subscribed = store.podcasts.subscribed.find(s => s.rss_url === entry.rss_url);
        const subLabel = subscribed
            ? 'Subskrybowany'
            : [entry.category, entry.episode_count ? `${entry.episode_count} odc.` : ''].filter(Boolean).join(' · ');
        const card = el('div', { class: 'em-card', 'data-podcast-url': entry.rss_url },
            coverImg(entry.cover_url || '', entry.name),
            el('div', { class: 'em-card-label' }, entry.name),
            el('div', { class: 'em-card-sub' }, subLabel));
        activate(card, () => {
            if (subscribed) { openDetail({ type: 'podcast', id: subscribed.id }); return; }
            openCatalogPodcast(entry);
        });
        return card;
    }

    async function openCatalogPodcast(entry) {
        toast('Fetching feed…');
        const pod = await store.fetchFeed(entry.rss_url, toast);
        if (pod) { renderApp(); openDetail({ type: 'podcast', id: pod.id }); }
    }

    function libraryTrack(item) {
        return normalizeTrack({
            id: item.video_id || item.name,
            title: item.title || item.name,
            artist: item.artist || '',
            thumbnail: item.thumbnail || '',
            duration: item.duration || 0,
            file_url: item.url || '',
        });
    }

    // ── Home (HomeScreen.kt) ─────────────────────────────────────────
    function viewHome(parent) {
        const h = new Date().getHours();
        const greet = h < 12 ? 'Good morning' : 'Good evening';
        parent.appendChild(el('h1', { class: 'em-h1' }, greet));

        // At-a-glance numbers, each one a shortcut into the matching list.
        const stats = el('div', { class: 'em-stats' });
        const stat = (label, value, testId, onOpen) => {
            const tile = el('div', { class: 'em-stat', 'data-testid': testId },
                el('span', { class: 'em-stat-value' }, value),
                el('span', { class: 'em-stat-label' }, label));
            activate(tile, onOpen);
            return tile;
        };
        stats.append(
            stat('Likes', String(store.liked.length), 'em-stat-liked', () => openDetail({ type: 'playlist', id: '__liked__' })),
            stat('Playlists', String(store.playlists.length), 'em-stat-playlists', () => setTab(4)),
            stat('On the NAS', nasLibrary.data ? String(nasLibrary.data.length) : '—', 'em-stat-nas', () => setTab(4)),
        );
        parent.appendChild(stats);

        // The state request failed (NAS unreachable, restarted, token expired):
        // say so and offer a retry instead of showing an empty library.
        if (!store.loaded) {
            const card = el('div', { class: 'em-settings-card', 'data-testid': 'em-load-failed' },
                el('h4', {}, 'Could not load the library'),
                el('p', {}, 'No connection to the NAS. Likes, playlists and history will load after a retry.'));
            const retry = el('button', { class: 'em-btn', 'data-testid': 'em-retry-load' }, 'Try again');
            retry.addEventListener('click', async () => {
                retry.disabled = true;
                retry.textContent = 'Loading…';
                await store.load();
                if (store.loaded) { toast('Library loaded', 'success'); renderApp(); return; }
                retry.disabled = false;
                retry.textContent = 'Try again';
                toast('Still no connection to the NAS', 'error');
            });
            card.appendChild(retry);
            parent.appendChild(card);
            return;
        }

        // „Kontynuuj słuchanie” — the newest stored positions, resolved to tracks.
        const positions = Object.entries(engine.positions || {})
            .sort((a, b) => (Number(b[1] && b[1].at) || 0) - (Number(a[1] && a[1].at) || 0))
            .slice(0, 10);
        if (positions.length) {
            const index = new Map();
            const remember = (track) => { if (track) index.set(tkey(track), track); };
            store.history.forEach(remember);
            store.liked.forEach(remember);
            store.playlists.forEach(pl => (pl.tracks || []).forEach(remember));
            Object.values(store.podcasts.episodes || {}).forEach(list => (list || []).forEach(remember));
            const resumable = positions
                .map(([key, entry]) => ({ track: index.get(key), entry }))
                .filter(x => x.track && !engine.isFinished(x.track));
            if (resumable.length) {
                parent.appendChild(el('div', { class: 'em-section-title' }, 'Continue listening'));
                const shelf = el('div', { class: 'em-grid em-shelf', 'data-testid': 'em-resume-shelf' });
                resumable.forEach(({ track, entry }) => {
                    const dur = Number(track.dur || track.duration) || 0;
                    const left = dur > entry.pos ? dur - entry.pos : 0;
                    const card = el('div', { class: 'em-card', 'data-testid': 'em-resume-card' },
                        cardHeart(track),
                        coverImg(track.thumb || track.thumbnail || '', track.title || ''),
                        el('div', { class: 'em-card-label' }, track.title || ''),
                        el('div', { class: 'em-card-sub' },
                            left ? `${fmtDur(left)} left` : `from ${fmtDur(entry.pos)}`));
                    activate(card, () => {
                        engine.playFrom(track, entry.pos);
                        toast(`Resuming “${track.title || ''}”`);
                    });
                    shelf.appendChild(swipeRow(card, {
                        name: 'card-resume',
                        onPrimary: () => toggleLikeRow(track),
                        actions: [
                            { label: 'Like', icon: 'heart', act: 'like', run: () => toggleLikeRow(track) },
                            { label: 'Add to queue', icon: 'queue', act: 'queue', run: () => { engine.addToQueue(track); toast('Added to queue'); } },
                        ],
                    }));
                });
                parent.appendChild(shelf);
            }
        }

        if (store.history.length) {
            parent.appendChild(el('div', { class: 'em-section-title' }, 'Recently played'));
            // A single shelf row: the desktop window is wide, the list is long.
            const shelf = el('div', { class: 'em-grid em-shelf' });
            store.history.slice(0, 12).forEach(t => shelf.appendChild(historyCard(t)));
            parent.appendChild(shelf);
        }

        if (store.liked.length || store.playlists.length) {
            parent.appendChild(el('div', { class: 'em-section-title' }, 'Your library'));
            const grid = el('div', { class: 'em-grid' });
            if (store.liked.length) grid.appendChild(likedCard());
            store.playlists.slice(0, 6).forEach(pl => grid.appendChild(playlistCard(pl)));
            parent.appendChild(grid);
        }

        if (!store.history.length && !store.liked.length && !store.playlists.length) {
            parent.appendChild(el('div', { class: 'em-empty' },
                'Your library is empty.\nFind music in the “Search” tab or sync with the EthOS Music app on your phone.'));
        }
    }

    function cardHeart(t) {
        const heart = el('button', {
            class: 'em-card-heart', title: 'Like', 'data-testid': 'em-card-heart',
            'data-like-key': tkey(t), 'aria-pressed': String(store.isLiked(t)),
        }, icon('heart', 15));
        if (store.isLiked(t)) heart.style.color = C.green;
        heart.addEventListener('click', (e) => {
            e.stopPropagation();
            store.toggleLike(t, toast);
        });
        return heart;
    }

    function historyCard(t) {
        const card = el('div', { class: 'em-card' }, cardHeart(t), coverImg(t.thumb, t.title), el('div', { class: 'em-card-label' }, t.title));
        activate(card, () => engine.playQueue(store.history.slice(), store.history.indexOf(t)));
        return swipeRow(card, {
            name: 'card-track',
            onPrimary: () => toggleLikeRow(t),
            actions: [
                { label: 'Like', icon: 'heart', act: 'like', run: () => toggleLikeRow(t) },
                { label: 'Add to queue', icon: 'queue', act: 'queue', run: () => { engine.addToQueue(t); toast('Added to queue'); } },
            ],
        });
    }

    function likedCard() {
        const card = el('div', { class: 'em-card' });
        const cover = el('div', { style: `width:100%;aspect-ratio:1/1;border-radius:8px;margin-bottom:10px;background:linear-gradient(135deg,#450af5,#c4efd9);display:flex;align-items:center;justify-content:center;color:#fff` }, icon('heart', 44));
        card.append(cover, el('div', { class: 'em-card-label' }, 'Liked tracks'));
        activate(card, () => openDetail({ type: 'playlist', id: '__liked__' }));
        return card;
    }

    function playlistCard(pl) {
        const cover = pl.tracks.length ? coverImg(pl.tracks[0].thumb, pl.name) : defaultCover(pl.name);
        const card = el('div', { class: 'em-card', 'data-playlist-id': String(pl.id || '') }, cover, el('div', { class: 'em-card-label' }, pl.name), el('div', { class: 'em-card-sub' }, `${pl.tracks.length} tracks`));
        activate(card, () => openDetail({ type: 'playlist', id: pl.id }));
        return swipeRow(card, {
            name: 'card-playlist',
            onPrimary: () => openDetail({ type: 'playlist', id: pl.id }),
            actions: [
                { label: 'Open', icon: 'play', act: 'open', run: () => openDetail({ type: 'playlist', id: pl.id }) },
                { label: 'Download to NAS', icon: 'download', act: 'nas', run: () => downloadPlaylistToNas(pl) },
            ],
        });
    }

    function sharedPlaylistCard(grant) {
        const label = grant.label || grant.resource;
        const card = el('div', { class: 'em-card' }, defaultCover(label),
            el('div', { class: 'em-card-label' }, label),
            el('div', { class: 'em-card-sub' }, `by ${grant.owner}`));
        activate(card, async () => {
            try {
                const data = await apiJsonFetch(`/api/music/playlists/shared?owner=${encodeURIComponent(grant.owner)}&id=${encodeURIComponent(grant.resource)}`);
                app.sharedDetail = data;
                openDetail({ type: 'shared-playlist', id: grant.resource, owner: grant.owner });
            } catch (e) { toast('Could not open the shared playlist'); }
        });
        return card;
    }

    function coverImg(src, label) {
        const img = el('img', { class: 'em-card-cover', alt: '', loading: 'lazy', decoding: 'async' });
        if (src) { img.src = src; img.addEventListener('error', () => { img.replaceWith(defaultCover(label)); }, { once: true }); }
        else return defaultCover(label);
        return img;
    }

    function defaultCover(label) {
        const d = el('div', { class: 'em-card-cover', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(label)}` }, icon('note', 40));
        return d;
    }

    function coverGradient(s) {
        const hues = ['135deg,#7c3aed,#db2777', '135deg,#0ea5e9,#6366f1', '135deg,#f59e0b,#ef4444', '135deg,#10b981,#0ea5e9', '135deg,#ec4899,#8b5cf6'];
        let h = 0; for (let i = 0; i < (s || '').length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
        return `linear-gradient(${hues[h % hues.length]})`;
    }

    // ── Search (SearchScreen.kt) ─────────────────────────────────────
    let searchTimer = null;
    let suggestTimer = null;
    let searchSeq = 0;

    function viewSearch(parent) {
        const field = el('input', {
            class: 'em-searchfield', type: 'text',
            placeholder: 'What do you want to listen to? Tracks, podcasts, radio stations…',
            value: app.searchQ,
            'aria-label': 'Search music',
            'data-testid': 'em-search',
        });
        parent.appendChild(field);

        const suggestBox = el('div', { class: 'em-suggest' });
        const filterRow = el('div', { class: 'em-chips' });
        const resultsBox = el('div');
        parent.append(suggestBox, filterRow, resultsBox);

        const FILTERS = [
            ['all', 'All'], ['tracks', 'Tracks'], ['podcasts', 'Podcasts'],
            ['radio', 'Radio'], ['library', 'Library'], ['playlists', 'Playlists'],
        ];

        function paintFilters() {
            filterRow.replaceChildren();
            if (!app.searchQ.trim()) return;
            FILTERS.forEach(([key, label]) => {
                filterRow.appendChild(el('button', {
                    class: 'em-chip' + ((app.searchFilter || 'all') === key ? ' active' : ''),
                    onclick: () => { app.searchFilter = key; paintResults(); },
                }, label));
            });
            // Client-side narrow: only tracks already in the liked collection.
            filterRow.appendChild(el('button', {
                class: 'em-chip' + (app.likedOnly ? ' active' : ''),
                'data-testid': 'em-filter-liked',
                onclick: () => { app.likedOnly = !app.likedOnly; paintResults(); },
            }, '♥ Liked only'));
        }

        function suggestionRow(item) {
            const kind = item.type === 'podcast' ? 'Podcast' : item.type === 'radio' ? 'Radio'
                : item.type === 'playlist' ? 'Playlist' : 'Library';
            const row = el('div', { class: 'em-suggest-item' });
            if (item.image) {
                const img = el('img', { class: 'em-suggest-thumb', src: item.image, alt: '', loading: 'lazy' });
                img.addEventListener('error', () => img.remove(), { once: true });
                row.appendChild(img);
            }
            row.append(
                el('div', { class: 'em-suggest-kind' }, kind),
                el('div', { class: 'em-suggest-main' },
                    el('div', { class: 'em-suggest-title' }, item.title),
                    el('div', { class: 'em-suggest-sub' }, item.subtitle || '')),
            );
            row.addEventListener('click', () => {
                suggestBox.replaceChildren();
                if (item.type === 'radio') {
                    playStation({
                        id: item.id, name: item.title, category: item.subtitle || 'Radio',
                        stream_url: item.stream_url, logo: item.image || '',
                    });
                } else if (item.type === 'podcast') {
                    openCatalogPodcast({ rss_url: item.rss_url, name: item.title, cover_url: item.image || '' });
                } else if (item.type === 'playlist') {
                    openDetail({ type: 'playlist', id: item.id });
                } else {
                    const t = normalizeTrack({
                        id: item.id, title: item.title, artist: item.subtitle,
                        file_url: item.file_url,
                    });
                    engine.playQueue([t], 0);
                }
            });
            return row;
        }

        async function runSuggest(q) {
            const query = String(q || '').trim();
            if (query.length < 2) { suggestBox.replaceChildren(); return; }
            // A full search supersedes suggestions — do not spend a second request.
            if (app.searching) return;
            try {
                const res = await apiJsonFetch(`/api/music/search/suggest?q=${encodeURIComponent(query)}&limit=6`);
                if (field.value.trim() !== query) return;
                suggestBox.replaceChildren();
                (res.items || []).forEach(item => suggestBox.appendChild(suggestionRow(item)));
            } catch (e) { suggestBox.replaceChildren(); }
        }

        function paintIdle() {
            resultsBox.replaceChildren();
            const history = loadSearchHistory();
            if (history.length) {
                resultsBox.appendChild(el('div', { class: 'em-section-title' }, 'Recent searches'));
                const row = el('div', { class: 'em-chips' });
                history.forEach(term => {
                    row.appendChild(el('button', {
                        class: 'em-chip',
                        onclick: () => { field.value = term; onSearch(term); },
                    }, term));
                });
                const clear = el('button', { class: 'em-chip', style: 'opacity:.7' }, 'Clear');
                clear.addEventListener('click', () => { clearSearchHistory(); paintIdle(); });
                row.appendChild(clear);
                resultsBox.appendChild(row);
            }

            resultsBox.appendChild(el('div', { class: 'em-section-title' }, 'Categories'));
            const grid = el('div', { class: 'em-grid' });
            CATEGORIES.forEach(cat => {
                const tile = el('div', { class: 'em-tile', style: `background:${cat.color}` }, cat.name);
                activate(tile, () => { field.value = cat.query; onSearch(cat.query); field.focus(); });
                grid.appendChild(tile);
            });
            resultsBox.appendChild(grid);
        }

        async function loadMoreTracks(q, btn) {
            btn.disabled = true;
            btn.textContent = 'Loading…';
            try {
                const offset = (app.searchData.tracks.items || []).length;
                const res = await apiJsonFetch(`/api/music/search?type=all&q=${encodeURIComponent(q)}&limit=25&offset=${offset}`);
                app.searchData.tracks.items = (app.searchData.tracks.items || []).concat(res.tracks?.items || []);
                app.searchData.tracks.has_more = !!res.tracks?.has_more;
                app.searchData.tracks.total = res.tracks?.total ?? app.searchData.tracks.items.length;
                paintResults();
            } catch (e) {
                toast('Could not load more results');
                btn.disabled = false;
                btn.textContent = 'More results';
            }
        }

        function paintResults() {
            paintFilters();
            resultsBox.replaceChildren();
            const q = app.searchQ.trim();
            if (!q) { paintIdle(); return; }
            if (app.searching && !app.searchData) {
                resultsBox.appendChild(el('div', { style: 'padding:40px 0' }, el('div', { class: 'em-spin' })));
                return;
            }
            if (app.searchError) {
                resultsBox.appendChild(el('div', { class: 'em-empty' }, 'Search failed — try again.'));
                return;
            }
            const data = app.searchData;
            if (!data) return;

            const filter = app.searchFilter || 'all';
            const tracks = data.tracks?.items || [];
            const podcasts = data.podcasts?.items || [];
            const stations = data.radio?.items || [];
            const library = data.library?.items || [];
            const playlists = data.playlists?.items || [];
            if (!(tracks.length || podcasts.length || stations.length || library.length || playlists.length)) {
                resultsBox.appendChild(el('div', { class: 'em-empty' }, `No results for “${q}”`));
                return;
            }

            if ((filter === 'all' || filter === 'tracks') && tracks.length) {
                resultsBox.appendChild(el('div', { class: 'em-section-title' },
                    `Tracks${data.tracks.total ? ` (${data.tracks.total})` : ''}`));
                const queue = tracks.map(normalizeTrack).filter((track) => !app.likedOnly || store.isLiked(track));
                const list = el('div');
                queue.forEach((t, i) => list.appendChild(trackRow(t, i + 1, () => engine.playQueue(queue, i), trackMenuItems)));
                resultsBox.appendChild(list);
                if (data.tracks.has_more) {
                    const more = el('button', { class: 'em-more' }, 'More results');
                    more.addEventListener('click', () => loadMoreTracks(q, more));
                    resultsBox.appendChild(more);
                }
            }

            if ((filter === 'all' || filter === 'podcasts') && podcasts.length) {
                resultsBox.appendChild(el('div', { class: 'em-section-title' }, 'Podcasts'));
                const grid = el('div', { class: 'em-grid' });
                podcasts.forEach(p => grid.appendChild(podcastCard(p)));
                resultsBox.appendChild(grid);
            }

            if ((filter === 'all' || filter === 'radio') && stations.length) {
                resultsBox.appendChild(el('div', { class: 'em-section-title' }, 'Radio stations'));
                const list = el('div');
                stations.forEach(s => list.appendChild(stationRow(s, false)));
                resultsBox.appendChild(list);
            }

            if ((filter === 'all' || filter === 'library') && library.length) {
                resultsBox.appendChild(el('div', { class: 'em-section-title' }, 'In your library'));
                const queue = library.map(libraryTrack).filter((track) => !app.likedOnly || store.isLiked(track));
                const list = el('div');
                queue.forEach((t, i) => list.appendChild(trackRow(t, i + 1, () => engine.playQueue(queue, i), trackMenuItems)));
                resultsBox.appendChild(list);
            }

            if ((filter === 'all' || filter === 'playlists') && playlists.length) {
                resultsBox.appendChild(el('div', { class: 'em-section-title' }, 'Playlists'));
                const list = el('div');
                playlists.forEach(pl => {
                    const row = el('div', { class: 'em-row' },
                        el('div', {
                            class: 'em-row-thumb',
                            style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(pl.name)}`,
                        }, icon('note', 22)),
                        el('div', { class: 'em-row-main' },
                            el('div', { class: 'em-row-title' }, pl.name),
                            el('div', { class: 'em-row-sub' }, `${pl.tracks_count || 0} tracks`)));
                    activate(row, () => openDetail({ type: 'playlist', id: pl.id }));
                    list.appendChild(row);
                });
                resultsBox.appendChild(list);
            }
        }

        async function onSearch(q) {
            const query = String(q || '').trim();
            if (!query) return;
            // Same query already on screen: re-rendering it is a wasted round-trip.
            if (query === app.searchQ && app.searchData && !app.searchError) return;
            const seq = ++searchSeq;
            app.searchQ = query;
            app.searching = true;
            app.searchError = false;
            suggestBox.replaceChildren();
            field.value = query;
            paintResults();
            try {
                const res = await apiJsonFetch(`/api/music/search?type=all&q=${encodeURIComponent(query)}&limit=25`);
                if (seq !== searchSeq) return;      // a newer query superseded this one
                app.searchData = res;
                pushSearchHistory(query);
            } catch (e) {
                if (seq !== searchSeq) return;
                app.searchData = null;
                app.searchError = true;
            }
            app.searching = false;
            if (seq === searchSeq) paintResults();
        }

        field.addEventListener('input', () => {
            const q = field.value;
            clearTimeout(searchTimer);
            clearTimeout(suggestTimer);
            if (!q.trim()) {
                searchSeq += 1;                   // ignore any in-flight response
                app.searchQ = '';
                app.searchData = null;
                app.searchError = false;
                app.searching = false;
                paintResults();
                return;
            }
            suggestTimer = setTimeout(() => runSuggest(q), 120);
            searchTimer = setTimeout(() => onSearch(q), 300);
        });
        field.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { clearTimeout(searchTimer); onSearch(field.value); }
        });

        paintResults();
        if (app.searchQ.trim() && !app.searchData && !app.searching) onSearch(app.searchQ);
        field.focus();
    }

    // Accepts both shapes: search results (thumbnail/duration) and state tracks (thumb/dur).
    function normalizeTrack(t) {
        return {
            id: t.id || '', title: t.title || '', artist: t.artist || '',
            thumb: t.thumb || t.thumbnail || '', dur: Number(t.dur ?? t.duration ?? 0),
            file_url: t.file_url || '', date: Number(t.date || 0),
        };
    }

    // ── Track row + context menu (Components.kt) ─────────────────────
    /** Like/unlike with the shared server path; patches the mini bar afterwards. */
    function toggleLikeRow(track) {
        return store.toggleLike(track, toast).then(() => {
            toast(store.isLiked(track) ? 'Liked' : 'Removed from likes');
            renderMiniBar();
        });
    }

    function trackRow(t, idx, onPlay, menuItems, swipeCtx = {}) {
        const kind = swipeCtx.kind || 'default';
        const row = el('div', { class: 'em-row', 'data-track-id': String(t.id || '') });
        const idxEl = el('span', { class: 'em-row-idx' }, String(idx));
        const thumb = t.thumb
            ? el('img', { class: 'em-row-thumb', src: t.thumb, alt: '', loading: 'lazy', decoding: 'async' })
            : defaultRowThumb();
        row.append(idxEl, thumb);
        row.appendChild(el('div', { class: 'em-row-main' },
            el('div', { class: 'em-row-title' }, t.title),
            el('div', { class: 'em-row-sub' }, [t.artist, fmtDate(t.date)].filter(Boolean).join(' · ') || '\u00a0')));
        row.appendChild(el('span', { class: 'em-row-dur' }, t.dur ? fmtDur(t.dur) : ''));

        const likeB = el('button', {
            class: 'em-iconbtn em-row-heart', title: 'Like', 'data-testid': 'em-row-heart',
            'data-like-key': tkey(t), 'aria-pressed': String(store.isLiked(t)),
        }, icon('heart', 18));
        const paintHeart = () => {
            const on = store.isLiked(t);
            likeB.style.color = on ? C.green : '';
            likeB.setAttribute('aria-pressed', String(on));
        };
        paintHeart();
        likeB.addEventListener('click', (e) => {
            e.stopPropagation();
            store.toggleLike(t, toast);
        });
        row.appendChild(likeB);

        const more = el('button', { class: 'em-iconbtn hidden-idx', title: 'Options' }, icon('more', 20));
        row.appendChild(more);
        row.addEventListener('mouseenter', () => idxEl.style.visibility = 'hidden');
        row.addEventListener('mouseleave', () => idxEl.style.visibility = '');
        more.addEventListener('click', (e) => { e.stopPropagation(); openMenu(e, Array.isArray(menuItems) ? menuItems : menuItems(t)); });
        activate(row, onPlay);

        // Swipe actions: like + queue everywhere, plus the one that fits the list.
        const actions = [
            { label: 'Like', icon: 'heart', act: 'like', run: () => toggleLikeRow(t) },
            { label: 'Add to queue', icon: 'queue', act: 'queue', run: () => { engine.addToQueue(t); toast('Added to queue'); } },
        ];
        if (kind === 'playlist' && swipeCtx.pid) {
            actions.push({
                label: 'Remove from playlist', icon: 'del', act: 'remove', danger: true,
                run: () => store.removeFromPlaylist(swipeCtx.pid, tkey(t), toast).then(renderApp),
            });
        } else if (kind === 'nas' && swipeCtx.item) {
            actions.push({ label: 'Delete from NAS', icon: 'del', act: 'remove', danger: true, run: () => deleteNasTrack(swipeCtx.item) });
        } else if (kind === 'episode') {
            actions.push({
                label: engine.isFinished(t) ? 'Unplayed' : 'Played',
                icon: 'check', act: 'played',
                run: () => {
                    if (engine.isFinished(t)) { engine.clearPosition(t); toast('Marked as unplayed'); }
                    else { engine.clearPosition(t); engine.markFinished(t); toast('Marked as played'); }
                    renderApp();
                },
            });
        }
        return swipeRow(row, {
            actions,
            onPrimary: () => toggleLikeRow(t),
            onLongPress: () => openMenu({ currentTarget: row }, Array.isArray(menuItems) ? menuItems : menuItems(t)),
            name: kind,
        });
    }

    function defaultRowThumb() {
        const d = el('div', { class: 'em-row-thumb', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient('x')}` }, icon('note', 20));
        return d;
    }

    // ── Touch gestures ──────────────────────────────────────────────────
    const SWIPE_LOCK = 10;        // px before the axis is decided
    const SWIPE_OPEN = 56;        // px that opens the action strip
    const SWIPE_TRIGGER = 150;    // px that fires the first action directly
    const SWIPE_ACTION_W = 56;
    let openSwipe = null;         // the one open strip
    let clickGuardUntil = 0;      // swallows the click right after a gesture

    const suppressNextClick = () => { clickGuardUntil = Date.now() + 300; };
    const swipeOffset = (wrapper) => Number(wrapper.dataset.x || 0);
    const setSwipeX = (wrapper, x) => {
        wrapper.dataset.x = String(x);
        wrapper.__row.style.transform = x ? `translateX(${x}px)` : '';
    };

    function closeSwipe(wrapper = openSwipe) {
        if (!wrapper) return;
        setSwipeX(wrapper, 0);
        if (openSwipe === wrapper) openSwipe = null;
    }

    /**
     * Horizontal swipe + long-press for a list row.
     *
     * Right swipe runs `onPrimary` (like). Left swipe reveals the action strip and
     * a long left swipe fires the first action. Vertical movement is left to the
     * scroller (`touch-action: pan-y`), and a gesture swallows the following click
     * so a swipe never starts playback.
     */
    function swipeRow(rowEl, { actions = [], onPrimary = null, onLongPress = null, name = '' } = {}) {
        if (!rowEl) return rowEl;
        const wrapper = el('div', { class: 'em-swipe', 'data-swipe': name });
        wrapper.__row = rowEl;
        if (actions.length) {
            const strip = el('div', { class: 'em-swipe-actions', 'data-testid': 'em-swipe-actions' });
            actions.forEach((action) => {
                const b = el('button', {
                    class: 'em-swipe-action' + (action.danger ? ' danger' : ''),
                    title: action.label, 'data-testid': 'em-swipe-action', 'data-swipe-act': action.act || action.label,
                }, icon(action.icon || 'more', 20));
                b.setAttribute('aria-label', action.label);
                b.addEventListener('click', (e) => {
                    e.stopPropagation();
                    closeSwipe(wrapper);
                    action.run();
                });
                strip.appendChild(b);
            });
            wrapper.appendChild(strip);
        }
        wrapper.appendChild(rowEl);
        // Dragging an <img> starts the browser's own drag and cancels our pointer
        // events — which broke every swipe that began on a cover.
        wrapper.addEventListener('dragstart', (e) => e.preventDefault());

        const maxLeft = () => -(actions.length * SWIPE_ACTION_W);
        let startX = 0, startY = 0, axis = null, active = false, longPress = null;

        const clearLongPress = () => { if (longPress) { clearTimeout(longPress); longPress = null; } };

        wrapper.addEventListener('pointerdown', (e) => {
            if (e.button) return;
            if (e.target.closest('button, input, a, [data-drag-handle]')) return;
            active = true;
            axis = null;
            startX = e.clientX;
            startY = e.clientY;
            if (e.pointerType !== 'mouse' && onLongPress) {
                longPress = setTimeout(() => {
                    longPress = null;
                    if (!active || axis === 'x') return;
                    active = false;
                    onLongPress();
                }, 500);
            }
        });

        wrapper.addEventListener('pointermove', (e) => {
            if (!active) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (axis === null) {
                if (Math.abs(dx) < SWIPE_LOCK && Math.abs(dy) < SWIPE_LOCK) return;
                axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
                if (axis === 'y') { active = false; clearLongPress(); return; }
                clearLongPress();
                try { wrapper.setPointerCapture(e.pointerId); } catch (_) { /* capture unsupported */ }
            }
            const width = actions.length * SWIPE_ACTION_W;
            const x = Math.max(-width - 24, Math.min(48, swipeOffset(wrapper) + dx));
            setSwipeX(wrapper, x);
        });

        const finish = (e) => {
            if (!active) return;
            active = false;
            clearLongPress();
            if (axis !== 'x') return;
            const dx = e.clientX - startX;
            if (dx >= SWIPE_OPEN && onPrimary) {
                onPrimary();
                suppressNextClick();
                closeSwipe(wrapper);
                return;
            }
            if (dx <= -SWIPE_TRIGGER && actions.length) {
                suppressNextClick();
                const first = actions[0];
                closeSwipe(wrapper);
                first.run();
                return;
            }
            if (dx <= -SWIPE_OPEN && actions.length) {
                suppressNextClick();
                closeSwipe();
                openSwipe = wrapper;
                setSwipeX(wrapper, maxLeft());
                return;
            }
            if (Math.abs(dx) > SWIPE_LOCK) suppressNextClick();
            closeSwipe(wrapper);
        };
        wrapper.addEventListener('pointerup', finish);
        wrapper.addEventListener('pointercancel', () => { active = false; clearLongPress(); closeSwipe(wrapper); });
        return wrapper;
    }

    /**
     * Drag ordering for a list of `[data-reorder-item]` rows.
     *
     * The row follows the pointer, a marker shows where it will land, the scroller
     * auto-scrolls near its edges and the drop position comes from the midpoints of
     * the other rows (so it matches splice semantics). Touching and holding the row
     * body starts the same drag — the handle is only needed with a mouse.
     */
    function attachReorder(list, getItems, onCommit) {
        if (!list) return;
        let dragging = null;
        let from = -1;
        let startY = 0;
        let moved = false;
        let pressTimer = null;
        let scrollTimer = null;
        let scrollSpeed = 0;
        let marker = null;

        const scroller = () => {
            let node = list;
            while (node && node !== document.body) {
                const style = getComputedStyle(node);
                if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node;
                node = node.parentElement;
            }
            return document.scrollingElement || document.documentElement;
        };

        const dropIndex = (y) => {
            const items = getItems().filter((node) => node !== dragging);
            for (let i = 0; i < items.length; i += 1) {
                const box = items[i].getBoundingClientRect();
                if (y < box.top + box.height / 2) return i;
            }
            return items.length;
        };

        const paintMarker = (y) => {
            const items = getItems().filter((node) => node !== dragging);
            const to = dropIndex(y);
            const listBox = list.getBoundingClientRect();
            if (!marker) {
                marker = el('div', { class: 'em-drop-line', 'data-testid': 'em-drop-line' });
                list.appendChild(marker);
            }
            const reference = items[to];
            const top = reference
                ? reference.getBoundingClientRect().top - listBox.top + list.scrollTop
                : (items.length ? items[items.length - 1].getBoundingClientRect().bottom - listBox.top + list.scrollTop : 0);
            marker.style.top = `${Math.max(0, Math.round(top))}px`;
        };

        const stopScroll = () => {
            scrollSpeed = 0;
            if (scrollTimer) { cancelAnimationFrame(scrollTimer); scrollTimer = null; }
        };
        const stepScroll = () => {
            if (!dragging || !scrollSpeed) { scrollTimer = null; return; }
            const node = scroller();
            node.scrollTop += scrollSpeed;
            scrollTimer = requestAnimationFrame(stepScroll);
        };
        const updateAutoScroll = (y) => {
            const node = scroller();
            const box = node.getBoundingClientRect();
            const edge = 60;
            let speed = 0;
            if (y < box.top + edge) speed = -Math.ceil((box.top + edge - y) / 6);
            else if (y > box.bottom - edge) speed = Math.ceil((y - (box.bottom - edge)) / 6);
            scrollSpeed = Math.max(-18, Math.min(18, speed));
            if (scrollSpeed && !scrollTimer) scrollTimer = requestAnimationFrame(stepScroll);
            if (!scrollSpeed) stopScroll();
        };

        const cleanup = () => {
            if (dragging) {
                dragging.classList.remove('em-dragging');
                dragging.style.transform = '';
            }
            dragging = null;
            from = -1;
            stopScroll();
            if (marker) { marker.remove(); marker = null; }
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
            document.removeEventListener('keydown', onKey, true);
        };

        const onKey = (e) => {
            if (e.key === 'Escape' && dragging) { e.preventDefault(); cleanup(); }
        };

        const begin = (item, y) => {
            dragging = item;
            from = getItems().indexOf(item);
            startY = y;
            moved = false;
            dragging.classList.add('em-dragging');
            document.addEventListener('keydown', onKey, true);
        };

        list.addEventListener('pointerdown', (e) => {
            if (dragging || e.button) return;
            const handle = e.target.closest('[data-drag-handle]');
            const item = e.target.closest('[data-reorder-item]');
            if (!item) return;   // the handle is inside the row, so the row is the item
            if (handle) {
                e.preventDefault();
                begin(item, e.clientY);
                try { handle.setPointerCapture(e.pointerId); } catch (_) { /* unsupported */ }
                return;
            }
            if (e.pointerType === 'mouse') return;   // mouse users grab the handle
            pressTimer = setTimeout(() => {
                pressTimer = null;
                begin(item, startY);
            }, 300);
            startY = e.clientY;
            const cancelPress = (ev) => {
                if (pressTimer && Math.abs(ev.clientY - startY) > 8) { clearTimeout(pressTimer); pressTimer = null; }
            };
            document.addEventListener('pointermove', cancelPress, { once: true });
        });

        list.addEventListener('pointermove', (e) => {
            if (pressTimer && Math.abs(e.clientY - startY) > 8) { clearTimeout(pressTimer); pressTimer = null; }
            if (!dragging) return;
            const dy = e.clientY - startY;
            if (Math.abs(dy) > 4) moved = true;
            dragging.style.transform = `translateY(${dy}px)`;
            updateAutoScroll(e.clientY);
            paintMarker(e.clientY);
        });

        const finish = (e) => {
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
            if (!dragging) return;
            const to = dropIndex(e.clientY);
            const commit = moved && to !== from;
            const fromIndex = from;
            cleanup();
            if (commit) {
                suppressNextClick();
                onCommit(fromIndex, to);
                e.stopPropagation();
            }
        };
        list.addEventListener('pointerup', finish);
        list.addEventListener('pointercancel', cleanup);
        list.addEventListener('pointerleave', (e) => {
            if (dragging && e.pointerType === 'touch') return;   // touch leaves on scroll
        });
    }

    /**
     * Long lists are appended in chunks: building a 2 000-track collection up
     * front blocks the click for half a second, while the user can only see the
     * first screen. Rows are added when a sentinel near the bottom scrolls in.
     */
    const LIST_CHUNK = 120;

    function chunkedList(parent, items, renderRow) {
        if (typeof IntersectionObserver !== 'function') {
            items.forEach((item, i) => parent.appendChild(renderRow(item, i)));
            return;
        }
        const total = items.length;
        let shown = 0;
        const sentinel = el('div', { class: 'em-sentinel', 'data-testid': 'em-list-more' });
        const appendChunk = () => {
            const end = Math.min(total, shown + LIST_CHUNK);
            const frag = document.createDocumentFragment();
            for (let i = shown; i < end; i += 1) frag.appendChild(renderRow(items[i], i));
            shown = end;
            parent.insertBefore(frag, sentinel);
            if (shown >= total) { sentinel.remove(); io.disconnect(); }
        };
        const io = new IntersectionObserver((entries) => {
            if (!sentinel.isConnected) { io.disconnect(); return; }
            if (entries.some(e => e.isIntersecting)) appendChunk();
        }, { rootMargin: '600px' });
        parent.appendChild(sentinel);
        appendChunk();
        io.observe(sentinel);
    }

    function trackMenuItems(t) {
        const items = [
            { label: 'Add to queue', act: () => { engine.addToQueue(t); toast('Added to queue'); } },
            { label: 'Play next', act: () => { engine.playNext(t); toast('Queued as next'); } },
        ];
        items.push(store.isLiked(t)
            ? { label: 'Remove from likes', act: () => store.toggleLike(t, toast).then(renderApp) }
            : { label: 'Like', act: () => store.toggleLike(t, toast).then(renderApp) });
        items.push({ label: 'Add to playlist…', act: () => openAddToPlaylistDialog(t) });
        if (t.chapters_url) {
            items.push({ label: 'Chapters…', act: () => openChaptersDialog(t) });
        }
        const savedPos = engine.positionFor(t);
        if (savedPos > 0 || engine.isFinished(t)) {
            items.push({
                label: savedPos > 0
                    ? `Start over (saved ${fmtDur(savedPos)})`
                    : 'Start over (mark as unplayed)',
                act: () => {
                    engine.clearPosition(t);
                    if (engine.current && tkey(engine.current) === tkey(t)) engine.seek(0);
                    toast('Playing from the start');
                    renderApp();
                },
            });
        }        // Pobierz na NAS (m4a) — jak w aplikacji Android (SearchScreen.downloadTrack).
        items.push({ label: 'Download to NAS', act: () => {
            const task = _ctx.progress?.startTask
                ? _ctx.progress.startTask({ appId: 'pkg-ethos-music', title: t.title, detail: 'Downloading to NAS…', testIdPrefix: 'music-download' })
                : null;
            apiJsonFetch('/api/music/download', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ video_id: t.id }) })
                .then(() => {
                    nasLibrary.invalidate();
                    task?.finish('done', { percent: 100, detail: 'Saved to NAS' });
                    toast('Track saved to the NAS', 'success');
                })
                .catch(() => {
                    task?.finish('failed', { detail: 'Could not download the track' });
                    toast('NAS download error', 'error');
                });
        }});
        return items;
    }

    /**
     * Pobiera całą playlistę na NAS (m4a) — odpowiednik przycisku z aplikacji
     * Android. Serwer pobiera 3 utwory równolegle i zwraca od razu, więc postęp
     * odczytujemy z /api/music/downloads/progress.
     */
    async function downloadPlaylistToNas(pl) {
        const ids = pl.tracks
            .map(t => t.id)
            .filter(id => id && !String(id).startsWith('radio-'));
        if (!ids.length) { toast('No tracks to download to the NAS', 'warning'); return; }
        const task = _ctx.progress?.startTask
            ? _ctx.progress.startTask({
                appId: 'pkg-ethos-music',
                title: `Downloading “${pl.name}”`,
                total: ids.length,
                detail: 'Zlecanie…',
                testIdPrefix: 'music-download',
            })
            : null;
        try {
            await apiJsonFetch('/api/music/download-batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ video_ids: ids }),
            });
        } catch (e) {
            task?.finish('failed', { detail: 'Could not queue the download' });
            toast('Could not queue the NAS download', 'error');
            return;
        }
        const deadline = Date.now() + 30 * 60 * 1000;
        let wait = 2000;
        while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, wait));
            // Back off when the batch is long (a 300-track playlist takes minutes)
            // and skip the poll entirely while the window is in the background.
            wait = Math.min(wait + 1000, 5000);
            if (document.hidden) continue;
            let p;
            try { p = await apiJsonFetch('/api/music/downloads/progress'); } catch (e) { continue; }
            if (!p.running) {
                const failed = Number(p.failed || 0);
                nasLibrary.invalidate();
                task?.finish(failed ? 'failed' : 'done', {
                    percent: 100,
                    detail: failed ? `${failed} failed` : `${ids.length} tracks saved`,
                });
                toast(failed ? `Downloaded to the NAS — ${failed} failed` : 'Playlist downloaded to the NAS', failed ? 'warning' : 'success');
                return;
            }
            const total = Number(p.total || ids.length) || ids.length;
            task?.update({
                index: Number(p.done || 0),
                percent: total ? Math.round((Number(p.done || 0) / total) * 100) : null,
                detail: `${p.done || 0}/${total}`,
            });
        }
        task?.finish('failed', { detail: 'Przekroczono limit czasu' });
    }

    // ── Context menu popup ───────────────────────────────────────────
    let activeMenu = null;
    function closeMenu() { if (activeMenu) { activeMenu.remove(); activeMenu = null; document.removeEventListener('mousedown', _menuOutside, true); } }
    function _menuOutside(e) { if (activeMenu && !activeMenu.contains(e.target)) closeMenu(); }

    function openMenu(anchorEvt, items) {
        closeMenu();
        const menu = el('div', { class: 'em-menu' });
        items.forEach(it => {
            const b = el('button', { class: 'em-menuitem' }, it.label);
            b.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); it.act(e); });
            menu.appendChild(b);
        });
        document.body.appendChild(menu);
        const r = anchorEvt.currentTarget.getBoundingClientRect();
        let left = r.left, top = r.bottom + 4;
        const mw = menu.offsetWidth, mh = menu.offsetHeight;
        if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
        if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
        menu.style.left = left + 'px'; menu.style.top = top + 'px';
        activeMenu = menu;
        setTimeout(() => document.addEventListener('mousedown', _menuOutside, true), 10);
    }

    // ── Dialogs ──────────────────────────────────────────────────────
    /**
     * One dialog shell for the whole window: backdrop, `role="dialog"`, Escape to
     * close and focus back to whatever opened it. `build(dlg, close)` fills the body.
     */
    function openDialog(title, build, { testId = '' } = {}) {
        const opener = document.activeElement;
        const backdrop = el('div', {
            class: 'em-dialog-backdrop', role: 'dialog', 'aria-modal': 'true',
            'aria-label': title, 'data-testid': testId || null,
        });
        const dlg = el('div', { class: 'em-dialog' }, el('h3', {}, title));
        // Escape works wherever the focus sits (the backdrop is not focusable),
        // capture-phase + stopPropagation keeps the player shortcuts out of it.
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            close();
        };
        const close = () => {
            document.removeEventListener('keydown', onKey, true);
            backdrop.remove();
            if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
        };
        document.addEventListener('keydown', onKey, true);
        backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
        backdrop.appendChild(dlg);
        root.appendChild(backdrop);
        build(dlg, close);
        return close;
    }

    // ── Add-to-playlist dialog (AddToPlaylistDialog.kt) ──────────────
    function openAddToPlaylistDialog(t) {
        openDialog('Add to playlist', (dlg, close) => {
            const input = el('input', { type: 'text', placeholder: 'New playlist…', 'aria-label': 'New playlist name' });
            dlg.appendChild(input);

            const list = el('div', { class: 'em-dialog-list' });
            const fillList = () => {
                list.replaceChildren();
                if (!store.playlists.length) { list.appendChild(el('div', { style: 'color:var(--em-muted);font-size:13px;padding:6px 2px' }, 'No playlists — create a new one above.')); return; }
                store.playlists.forEach(pl => {
                    const b = el('button', { class: 'em-menuitem' }, pl.name, el('span', { style: 'margin-left:auto;color:var(--em-muted);font-size:12px' }, `${pl.tracks.length}`));
                    b.addEventListener('click', async () => { await store.addToPlaylist(pl.id, t, toast); close(); renderApp(); });
                    list.appendChild(b);
                });
            };
            fillList();
            dlg.appendChild(list);

            const btns = el('div', { class: 'em-dialog-btnrow' },
                el('button', { class: 'em-btn ghost', onclick: close }, 'Cancel'),
                el('button', { class: 'em-btn', onclick: async () => {
                    const name = input.value.trim(); if (!name) return;
                    const pl = await store.createPlaylist(name, toast); if (!pl) return;
                    await store.addToPlaylist(pl.id, t, toast); close(); renderApp();
                } }, 'Create and add'));
            dlg.appendChild(btns);

            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btns.lastElementChild.click(); });
            input.focus();
        }, { testId: 'em-add-to-playlist' });
    }

    // ── Podcasts (PodcastsScreen.kt / PodcastDetailScreen.kt) ────────
    let podcastFilter = 'All';
    let podcastQuery = '';
    let podcastVisible = 30;
    let podcastPaintTimer = null;

    function viewPodcasts(parent) {
        const subs = store.podcasts.subscribed;
        if (subs.length) {
            parent.appendChild(el('div', { class: 'em-section-title' }, 'Your podcasts'));
            const grid = el('div', { class: 'em-grid' });
            subs.forEach(p => {
                const card = el('div', { class: 'em-card' }, coverImg(p.cover, p.title), el('div', { class: 'em-card-label' }, p.title));
                activate(card, () => openDetail({ type: 'podcast', id: p.id }));
                grid.appendChild(card);
            });
            parent.appendChild(grid);
        }

        parent.appendChild(el('div', { class: 'em-section-title' }, 'Discover'));
        const field = el('input', {
            class: 'em-searchfield', type: 'text',
            placeholder: 'Search Polish podcasts…', value: podcastQuery,
            'aria-label': 'Search podcasts',
            'data-testid': 'em-podcast-search',
        });
        parent.appendChild(field);

        const chips = el('div', { class: 'em-chips' });
        const gridBox = el('div');
        parent.append(chips, gridBox);

        function paint() {
            chips.replaceChildren();
            gridBox.replaceChildren();
            const data = podcastCatalog.data;
            if (!data) {
                if (podcastCatalog.error) {
                    gridBox.appendChild(el('div', { class: 'em-empty' }, podcastCatalog.error));
                    gridBox.appendChild(el('button', {
                        class: 'em-btn',
                        onclick: async () => { await podcastCatalog.ensure(true); paint(); },
                    }, 'Try again'));
                } else {
                    gridBox.appendChild(el('div', { style: 'padding:40px 0' }, el('div', { class: 'em-spin' })));
                }
                return;
            }

            const items = data.items || [];
            const counts = {};
            items.forEach(p => { counts[p.category] = (counts[p.category] || 0) + 1; });
            const categories = (data.categories || []).filter(c => (counts[c] || 0) >= 3);
            ['All', ...categories].forEach(cat => {
                chips.appendChild(el('button', {
                    class: 'em-chip' + (podcastFilter === cat ? ' active' : ''),
                    onclick: () => { podcastFilter = cat; podcastVisible = 30; paint(); },
                }, cat));
            });

            const q = foldPl(podcastQuery);
            const filtered = items.filter(p =>
                (podcastFilter === 'All' || p.category === podcastFilter) &&
                (!q || foldItem(p, [p.name, p.author, p.category].join(' ')).includes(q)));

            if (!filtered.length) {
                gridBox.appendChild(el('div', { class: 'em-empty' }, 'No podcasts for these filters.'));
                return;
            }

            const grid = el('div', { class: 'em-grid' });
            filtered.slice(0, podcastVisible).forEach(p => grid.appendChild(podcastCard(p)));
            gridBox.appendChild(grid);
            gridBox.appendChild(el('div', { style: 'color:var(--em-muted);font-size:12.5px;padding:10px 2px' },
                `${Math.min(filtered.length, podcastVisible)} of ${filtered.length}`));
            if (filtered.length > podcastVisible) {
                const more = el('button', { class: 'em-more' }, 'Show more');
                more.addEventListener('click', () => { podcastVisible += 30; paint(); });
                gridBox.appendChild(more);
            }
        }

        field.addEventListener('input', () => {
            podcastQuery = field.value;
            podcastVisible = 30;
            // Debounced: re-rendering the grid on every keystroke is wasted work.
            clearTimeout(podcastPaintTimer);
            podcastPaintTimer = setTimeout(paint, 90);
        });
        paint();
        if (!podcastCatalog.data) {
            podcastCatalog.ensure().then(() => { if (document.contains(gridBox)) paint(); });
        }

        // Add custom feed
        const addBtn = el('button', { class: 'em-btn ghost', style: 'margin-top:18px' }, '+ Add podcast (RSS address)');
        addBtn.addEventListener('click', () => openAddFeedDialog());
        parent.appendChild(addBtn);
    }

    function openAddFeedDialog() {
        openDialog('Add podcast', (dlg, close) => {
            const input = el('input', { type: 'text', placeholder: 'https://example.com/feed.xml', 'aria-label': 'Podcast RSS feed URL', 'data-testid': 'em-feed-input' });
            dlg.appendChild(input);
            const btns = el('div', { class: 'em-dialog-btnrow' },
                el('button', { class: 'em-btn ghost', onclick: close }, 'Cancel'),
                el('button', { class: 'em-btn', onclick: async () => {
                    const url = input.value.trim(); if (!url) return;
                    btns.lastElementChild.disabled = true;
                    toast('Fetching feed…');
                    const pod = await store.fetchFeed(url, toast);
                    close();
                    if (pod) openDetail({ type: 'podcast', id: pod.id }); else renderApp();
                } }, 'Add'));
            dlg.appendChild(btns);
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btns.lastElementChild.click(); });
            input.focus();
        }, { testId: 'em-add-feed' });
    }

    // ── Create-playlist dialog (prompt for name before creating) ────
    function openCreatePlaylistDialog() {
        openDialog('New playlist', (dlg, close) => {
            const input = el('input', { type: 'text', placeholder: 'Playlist name…', 'aria-label': 'Playlist name', 'data-testid': 'em-create-input' });
            dlg.appendChild(input);
            const btns = el('div', { class: 'em-dialog-btnrow' },
                el('button', { class: 'em-btn ghost', onclick: close }, 'Cancel'),
                el('button', { class: 'em-btn', onclick: async () => {
                    const name = input.value.trim(); if (!name) return;
                    btns.lastElementChild.disabled = true;
                    const pl = await store.createPlaylist(name, toast); if (!pl) return;
                    close();
                    openDetail({ type: 'playlist', id: pl.id });
                } }, 'Create'));
            dlg.appendChild(btns);
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btns.lastElementChild.click(); });
            input.focus();
        }, { testId: 'em-create-playlist' });
    }

    function openRenamePlaylistDialog(pl) {
        openDialog('Rename playlist', (dlg, close) => {
            const input = el('input', { type: 'text', value: pl.name, 'aria-label': 'Playlist name', 'data-testid': 'em-rename-input' });
            dlg.appendChild(input);
            const btns = el('div', { class: 'em-dialog-btnrow' },
                el('button', { class: 'em-btn ghost', onclick: close }, 'Cancel'),
                el('button', { class: 'em-btn', 'data-testid': 'em-rename-save', onclick: async () => {
                    const name = input.value.trim();
                    if (!name || name === pl.name) { close(); return; }
                    btns.lastElementChild.disabled = true;
                    const ok = await store.renamePlaylist(pl.id, name, toast);
                    close();
                    if (ok) { toast('Name changed', 'success'); renderApp(); }
                } }, 'Save'));
            dlg.appendChild(btns);
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btns.lastElementChild.click(); });
            input.focus();
            input.select();
        }, { testId: 'em-rename-playlist' });
    }

    /** What the window listens for, shown from `?`. */
    function openShortcutsDialog() {
        const rows = [
            ['Escape', 'close the player or a dialog'],
            ['Space / K', 'play or pause (in the player)'],
            ['← / →', 'previous / next track'],
            ['/', 'go to search'],
            ['L', 'like or unlike the current track'],
            ['M', 'mute or unmute'],
            ['?', 'ta lista'],
        ];
        openDialog('Keyboard shortcuts', (dlg, close) => {
            const list = el('div', { class: 'em-dialog-list', 'data-testid': 'em-shortcuts' });
            rows.forEach(([key, what]) => {
                list.appendChild(el('div', { class: 'em-menuitem', style: 'cursor:default' },
                    el('span', { style: 'min-width:96px;font-weight:700;color:var(--em-text)' }, key),
                    el('span', { style: 'color:var(--em-muted);font-size:12.5px' }, what)));
            });
            dlg.appendChild(list);
            dlg.appendChild(el('div', { class: 'em-dialog-btnrow' },
                el('button', { class: 'em-btn ghost', onclick: close }, 'Close')));
        }, { testId: 'em-shortcuts-dialog' });
    }

    /** Sleep timer: minutes, “end of track” or “after N tracks”. */
    function openSleepDialog() {
        openDialog('Sleep timer', (dlg, close) => {
            const list = el('div', { class: 'em-dialog-list', 'data-testid': 'em-sleep-options' });
            const pick = (label, mode, testId) => {
                const b = el('button', { class: 'em-menuitem', 'data-testid': testId }, label);
                b.addEventListener('click', () => {
                    engine.setSleepTimer(mode);
                    close();
                    toast(mode ? `Sleep timer: ${engine.sleepLabel()}` : 'Sleep timer off');
                });
                list.appendChild(b);
            };
            [15, 30, 45, 60, 90].forEach((min) => pick(`${min} min`, { minutes: min }, `em-sleep-${min}`));
            pick('End of track', { endOfTrack: true }, 'em-sleep-end-track');
            const trackRowEl = el('div', { style: 'display:flex;gap:8px;align-items:center;padding:6px 2px' },
                el('span', { style: 'font-size:13px' }, 'After'),
                el('input', { type: 'number', min: '1', max: '20', value: '3', 'aria-label': 'Number of tracks to play', 'data-testid': 'em-sleep-tracks', style: 'width:64px;background:var(--em-elevated);border:none;border-radius:6px;padding:6px 8px;color:var(--em-text)' }),
                el('span', { style: 'font-size:13px' }, 'tracks'));
            list.appendChild(trackRowEl);
            const applyN = el('button', { class: 'em-btn', 'data-testid': 'em-sleep-apply-tracks' }, 'Apply');
            applyN.addEventListener('click', () => {
                const input = trackRowEl.querySelector('input');
                const n = Math.min(20, Math.max(1, Number(input && input.value) || 3));
                engine.setSleepTimer({ tracks: n });
                close();
                toast(`Sleep timer: ${engine.sleepLabel()}`);
            });
            list.appendChild(applyN);
            pick('Off', null, 'em-sleep-off');
            dlg.appendChild(list);
            dlg.appendChild(el('div', { class: 'em-dialog-btnrow' }, el('button', { class: 'em-btn ghost', onclick: close }, 'Close')));
        }, { testId: 'em-sleep-dialog' });
    }

    /**
     * `podcast:chapters` list for one episode — the phone app has the same sheet.
     * Tapping a chapter starts the episode there instead of at 0:00.
     */
    async function openChaptersDialog(track) {
        const url = track && track.chapters_url;
        if (!url) return;
        let chapters = [];
        try {
            const data = await apiJsonFetch(`/api/music/chapters?url=${encodeURIComponent(url)}`);
            chapters = (data.chapters || []).slice(0, 100);
        } catch (e) {
            toast('Could not load the episode chapters', 'error');
            return;
        }
        if (!chapters.length) { toast('This episode has no chapters', 'warning'); return; }
        openDialog('Chapters', (dlg, close) => {
            const list = el('div', { class: 'em-dialog-list', 'data-testid': 'em-chapters' });
            chapters.forEach((chapter) => {
                const b = el('button', { class: 'em-menuitem', 'data-start': String(chapter.start) },
                    el('span', { style: 'color:var(--em-muted);min-width:52px;font-variant-numeric:tabular-nums' }, fmtDur(chapter.start)),
                    el('span', {}, chapter.title));
                b.addEventListener('click', () => {
                    close();
                    engine.playFrom(track, chapter.start);
                    toast(`Chapter from ${fmtDur(chapter.start)}`);
                });
                list.appendChild(b);
            });
            dlg.appendChild(list);
            dlg.appendChild(el('div', { class: 'em-dialog-btnrow' }, el('button', { class: 'em-btn ghost', onclick: close }, 'Close')));
            list.querySelector('button')?.focus();
        }, { testId: 'em-chapters-dialog' });
    }

    function viewPodcastDetail(pid) {
        const p = store.podcasts.subscribed.find(s => s.id === pid);
        const wrap = el('div');
        if (!p) { wrap.appendChild(el('div', { class: 'em-empty' }, 'Subscription does not exist')); return wrap; }

        const head = el('div', { class: 'em-detail-head' });
        const backBtn = el('button', { class: 'em-iconbtn', style: 'align-self:flex-start;margin-bottom:auto', title: 'Back' }, icon('close', 20));
        backBtn.addEventListener('click', closeDetail);
        head.appendChild(backBtn);

        const coverBox = el('div');
        if (p.cover) { const img = el('img', { class: 'em-detail-cover', src: p.cover, alt: '' }); img.addEventListener('error', () => img.replaceWith(defaultCover(p.title)), { once: true }); coverBox.appendChild(img); }
        else coverBox.appendChild(el('div', { class: 'em-detail-cover', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(p.title)}` }, icon('rss', 56)));
        head.appendChild(coverBox);

        const info = el('div', { style: 'min-width:0' });
        info.append(el('div', { class: 'em-detail-label' }, 'Podcast'),
            el('div', { class: 'em-detail-title', style: 'font-size:26px' }, p.title));
        if (p.desc) info.appendChild(el('div', { class: 'em-detail-meta', style: 'line-height:1.5;max-width:480px' }, p.desc));
        head.appendChild(info);
        wrap.appendChild(head);

        const eps = store.podcasts.episodes[pid] || [];
        const actions = el('div', { class: 'em-detail-actions' });
        const playBtn = el('button', { class: 'em-playcircle', title: 'Play all' }, icon('play', 26));
        playBtn.addEventListener('click', () => eps.length && engine.playQueue(eps, 0));
        actions.appendChild(playBtn);
        const refreshBtn = el('button', { class: 'em-smcircle', title: 'Refresh episodes' }, icon('repeat', 18));
        refreshBtn.addEventListener('click', async () => { toast('Fetching feed…'); await store.fetchFeed(p.rss_url, toast); renderApp(); });
        actions.appendChild(refreshBtn);
        const unsubBtn = el('button', { class: 'em-iconbtn', style: 'margin-left:auto', title: 'Unsubscribe' }, icon('del', 20));
        unsubBtn.addEventListener('click', async () => { if (await store.unsubscribe(pid, toast)) { closeDetail(); } });
        actions.appendChild(unsubBtn);
        wrap.appendChild(actions);

        if (!eps.length) {
            wrap.appendChild(el('div', { class: 'em-empty' }, 'No episodes — press “Refresh” to fetch the feed.'));
            return wrap;
        }

        // Filter by listening state; the choice resets when the podcast is reopened.
        const chips = el('div', { class: 'em-chips' });
        [['all', 'All'], ['unplayed', 'Unplayed'], ['played', 'Played']].forEach(([key, label]) => {
            chips.appendChild(el('button', {
                class: 'em-chip' + (epFilter === key ? ' active' : ''),
                'data-testid': `em-ep-filter-${key}`,
                onclick: () => { epFilter = key; renderApp(); },
            }, label));
        });
        wrap.appendChild(chips);

        chips.appendChild(el('button', {
            class: 'em-chip' + (epLikedOnly ? ' active' : ''),
            'data-testid': 'em-ep-liked',
            onclick: () => { epLikedOnly = !epLikedOnly; renderApp(); },
        }, '♥ Liked only'));

        const visible = eps.filter((ep) => {
            if (epLikedOnly && !store.isLiked(ep)) return false;
            if (epFilter === 'played') return engine.isFinished(ep);
            if (epFilter === 'unplayed') return !engine.isFinished(ep);
            return true;
        });
        if (!visible.length) {
            wrap.appendChild(el('div', { class: 'em-empty' }, epFilter === 'played'
                ? 'No episodes played yet.'
                : 'All episodes are already played.'));
            return wrap;
        }
        visible.forEach((t) => {
            const i = eps.indexOf(t);
            const row = trackRow(t, i + 1, () => engine.playQueue(eps, i), trackMenuItems, { kind: 'episode' });
            if (engine.isFinished(t)) {
                row.appendChild(el('span', { class: 'em-row-badge', 'data-testid': 'em-played-badge' }, 'played'));
            } else {
                const pos = engine.positionFor(t);
                const dur = Number(t.dur || t.duration) || 0;
                if (pos > 0 && dur > pos) {
                    row.__row.appendChild(el('span', { class: 'em-row-badge', 'data-testid': 'em-remaining-badge' },
                        `${fmtDur(dur - pos)} left`));
                }
            }
            wrap.appendChild(row);
        });
        return wrap;
    }

    // ── Radio (RadioScreen.kt) ───────────────────────────────────────
    let radioFilter = 'All';
    let radioQuery = '';
    let radioPaintTimer = null;

    function viewRadio(parent) {
        parent.appendChild(el('h1', { class: 'em-h1' }, 'Radio'));
        parent.appendChild(el('div', { style: 'color:var(--em-muted);font-size:13px;margin:-12px 0 10px' },
            'Polish live stations — tap to listen.'));
        const field = el('input', {
            class: 'em-searchfield', type: 'text', placeholder: 'Search stations…', value: radioQuery,
            'aria-label': 'Search radio stations',
            'data-testid': 'em-radio-search',
        });
        parent.appendChild(field);

        const body = el('div');
        parent.appendChild(body);

        function paint() {
            body.replaceChildren();
            const data = radioCatalog.data;
            if (!data) {
                if (radioCatalog.error) {
                    body.appendChild(el('div', { class: 'em-empty' }, radioCatalog.error));
                    body.appendChild(el('button', {
                        class: 'em-btn',
                        onclick: async () => { await radioCatalog.ensure(true); paint(); },
                    }, 'Try again'));
                } else {
                    body.appendChild(el('div', { style: 'padding:40px 0' }, el('div', { class: 'em-spin' })));
                }
                return;
            }

            const stations = data.stations || [];
            const favs = stations.filter(s => radioStore.isFavorite(s.id));
            const recent = radioStore.recent.map(id => stations.find(s => s.id === id)).filter(Boolean);

            if (favs.length) {
                body.appendChild(el('div', { class: 'em-section-title' }, 'Favorites'));
                const list = el('div', { 'data-radio-favs': '' });
                favs.forEach(s => {
                    const row = stationRow(s);
                    row.dataset.favId = String(s.id);
                    list.appendChild(row);
                });
                body.appendChild(list);
            }

            if (recent.length) {
                body.appendChild(el('div', { class: 'em-section-title' }, 'Recently played'));
                const list = el('div');
                recent.forEach(s => list.appendChild(stationRow(s)));
                body.appendChild(list);
            }

            body.appendChild(el('div', { class: 'em-section-title' }, 'All stations'));
            const chips = el('div', { class: 'em-chips' });
            ['All', ...(data.categories || [])].forEach(cat => {
                chips.appendChild(el('button', {
                    class: 'em-chip' + (radioFilter === cat ? ' active' : ''),
                    onclick: () => { radioFilter = cat; paint(); },
                }, cat));
            });
            body.appendChild(chips);

            const q = foldPl(radioQuery);
            const filtered = stations.filter(s =>
                (radioFilter === 'All' || s.category === radioFilter) &&
                (!q || foldItem(s, [s.name, s.city, s.category, ...(s.tags || [])].join(' ')).includes(q)));

            const list = el('div', { 'data-radio-list': '' });
            if (!filtered.length) list.appendChild(el('div', { class: 'em-empty' }, 'No stations for these filters.'));
            filtered.forEach(s => list.appendChild(stationRow(s)));
            body.appendChild(list);
            body.appendChild(el('div', { style: 'color:var(--em-muted);font-size:12.5px;padding:10px 2px' },
                `${filtered.length} of ${stations.length} stations`));
        }

        field.addEventListener('input', () => {
            radioQuery = field.value;
            clearTimeout(radioPaintTimer);
            radioPaintTimer = setTimeout(paint, 90);
        });
        paint();
        if (!radioCatalog.data) {
            radioCatalog.ensure().then(() => { if (document.contains(body)) paint(); });
        }
    }

    // ── Library (LibraryScreen.kt) ───────────────────────────────────
    function viewLibrary(parent) {
        let nasSort = 'newest';
        try { nasSort = localStorage.getItem(NAS_SORT_KEY) || 'newest'; } catch (e) { /* private mode */ }
        const head = el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:4px' },
            el('h1', { class: 'em-h1', style: 'margin-bottom:0' }, 'Your library'));
        const createBtn = el('button', { class: 'em-btn ghost' }, '+ New playlist');
        createBtn.addEventListener('click', () => openCreatePlaylistDialog());
        head.appendChild(createBtn);
        parent.appendChild(head);

        // Jak w aplikacji Android (LibraryScreen): karta „Polubione utwory” jest zawsze
        // widoczna, a pusty stan dotyczy tylko playlist.
        if (store.playlists.length > 1) {
            const playlistSort = _readSort(PLAYLIST_SORT_KEY, 'name');
            const chips = el('div', { class: 'em-chips' });
            [['name', 'Name'], ['newest', 'Newest']].forEach(([key, label]) => {
                chips.appendChild(el('button', {
                    class: 'em-chip' + (playlistSort === key ? ' active' : ''),
                    'data-testid': `em-playlist-sort-${key}`,
                    onclick: () => { _writeSort(PLAYLIST_SORT_KEY, key); renderApp(); },
                }, label));
            });
            parent.appendChild(chips);
        }
        const playlistSortMode = _readSort(PLAYLIST_SORT_KEY, 'name');
        const ordered = store.playlists.slice();
        if (playlistSortMode === 'newest') {
            const newest = (pl) => (pl.tracks || []).reduce((max, tr) => Math.max(max, Number(tr.date) || 0), 0);
            ordered.sort((a, b) => newest(b) - newest(a));
        } else {
            ordered.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pl'));
        }

        const grid = el('div', { class: 'em-grid' });
        grid.appendChild(likedCard());
        ordered.forEach(pl => grid.appendChild(playlistCard(pl)));
        parent.appendChild(grid);
        if (!store.playlists.length) {
            parent.appendChild(el('div', { style: 'color:var(--em-muted);font-size:13.5px;padding:18px 4px' },
                'You have no playlists yet. Create the first one with “+ New playlist”.'));
        }
        if (store.sharedPlaylists.length) {
            parent.appendChild(el('h2', { class: 'em-h1', style: 'margin-top:22px;font-size:18px' }, 'Shared with you'));
            const sharedGrid = el('div', { class: 'em-grid' });
            store.sharedPlaylists.forEach(grant => sharedGrid.appendChild(sharedPlaylistCard(grant)));
            parent.appendChild(sharedGrid);
        }

        // ── Tracks downloaded to the NAS ─────────────────────────────────
        // The phone has the „Biblioteka NAS” tab; on the desktop the download
        // button had no counterpart to browse the result, so it lives here.
        const nasBox = el('div', { 'data-testid': 'em-nas-library' });
        parent.appendChild(nasBox);
        let nasQuery = '';
        let nasTimer = null;
        let nasLikedOnly = false;
        const nasList = el('div');

        const sortNas = (items) => {
            const sorted = items.slice();
            if (nasSort === 'title') sorted.sort((a, b) => String(a.title || a.name).localeCompare(String(b.title || b.name), 'pl'));
            else if (nasSort === 'artist') {
                sorted.sort((a, b) => String(a.artist || '').localeCompare(String(b.artist || ''), 'pl')
                    || String(a.title || a.name).localeCompare(String(b.title || b.name), 'pl'));
            } else sorted.sort((a, b) => (Number(b.modified) || 0) - (Number(a.modified) || 0));
            return sorted;
        };

        /** Only the rows are repainted on a keystroke, so the field keeps focus. */
        const paintNasList = (items) => {
            nasList.replaceChildren();
            const q = foldPl(nasQuery);
            let shown = q
                ? items.filter(it => foldItem(it, `${it.title || it.name} ${it.artist || ''}`).includes(q))
                : items;
            if (nasLikedOnly) shown = shown.filter(it => store.isKeyLiked(tkey(libraryTrack(it))));
            shown = sortNas(shown);
            if (!shown.length) {
                nasList.appendChild(el('div', { class: 'em-empty' }, 'No files match the filter.'));
                return;
            }
            const queue = shown.map(libraryTrack);
            const rowFor = (item) => {
                const i = queue.indexOf(libraryTrack(item));
                return trackRow(libraryTrack(item), i + 1, () => engine.playQueue(queue, i), () => [
                    { label: 'Play', act: () => engine.playQueue(queue, i) },
                    { label: 'Add to queue', act: () => { engine.addToQueue(queue[i]); toast('Added to queue'); } },
                    { label: 'Delete from NAS', act: () => deleteNasTrack(item) },
                ], { kind: 'nas', item });
            };
            if (nasSort !== 'artist') {
                const list = el('div');
                nasList.appendChild(list);
                chunkedList(list, shown, (item) => rowFor(item));
                return;
            }
            // Artist mode: one header per performer with a play-all chip.
            let currentArtist = null;
            let list = null;
            shown.forEach((item) => {
                const artist = item.artist || 'Unknown artist';
                if (artist !== currentArtist) {
                    currentArtist = artist;
                    const group = shown.filter(it => (it.artist || 'Unknown artist') === artist);
                    const head = el('div', { class: 'em-nas-artist', 'data-nas-artist': artist },
                        el('span', { class: 'em-nas-artist-name' }, `${artist} (${group.length})`));
                    const playArtist = el('button', { class: 'em-chip', 'data-testid': 'em-nas-play-artist' }, '▶ All');
                    playArtist.addEventListener('click', () => engine.playQueue(group.map(libraryTrack), 0));
                    head.appendChild(playArtist);
                    nasList.appendChild(head);
                    list = el('div');
                    nasList.appendChild(list);
                }
                list.appendChild(rowFor(item));
            });
        };

        const paintNas = () => {
            nasBox.replaceChildren();
            const items = nasLibrary.data;
            const head = el('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-top:22px' },
                el('h2', { class: 'em-h1', style: 'margin:0;font-size:18px' },
                    `Downloaded on the NAS${items ? ` (${items.length})` : ''}`));
            const tools = el('div', { style: 'display:flex;gap:8px;align-items:center' });
            if (items && items.length) {
                const playAll = el('button', { class: 'em-btn ghost', 'data-testid': 'em-nas-play' }, 'Play all');
                playAll.addEventListener('click', () => {
                    const queue = items.map(libraryTrack);
                    if (queue.length) engine.playQueue(queue, 0);
                });
                tools.appendChild(playAll);
            }
            const refresh = el('button', { class: 'em-smcircle', title: 'Refresh list', 'data-testid': 'em-nas-refresh' }, icon('repeat', 18));
            refresh.addEventListener('click', async () => { await nasLibrary.ensure(true); paintNas(); });
            tools.appendChild(refresh);
            head.appendChild(tools);
            nasBox.appendChild(head);

            if (!items) {
                if (nasLibrary.error) {
                    nasBox.appendChild(el('div', { class: 'em-empty' }, nasLibrary.error));
                    const retry = el('button', { class: 'em-btn', 'data-testid': 'em-nas-retry' }, 'Try again');
                    retry.addEventListener('click', async () => { await nasLibrary.ensure(true); paintNas(); });
                    nasBox.appendChild(retry);
                } else {
                    nasBox.appendChild(el('div', { style: 'padding:22px 0' }, el('div', { class: 'em-spin' })));
                }
                return;
            }
            if (!items.length) {
                nasBox.appendChild(el('div', { style: 'color:var(--em-muted);font-size:13.5px;padding:10px 4px' },
                    'Nothing downloaded yet — use “Download to NAS” in the track menu or download a whole playlist.'));
                const again = el('button', { class: 'em-btn ghost', 'data-testid': 'em-nas-refresh-empty' }, 'Refresh list');
                again.addEventListener('click', async () => { await nasLibrary.ensure(true); paintNas(); });
                nasBox.appendChild(again);
                return;
            }

            const chips = el('div', { class: 'em-chips' });
            [['newest', 'Newest'], ['title', 'Title'], ['artist', 'Artist']].forEach(([key, label]) => {
                chips.appendChild(el('button', {
                    class: 'em-chip' + (nasSort === key ? ' active' : ''),
                    'data-testid': `em-nas-sort-${key}`,
                    onclick: () => {
                        nasSort = key;
                        try { localStorage.setItem(NAS_SORT_KEY, key); } catch (e) { /* private mode */ }
                        paintNas();
                    },
                }, label));
            });
            const field = el('input', {
                class: 'em-searchfield', type: 'text', value: nasQuery,
                placeholder: 'Search in downloads…', 'aria-label': 'Search in downloads', 'data-testid': 'em-nas-search',
            });
            field.addEventListener('input', () => {
                nasQuery = field.value;
                clearTimeout(nasTimer);
                nasTimer = setTimeout(() => paintNasList(items), 90);
            });
            chips.appendChild(el('button', {
                class: 'em-chip' + (nasLikedOnly ? ' active' : ''),
                'data-testid': 'em-nas-liked',
                onclick: () => { nasLikedOnly = !nasLikedOnly; paintNas(); },
            }, '♥ Liked only'));
            nasBox.append(chips, field, nasList);
            paintNasList(items);
        };

        paintNas();
        if (!nasLibrary.data) nasLibrary.ensure().then(() => { if (document.contains(nasBox)) paintNas(); });
    }

    /** Delete one downloaded track (`DELETE /api/music/library/{name}`). */
    async function deleteNasTrack(item) {
        const ok = await confirmAction({
            title: 'Delete the file from the NAS',
            message: `“${item.title || item.name}” will be removed from the music catalog on the NAS.`,
        });
        if (!ok) return;
        try {
            await apiJsonFetch(`/api/music/library/${encodeURIComponent(item.name)}`, { method: 'DELETE' });
        } catch (e) {
            toast('Could not delete the file from the NAS', 'error');
            return;
        }
        nasLibrary.forget(item.name);
        toast('Track deleted from the NAS', 'success');
        renderApp();
    }

    function viewSharedPlaylist(data) {
        const wrap = el('div');
        if (!data) { wrap.appendChild(el('div', { class: 'em-empty' }, 'Could not load the playlist.')); return wrap; }
        const tracks = data.tracks || [];
        const head = el('div', { class: 'em-detail-head' });
        const backBtn = el('button', { class: 'em-iconbtn', style: 'align-self:flex-start;margin-bottom:auto', title: 'Back' }, icon('close', 20));
        backBtn.addEventListener('click', closeDetail);
        head.appendChild(backBtn);
        head.appendChild(el('div', { class: 'em-detail-cover', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(data.name || '')}` }, icon('note', 56)));
        const info = el('div', { style: 'min-width:0' });
        info.append(el('div', { class: 'em-detail-label' }, `Shared · ${data.owner}`),
            el('div', { class: 'em-detail-title' }, data.name || 'Playlist'),
            el('div', { class: 'em-detail-meta' }, `${tracks.length} tracks · playback only`));
        head.appendChild(info);
        wrap.appendChild(head);

        const actions = el('div', { class: 'em-detail-actions' });
        const playBtn = el('button', { class: 'em-playcircle', title: 'Play all' }, icon('play', 26));
        playBtn.addEventListener('click', () => tracks.length && engine.playQueue(tracks, 0));
        actions.appendChild(playBtn);
        const shuffleBtn = el('button', { class: 'em-smcircle', title: 'Shuffle' }, icon('shuffle', 18));
        shuffleBtn.addEventListener('click', () => { if (!tracks.length) return; engine.shuffle = true; engine.playQueue(tracks, Math.floor(Math.random() * tracks.length)); });
        actions.appendChild(shuffleBtn);
        wrap.appendChild(actions);

        if (!tracks.length) { wrap.appendChild(el('div', { class: 'em-empty' }, 'This playlist is empty.')); return wrap; }
        chunkedList(wrap, tracks, (t, i) => trackRow(t, i + 1, () => engine.playQueue(tracks, i), [
            { label: 'Play', act: () => engine.playQueue(tracks, i) },
            { label: 'Add to queue', act: () => { engine.addToQueue(t); toast('Added to queue'); } },
        ]));
        return wrap;
    }

    // ── Playlist detail (PlaylistDetailScreen.kt) ────────────────────
    function viewPlaylistDetail(pid) {
        const wrap = el('div');
        if (pid === '__liked__') return viewLikedDetail(wrap);
        const pl = store.playlists.find(p => p.id === pid);
        if (!pl) { wrap.appendChild(el('div', { class: 'em-empty' }, 'Playlist does not exist')); return wrap; }

        const head = el('div', { class: 'em-detail-head' });
        const backBtn = el('button', { class: 'em-iconbtn', style: 'align-self:flex-start;margin-bottom:auto', title: 'Back' }, icon('close', 20));
        backBtn.addEventListener('click', closeDetail);
        head.appendChild(backBtn);

        if (pl.tracks.length) {
            const c = coverImg(pl.tracks[0].thumb, pl.name);
            c.className = 'em-detail-cover';
            head.appendChild(c);
        } else {
            head.appendChild(el('div', { class: 'em-detail-cover', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(pl.name)}` }, icon('note', 56)));
        }

        const info = el('div', { style: 'min-width:0' });
        info.append(el('div', { class: 'em-detail-label' }, 'Playlist'),
            el('div', { class: 'em-detail-title' }, pl.name),
            el('div', { class: 'em-detail-meta' }, `${pl.tracks.length} tracks`));
        head.appendChild(info);
        wrap.appendChild(head);

        const actions = el('div', { class: 'em-detail-actions' });
        const playBtn = el('button', { class: 'em-playcircle', title: 'Play all' }, icon('play', 26));
        playBtn.addEventListener('click', () => pl.tracks.length && engine.playQueue(pl.tracks, 0));
        actions.appendChild(playBtn);
        const shuffleBtn = el('button', { class: 'em-smcircle', title: 'Shuffle' }, icon('shuffle', 18));
        shuffleBtn.addEventListener('click', () => { if (!pl.tracks.length) return; engine.shuffle = true; engine.playQueue(pl.tracks, Math.floor(Math.random() * pl.tracks.length)); });
        actions.appendChild(shuffleBtn);
        // Odpowiednik „Pobierz całą playlistę” z aplikacji Android — tu na NAS (m4a).
        const nasBtn = el('button', { class: 'em-smcircle', title: 'Download the whole playlist to the NAS' }, icon('download', 18));
        nasBtn.addEventListener('click', () => downloadPlaylistToNas(pl));
        actions.appendChild(nasBtn);
        const renBtn = el('button', { class: 'em-smcircle', title: 'Rename', 'data-testid': 'em-playlist-rename' }, icon('edit', 18));
        renBtn.addEventListener('click', () => openRenamePlaylistDialog(pl));
        actions.appendChild(renBtn);
        const importBtn = el('button', { class: 'em-smcircle', title: 'Import M3U playlist', 'data-testid': 'em-pl-import' }, icon('add', 18));
        const fileInput = el('input', { type: 'file', accept: '.m3u,.m3u8', style: 'display:none', 'data-testid': 'em-pl-import-file' });
        importBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            fileInput.value = '';
            if (!file) return;
            try {
                const content = await file.text();
                const res = await apiJsonFetch(`/api/music/playlists/${pl.id}/import-m3u`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content }),
                });
                const matched = (res.matched || []).length;
                const skipped = (res.unmatched || []).length;
                toast(`Added ${matched} tracks${skipped ? ` (${skipped} skipped)` : ''}`, 'success');
                await store.load();
                renderApp();
            } catch (e) {
                toast('Could not import the playlist', 'error');
            }
        });
        actions.append(importBtn, fileInput);
        if (lastReorder && lastReorder.pl && lastReorder.pl.id === pl.id && Date.now() - lastReorder.at < 10_000) {
            const undoBtn = el('button', { class: 'em-smcircle', 'data-testid': 'em-order-undo', title: 'Undo the order change' }, 'Undo order');
            undoBtn.addEventListener('click', async () => {
                const { previous } = lastReorder;
                lastReorder = null;
                pl.tracks = previous;
                renderApp();
                try {
                    await apiJsonFetch(`/api/music/playlists/${pl.id}/order`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ keys: previous.map(tkey) }),
                    });
                    toast('Previous order restored', 'success');
                } catch (e) {
                    toast('Could not restore the order', 'error');
                }
            });
            actions.appendChild(undoBtn);
        }
        const exportBtn = el('button', { class: 'em-smcircle', title: 'Export playlist as ZIP', 'data-testid': 'em-pl-export' }, icon('download', 18));
        exportBtn.addEventListener('click', () => {
            const href = `/api/music/export/zip?playlist_id=${encodeURIComponent(pl.id)}&token=${encodeURIComponent(getToken() || '')}`;
            const a = el('a', { href, download: '', 'data-testid': 'em-pl-export-link', style: 'display:none' });
            root.appendChild(a);
            a.click();
            a.remove();
            toast('Playlist export started');
        });
        actions.appendChild(exportBtn);
        const delBtn = el('button', { class: 'em-iconbtn', style: 'margin-left:auto', title: 'Delete playlist' }, icon('del', 20));
        delBtn.addEventListener('click', async () => {
            const ok = await confirmAction({
                title: 'Delete the playlist',
                message: `Playlist “${pl.name}” will disappear from the NAS and the phone.`,
            });
            if (!ok) return;
            if (await store.deletePlaylist(pid, toast)) closeDetail();
        });
        actions.appendChild(delBtn);
        wrap.appendChild(actions);

        if (!pl.tracks.length) {
            wrap.appendChild(el('div', { class: 'em-empty' }, 'This playlist is empty.\nAdd tracks from search results (⋮ menu → “Add to playlist”).'));
            const go = el('button', { class: 'em-btn', 'data-testid': 'em-empty-search' }, 'Search for tracks');
            go.addEventListener('click', () => { app.detail = null; setTab(1); });
            wrap.appendChild(go);
            return wrap;
        }

        const rows = (t, i) => {
            const row = trackRow(t, i + 1, () => engine.playQueue(pl.tracks, i), [
                { label: 'Play', act: () => engine.playQueue(pl.tracks, i) },
                { label: 'Add to queue', act: () => { engine.addToQueue(t); toast('Added to queue'); } },
                { label: 'Remove from playlist', act: () => store.removeFromPlaylist(pid, tkey(t), toast).then(renderApp) },
            ], { kind: 'playlist', pid });
            // Reordering is button-based (keyboard friendly); the write is debounced.
            const up = el('button', { class: 'em-iconbtn', title: 'Move up', 'data-testid': 'em-pl-up', style: 'font-size:14px' }, '↑');
            up.disabled = i === 0;
            up.addEventListener('click', (e) => { e.stopPropagation(); movePlaylistTrack(pl, i, i - 1); });
            const down = el('button', { class: 'em-iconbtn', title: 'Move down', 'data-testid': 'em-pl-down', style: 'font-size:14px' }, '↓');
            down.disabled = i === pl.tracks.length - 1;
            down.addEventListener('click', (e) => { e.stopPropagation(); movePlaylistTrack(pl, i, i + 1); });
            const inner = row.__row || row;
            const handle = el('button', { class: 'em-iconbtn', 'data-drag-handle': '', 'aria-label': 'Drag to reorder', title: 'Drag to reorder', style: 'cursor:grab;touch-action:none' }, '⠿');
            const more = inner.querySelector('.hidden-idx');
            if (more) inner.insertBefore(down, more);
            if (more) inner.insertBefore(up, down);
            inner.insertBefore(handle, inner.firstChild);
            // Keyboard equivalent of the drag.
            inner.addEventListener('keydown', (e) => {
                if (!e.altKey) return;
                if (e.key === 'ArrowUp') { e.preventDefault(); movePlaylistTrack(pl, i, i - 1); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); movePlaylistTrack(pl, i, i + 1); }
            });
            row.dataset.reorderItem = '';
            return row;
        };
        const listBox = el('div', { 'data-reorder-list': '' });
        wrap.appendChild(listBox);
        chunkedList(listBox, pl.tracks, (t, i) => rows(t, i));
        attachReorder(
            listBox,
            () => Array.from(listBox.querySelectorAll('[data-reorder-item]')),
            (from, to) => movePlaylistTrack(pl, from, to),
        );
        return wrap;
    }

    let orderTimer = null;
    let lastReorder = null;   // { pl, previous, at } — one undo step, 10 s

    /** Reorder locally, then persist the whole key list once the clicks settle. */
    function movePlaylistTrack(pl, from, to) {
        if (to < 0 || to >= pl.tracks.length || from === to) return;
        const previous = pl.tracks.slice();
        lastReorder = { pl, previous, at: Date.now() };
        const [item] = pl.tracks.splice(from, 1);
        pl.tracks.splice(to, 0, item);
        renderApp();
        clearTimeout(orderTimer);
        orderTimer = setTimeout(async () => {
            try {
                await apiJsonFetch(`/api/music/playlists/${pl.id}/order`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ keys: pl.tracks.map(tkey) }),
                });
            } catch (e) {
                pl.tracks = previous;
                toast('Could not save the playlist order', 'error');
                renderApp();
            }
        }, 400);
    }

    function viewLikedDetail(wrap) {
        const head = el('div', { class: 'em-detail-head' });
        const backBtn = el('button', { class: 'em-iconbtn', style: 'align-self:flex-start;margin-bottom:auto', title: 'Back' }, icon('close', 20));
        backBtn.addEventListener('click', closeDetail);
        head.appendChild(backBtn);
        head.appendChild(el('div', { class: 'em-detail-cover', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:linear-gradient(135deg,#450af5,#c4efd9)` }, icon('heart', 60)));
        const info = el('div', { style: 'min-width:0' });
        info.append(el('div', { class: 'em-detail-label' }, 'Kolekcja'),
            el('div', { class: 'em-detail-title' }, 'Liked tracks'),
            el('div', { class: 'em-detail-meta' }, `${store.liked.length} tracks`));
        head.appendChild(info);
        wrap.appendChild(head);

        const likedSort = _readSort(LIKED_SORT_KEY, 'recent');
        const shown = sortTracks(store.liked, likedSort);

        const actions = el('div', { class: 'em-detail-actions' });
        const playBtn = el('button', { class: 'em-playcircle', title: 'Play all' }, icon('play', 26));
        playBtn.addEventListener('click', () => shown.length && engine.playQueue(shown, 0));
        actions.appendChild(playBtn);
        wrap.appendChild(actions);

        if (!store.liked.length) {
            wrap.appendChild(el('div', { class: 'em-empty' }, 'No liked tracks.'));
            const go = el('button', { class: 'em-btn', 'data-testid': 'em-empty-search' }, 'Search for music');
            go.addEventListener('click', () => { app.detail = null; setTab(1); });
            wrap.appendChild(go);
            return wrap;
        }

        const chips = el('div', { class: 'em-chips' });
        [['recent', 'Recently added'], ['title', 'Title'], ['artist', 'Artist']].forEach(([key, label]) => {
            chips.appendChild(el('button', {
                class: 'em-chip' + (likedSort === key ? ' active' : ''),
                'data-testid': `em-liked-sort-${key}`,
                onclick: () => { _writeSort(LIKED_SORT_KEY, key); renderApp(); },
            }, label));
        });
        wrap.appendChild(chips);

        chunkedList(wrap, shown, (t, i) => trackRow(t, i + 1, () => engine.playQueue(shown, i), [
            { label: 'Play', act: () => engine.playQueue(shown, i) },
            { label: 'Add to queue', act: () => { engine.addToQueue(t); toast('Added to queue'); } },
            { label: 'Remove from likes', act: () => store.toggleLike(t, toast).then(renderApp) },
        ], { kind: 'liked' }));
        return wrap;
    }

    // ── Settings (SettingsScreen.kt — NAS variant) ───────────────────
    async function viewSettings(parent) {
        const card = el('div', { class: 'em-settings-card' },
            el('h4', {}, 'Download folder'),
            el('p', {}, 'Music downloaded from YouTube lands in this directory (converted to m4a with ffmpeg).'));
        const row = el('div', { class: 'em-settings-inputrow' });
        const input = el('input', { type: 'text', value: '', 'aria-label': 'Download directory', 'data-testid': 'em-download-dir' });
        row.appendChild(input);
        // EthOS picker when the core provides it (packages must not make users type
        // absolute paths); the typed input stays as the fallback for older cores.
        if (typeof _ctx.pickFolder === 'function') {
            const pick = el('button', { class: 'em-btn ghost', 'data-testid': 'em-pick-folder' }, 'Choose…');
            pick.addEventListener('click', async () => {
                try {
                    const dir = await _ctx.pickFolder({
                        title: 'Music catalog on the NAS',
                        startPath: input.value.trim() || undefined,
                        roots: ['/home', '/mnt', '/media'],
                        acceptLabel: 'Choose folder',
                    });
                    if (dir) input.value = dir;
                } catch (e) { /* anulowano */ }
            });
            row.appendChild(pick);
        }
        const saveBtn = el('button', { class: 'em-btn', 'data-testid': 'em-save-download-dir' }, 'Save');
        saveBtn.addEventListener('click', async () => {
            try { await apiJsonFetch('/api/music/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ download_dir: input.value.trim() }) }); toast('Settings saved'); }
            catch (e) { toast('Could not save — check the path'); }
        });
        row.appendChild(saveBtn);
        card.appendChild(row);
        parent.appendChild(card);

        const syncCard = el('div', { class: 'em-settings-card' },
            el('h4', {}, 'Synchronizacja'),
            el('p', {}, 'Liked tracks, playlists, play history and podcast subscriptions are stored on the NAS and synced with the EthOS Music app on your phone.'));
        parent.appendChild(syncCard);

        const sharingCard = el('div', { class: 'em-settings-card' },
            el('h4', {}, 'Playlist sharing'),
            el('p', {}, 'Share a playlist with other accounts — recipients can play it but not change it.'));
        if (!store.playlists.length) {
            sharingCard.appendChild(el('div', { style: 'color:var(--em-muted);font-size:13px' }, 'No playlists to share.'));
        }
        store.playlists.forEach((pl) => {
            const row = el('div', { class: 'em-settings-inputrow', style: 'margin-top:8px' },
                el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, pl.name));
            const shareBtn = el('button', { class: 'em-btn ghost' }, 'Share');
            shareBtn.addEventListener('click', async () => {
                if (!_ctx.share) { toast('This EthOS version does not support sharing'); return; }
                await _ctx.share.open({ kind: 'playlist', resource: pl.id, label: pl.name });
                await store.loadShared();
                renderApp();
            });
            row.appendChild(shareBtn);
            sharingCard.appendChild(row);
        });
        if (store.sharedPlaylists.length) {
            sharingCard.appendChild(el('h4', { style: 'margin-top:14px' }, 'Shared with you'));
            store.sharedPlaylists.forEach((grant) => {
                const row = el('div', { class: 'em-settings-inputrow', style: 'margin-top:6px' },
                    el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, `${grant.label || grant.resource} · ${grant.owner}`));
                const openBtn = el('button', { class: 'em-btn ghost' }, 'Open');
                openBtn.addEventListener('click', () => sharedPlaylistCard(grant).dispatchEvent(new MouseEvent('click')));
                row.appendChild(openBtn);
                sharingCard.appendChild(row);
            });
        }
        parent.appendChild(sharingCard);

        try {
            const cfg = await apiJsonFetch('/api/music/config');
            if (!document.contains(parent)) return;   // the user left Settings mid-request
            input.value = cfg.download_dir || '';
            const ff = el('div', { class: 'em-settings-card' },
                el('h4', {}, 'ffmpeg'),
                el('p', {}, cfg.ffmpeg_available ? 'Available — m4a conversion works.' : 'No ffmpeg on the NAS — downloads without conversion may not work.'));
            parent.appendChild(ff);

            // yt-dlp lives in the `ethos-music-engine` package (its own venv).
            // Without it Music cannot search, stream or download; updates ship
            // through Package Center, so there is no in-app update button.
            const ytdlpDesc = (v) => (v
                ? `YouTube engine (“Music Engine” package) — yt-dlp ${v}. You install updates in Package Center.`
                : 'The YouTube engine is not installed — install the “Music Engine” package in Package Center to search and play tracks.');
            const ytdlpCard = el('div', { class: 'em-settings-card' },
                el('h4', {}, 'YouTube engine'),
                el('p', {}, ytdlpDesc(cfg.ytdlp_version)));
            parent.appendChild(ytdlpCard);

            // Library size: re-encode heavy files (old 100 MB rips) to 96 kbps AAC.
            const shrinkCard = el('div', { class: 'em-settings-card', 'data-testid': 'em-shrink-card' },
                el('h4', {}, 'Shrink the NAS library'),
                el('p', {}, 'Files above the threshold are converted to AAC 96 kbps. The original is '
                    + 'replaced only when the conversion succeeds and the result is smaller.'));
            const shrinkRow = el('div', { class: 'em-settings-inputrow' });
            const threshold = el('select', { 'data-testid': 'em-shrink-threshold' },
                ...[4, 8, 20].map(mb => el('option', { value: String(mb), selected: mb === 8 }, `> ${mb} MB`)));
            const bitrate = el('select', { 'data-testid': 'em-shrink-bitrate' },
                ...[96, 64].map(kbps => el('option', { value: String(kbps), selected: kbps === 96 }, `${kbps} kbps`)));
            const shrinkBtn = el('button', { class: 'em-btn', 'data-testid': 'em-shrink-start' }, 'Optimize');
            const status = el('p', { 'data-testid': 'em-shrink-status', style: 'margin:10px 0 0;font-size:12.5px;color:var(--em-muted)' }, '');
            let shrinkTimer = null;
            const pollShrink = async () => {
                let state = null;
                try { state = await apiJsonFetch('/api/music/library/optimize'); } catch (e) { return; }
                if (!state) return;
                if (state.running) {
                    status.textContent = `Converting ${state.done + state.failed}/${state.total}`
                        + (state.current ? ` — ${state.current}` : '') + ` · saved ${fmtBytes(state.saved || 0)}`;
                    shrinkBtn.disabled = true;
                    shrinkTimer = setTimeout(pollShrink, 1500);
                    return;
                }
                shrinkBtn.disabled = false;
                if (state.finished_at) {
                    const saved = fmtBytes(state.saved || 0);
                    status.textContent = state.total
                        ? `Done: ${state.done} files, ${saved} smaller${state.failed ? `, ${state.failed} errors` : ''}`
                        : 'No files above the threshold — the library is already lean.';
                    if (state.done) {
                        nasLibrary.invalidate();
                        toast(`Library smaller by ${saved}`, 'success');
                    }
                }
            };
            shrinkBtn.addEventListener('click', async () => {
                shrinkBtn.disabled = true;
                status.textContent = 'Zlecanie…';
                try {
                    await apiJsonFetch('/api/music/library/optimize', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            threshold_mb: Number(threshold.value) || 8,
                            bitrate: Number(bitrate.value) || 96,
                        }),
                    });
                } catch (e) {
                    shrinkBtn.disabled = false;
                    status.textContent = e && e.status === 409
                        ? 'Optimization is already running.'
                        : 'Could not start the optimization.';
                    return;
                }
                clearTimeout(shrinkTimer);
                pollShrink();
            });
            shrinkRow.append(threshold, bitrate, shrinkBtn);
            shrinkCard.append(shrinkRow, status);
            parent.appendChild(shrinkCard);
            pollShrink();
        } catch (e) { /* offline */ }
    }

    // ── Bottom nav (MainActivity.kt) ─────────────────────────────────
    function buildNav() {
        const items = [
            { label: 'Start', ic: 'home' }, { label: 'Search', ic: 'search' },
            { label: 'Podcasts', ic: 'rss' }, { label: 'Radio', ic: 'radio' },
            { label: 'Library', ic: 'library' }, { label: 'Settings', ic: 'settings' },
        ];
        const nav = el('nav', { class: 'em-nav', 'data-testid': 'em-nav' });
        items.forEach((it, i) => {
            const b = el('button', { class: 'em-navitem' + (i === 0 ? ' active' : ''),
                                     'data-testid': `em-nav-${i}` },
                el('span', {}, icon(it.ic, 24)), it.label);
            b.addEventListener('click', () => setTab(i));
            nav.appendChild(b);
        });
        return nav;
    }

    // ── Mini player bar (MiniPlayerBar.kt) ───────────────────────────
    function renderMiniBar() {
        const t = engine.current;
        if (!t || app.fullPlayer) { miniBar.style.display = 'none'; return; }
        miniBar.style.display = 'flex';
        miniBar.replaceChildren();
        const prog = el('div', { class: 'em-mini-progress' });
        miniBar.appendChild(prog);
        const thumb = t.thumb ? el('img', { class: 'em-mini-thumb', src: t.thumb, alt: '' }) : defaultRowThumb();
        miniBar.append(thumb, el('div', { class: 'em-mini-main' },
            el('div', { class: 'em-mini-title' }, t.title),
            engine.playError
                ? el('div', { class: 'em-mini-sub em-mini-error', 'data-testid': 'em-mini-error' }, engine.playError.message)
                : el('div', { class: 'em-mini-sub' }, t.artist || '\u00a0')));
        const prevB = el('button', { class: 'em-iconbtn', title: 'Previous', 'data-testid': 'em-mini-prev' }, icon('prev', 22));
        prevB.addEventListener('click', (e) => { e.stopPropagation(); engine.prev(); });
        const playB = el('button', { class: 'em-iconbtn', title: 'Play / pause', 'data-testid': 'em-mini-play' }, icon(engine.isPlaying ? 'pause' : 'play', 24));
        playB.addEventListener('click', (e) => { e.stopPropagation(); engine.toggle(); });
        const nextB = el('button', { class: 'em-iconbtn', title: 'Next', 'data-testid': 'em-mini-next' }, icon('next', 22));
        nextB.addEventListener('click', (e) => { e.stopPropagation(); engine.next(); });
        // Like straight from the bar — no full re-render, the icon is patched in place.
        const likedNow = () => store.isLiked(t);
        const likeB = el('button', {
            class: 'em-iconbtn', title: 'Like', 'data-testid': 'em-mini-like',
            'data-like-key': tkey(t), 'aria-pressed': String(likedNow()),
            style: likedNow() ? `color:${C.green}` : '',
        }, icon('heart', 22));
        likeB.setAttribute('aria-pressed', String(likedNow()));
        likeB.addEventListener('click', async (e) => {
            e.stopPropagation();
            await store.toggleLike(t, toast);
        });
        const muteB = el('button', { class: 'em-iconbtn', title: 'Mute', 'data-testid': 'em-mini-mute' },
            icon(engine.muted || engine.volume === 0 ? 'volOff' : engine.volume < 0.5 ? 'volLow' : 'volHigh', 22));
        muteB.addEventListener('click', (e) => {
            e.stopPropagation();
            engine.toggleMute();
            muteB.replaceChildren(svgNode(icon(engine.muted || engine.volume === 0 ? 'volOff' : engine.volume < 0.5 ? 'volLow' : 'volHigh', 22)));
        });
        miniBar.append(prevB, playB, nextB, likeB, muteB);
        // The bottom 12 px of the bar is a seek strip: a pointer there scrubs instead
        // of opening the player (the click below is swallowed for the same reason).
        const seek = el('div', {
            'data-testid': 'em-mini-seek', title: 'Seek',
            style: 'position:absolute;left:0;right:0;bottom:0;height:12px;cursor:pointer',
        });
        seek.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            const dur = Number(engine.audio.duration) || Number(t.dur) || 0;
            if (!dur) return;
            const rect = seek.getBoundingClientRect();
            if (!rect.width) return;
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            engine.seek(ratio * dur);
            prog.style.width = `${Math.round(ratio * 100)}%`;
        });
        seek.addEventListener('click', (e) => e.stopPropagation());
        miniBar.appendChild(seek);
        miniBar.onclick = () => openFullPlayer();

        // Swipe up anywhere on the bar (except the seek strip / buttons) opens it.
        if (!miniBar.__swipeUp) {
            miniBar.__swipeUp = true;
            let startY = 0, active = false, dir = null;
            miniBar.addEventListener('pointerdown', (e) => {
                if (e.target.closest('button, [data-testid=em-mini-seek]')) return;
                startY = e.clientY;
                startX = e.clientX;
                active = true;
                dir = null;
                try { miniBar.setPointerCapture(e.pointerId); } catch (_) { /* unsupported */ }
            });
            let startX = 0;
            miniBar.addEventListener('pointermove', (e) => {
                if (!active) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                if (dir === null) {
                    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                    if (Math.abs(dx) > Math.abs(dy) * 1.2) dir = dx < 0 ? 'left' : 'right';
                    else dir = dy < 0 ? 'up' : 'down';
                }
                if (dir === 'up') miniBar.style.transform = `translateY(${Math.max(-24, dy)}px)`;
                else if (dir === 'left' || dir === 'right') miniBar.style.transform = `translateX(${Math.max(-60, Math.min(60, dx))}px)`;
            });
            const end = (e) => {
                if (!active) return;
                active = false;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                miniBar.style.transform = '';
                if (dir === 'up' && dy <= -40) {
                    suppressNextClick();
                    openFullPlayer();
                    return;
                }
                if (dir === 'left' && dx <= -60) { suppressNextClick(); engine.next(); return; }
                if (dir === 'right' && dx >= 60) { suppressNextClick(); engine.prev(); }
            };
            miniBar.addEventListener('pointerup', end);
            miniBar.addEventListener('pointercancel', () => { active = false; miniBar.style.transform = ''; });
        }
    }

    // ── Full player (FullPlayerScreen.kt) ────────────────────────────
    let fullEl = null;
    let fpDisposers = [];

    /** Drop the full player *and* every listener it attached outside its own DOM. */
    function teardownFull() {
        fpDisposers.forEach(fn => { try { fn(); } catch (_) { /* już usunięty */ } });
        fpDisposers = [];
        if (fullEl) { fullEl.remove(); fullEl = null; }
    }

    let fpOpener = null;

    function openFullPlayer() {
        app.fullPlayer = true;
        fpOpener = document.activeElement;
        renderMiniBar();
        buildFullPlayer();
        // The player is a dialog: focus goes in, and comes back on close.
        fullEl?.querySelector('[data-testid=em-fp-collapse]')?.focus();
    }

    function closeFullPlayer() {
        app.fullPlayer = false;
        ['track', 'playing', 'time', 'mode', 'sleep'].forEach(e => engine.off(e, 'fp:' + e));
        teardownFull();
        renderMiniBar();
        if (fpOpener && typeof fpOpener.focus === 'function' && document.contains(fpOpener)) {
            try { fpOpener.focus(); } catch (e) { /* element gone */ }
        }
        fpOpener = null;
    }

    function buildFullPlayer() {
        const t = engine.current;
        if (!t) return;
        teardownFull();
        const fp = el('div', {
            class: 'em-full', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Player',
        });
        fp.addEventListener('dragstart', (e) => e.preventDefault());
        const bg = el('div', { class: 'em-full-bg' });
        if (t.thumb) bg.style.backgroundImage = `url("${t.thumb}")`; else bg.style.background = coverGradient(t.title);
        fp.appendChild(bg);

        const inner = el('div', { class: 'em-full-inner' });
        // header
        const head = el('div', { class: 'em-full-head' });
        const collapse = el('button', { class: 'em-iconbtn', title: 'Collapse', 'data-testid': 'em-fp-collapse' }, icon('chevronDown', 26));
        collapse.addEventListener('click', closeFullPlayer);
        head.appendChild(collapse);
        head.appendChild(el('div', { class: 'em-full-label' }, 'Now playing'));
        const queueBtn = el('button', { class: 'em-iconbtn', title: 'Queue', 'data-testid': 'em-fp-queue' }, icon('queue', 24));
        queueBtn.addEventListener('click', () => toggleQueuePanel(fp));
        head.appendChild(queueBtn);
        // Wyłącznik czasowy — minuty, koniec utworu albo po N utworach (parity z PWA).
        const sleepBtn = el('button', { class: 'em-iconbtn', title: 'Sleep timer', 'data-testid': 'em-fp-sleep' }, icon('timer', 22));
        const paintSleepBtn = () => { sleepBtn.style.color = engine.sleepActive ? C.green : ''; };
        sleepBtn.addEventListener('click', () => openSleepDialog());
        paintSleepBtn();
        head.appendChild(sleepBtn);
        inner.appendChild(head);

        // artwork
        const artWrap = el('div', { class: 'em-art-wrap' });
        if (t.thumb) { const img = el('img', { class: 'em-art', src: t.thumb, alt: '' }); img.addEventListener('error', () => img.replaceWith(defaultArt(t.title)), { once: true }); artWrap.appendChild(img); }
        else artWrap.appendChild(el('div', { class: 'em-art', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(t.title)}` }, icon('note', 80)));
        inner.appendChild(artWrap);

        // Swipe the artwork sideways to skip — the art follows the finger, the same
        // 60 px commit as the rest of the window.
        {
            let startX = 0, startY = 0, axis = null, active = false;
            const artNode = artWrap.firstElementChild;
            const reset = () => { active = false; if (artNode) { artNode.style.transform = ''; artNode.style.opacity = ''; } };
            artWrap.addEventListener('pointerdown', (e) => {
                if (e.target.closest('button, input')) return;
                startX = e.clientX; startY = e.clientY; axis = null; active = true;
                try { artWrap.setPointerCapture(e.pointerId); } catch (_) { /* unsupported */ }
            });
            artWrap.addEventListener('pointermove', (e) => {
                if (!active || !artNode) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                if (axis === null) {
                    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                    axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
                }
                if (axis !== 'x') return;
                artNode.style.transform = `translateX(${Math.max(-80, Math.min(80, dx))}px)`;
                artNode.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 320));
            });
            const end = (e) => {
                if (!active) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                reset();
                if (axis === 'y') {
                    if (dy >= 60) closeFullPlayer();
                    return;
                }
                if (axis !== 'x') return;
                if (Math.abs(dx) < 60) return;
                e.stopPropagation();
                if (dx < 0) engine.next(); else engine.prev();
            };
            artWrap.addEventListener('pointerup', end);
            artWrap.addEventListener('pointercancel', reset);
        }

        // track line + like
        const tline = el('div', { class: 'em-trackline' });
        tline.appendChild(el('div', { style: 'min-width:0;flex:1' },
            el('div', { class: 'em-track-title' }, t.title),
            el('div', { class: 'em-track-sub' }, t.artist || '\u00a0')));
        const likeBtn = el('button', { class: 'em-iconbtn', title: 'Like', style: store.isLiked(t) ? `color:${C.green}` : '' }, icon('heart', 24));
        likeBtn.addEventListener('click', async () => { await store.toggleLike(t, toast); buildFullPlayer(); });
        tline.appendChild(likeBtn);
        inner.appendChild(tline);

        // Playback error banner (#123) — the engine's message (e.g. the Music
        // Engine install instruction) instead of a silent "Now playing".
        if (engine.playError) {
            inner.appendChild(el('div', {
                class: 'em-playerror', role: 'alert', 'data-testid': 'em-playback-error',
            }, engine.playError.message));
        }

        // slider + times (live radio has no seek bar — like the Android player)
        const srow = el('div', { class: 'em-sliderrow' });
        let timeL = null;
        let range = null;
        let seeking = false;
        if (t.is_live) {
            srow.append(
                el('span', { style: `color:${C.green};font-size:12px;font-weight:800;letter-spacing:.8px` }, '● LIVE'),
                el('span', { class: 'em-time right', style: 'width:auto;margin-left:auto' }, t.title ? '' : '')
            );
            inner.appendChild(srow);
        } else {
            timeL = el('span', { class: 'em-time' }, '0:00');
            range = el('input', { type: 'range', class: 'em-range', min: '0', max: '1000', value: '0', 'data-testid': 'em-fp-progress', 'aria-label': 'Track progress' });
            range.addEventListener('mousedown', () => seeking = true);
            // One wheel-up listener per open player, removed with it — the old
            // version added a new `window` listener on every track change.
            const onSeekUp = () => { seeking = false; };
            window.addEventListener('mouseup', onSeekUp, { once: true });
            fpDisposers.push(() => window.removeEventListener('mouseup', onSeekUp));
            range.addEventListener('input', () => { const dur = engine.audio.duration || 0; timeL.textContent = fmtDur((range.value / 1000) * dur); });
            range.addEventListener('change', () => { const dur = engine.audio.duration || 0; engine.seek((range.value / 1000) * dur); });
            srow.append(timeL, range, el('span', { class: 'em-time right' }, t.dur ? fmtDur(t.dur) : ''));
            inner.appendChild(srow);
        }

        // controls
        const ctrls = el('div', { class: 'em-controls' });
        const shufB = el('button', { class: 'em-ctl' + (engine.shuffle ? ' on' : ''), title: 'Shuffle', 'data-testid': 'em-fp-shuffle' }, icon('shuffle', 20));
        shufB.addEventListener('click', () => engine.toggleShuffle());
        const prevB = el('button', { class: 'em-ctl', title: 'Previous', 'data-testid': 'em-fp-prev' }, icon('prev', 28));
        prevB.addEventListener('click', () => engine.prev());
        const playB = el('button', { class: 'em-playbig', title: 'Play / pause', 'data-testid': 'em-fp-play' }, icon(engine.isPlaying ? 'pause' : 'play', 30));
        playB.addEventListener('click', () => engine.toggle());
        const nextB = el('button', { class: 'em-ctl', title: 'Next', 'data-testid': 'em-fp-next' }, icon('next', 28));
        nextB.addEventListener('click', () => engine.next());
        const repB = el('button', { class: 'em-ctl' + (engine.repeat !== 'off' ? ' on' : ''), title: 'Powtarzaj', 'data-testid': 'em-fp-repeat' }, icon('repeat', 20));
        // The repeat-one badge is a sibling of the icon, not a concatenated fragment.
        if (engine.repeat === 'one') {
            repB.appendChild(el('span', { style: 'position:absolute;font-size:9px;font-weight:800;margin-top:-14px' }, '1'));
        }
        repB.addEventListener('click', () => engine.cycleRepeat());
        // Speed chip — podcasts at 1,5×, audiobooks slower; the value is remembered.
        // Speed chip — podcasts keep their own rate, everything else the global one.
        const rateLabel = () => `${String(engine.effectiveRate).replace('.', ',')}×`;
        const rateB = el('button', {
            class: 'em-ctl' + (engine.effectiveRate !== 1 ? ' on' : ''), title: 'Playback speed',
            'data-testid': 'em-fp-rate', style: 'font-size:12px;font-weight:800;min-width:44px',
        }, rateLabel());
        rateB.addEventListener('click', () => {
            const next = RATES[(RATES.indexOf(engine.effectiveRate) + 1) % RATES.length];
            engine.setRate(next);
            rateB.textContent = rateLabel();
            rateB.classList.toggle('on', next !== 1);
            toast(`Speed: ${rateLabel()}`);
        });
        ctrls.append(shufB, prevB, playB, nextB, repB, rateB);
        inner.appendChild(ctrls);

        const sleepLbl = el('div', { style: `text-align:center;color:${C.green};font-size:11.5px;height:14px;margin-top:8px` }, '');
        const paintSleepLbl = () => {
            sleepLbl.textContent = engine.sleepActive ? `Sleep timer: ${engine.sleepLabel()}` : '';
        };
        paintSleepLbl();
        inner.appendChild(sleepLbl);

        // Volume: mute button + slider, persisted with the theme-independent key.
        const volRow = el('div', { class: 'em-volrow' });
        const volIcon = () => (engine.muted || engine.volume === 0 ? 'volOff' : engine.volume < 0.5 ? 'volLow' : 'volHigh');
        const muteB = el('button', { class: 'em-ctl', title: 'Mute', 'data-testid': 'em-fp-mute' }, icon(volIcon(), 20));
        const paintVol = () => {
            muteB.replaceChildren(svgNode(icon(volIcon(), 20)));
            muteB.classList.toggle('on', engine.muted || engine.volume === 0);
            vol.value = String(Math.round(engine.volume * 100));
            paintRange(vol);
        };
        muteB.addEventListener('click', () => { engine.toggleMute(); paintVol(); });
        const vol = el('input', { type: 'range', class: 'em-range', min: '0', max: '100', value: String(Math.round(engine.volume * 100)), 'data-testid': 'em-fp-volume', 'aria-label': 'Volume' });
        vol.addEventListener('input', () => { engine.setVolume(Number(vol.value) / 100); paintVol(); });
        volRow.append(muteB, vol);
        inner.appendChild(volRow);
        paintVol();

        fp.appendChild(inner);
        root.appendChild(fp);
        fullEl = fp;

        // live updates (rebuild on track change; light updates otherwise)
        const onTrack = () => buildFullPlayer();
        const onPlaying = () => { playB.replaceChildren(svgNode(icon(engine.isPlaying ? 'pause' : 'play', 30))); };
        let lastSessionUpdate = 0;
        const onTime = ({ pos, dur }) => {
            // OS scrubber: once a second is enough and keeps the main thread quiet.
            if (Date.now() - lastSessionUpdate > 1000) {
                lastSessionUpdate = Date.now();
                engine._updateMediaSession();
            }
            if (!range || !timeL) return;
            timeL.textContent = fmtDur(pos);
            if (seeking || !Number.isFinite(dur) || dur <= 0) return;
            range.value = Math.round((pos / dur) * 1000);
            paintRange(range);
        };
        const onMode = () => { shufB.classList.toggle('on', engine.shuffle); repB.classList.toggle('on', engine.repeat !== 'off'); };
        engine.on('track', onTrack, 'fp:track');
        engine.on('playing', onPlaying, 'fp:playing');
        engine.on('time', onTime, 'fp:time');
        engine.on('mode', onMode, 'fp:mode');
        engine.on('sleep', () => { paintSleepBtn(); paintSleepLbl(); }, 'fp:sleep');

        // Keyboard: Escape closes, Space/K play-pause, arrows skip. Attached only
        // while the player is open (disposed with it by teardownFull).
        const focusables = () => Array.from(
            fp.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
        ).filter((node) => !node.disabled);
        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                // Escape closes the queue panel before the player itself.
                const panel = fp.querySelector('.em-queuepanel');
                if (panel) { panel.remove(); return; }
                closeFullPlayer();
                return;
            }
            if (e.key === 'Tab') {
                const nodes = focusables();
                if (!nodes.length) return;
                const first = nodes[0];
                const last = nodes[nodes.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                return;
            }
            if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
            if (e.key === ' ' || e.key === 'k') { e.preventDefault(); engine.toggle(); }
            else if (e.key === 'ArrowRight') { e.preventDefault(); engine.next(); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); engine.prev(); }
        };
        document.addEventListener('keydown', onKey);
        fpDisposers.push(() => document.removeEventListener('keydown', onKey));

        // Swipe down anywhere that is not a control closes the player, with the
        // sheet following the finger (60 px threshold, like the phone app).
        let startY = 0, dragging = false, dir = null;
        fp.addEventListener('pointerdown', (e) => {
            // The artwork owns horizontal swipes; capturing here would swallow them.
            if (e.target.closest('button, input, .em-queuepanel, .em-dialog-backdrop, .em-art-wrap')) return;
            startY = e.clientY;
            dragging = true;
            dir = null;
            try { fp.setPointerCapture(e.pointerId); } catch (_) { /* unsupported */ }
        });
        fp.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            const dy = e.clientY - startY;
            if (dir === null) {
                if (Math.abs(dy) < 10) return;
                dir = dy > 0 ? 'down' : 'up';
            }
            if (dir !== 'down') return;
            fp.style.transform = `translateY(${Math.max(0, dy)}px)`;
            fp.style.opacity = String(Math.max(0.35, 1 - dy / 420));
        });
        const endSwipe = (e) => {
            if (!dragging) return;
            dragging = false;
            const dy = e.clientY - startY;
            fp.style.transform = '';
            fp.style.opacity = '';
            if (dir === 'down' && dy >= 60) closeFullPlayer();
        };
        fp.addEventListener('pointerup', endSwipe);
        fp.addEventListener('pointercancel', () => {
            dragging = false;
            fp.style.transform = '';
            fp.style.opacity = '';
        });
    }

    function defaultArt(title) {
        return el('div', { class: 'em-art', style: `display:flex;align-items:center;justify-content:center;color:#fff;background:${coverGradient(title)}` }, icon('note', 80));
    }

    function paintRange(range) {
        const v = range.value / 1000 * 100;
        range.style.background = `linear-gradient(to right, ${C.green} ${v}%, var(--em-track) ${v}%)`;
    }

    // ── Queue panel (FullPlayerScreen.kt) ────────────────────────────
    function toggleQueuePanel(fp) {
        const old = fp.querySelector('.em-queuepanel');
        if (old) { old.remove(); return; }
        const panel = el('div', { class: 'em-queuepanel', role: 'dialog', 'aria-label': 'Queue', tabindex: '-1' });
        const head = el('div', { class: 'em-queuehead' }, 'Queue');
        const clearB = el('button', { class: 'em-iconbtn', title: 'Clear queue', 'data-testid': 'em-queue-clear' }, icon('del', 18));
        clearB.addEventListener('click', async () => {
            const ok = await confirmAction({
                title: 'Clear the queue',
                message: 'Only the track that is playing now will remain.',
                okText: 'Clear',
            });
            if (ok) engine.clearQueue();
        });
        const closeB = el('button', { class: 'em-iconbtn', title: 'Close' }, icon('close', 20));
        closeB.addEventListener('click', () => panel.remove());
        head.append(clearB, closeB);
        const list = el('div', { class: 'em-queuelist' });

        const paint = () => {
            list.replaceChildren();
            if (!engine.queue.length) {
                list.appendChild(el('div', { style: 'color:var(--em-muted);font-size:13px;padding:8px 6px' }, 'The queue is empty.'));
                return;
            }
            engine.queue.forEach((t, i) => {
                const row = el('div', { class: 'em-row', style: i === engine.index ? `background:${C.elevated}` : '' });
                row.append(el('span', { class: 'em-row-idx' }, String(i + 1)), t.thumb ? el('img', { class: 'em-row-thumb', src: t.thumb, alt: '', loading: 'lazy', decoding: 'async' }) : defaultRowThumb());
                row.appendChild(el('div', { class: 'em-row-main' },
                    el('div', { class: 'em-row-title', style: i === engine.index ? `color:${C.green}` : '' }, t.title),
                    el('div', { class: 'em-row-sub' }, t.artist || '\u00a0')));
                // ↑ ↓ ✕ per row — same affordances as the phone app's queue sheet.
                const up = el('button', { class: 'em-iconbtn', title: 'Move up', 'data-testid': 'em-queue-up', style: 'font-size:14px' }, '↑');
                up.disabled = i === 0;
                up.addEventListener('click', (e) => { e.stopPropagation(); engine.moveQueueItem(i, -1); });
                const down = el('button', { class: 'em-iconbtn', title: 'Move down', 'data-testid': 'em-queue-down', style: 'font-size:14px' }, '↓');
                down.disabled = i === engine.queue.length - 1;
                down.addEventListener('click', (e) => { e.stopPropagation(); engine.moveQueueItem(i, 1); });
                const remove = el('button', { class: 'em-iconbtn', title: 'Remove from queue', 'data-testid': 'em-queue-remove', style: 'font-size:13px' }, '✕');
                remove.addEventListener('click', (e) => { e.stopPropagation(); engine.removeFromQueue(i); });
                const handle = el('button', { class: 'em-iconbtn', 'data-drag-handle': '', 'aria-label': 'Drag to reorder', title: 'Drag to reorder', style: 'cursor:grab;touch-action:none' }, '⠿');
                row.insertBefore(handle, row.firstChild);
                row.append(up, down, remove);
                activate(row, () => engine.jumpTo(i));
                const wrapper = swipeRow(row, {
                    name: 'queue',
                    actions: [
                        { label: 'Move up', icon: 'chevronDown', act: 'up', run: () => engine.moveQueueItem(i, -1) },
                        { label: 'Move down', icon: 'chevronDown', act: 'down', run: () => engine.moveQueueItem(i, 1) },
                        { label: 'Remove from queue', icon: 'del', act: 'remove', danger: true, run: () => engine.removeFromQueue(i) },
                    ],
                });
                wrapper.dataset.reorderItem = '';
                list.appendChild(wrapper);
            });
        };

        paint();
        attachReorder(
            list,
            () => Array.from(list.querySelectorAll('[data-reorder-item]')),
            (from, to) => engine.reorderQueue(from, to),
        );
        const onQueue = () => { if (panel.isConnected) paint(); };
        engine.on('queue', onQueue, 'panel:queue');
        if (fpDisposers) fpDisposers.push(() => engine.off('queue', 'panel:queue'));
        panel.append(head, list);
        fp.appendChild(panel);
        panel.focus();
    }

    /**
     * Global shortcuts. Player keys live with the full player; these work anywhere
     * in the window and are ignored while typing or while a dialog is open.
     */
    function installShortcuts() {
        const token = Symbol('music-shortcuts');
        shortcutOwner = token;
        const isTyping = (node) => {
            const tag = (node && node.tagName) || '';
            return /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || !!(node && node.isContentEditable);
        };
        const onKey = (e) => {
            if (!root.isConnected) {
                document.removeEventListener('keydown', onKey);
                if (shortcutOwner === token) shortcutOwner = null;
                return;
            }
            if (shortcutOwner !== token) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (isTyping(e.target)) return;
            const dialogOpen = !!document.querySelector('.em-dialog-backdrop');
            if (e.key === '?') {
                e.preventDefault();
                if (!dialogOpen) openShortcutsDialog();
                return;
            }
            if (dialogOpen) return;
            if (e.key === '/') {
                e.preventDefault();
                app.detail = null;
                setTab(1);
                // The view renders synchronously, so the field exists right away.
                const field = document.querySelector('[data-testid=em-search]');
                if (field) field.focus();
                return;
            }
            if (e.key === 'Escape' && openSwipe) {
                e.preventDefault();
                closeSwipe();
                return;
            }
            if (e.key === 'm' || e.key === 'M') {
                e.preventDefault();
                engine.toggleMute();
                toast(engine.muted ? 'Muted' : 'Sound on');
                renderMiniBar();
                return;
            }
            if (e.key === 'l' || e.key === 'L') {
                const track = engine.current;
                if (!track) return;
                e.preventDefault();
                store.toggleLike(track, toast).then(() => {
                    toast(store.isLiked(track) ? 'Liked' : 'Removed from likes');
                    renderMiniBar();
                });
            }
        };
        document.addEventListener('keydown', onKey);
    }

    // ── Engine → UI wiring (keyed — idempotent across window re-opens) ──
    function wireEngine() {
        // The full player rebuilds itself on `track` (fp:track below), so this
        // handler only keeps the mini bar in sync — it used to rebuild the
        // player a second time for every track change.
        engine.on('track', () => {
            renderMiniBar();
            const t = engine.current;
            if (t) announce(`Playing: ${t.title || ''}${t.artist ? ` — ${t.artist}` : ''}`);
        }, 'ui:track');
        engine.on('playing', () => { announce(engine.isPlaying ? 'Resumed' : 'Paused'); }, 'ui:announce');
        // Playback failed for good (#123): toast with the backend's instruction
        // (e.g. the Music Engine install hint) + a visible error state — the
        // window must not keep looking like it is playing.
        engine.on('error', ({ message } = {}) => {
            toast(message || 'Playback failed', 'error');
            renderMiniBar();
            if (fullEl) buildFullPlayer();
        }, 'ui:error');
        // Persistent mini-bar updates (progress line + play/pause icon).
        engine.on('time', ({ pos, dur }) => {
            const prog = miniBar.querySelector('.em-mini-progress');
            if (prog) prog.style.width = dur ? `${(pos / dur) * 100}%` : '0%';
        }, 'ui:mini-time');
        engine.on('playing', () => {
            const b = miniBar.querySelector('[title="Play / pause"]');
            if (b && miniBar.style.display !== 'none') b.replaceChildren(svgNode(icon(engine.isPlaying ? 'pause' : 'play', 24)));
        }, 'ui:mini-playing');
    }

    // ── Boot ─────────────────────────────────────────────────────────
    wireEngine();
    installShortcuts();
    // Przywróć ostatnią kolejkę/pozycję (bez pobierania strumienia, dopóki nie klikniesz play).
    engine.restoreSession();
    // Paint the shell immediately, from the last known state when there is one:
    // a large library makes the /api/music/state round-trip visible and a blank
    // window reads as “broken”. The network answer replaces it right after.
    const cachedState = store.readCache();
    if (cachedState) { store.apply(cachedState); store.fromCache = true; }
    renderApp();
    store.load().then(() => {
        if (store.networkFailed) {
            toast(store.fromCache
                ? 'Showing the last library copy — no connection to the NAS'
                : 'Could not load the library — check the connection to the NAS', 'warning');
        }
        renderApp();
    });}

// ── Package entry point ───────────────────────────────────────────────────────
export async function render(container, ctx) {
    _ctx = ctx;
    ctx.log('info', 'Music opened');
    renderMusicPage(container);
}
