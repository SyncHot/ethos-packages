// EthOS NAS — PhotoStation: injected stylesheet (#254 — P3-05f, child 6 of 7).
// Moved verbatim out of app.js so every frontend file stays ≤ ~700 lines; the
// runtime <style> injection itself is child G's (#253) to replace with a static
// stylesheet. No behavior change.

function _ensureStyles() {
    if (document.getElementById('ps-styles')) return;
    const st = document.createElement('style');
    st.id = 'ps-styles';
    st.textContent = `
        /* ══ Photos — modern UI (Synology Photos / QuMagie inspired) ══════════ */
        .ps-app{position:relative;display:flex;height:100%;min-height:0;background:var(--surface-0);color:var(--text-1);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;overflow:hidden;-webkit-font-smoothing:antialiased;}
        .ps-app *,.ps-app *::before,.ps-app *::after{box-sizing:border-box;}
        .ps-app button,.ps-app input,.ps-app select{font-family:inherit;}
        .ps-app svg{display:block;flex-shrink:0;}

        /* ── Sidebar ─────────────────────────────────────────────────────── */
        .ps-sidebar{width:236px;flex:0 0 236px;display:flex;flex-direction:column;min-height:0;background:var(--surface-1);border-right:1px solid var(--border);z-index:40;}
        .ps-brand{display:flex;align-items:center;gap:10px;padding:16px 16px 12px;}
        .ps-brand-mark{width:36px;height:36px;border-radius:12px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#6366f1,#0ea5e9);box-shadow:0 10px 22px -8px rgba(56,132,255,.65);}
        .ps-brand-mark svg{width:19px;height:19px;}
        .ps-brand-title{font-size:15px;font-weight:700;letter-spacing:-.25px;line-height:1.15;}
        .ps-brand-sub{font-size:11px;color:var(--text-3);margin-top:2px;}
        .ps-nav{flex:1;overflow-y:auto;padding:0 10px 10px;display:flex;flex-direction:column;gap:2px;}
        .ps-nav::-webkit-scrollbar{width:6px;}
        .ps-nav::-webkit-scrollbar-thumb{background:var(--surface-2);border-radius:99px;}
        .ps-nav-group{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 10px 6px;font-size:10px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--text-3);}
        .ps-nav-group button{border:none;background:transparent;color:var(--text-3);cursor:pointer;display:grid;place-items:center;width:22px;height:22px;border-radius:7px;transition:background .14s,color .14s;}
        .ps-nav-group button:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-nav-group button svg{width:13px;height:13px;}
        .ps-nav-item{position:relative;display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:10px;cursor:pointer;font-size:12.8px;color:var(--text-2);transition:background .14s,color .14s;user-select:none;}
        .ps-nav-item:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-nav-item.active{background:var(--accent-glow);color:var(--text-1);font-weight:600;}
        .ps-nav-item.active::before{content:'';position:absolute;left:-10px;top:50%;width:3px;height:18px;margin-top:-9px;border-radius:0 3px 3px 0;background:var(--accent);}
        .ps-nav-ic{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;background:var(--surface-2);color:var(--text-2);transition:background .14s,color .14s;}
        .ps-nav-ic svg{width:15px;height:15px;}
        .ps-nav-item.active .ps-nav-ic{background:var(--accent);color:#fff;}
        .ps-nav-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
        .ps-nav-count{font-size:10.5px;color:var(--text-3);font-variant-numeric:tabular-nums;}
        .ps-nav-actions{display:flex;align-items:center;gap:2px;opacity:0;transition:opacity .14s;}
        .ps-nav-item:hover .ps-nav-actions{opacity:1;}
        .ps-nav-mini{border:none;background:transparent;color:var(--text-3);cursor:pointer;width:20px;height:20px;border-radius:6px;display:grid;place-items:center;}
        .ps-nav-mini:hover{background:var(--surface-0);color:var(--text-1);}
        .ps-nav-mini svg{width:12px;height:12px;}
        .ps-side-foot{padding:10px;border-top:1px solid var(--border);}
        .ps-side-btn{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;height:34px;border-radius:10px;border:1px dashed var(--border);background:transparent;color:var(--text-2);font-size:12.5px;font-weight:600;cursor:pointer;transition:border-color .14s,color .14s,background .14s;}
        .ps-side-btn:hover{border-color:var(--accent);color:var(--text-1);background:var(--accent-glow);}
        .ps-side-btn svg{width:14px;height:14px;}

        /* ── Main + top bar ──────────────────────────────────────────────── */
        .ps-main{position:relative;display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;}
        .ps-topbar{display:flex;align-items:center;gap:12px;padding:11px 18px;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--surface-0) 90%,transparent);backdrop-filter:blur(16px) saturate(1.5);z-index:20;flex-wrap:wrap;row-gap:8px;}
        .ps-heading{display:flex;flex-direction:column;gap:1px;min-width:0;}
        .ps-title-row{display:flex;align-items:center;gap:8px;min-width:0;}
        .ps-title{margin:0;font-size:16.5px;font-weight:700;letter-spacing:-.3px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px;}
        .ps-subtitle{font-size:11.5px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:320px;}
        .ps-toolbar-controls{display:flex;align-items:center;gap:8px;flex:1;min-width:0;justify-content:flex-end;flex-wrap:wrap;row-gap:6px;}
        .ps-search{display:flex;align-items:center;gap:8px;flex:1 1 190px;min-width:140px;max-width:340px;height:34px;padding:0 11px;border-radius:10px;background:var(--surface-1);border:1px solid var(--border);transition:border-color .15s,box-shadow .15s;}
        .ps-search:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-glow);}
        .ps-search svg{width:14px;height:14px;color:var(--text-3);}
        .ps-search input{flex:1;min-width:0;height:100%;background:none;border:none;outline:none;color:var(--text-1);font-size:13px;}
        .ps-search input::placeholder{color:var(--text-3);}
        .ps-search input::-webkit-search-cancel-button{display:none;}
        .ps-select{height:34px;padding:0 26px 0 10px;border-radius:10px;border:1px solid var(--border);background-color:var(--surface-1);color:var(--text-2);font-size:12px;cursor:pointer;appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23888' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 9px center;}
        .ps-select:focus{outline:none;border-color:var(--accent);}
        .ps-seg{display:flex;gap:2px;padding:3px;border-radius:10px;background:var(--surface-1);border:1px solid var(--border);}
        .ps-seg button{width:28px;height:26px;display:grid;place-items:center;border:none;border-radius:7px;background:transparent;color:var(--text-3);cursor:pointer;transition:background .14s,color .14s;}
        .ps-seg button svg{width:14px;height:14px;}
        .ps-seg button:hover{color:var(--text-1);background:var(--surface-2);}
        .ps-seg button.on{background:var(--accent);color:#fff;}
        .ps-icon-btn{width:34px;height:34px;display:grid;place-items:center;border-radius:10px;border:1px solid var(--border);background:var(--surface-1);color:var(--text-2);cursor:pointer;transition:background .14s,color .14s,border-color .14s;}
        .ps-icon-btn svg{width:15px;height:15px;}
        .ps-icon-btn:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-icon-btn.on{background:var(--accent);border-color:var(--accent);color:#fff;}
        .ps-text-btn{height:34px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 12px;border-radius:10px;border:1px solid var(--border);background:var(--surface-1);color:var(--text-2);font-size:12.5px;font-weight:600;cursor:pointer;transition:background .14s,color .14s,border-color .14s;}
        .ps-text-btn:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-text-btn.on{background:var(--accent);border-color:var(--accent);color:#fff;}
        .ps-text-btn svg{width:14px;height:14px;}
        .ps-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:var(--surface-1);border:1px solid var(--border);color:var(--text-3);font-size:11px;white-space:nowrap;font-variant-numeric:tabular-nums;}
        .ps-badge{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:700;letter-spacing:.02em;white-space:nowrap;}
        .ps-badge svg{width:11px;height:11px;}
        .ps-badge.moments{color:#a78bfa;background:rgba(167,139,250,.14);border:1px solid rgba(167,139,250,.4);}
        .ps-badge.private{color:#f59e0b;background:rgba(245,158,11,.13);border:1px solid rgba(245,158,11,.4);}
        .ps-menu-btn{display:none;width:34px;height:34px;place-items:center;border-radius:10px;border:1px solid var(--border);background:var(--surface-1);color:var(--text-2);cursor:pointer;}

        /* ── Filter chips ────────────────────────────────────────────────── */
        .ps-chips{display:none;gap:6px;padding:10px 18px 0;overflow-x:auto;flex-shrink:0;scrollbar-width:none;}
        .ps-chips::-webkit-scrollbar{display:none;}
        .ps-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:var(--surface-1);border:1px solid var(--border);color:var(--text-2);font-size:12px;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,color .14s;}
        .ps-chip:hover{background:var(--surface-2);color:var(--text-1);border-color:var(--accent);}
        .ps-chip svg{width:13px;height:13px;}
        .ps-chip .ps-chip-count{color:var(--text-3);font-size:11px;}

        /* ── Scroll area + grid ──────────────────────────────────────────── */
        .ps-scroll{flex:1;min-height:0;overflow-y:auto;scroll-behavior:smooth;}
        .ps-scroll::-webkit-scrollbar{width:8px;}
        .ps-scroll::-webkit-scrollbar-thumb{background:var(--surface-2);border-radius:99px;}
        .ps-grid{display:grid;gap:6px;padding:14px 18px 28px;align-content:start;}
        .ps-day-header,.ps-month{grid-column:1/-1;position:sticky;top:0;z-index:6;display:flex;align-items:baseline;gap:10px;padding:10px 2px 7px;background:var(--surface-0);}
        .ps-day-title,.ps-month-label{font-size:13px;font-weight:700;letter-spacing:-.1px;color:var(--text-1);}
        .ps-day-line{flex:1;height:1px;background:var(--border);transform:translateY(-3px);}
        .ps-day-count,.ps-month-count{font-size:11px;color:var(--text-3);}
        .ps-month{padding-top:16px;}
        .ps-month .ps-month-label{font-size:15px;}

        /* ── Tiles ───────────────────────────────────────────────────────── */
        .ps-tile{position:relative;margin:0;aspect-ratio:1/1;border-radius:12px;overflow:hidden;background:var(--surface-2);cursor:pointer;isolation:isolate;outline:none;transition:box-shadow .18s;animation:psTileIn .22s ease both;}
        @keyframes psTileIn{from{opacity:0;transform:scale(.985);}to{opacity:1;transform:none;}}
        .ps-tile:hover{box-shadow:0 12px 30px -10px rgba(0,0,0,.6);}
        .ps-tile-img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s cubic-bezier(.22,.61,.36,1);}
        .ps-tile:hover .ps-tile-img{transform:scale(1.055);}
        .ps-tile-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0) 42%,rgba(0,0,0,.78));opacity:0;transition:opacity .18s;pointer-events:none;}
        .ps-tile:hover .ps-tile-shade,.ps-tile:focus-visible .ps-tile-shade{opacity:1;}
        .ps-tile-info{position:absolute;left:0;right:0;bottom:0;padding:8px 10px 9px;display:flex;flex-direction:column;gap:1px;opacity:0;transform:translateY(4px);transition:opacity .18s,transform .18s;pointer-events:none;}
        .ps-tile:hover .ps-tile-info,.ps-tile:focus-visible .ps-tile-info{opacity:1;transform:none;}
        .ps-tile-name{color:#fff;font-size:11.5px;font-weight:600;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 3px rgba(0,0,0,.6);}
        .ps-tile-meta{color:rgba(255,255,255,.72);font-size:10.5px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        .ps-tile-badge{position:absolute;top:7px;right:7px;display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:7px;background:rgba(8,10,14,.62);backdrop-filter:blur(6px);color:#fff;font-size:10px;font-weight:600;letter-spacing:.02em;}
        .ps-tile-badge svg{width:10px;height:10px;fill:currentColor;stroke:none;}
        .ps-tile-check{position:absolute;top:7px;left:7px;width:22px;height:22px;border-radius:50%;background:rgba(8,10,14,.45);border:2px solid rgba(255,255,255,.85);display:none;place-items:center;z-index:3;transition:background .12s,border-color .12s;}
        .ps-tile-check::after{content:'';width:9px;height:5px;border-left:2px solid #fff;border-bottom:2px solid #fff;transform:rotate(-45deg) translate(1px,-1px);display:none;}
        #ps-grid.ps-select-mode .ps-tile-check{display:grid;}
        .ps-tile.selected .ps-tile-check{background:var(--accent);border-color:#fff;display:grid;}
        .ps-tile.selected .ps-tile-check::after{display:block;}
        .ps-tile.selected{outline:3px solid var(--accent);outline-offset:-3px;}
        .ps-tile.selected .ps-tile-img{filter:brightness(.8);}
        .ps-tile:focus-visible{outline:3px solid #f59e0b;outline-offset:-3px;z-index:2;}
        .ps-fav{position:absolute;right:6px;bottom:6px;z-index:3;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;border:none;background:rgba(8,10,14,.4);backdrop-filter:blur(6px);color:#fff;cursor:pointer;opacity:0;transition:opacity .14s,background .14s,color .14s,padding .14s;}
        .ps-fav svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.7;}
        .ps-fav:hover{background:rgba(8,10,14,.7);}
        .ps-tile:hover .ps-fav{opacity:1;}
        .ps-fav.on{opacity:1;color:#fbbf24;background:rgba(8,10,14,.55);}
        .ps-fav.on svg{fill:currentColor;stroke:currentColor;}

        /* ── Empty / loading states ──────────────────────────────────────── */
        .ps-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:56px 0;color:var(--text-3);font-size:13px;text-align:center;}
        .ps-empty-ic{width:64px;height:64px;border-radius:20px;display:grid;place-items:center;background:var(--surface-1);border:1px solid var(--border);color:var(--text-2);margin-bottom:4px;}
        .ps-empty-ic svg{width:28px;height:28px;}
        .ps-empty b{color:var(--text-1);font-size:15px;font-weight:700;}
        .ps-loading{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:12px;padding:56px 0;color:var(--text-3);font-size:12.5px;}
        .ps-spinner{width:26px;height:26px;border-radius:50%;border:2.5px solid var(--surface-2);border-top-color:var(--accent);animation:psSpin .8s linear infinite;}
        @keyframes psSpin{to{transform:rotate(360deg);}}

        /* ── Floating selection action bar ───────────────────────────────── */
        .ps-actionbar{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:30;display:none;align-items:center;gap:3px;padding:7px;border-radius:16px;background:color-mix(in srgb,var(--surface-1) 94%,transparent);backdrop-filter:blur(20px) saturate(1.6);border:1px solid var(--border);box-shadow:0 18px 48px -12px rgba(0,0,0,.65);animation:psBarIn .18s ease both;}
        @keyframes psBarIn{from{opacity:0;transform:translate(-50%,8px);}to{opacity:1;transform:translate(-50%,0);}}
        .ps-act-count{padding:0 10px 0 6px;font-size:12px;font-weight:700;color:var(--text-1);white-space:nowrap;}
        .ps-act{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 11px;border-radius:10px;border:none;background:transparent;color:var(--text-2);font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;transition:background .14s,color .14s;}
        .ps-act svg{width:14px;height:14px;}
        .ps-act:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-act.danger:hover{background:rgba(248,113,113,.15);color:#f87171;}
        .ps-act.warn:hover{background:rgba(245,158,11,.15);color:#f59e0b;}
        .ps-act.ok:hover{background:rgba(34,197,94,.15);color:#4ade80;}
        .ps-act.info:hover{background:rgba(59,130,246,.15);color:#60a5fa;}
        .ps-act-div{width:1px;height:20px;background:var(--border);margin:0 3px;}
        @media (max-width:900px){.ps-act span{display:none;}.ps-act{padding:0 9px;}}

        /* ── Settings popover ───────────────────────────────────────────── */
        .ps-pop{position:absolute;top:64px;right:18px;z-index:40;width:250px;padding:8px;border-radius:14px;background:var(--surface-1);border:1px solid var(--border);box-shadow:0 24px 60px -16px rgba(0,0,0,.7);display:none;flex-direction:column;gap:2px;animation:psPopIn .14s ease both;}
        @keyframes psPopIn{from{opacity:0;transform:translateY(-4px) scale(.985);}to{opacity:1;transform:none;}}
        .ps-pop-row{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:9px;font-size:12.5px;color:var(--text-1);cursor:pointer;}
        .ps-pop-row:hover{background:var(--surface-2);}
        .ps-pop-row svg{width:14px;height:14px;color:var(--text-3);}
        .ps-pop-row select{margin-left:auto;height:26px;padding:0 6px;border-radius:7px;border:1px solid var(--border);background:var(--surface-0);color:var(--text-1);font-size:12px;}
        .ps-pop-sep{height:1px;background:var(--border);margin:5px 4px;}
        .ps-pop-btn{display:flex;align-items:center;gap:9px;width:100%;padding:9px 10px;border:none;border-radius:9px;background:transparent;color:var(--text-2);font-size:12.5px;text-align:left;cursor:pointer;}
        .ps-pop-btn:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-pop-btn svg{width:14px;height:14px;}
        .ps-switch{position:relative;width:34px;height:20px;margin-left:auto;flex-shrink:0;}
        .ps-switch input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0;cursor:pointer;z-index:1;}
        .ps-switch span{position:absolute;inset:0;border-radius:999px;background:var(--surface-2);border:1px solid var(--border);transition:background .16s,border-color .16s;}
        .ps-switch span::after{content:'';position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.4);transition:transform .16s;}
        .ps-switch input:checked + span{background:var(--accent);border-color:var(--accent);}
        .ps-switch input:checked + span::after{transform:translateX(14px);}

        /* ── Moments ────────────────────────────────────────────────────── */
        #ps-moments{display:flex;flex-direction:column;gap:24px;padding:18px 20px 40px;min-height:100%;}
        .ps-hero{position:relative;overflow:hidden;display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap;padding:24px 26px;border-radius:20px;color:#fff;background:linear-gradient(118deg,#4338ca 0%,#2563eb 48%,#06b6d4 100%);box-shadow:0 24px 48px -22px rgba(37,99,235,.85);}
        .ps-hero::after{content:'';position:absolute;right:-60px;top:-90px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.28),transparent 68%);pointer-events:none;}
        .ps-hero-kicker{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;opacity:.78;}
        .ps-hero-title{font-size:26px;font-weight:800;letter-spacing:-.8px;line-height:1.12;margin-top:6px;}
        .ps-hero-sub{font-size:12.5px;opacity:.85;margin-top:6px;}
        .ps-hero-stats{position:relative;display:flex;gap:10px;flex-wrap:wrap;}
        .ps-hero-stat{min-width:76px;padding:10px 14px;border-radius:14px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22);backdrop-filter:blur(6px);text-align:center;}
        .ps-hero-stat b{display:block;font-size:17px;font-weight:800;letter-spacing:-.4px;}
        .ps-hero-stat span{font-size:10.5px;opacity:.82;}
        .ps-section{display:flex;flex-direction:column;gap:12px;}
        .ps-section-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;}
        .ps-section-head h3{margin:0;font-size:14.5px;font-weight:700;letter-spacing:-.2px;color:var(--text-1);}
        .ps-section-head span{font-size:11.5px;color:var(--text-3);}
        .ps-months{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));}
        .ps-month-card{display:flex;flex-direction:column;gap:9px;padding:9px;border-radius:16px;background:var(--surface-1);border:1px solid var(--border);cursor:pointer;text-align:left;transition:border-color .16s,transform .16s,box-shadow .16s;}
        .ps-month-card:hover{border-color:var(--accent);transform:translateY(-2px);box-shadow:0 16px 32px -18px rgba(0,0,0,.6);}
        .ps-month-mosaic{display:grid;grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr;gap:2px;aspect-ratio:16/9.4;border-radius:11px;overflow:hidden;background:var(--surface-2);}
        .ps-month-mosaic img{width:100%;height:100%;object-fit:cover;display:block;}
        .ps-month-mosaic img:first-child{grid-row:span 2;}
        .ps-month-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 3px 2px;}
        .ps-month-name{font-size:12.5px;font-weight:700;color:var(--text-1);}
        .ps-month-total{font-size:11px;color:var(--text-3);}

        /* ── Calendar ───────────────────────────────────────────────────── */
        .ps-cal-card{margin:16px 18px 6px;padding:14px;border-radius:18px;background:var(--surface-1);border:1px solid var(--border);}
        .ps-cal-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;}
        .ps-cal-month{font-size:15px;font-weight:700;letter-spacing:-.3px;color:var(--text-1);}
        .ps-cal-nav{display:flex;gap:6px;}
        .ps-cal-navbtn{width:30px;height:30px;display:grid;place-items:center;border-radius:9px;border:1px solid var(--border);background:var(--surface-0);color:var(--text-2);cursor:pointer;transition:background .14s,color .14s;}
        .ps-cal-navbtn:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-cal-navbtn svg{width:13px;height:13px;}
        .ps-cal-week{display:grid;grid-template-columns:repeat(7,1fr);gap:5px;margin-bottom:6px;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-3);text-align:center;}
        .ps-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px;}
        .ps-cal-day{position:relative;min-height:78px;border-radius:11px;overflow:hidden;border:1px solid transparent;background:var(--surface-2);padding:6px;display:flex;flex-direction:column;}
        .ps-cal-day.has{cursor:pointer;border-color:var(--border);}
        .ps-cal-day.has:hover{border-color:var(--accent);}
        .ps-cal-day.sel{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-glow);}
        .ps-cal-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.45;transition:opacity .16s,transform .3s;}
        .ps-cal-day.has:hover .ps-cal-bg{opacity:.6;transform:scale(1.04);}
        .ps-cal-day.sel .ps-cal-bg{opacity:.68;}
        .ps-cal-num{position:relative;z-index:1;font-size:11.5px;font-weight:700;color:var(--text-1);}
        .ps-cal-day.has .ps-cal-num,.ps-cal-day.sel .ps-cal-num{color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.85);}
        .ps-cal-count{position:relative;z-index:1;margin-top:auto;align-self:flex-start;padding:1px 6px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:9.5px;font-weight:700;backdrop-filter:blur(4px);}
        .ps-cal-empty{min-height:78px;}
        .ps-cal-quickbar{display:flex;align-items:center;gap:6px;margin:2px 18px 6px;}
        .ps-cal-qbtn{width:30px;height:30px;display:grid;place-items:center;border-radius:9px;border:1px solid var(--border);background:var(--surface-1);color:var(--text-2);cursor:pointer;flex-shrink:0;}
        .ps-cal-qbtn:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-cal-qbtn svg{width:13px;height:13px;}

        /* ── Map view (geo-tagged photos) ───────────────────────────────── */
        .ps-map-card{margin:16px 18px 6px;border-radius:18px;background:var(--surface-1);border:1px solid var(--border);overflow:hidden;}
        .ps-map-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;border-bottom:1px solid var(--border);flex-wrap:wrap;row-gap:4px;}
        .ps-map-count{font-size:12.5px;font-weight:600;color:var(--text-1);}
        .ps-map-hint{font-size:11px;color:var(--text-3);}
        .ps-map-wrap{position:relative;padding:10px;}
        .ps-map-wrap canvas{display:block;width:100%;border-radius:12px;}
        .ps-map-tip{position:absolute;transform:translate(-50%,calc(-100% - 12px));background:var(--surface-0);border:1px solid var(--border);color:var(--text-1);border-radius:9px;padding:6px 10px;font-size:11.5px;pointer-events:none;display:flex;flex-direction:column;gap:1px;box-shadow:0 8px 20px -8px rgba(0,0,0,.45);z-index:5;max-width:230px;}
        .ps-map-tip.below{transform:translate(-50%,14px);}
        .ps-map-tip b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;}
        .ps-map-tip span{color:var(--text-3);font-size:10.5px;}
        .ps-cal-daychip{flex:1;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:6px 12px;border-radius:999px;background:var(--surface-1);border:1px solid var(--border);color:var(--text-2);font-size:12px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        .ps-cal-daychip:hover{border-color:var(--accent);color:var(--text-1);}
        .ps-cal-daychip svg{width:13px;height:13px;flex-shrink:0;}

        /* ── Faces view (Photos ML clusters) ─────────────────────────────── */
        .ps-faces-card{margin:16px 18px 6px;border-radius:18px;background:var(--surface-1);border:1px solid var(--border);overflow:hidden;}
        .ps-faces-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;border-bottom:1px solid var(--border);flex-wrap:wrap;row-gap:4px;}
        .ps-faces-count{font-size:12.5px;font-weight:600;color:var(--text-1);}
        .ps-faces-hint{font-size:11px;color:var(--text-3);}
        .ps-faces-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:14px;padding:16px;}
        .ps-face-card{display:flex;flex-direction:column;gap:8px;border-radius:14px;border:1px solid var(--border);background:var(--surface-0);padding:8px;cursor:pointer;transition:border-color .14s,transform .14s;min-width:0;}
        .ps-face-card:hover{border-color:var(--accent);transform:translateY(-1px);}
        .ps-face-thumb{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:9px;background:var(--surface-2);display:block;}
        .ps-face-info{display:flex;flex-direction:column;gap:2px;padding:2px 4px 4px;min-width:0;}
        .ps-face-name{align-self:flex-start;max-width:100%;background:none;border:none;padding:0;font-size:12.5px;font-weight:600;color:var(--text-1);cursor:pointer;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
        .ps-face-name.add{color:var(--text-3);font-weight:500;font-style:italic;}
        .ps-face-name.add:hover{color:var(--accent);}
        .ps-face-count{font-size:10.5px;color:var(--text-3);}
        .ps-face-input{width:100%;box-sizing:border-box;background:var(--surface-2);border:1px solid var(--accent);border-radius:8px;color:var(--text-1);font-size:12.5px;padding:4px 8px;outline:none;}
        .ps-meta-tags{display:flex;flex-wrap:wrap;gap:6px;}
        .ps-meta-tags .ps-chip{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.16);color:rgba(255,255,255,.92);}
        .ps-meta-tags .ps-chip:hover{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);}
        .ps-meta-tags .ps-chip svg{width:12px;height:12px;}

        /* ── Lightbox ───────────────────────────────────────────────────── */
        #ps-lightbox{position:fixed;inset:0;z-index:9500;display:flex;flex-direction:column;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#05070b;overflow:hidden;}
        #ps-lb-backdrop{position:absolute;inset:-8%;background-position:center;background-size:cover;filter:blur(70px) brightness(.42) saturate(1.35);transform:scale(1.08);opacity:.95;transition:background-image .3s ease;pointer-events:none;}
        #ps-lightbox::after{content:'';position:absolute;inset:0;background:radial-gradient(120% 90% at 50% 40%,rgba(0,0,0,.08),rgba(0,0,0,.72));pointer-events:none;}
        .ps-lb-topbar{position:relative;z-index:3;display:flex;align-items:center;gap:10px;padding:12px 16px;background:linear-gradient(rgba(4,6,10,.75),transparent);}
        .ps-lb-counter{font-size:12px;font-weight:700;letter-spacing:.02em;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.13);border:1px solid rgba(255,255,255,.16);font-variant-numeric:tabular-nums;backdrop-filter:blur(10px);flex-shrink:0;}
        .ps-lb-name{font-size:13px;font-weight:600;color:rgba(255,255,255,.92);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
        .ps-lb-actions{display:flex;align-items:center;gap:5px;margin-left:auto;flex-shrink:0;}
        .ps-lb-btn{width:34px;height:34px;display:grid;place-items:center;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.1);backdrop-filter:blur(10px);color:rgba(255,255,255,.88);font-size:14px;cursor:pointer;transition:background .14s,color .14s;}
        .ps-lb-btn svg{width:16px;height:16px;}
        .ps-lb-btn:hover{background:rgba(255,255,255,.22);color:#fff;}
        .ps-lb-btn.on{color:#fbbf24;}
        .ps-lb-btn.on svg{fill:currentColor;stroke:currentColor;}
        .ps-lb-btn.priv{color:#f59e0b;}
        .ps-lb-btn.danger:hover{background:rgba(248,113,113,.28);color:#fca5a5;}
        .ps-lb-btn.close{font-size:19px;}
        #ps-lb-media{position:relative;z-index:2;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:6px 70px;touch-action:none;overflow:hidden;}
        #ps-lb-media img,#ps-lb-media video{max-width:100%;max-height:100%;object-fit:contain;border-radius:14px;box-shadow:0 32px 80px -20px rgba(0,0,0,.9);user-select:none;background:#000;}
        .ps-lb-nav{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(10,12,18,.55);backdrop-filter:blur(12px);color:#fff;display:none;place-items:center;cursor:pointer;z-index:3;transition:background .14s;}
        .ps-lb-nav:hover{background:rgba(255,255,255,.22);}
        .ps-lb-nav svg{width:20px;height:20px;}
        .ps-lb-nav.prev{left:14px;}
        .ps-lb-nav.next{right:14px;}
        .ps-lb-foot{position:relative;z-index:3;display:flex;flex-direction:column;gap:7px;padding:8px 16px 14px;background:linear-gradient(transparent,rgba(4,6,10,.82));}
        .ps-lb-info{text-align:center;font-size:11.5px;color:rgba(255,255,255,.55);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
        .ps-lb-strip{display:flex;gap:6px;padding:8px;overflow-x:auto;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);backdrop-filter:blur(14px);scrollbar-width:none;}
        .ps-lb-strip::-webkit-scrollbar{display:none;}
        .ps-strip-thumb{width:52px;height:52px;object-fit:cover;border-radius:8px;cursor:pointer;border:2px solid transparent;opacity:.6;flex-shrink:0;transition:border-color .12s,opacity .12s,transform .12s;}
        .ps-strip-thumb:hover{opacity:.9;transform:translateY(-1px);}
        .ps-strip-thumb.active{border-color:#60a5fa !important;opacity:1 !important;}
        .ps-lb-meta{position:absolute;top:0;right:0;bottom:0;width:min(340px,86vw);z-index:6;display:none;flex-direction:column;background:rgba(12,14,20,.95);backdrop-filter:blur(22px);border-left:1px solid rgba(255,255,255,.1);}
        .ps-lb-meta-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.1);}
        .ps-lb-meta-head b{font-size:13.5px;font-weight:700;}
        .ps-lb-meta-body{flex:1;overflow-y:auto;}
        .ps-meta-row{display:flex;gap:12px;padding:8px 16px;border-bottom:1px solid rgba(255,255,255,.05);font-size:12.5px;}
        .ps-meta-k{width:82px;flex-shrink:0;color:rgba(255,255,255,.45);}
        .ps-meta-v{color:rgba(255,255,255,.92);word-break:break-word;}

        /* ── Folder picker ──────────────────────────────────────────────── */
        .ps-picker{position:absolute;inset:0;z-index:55;display:flex;flex-direction:column;background:var(--surface-0);color:var(--text-1);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
        .ps-picker-head{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--border);}
        .ps-picker-title{font-size:15px;font-weight:700;letter-spacing:-.2px;}
        .ps-picker-sub{font-size:12px;color:var(--text-3);}
        .ps-picker-close{margin-left:auto;width:32px;height:32px;display:grid;place-items:center;border:none;border-radius:9px;background:var(--surface-1);color:var(--text-2);cursor:pointer;}
        .ps-picker-close svg{width:15px;height:15px;}
        .ps-picker-close:hover{background:var(--surface-2);color:var(--text-1);}
        .ps-picker-mounts{display:flex;gap:6px;padding:10px 18px;overflow-x:auto;scrollbar-width:none;}
        .ps-picker-mounts::-webkit-scrollbar{display:none;}
        .ps-picker-bc{display:flex;align-items:center;gap:3px;flex-wrap:wrap;padding:8px 18px;font-size:12.5px;color:var(--text-2);background:var(--surface-1);border-top:1px solid var(--border);border-bottom:1px solid var(--border);}
        .ps-picker-list{flex:1;overflow-y:auto;padding:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;align-content:start;}
        .ps-pick-card{display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px 10px;border-radius:14px;background:var(--surface-1);border:1px solid var(--border);cursor:pointer;transition:border-color .14s,background .14s,transform .14s;}
        .ps-pick-card:hover{border-color:var(--accent);transform:translateY(-1px);}
        .ps-pick-card.sel{border-color:var(--accent);background:var(--accent-glow);}
        .ps-pick-ic{width:44px;height:44px;border-radius:13px;display:grid;place-items:center;background:var(--surface-2);color:var(--text-2);}
        .ps-pick-card.sel .ps-pick-ic{background:var(--accent);color:#fff;}
        .ps-pick-ic svg{width:20px;height:20px;}
        .ps-pick-name{font-size:12px;color:var(--text-1);text-align:center;word-break:break-word;line-height:1.3;}
        .ps-picker-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px;border-top:1px solid var(--border);background:var(--surface-1);}

        /* PIN / dialog inputs */
        .ps-pin-input{width:100%;box-sizing:border-box;background:var(--surface-0);border:1px solid var(--border);border-radius:10px;color:var(--text-1);font-size:16px;letter-spacing:.3em;padding:10px 12px;margin-bottom:10px;outline:none;transition:border-color .14s,box-shadow .14s;}
        .ps-pin-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-glow);}

        /* ── Welcome ────────────────────────────────────────────────────── */
        .ps-welcome{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px;text-align:center;background:radial-gradient(120% 90% at 50% 0%,var(--accent-glow),transparent 62%);}
        .ps-welcome-ic{width:88px;height:88px;border-radius:28px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#6366f1,#0ea5e9);box-shadow:0 24px 54px -18px rgba(59,130,246,.8);margin-bottom:6px;}
        .ps-welcome-ic svg{width:40px;height:40px;}
        .ps-welcome h2{margin:0;font-size:20px;font-weight:800;letter-spacing:-.4px;color:var(--text-1);}
        .ps-welcome p{margin:0;max-width:370px;font-size:13px;line-height:1.6;color:var(--text-2);}
        .ps-welcome-actions{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;justify-content:center;}
        .ps-primary-btn{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 18px;border-radius:11px;border:none;background:var(--accent);color:#fff;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 10px 24px -10px var(--accent);transition:transform .14s,background .14s;}
        .ps-primary-btn:hover{background:var(--accent-hover);transform:translateY(-1px);}
        .ps-primary-btn svg{width:15px;height:15px;}

        /* ── Responsive ────────────────────────────────────────────────── */
        @media (max-width:768px){
            .ps-sidebar{position:absolute;left:0;top:0;bottom:0;z-index:60;transform:translateX(-105%);transition:transform .22s cubic-bezier(.22,.61,.36,1);box-shadow:0 0 60px rgba(0,0,0,.6);}
            .ps-sidebar.open{transform:none;}
            .ps-menu-btn{display:grid;}
            .ps-topbar{padding:9px 12px;gap:9px;}
            .ps-title{font-size:15px;max-width:44vw;}
            .ps-subtitle{display:none;}
            .ps-toolbar-controls{gap:6px;}
            #ps-select-btn span{display:none;}
            #ps-select-btn{padding:0 9px;}
            .ps-search{flex:1 1 100%;max-width:none;order:-1;}
            .ps-search input{font-size:16px;}
            .ps-status-pill{display:none;}
            .ps-grid{padding:10px 10px 92px;gap:4px;}
            .ps-tile{border-radius:9px;}
            .ps-tile-info{opacity:1;transform:none;}
            .ps-tile-shade{opacity:.55;}
            .ps-fav{opacity:1;}
            .ps-actionbar{left:10px;right:10px;transform:none;bottom:12px;flex-wrap:wrap;justify-content:center;}
            .ps-act-count{width:100%;text-align:center;padding:2px 0 4px;}
            .ps-lb-topbar{flex-wrap:wrap;row-gap:6px;padding:10px;}
            .ps-lb-actions{gap:3px;}
            .ps-lb-btn{width:32px;height:32px;}
            .ps-lb-name{order:3;width:100%;}
            #ps-lb-media{padding:4px 8px;}
            .ps-lb-nav{display:none !important;}
            .ps-cal-card{margin:10px 10px 4px;padding:10px;}
            .ps-cal-day,.ps-cal-empty{min-height:56px;padding:4px;}
            .ps-cal-count{font-size:8.5px;padding:0 4px;}
            .ps-cal-quickbar{margin:2px 10px 4px;}
            .ps-faces-card{margin:10px 10px 4px;}
            .ps-faces-grid{grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:10px;padding:10px;}
            .ps-months{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));}
            .ps-hero{padding:18px;border-radius:16px;}
            .ps-hero-title{font-size:22px;}
            .ps-hero-stats{width:100%;}
            #ps-moments{padding:12px 12px 32px;gap:18px;}
        }
        @media (hover:none){
            .ps-nav-actions{opacity:1;}
            .ps-fav{opacity:1;}
            .ps-tile-info{opacity:1;transform:none;}
            .ps-tile-shade{opacity:.5;}
        }`;
    document.head.appendChild(st);
}

export { _ensureStyles };
