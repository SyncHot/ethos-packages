// T-ED — Code Editor (VS Code Dark+ workbench)
//
// Two modes:
//  • Single file — opened via the Files app or the desktop: breadcrumbs,
//    editor, status bar. No sidebar.
//  • Project — opened via "Open Folder": VS Code workbench with activity bar
//    (Explorer / Search / Source Control), a dynamic sidebar, a tabbed editor
//    with breadcrumbs, a bottom panel (split terminals, Output, Problems) and a
//    blue status bar. Source Control shows staged + unstaged changes, a commit
//    box, pull/push, recent history, and the open editor gets inline git diff
//    gutter markers (green = added line, red = deleted line).
//
// CodeMirror 5 + xterm.js are vendored under /static/vendor/ and loaded by the
// core shell's index.html (ethos-nas frontend) — not from a CDN.

// ── Native-module shim ────────────────────────────────────────────────────────
// The module is loaded as a blob, so shell services arrive through `ctx`.
let _ctx = null;

const _windowId = () => `pkg-${_ctx.pkg.id}`;

// ── Extracted submodules (#218, P3-04c; #220–#224, P3-04d-1…5) ──────────────
// tabs.js (tab strip, breadcrumbs, tree reveal), find.js (editor mount,
// find/replace, multi-cursor, save/save-as), terminal.js (bottom panel),
// shell-menus.js / shell-palette.js (tree menu, menu bar, settings, Help
// modals, Quick Open / command palette), editor-status.js / scm.js /
// scm-git.js (#223) and project-shell.js / side-views.js (#224 — the entry +
// single-file/workbench rendering and the tree/search/outline side views) were
// extracted from this file. The entry is imported as a blob module, so they
// cannot be imported statically: render() fetches them through the package UI
// asset endpoint and instantiates them with the shared host object `_host`.
// #222: bindings whose only app.js call sites moved out with the module
// extractions were dropped — the functions stay on `_host` for the sibling
// modules that still use them. #224 drops the rest: app.js keeps only the
// entry plumbing, so just these bindings remain (the window-close guard and
// render() are the only app.js call sites left).
let _renderEditor, _openEditorForPath, _askUnsavedChanges, _termStates,
    _disposeTermState;

const _host = {};
let _submodulesPromise = null;

async function _loadSubmodule(name) {
    const res = await apiFetch(`/api/packages/${encodeURIComponent(_ctx.pkg.id)}/ui/frontend/${name}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading frontend/${name}`);
    const source = await res.text();
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
        return await import(/* webpackIgnore: true */ url);
    } finally {
        URL.revokeObjectURL(url);
    }
}

function _initSubmodules() {
    if (!_submodulesPromise) {
        _submodulesPromise = (async () => {
            Object.assign(_host, {
                _states, _editorSettings, _el, _frag, apiFetch, addNotification,
                formatBytes, escapeHtml, showFormModal, showConfirmModal, promptModal,
                _nameOf, _fileIconEl,
                _decodeBuffer, _detectMode, _releaseEditorState, _persistSettings,
                // project-shell.js / side-views.js (#224): the shell/single-file
                // rendering and the side views moved out and join the host from
                // their factories; these app.js-owned symbols they (and the
                // sibling modules) destructure stay here — same pattern as
                // TERM_* (#220) / SCM_POLL_MS (#223).
                LANG_BY_EXT, IMAGE_EXTS, SIDEBAR_WIDTH_KEY, SIDEBAR_MIN_W,
                openWindows, _windowId, focusWindow, _parkPanel, _teardownProject,
                // scm.js (#223): the SCM poll interval stays in app.js (the
                // move region did not include the constants section) and joins
                // the host from here — same pattern as TERM_* (#220).
                SCM_POLL_MS,
                BINARY_SNIFF_BYTES, MAX_EDIT_SIZE, MAX_VIEW_SIZE, TAB_SPACES,
                WRAP_STORAGE_KEY,
                // shell-menus.js / shell-palette.js (#221): settings defaults
                // and the file pickers the menu bar calls directly. The
                // welcome/project/tree helpers moved to project-shell.js /
                // side-views.js (#224) and join the host from there.
                DEFAULT_SETTINGS, pickFile, pickFolder,
                // terminal.js (#220): log access, ws/terminal-target helpers,
                // shell-dispose helper and the terminal geometry constants
                // (they stay in app.js — the move region 3923–4505 did not
                // include them). `_termFlushPendingCommand` moved to terminal.js
                // (#222) and joins the host from there; `_eventRow` moved
                // to shell-menus.js (#221) and joins the host from there.
                fetchLogs, _shellOnDispose, connectWs, resolveDefaultTerminalTarget,
                TERM_HEIGHT_KEY, TERM_MIN_H, TERM_DEFAULT_H, TERM_MAX_SPLITS, TERM_TARGET_KEY,
            });
            // chat.js (#222): `_ctx` is reassigned on every render() call (one
            // editor window per render), so the host exposes a live getter —
            // chat.js forwards its reads through it instead of destructuring a
            // stale copy.
            Object.defineProperty(_host, '_ctx', { get: () => _ctx, configurable: true });
            const [sideViewsMod, projectShellMod, statusMod, scmMod, scmGitMod,
                   termMod, menusMod, paletteMod, tabsMod, findMod, chatSetMod,
                   chatMod] = await Promise.all([
                _loadSubmodule('side-views.js'), _loadSubmodule('project-shell.js'),
                _loadSubmodule('editor-status.js'), _loadSubmodule('scm.js'),
                _loadSubmodule('scm-git.js'),
                _loadSubmodule('terminal.js'), _loadSubmodule('shell-menus.js'),
                _loadSubmodule('shell-palette.js'), _loadSubmodule('tabs.js'),
                _loadSubmodule('find.js'), _loadSubmodule('chat-settings.js'),
                _loadSubmodule('chat.js'),
            ]);
            // side-views.js / project-shell.js first (#224): editor-status.js
            // destructures _showLanguageMenu and tabs/find/shell-menus
            // destructure the tree/side-view and welcome/project symbols at
            // factory-creation time, so they must already be on the host. The
            // two modules only destructure app.js-owned symbols (side-views)
            // plus each other (project-shell); everything from the later
            // modules resolves lazily through H at call time.
            Object.assign(_host, sideViewsMod.createSideViewsModule(_host));
            Object.assign(_host, projectShellMod.createProjectShellModule(_host));
            // editor-status.js / scm.js / scm-git.js next (#223): tabs.js and
            // find.js destructure _updateStatusBar, _updateStatusBarCursor,
            // _applyDiffMarkers, _askFileConflict and _refreshGit from the host
            // at factory-creation time, so those symbols must already be on it.
            // The three SCM modules are created before terminal/menus/tabs/find;
            // their own references to later modules (_openTab, _loadTab, _save,
            // _reloadEditor, _showTreeMenu, _showIndentMenu, _indentLabel and
            // the scm-git entry points) resolve lazily through H at call time.
            Object.assign(_host, statusMod.createEditorStatusModule(_host));
            Object.assign(_host, scmMod.createScmModule(_host));
            Object.assign(_host, scmGitMod.createScmGitModule(_host));
            // terminal.js next: its symbols join the host before the tabs/find
            // factories destructure it (#220). shell-menus.js follows: it
            // destructures the terminal state directly and must land on the
            // host before tabs.js/find.js destructure _showTreeMenu /
            // _askUnsavedChanges (#221); shell-palette.js then, then
            // tabs/find. chat-settings.js joins before chat.js so the dock's
            // provider/settings symbols are already on the host when the chat
            // module is created (#222).
            Object.assign(_host, termMod.createTerminalModule(_host));
            Object.assign(_host, menusMod.createShellMenusModule(_host));
            Object.assign(_host, paletteMod.createShellPaletteModule(_host));
            Object.assign(_host, tabsMod.createTabsModule(_host));
            Object.assign(_host, findMod.createFindModule(_host));
            Object.assign(_host, chatSetMod.createChatSettingsModule(_host));
            Object.assign(_host, chatMod.createChatModule(_host));
            // #224: only the entry plumbing and the window-close guard call
            // into the submodules from this file now — everything else stays
            // on `_host` for the sibling modules.
            ({ _renderEditor, _openEditorForPath, _askUnsavedChanges,
               _termStates, _disposeTermState } = _host);
        })();
    }
    return _submodulesPromise;
}

// ── Stylesheet (this module owns it; the core copy is legacy) ────────────────
// The window is styled by this text, injected once per page. Keeping it here
// makes the package self-contained: a host that does not ship the legacy
// `.ed-*` rules in index.html still renders the workbench correctly.
const _EDITOR_CSS = "        /* ── Code Editor App (VS Code look & feel, light + dark) ─────────── */\n        /* Theme contract: .github/skills/package-theme — own --ed-* tokens,\n           light base palette, `:root.dark` overrides, color-scheme in both. */\n        /* ── Theme tokens (package-theme contract, ethos-packages#140) ─────\n           Light is the base palette; `:root.dark` overrides it. The selector\n           list also covers the body-mounted overlay roots (dropdown menu, tree\n           menu, quick open / command palette, unsaved dialog): they are\n           appended to <body>, outside `.ed-shell`, so they carry the same\n           block or their var() references would not resolve. */\n        .ed-shell, .ed-menu, .ed-tree-menu, .ed-quickopen, .ed-unsaved-overlay {\n            color-scheme: light;\n            --ed-editor:#ffffff; --ed-sidebar:#f3f3f3; --ed-activitybar:#ececec;\n            --ed-panel:#ffffff; --ed-statusbar:#007acc; --ed-tabbar:#f3f3f3;\n            --ed-tab-inactive:#ececec; --ed-menubar:#ececec; --ed-menu-bg:#ffffff;\n            --ed-modal-bg:#ffffff; --ed-input:#ffffff;\n            --ed-text:#333333; --ed-text-dim:#5b6472; --ed-text-bright:#111827;\n            --ed-editor-text:#1f2430; --ed-hint-hover:#4b5563;\n            --ed-border:rgba(0,0,0,.12); --ed-border-strong:rgba(0,0,0,.15);\n            --ed-hover:rgba(0,0,0,.06); --ed-hover-strong:rgba(0,0,0,.10);\n            --ed-active:#dbeafe; --ed-focus:#007fd4; --ed-accent-soft:rgba(0,122,204,.18);\n            --ed-subtle:rgba(0,0,0,.03); --ed-subtle-2:rgba(0,0,0,.05);\n            --ed-overlay:rgba(0,0,0,.45);\n            --ed-shadow-menu:0 6px 18px rgba(15,23,42,.18);\n            --ed-shadow-box:0 24px 64px rgba(15,23,42,.22);\n            --ed-btn:#0e639c; --ed-btn-hover:#1177bb; --ed-on-accent:#ffffff;\n            --ed-on-accent-dim:rgba(255,255,255,.8); --ed-sb-hover:rgba(255,255,255,.14);\n            --ed-btn-danger:#a1260d;\n            --ed-error:#cd3131; --ed-error-soft:rgba(244,135,113,.10);\n            --ed-warn:#7a6200; --ed-warn-soft:rgba(204,167,0,.12); --ed-warn-border:rgba(204,167,0,.3);\n            --ed-ok:#1a7f6b;\n            --ed-git-mod:#b45309; --ed-git-add:#1a7f37; --ed-git-del:#cf222e;\n            --ed-diff-add:rgba(46,160,67,.15); --ed-diff-del:rgba(248,81,73,.15);\n            --ed-diff-gutter-add:#2ea043; --ed-diff-gutter-del:#d1242f;\n            --ed-dir-icon:#a16207; --ed-link:#0550ae;\n            --ed-tab-border:rgba(0,0,0,.12); --ed-linenumber:#8a8f98; --ed-cursor:#1f2430;\n            --ed-activeline:rgba(0,0,0,.04); --ed-selection:#b3d4fc; --ed-matchbracket:#0b6e99;\n            --ed-panebar:rgba(236,236,236,.92); --ed-img-bg:rgba(128,128,128,.08);\n            --ed-flash:rgba(0,122,204,.45);\n            --ed-user-turn-bg:rgba(0,122,204,.08); --ed-user-turn-border:rgba(0,122,204,.28);\n            --ed-chip-bg:rgba(0,122,204,.10); --ed-chip-border:rgba(0,122,204,.35);\n            --ed-codeblock-bg:#f6f8fa;\n            --ed-syntax-comment:#008000; --ed-syntax-string:#a31515; --ed-syntax-number:#098658;\n            --ed-syntax-keyword:#0000ff; --ed-syntax-builtin:#267f99; --ed-syntax-variable:#001080;\n            --ed-syntax-function:#795e26; --ed-syntax-plain:#1f2430; --ed-syntax-bracket:#af00db;\n            --ed-syntax-error:#cd3131;\n            --ed-font-ui:\"Segoe UI\",system-ui,-apple-system,\"Helvetica Neue\",sans-serif;\n            --ed-font-mono:\"Cascadia Code\",\"JetBrains Mono\",Consolas,Menlo,\"Courier New\",monospace;\n        }\n        :root.dark .ed-shell, :root.dark .ed-menu, :root.dark .ed-tree-menu, :root.dark .ed-quickopen, :root.dark .ed-unsaved-overlay {\n            color-scheme: dark;\n            --ed-editor:#1e1e1e; --ed-sidebar:#252526; --ed-activitybar:#333333;\n            --ed-panel:#1e1e1e; --ed-statusbar:#007acc; --ed-tabbar:#252526;\n            --ed-tab-inactive:#2d2d2d; --ed-menubar:#3c3c3c; --ed-menu-bg:#2d2d2d;\n            --ed-modal-bg:#252526; --ed-input:#3c3c3c;\n            --ed-text:#cccccc; --ed-text-dim:#919191; --ed-text-bright:#ffffff;\n            --ed-editor-text:#d4d4d4; --ed-hint-hover:#b9b9b9;\n            --ed-border:rgba(128,128,128,.25); --ed-border-strong:rgba(128,128,128,.35);\n            --ed-hover:rgba(90,93,94,.35); --ed-hover-strong:rgba(255,255,255,.18);\n            --ed-active:#04395e; --ed-focus:#007fd4; --ed-accent-soft:rgba(0,122,204,.18);\n            --ed-subtle:rgba(255,255,255,.03); --ed-subtle-2:rgba(255,255,255,.07);\n            --ed-overlay:rgba(0,0,0,.45);\n            --ed-shadow-menu:0 4px 14px rgba(0,0,0,.5);\n            --ed-shadow-box:0 24px 64px rgba(0,0,0,.55);\n            --ed-btn:#0e639c; --ed-btn-hover:#1177bb; --ed-on-accent:#ffffff;\n            --ed-on-accent-dim:rgba(255,255,255,.8); --ed-sb-hover:rgba(255,255,255,.14);\n            --ed-btn-danger:#a1260d;\n            --ed-error:#f48771; --ed-error-soft:rgba(244,135,113,.10);\n            --ed-warn:#cca700; --ed-warn-soft:rgba(204,167,0,.12); --ed-warn-border:rgba(204,167,0,.3);\n            --ed-ok:#4ec9b0;\n            --ed-git-mod:#e2c089; --ed-git-add:#81b88b; --ed-git-del:#e06c75;\n            --ed-diff-add:rgba(60,151,105,.22); --ed-diff-del:rgba(245,120,120,.25);\n            --ed-diff-gutter-add:#357a3f; --ed-diff-gutter-del:#5a1d1d;\n            --ed-dir-icon:#dcb67a; --ed-link:#4daafc;\n            --ed-tab-border:rgba(0,0,0,.35); --ed-linenumber:#858585; --ed-cursor:#aeafad;\n            --ed-activeline:rgba(255,255,255,.045); --ed-selection:#264f78; --ed-matchbracket:#ffd700;\n            --ed-panebar:rgba(37,37,38,.92); --ed-img-bg:rgba(128,128,128,.08);\n            --ed-flash:rgba(0,122,204,.45);\n            --ed-user-turn-bg:rgba(0,122,204,.12); --ed-user-turn-border:rgba(0,122,204,.28);\n            --ed-chip-bg:rgba(0,122,204,.16); --ed-chip-border:rgba(0,122,204,.5);\n            --ed-codeblock-bg:#1b1b1b;\n            --ed-syntax-comment:#6a9955; --ed-syntax-string:#ce9178; --ed-syntax-number:#b5cea8;\n            --ed-syntax-keyword:#569cd6; --ed-syntax-builtin:#4ec9b0; --ed-syntax-variable:#9cdcfe;\n            --ed-syntax-function:#dcdcaa; --ed-syntax-plain:#d4d4d4; --ed-syntax-bracket:#ff00ff;\n            --ed-syntax-error:#f44747;\n            --ed-font-ui:\"Segoe UI\",system-ui,-apple-system,\"Helvetica Neue\",sans-serif;\n            --ed-font-mono:\"Cascadia Code\",\"JetBrains Mono\",Consolas,Menlo,\"Courier New\",monospace;\n        }\n        /* Typed keyboard focus ring (#189): --ed-focus is defined in both theme blocks (same value), so the ring renders in light and dark alike. The selector list mirrors the token block: body-mounted overlay roots included. */\n        .ed-shell :focus-visible, .ed-menu :focus-visible, .ed-tree-menu :focus-visible, .ed-quickopen :focus-visible, .ed-unsaved-overlay :focus-visible { outline:2px solid var(--ed-focus); outline-offset:2px; }\n        .ed-shell {\n            display:flex; flex-direction:column; height:100%; min-height:0;\n            background:var(--ed-editor);\n            font-family:var(--ed-font-ui);\n        }\n        .ed-content { flex:1; min-height:0; display:flex; flex-direction:column; }\n        .ed-root { flex:1; min-height:0; display:flex; flex-direction:column; background:var(--ed-editor); container-type:inline-size; container-name:ed-window; }\n\n        /* ── Menu bar (File / Edit / View / Terminal / Help) ────────────── */\n        .ed-menubar {\n            flex:none; height:27px; display:flex; align-items:center; gap:1px;\n            background:var(--ed-menubar); border-bottom:1px solid var(--ed-border);\n            padding:0 4px; font-family:var(--ed-font-ui);\n        }\n        .ed-menu-btn {\n            border:none; background:none; color:var(--ed-text); font-size:12.5px;\n            font-family:var(--ed-font-ui); padding:4px 8px; cursor:pointer; border-radius:3px;\n        }\n        .ed-menu-btn:hover, .ed-menu-btn.open { background:var(--ed-hover); color:var(--ed-text-bright); }\n        .ed-menu {\n            position:fixed; min-width:240px; max-height:70vh; overflow-y:auto;\n            background:var(--ed-menu-bg); border:1px solid var(--ed-border);\n            box-shadow:var(--ed-shadow-menu); padding:4px 0; z-index:990;\n        }\n        .ed-menu-item {\n            display:flex; align-items:center; justify-content:space-between; gap:28px;\n            padding:5px 16px 5px 20px; font-size:12.5px; color:var(--ed-text);\n            cursor:pointer; white-space:nowrap; font-family:var(--ed-font-ui);\n        }\n        .ed-menu-item:hover, .ed-menu-item.hl { background:var(--ed-active); color:var(--ed-text-bright); }\n        .ed-menu-item[disabled] { color:var(--ed-text-dim); opacity:.55; cursor:default; }\n        .ed-menu-item[disabled]:hover, .ed-menu-item[disabled].hl { background:none; color:var(--ed-text-dim); }\n        .ed-menu-hint { color:var(--ed-text-dim); font-size:11px; }\n        .ed-menu-item:hover .ed-menu-hint, .ed-menu-item.hl .ed-menu-hint { color:var(--ed-hint-hover); }\n\n        /* In-file find / replace widget (Ctrl+F, Ctrl+Shift+F) */\n        .ed-findbar {\n            position:absolute; top:6px; right:12px; z-index:40;\n            display:flex; align-items:center; gap:6px; flex-wrap:wrap;\n            background:var(--ed-sidebar); border:1px solid var(--ed-border-strong); border-radius:4px;\n            box-shadow:var(--ed-shadow-menu); padding:5px 8px;\n            font-family:var(--ed-font-ui); max-width:calc(100% - 24px);\n        }\n        .ed-findbar[hidden] { display:none; }\n        .ed-findbar-input {\n            background:var(--ed-input); border:1px solid transparent; border-radius:3px;\n            color:var(--ed-text); font-size:12px; padding:3px 8px; width:180px; outline:none;\n        }\n        .ed-findbar-input:focus { border-color:var(--ed-focus); }\n        .ed-findbar-count { color:var(--ed-text-dim); font-size:11px; min-width:44px; text-align:center; }\n        .ed-findbar-opt { font-size:12px; color:var(--ed-text-dim); cursor:pointer; user-select:none; }\n        .ed-findbar-opt.on { color:var(--ed-text-bright); }\n        .ed-findbar-replace-row { width:100%; display:flex; align-items:center; gap:6px; margin-top:2px; }\n        .ed-findbar-replace-row[hidden] { display:none; }\n        .ed-findbar-row { display:flex; align-items:center; gap:4px; width:100%; }\n        .ed-findbar .ed-tb-btn[data-find] { min-width:22px; text-align:center; }\n        .ed-findbar .ed-findbar-opt {\n            border:1px solid transparent; background:none; border-radius:3px;\n            padding:2px 5px; color:var(--ed-text-dim); cursor:pointer;\n            font-size:11px; font-weight:600; font-family:var(--ed-font-ui); line-height:1.2;\n        }\n        .ed-findbar .ed-findbar-opt:hover { background:var(--ed-hover); color:var(--ed-text); }\n        .ed-findbar .ed-findbar-opt.on {\n            color:var(--ed-text-bright); border-color:var(--ed-focus);\n            background:var(--ed-accent-soft);\n        }\n        .ed-findbar-count.bad { color:var(--ed-error); }\n        .ed-crumb-actions .ed-tb-btn {\n            border:1px solid var(--ed-border); border-radius:3px; padding:1px 8px;\n            color:var(--ed-text); background:var(--ed-subtle);\n        }\n        .ed-crumb-actions .ed-tb-btn:hover { background:var(--ed-hover); color:var(--ed-text-bright); }\n        .ed-editors-empty-keys {\n            display:flex; flex-wrap:wrap; gap:14px; margin-top:14px;\n            font-size:11.5px; color:var(--ed-text-dim);\n        }\n        .ed-editors-empty-keys kbd {\n            background:var(--ed-input); border:1px solid var(--ed-border); border-bottom-width:2px;\n            border-radius:3px; padding:1px 6px; margin-right:5px;\n            font-family:var(--ed-font-mono); font-size:10.5px; color:var(--ed-text);\n        }\n        .ed-menu-sep { height:1px; background:var(--ed-border); margin:4px 10px; }\n        .ed-kbd-table { display:flex; flex-direction:column; gap:7px; min-width:320px; }\n        .ed-kbd-row { display:flex; align-items:center; justify-content:space-between; gap:24px; font-size:13px; color:var(--ed-text); }\n        .ed-kbd-row kbd {\n            background:var(--ed-input); border:1px solid var(--ed-border); border-bottom-width:2px;\n            border-radius:3px; padding:2px 7px; font-size:11.5px; font-family:var(--ed-font-mono);\n            color:var(--ed-text-bright); white-space:nowrap;\n        }\n        .ed-about { display:flex; flex-direction:column; gap:10px; min-width:340px; }\n        .ed-about-name { font-size:16px; font-weight:700; color:var(--ed-text-bright); }\n        .ed-about-desc { font-size:13px; line-height:1.55; color:var(--ed-text); }\n\n        /* ── Workbench: activity bar + sidebar + editor column ───────────── */\n        .ed-workbench { flex:1; display:flex; min-height:0; position:relative; }\n        .ed-activitybar {\n            width:48px; flex:none; background:var(--ed-activitybar);\n            display:flex; flex-direction:column; align-items:center; padding-top:2px;\n        }\n        .ed-ab-item {\n            position:relative; width:48px; height:44px; border:none; background:none;\n            color:var(--ed-text-dim); cursor:pointer; display:flex; align-items:center; justify-content:center;\n            border-left:2px solid transparent;\n        }\n        .ed-ab-item svg { width:24px; height:24px; fill:currentColor; }\n        .ed-ab-item:hover { color:var(--ed-text-bright); }\n        .ed-ab-item.active { color:var(--ed-text-bright); border-left-color:var(--ed-text-bright); }\n        .ed-ab-badge {\n            position:absolute; right:5px; bottom:4px; min-width:15px; height:15px; padding:0 3px;\n            border-radius:8px; background:var(--ed-focus); color:var(--ed-on-accent); font-size:9.5px; font-weight:600;\n            display:flex; align-items:center; justify-content:center;\n        }\n        .ed-sidebar {\n            width:264px; flex:none; background:var(--ed-sidebar);\n            border-right:1px solid var(--ed-border); display:flex; flex-direction:column; min-height:0;\n        }\n        .ed-sidebar.collapsed { display:none; }\n        .ed-side-resize { flex:none; width:4px; cursor:col-resize; z-index:2; background:transparent; }\n        .ed-side-resize:hover, .ed-side-resize.active { background:var(--ed-focus); }\n        .ed-sidebar.collapsed + .ed-side-resize { display:none; }\n        body.ed-side-dragging, body.ed-side-dragging * { cursor:col-resize !important; user-select:none !important; }\n        .ed-side-view { flex:1; min-height:0; display:flex; flex-direction:column; }\n        .ed-side-view[hidden] { display:none; }\n        .ed-side-header {\n            flex:none; height:32px; display:flex; align-items:center; justify-content:space-between;\n            padding:0 14px 0 18px; font-size:11px; letter-spacing:.08em; color:var(--ed-text-dim);\n        }\n        .ed-side-empty {\n            flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center;\n            gap:8px; padding:20px; text-align:center; color:var(--ed-text-dim); font-size:12.5px; line-height:1.5;\n        }\n        .ed-side-empty-icon { font-size:28px; opacity:.6; }\n\n        /* Explorer */\n        .ed-explorer-section {\n            flex:none; display:flex; align-items:center; gap:4px;\n            padding:3px 8px 3px 14px; font-size:11px; font-weight:700; letter-spacing:.05em;\n        }\n        .ed-explorer-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n        .ed-explorer-actions { margin-left:auto; display:flex; gap:2px; }\n        .ed-tree { flex:1; min-height:0; overflow-y:auto; padding:2px 0; font-size:13px; }\n        .ed-tree-row {\n            display:flex; align-items:center; gap:5px; padding:3px 10px 3px 14px;\n            cursor:pointer; white-space:nowrap; color:var(--ed-text); user-select:none;\n        }\n        .ed-tree-row:hover { background:var(--ed-hover); }\n        .ed-tree-row.selected { background:var(--ed-active); }\n        .ed-tree-caret { flex:none; width:12px; font-size:9px; color:var(--ed-text-dim); text-align:center; }\n        .ed-tree-kids .ed-tree-row { padding-left:30px; }\n        .ed-tree-kids .ed-tree-kids .ed-tree-row { padding-left:46px; }\n        .ed-tree-kids .ed-tree-kids .ed-tree-kids .ed-tree-row { padding-left:62px; }\n        .ed-tree-icon {\n            flex:none; width:16px; height:16px; display:flex; align-items:center; justify-content:center;\n            color:var(--ed-text-dim);\n        }\n        .ed-tree-icon.dir { color:var(--ed-dir-icon); }\n        .ed-tree-icon svg { width:14px; height:14px; fill:currentColor; }\n        .ed-file-badge {\n            flex:none; width:16px; height:16px; border-radius:3px;\n            display:flex; align-items:center; justify-content:center;\n            color:var(--ed-on-accent); font-size:7px; font-weight:800; letter-spacing:-.02em;\n            font-family:var(--ed-font-ui); line-height:1; user-select:none;\n        }\n        .ed-tab .ed-file-badge, .ed-search-row .ed-file-badge,\n        .ed-search-file .ed-file-badge, .ed-quickopen-row .ed-file-badge {\n            width:14px; height:14px; font-size:6.5px; border-radius:2px;\n        }\n        .ed-explorer-section { cursor:pointer; }\n        .ed-explorer-section:hover { background:var(--ed-hover); }\n        .ed-explorer-actions .ed-icon-btn { padding:2px 4px; }\n        .ed-explorer-actions .ed-icon-btn svg { width:15px; height:15px; fill:currentColor; display:block; }\n        .ed-tree-name { overflow:hidden; text-overflow:ellipsis; }\n        .ed-tree-empty, .ed-tree-error { padding:8px 16px; font-size:12px; color:var(--ed-text-dim); }\n\n        /* Search view */\n        .ed-search-wrap { flex:none; padding:0 10px 8px; }\n        .ed-search-input {\n            width:100%; box-sizing:border-box; background:var(--ed-input);\n            border:1px solid transparent; border-radius:2px; padding:5px 8px;\n            font-size:12.5px; color:var(--ed-text); outline:none; font-family:var(--ed-font-ui);\n        }\n        .ed-search-input:focus { border-color:var(--ed-focus); }\n        .ed-search-results { flex:1; min-height:0; overflow-y:auto; }\n        .ed-search-row {\n            display:flex; align-items:center; gap:6px; padding:3px 14px 3px 22px;\n            font-size:12.5px; color:var(--ed-text); cursor:pointer;\n        }\n        .ed-search-row:hover { background:var(--ed-hover); }\n        .ed-search-name { flex:none; max-width:45%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n        .ed-search-dir {\n            flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;\n            direction:rtl; text-align:left; color:var(--ed-text-dim); font-size:11px;\n        }\n        .ed-search-count { padding:6px 14px; font-size:11.5px; color:var(--ed-text-dim); }\n\n        /* Search — mode toggles + content matches */\n        .ed-search-opts {\n            display:flex; align-items:center; gap:6px; margin-top:6px;\n            font-size:11px; color:var(--ed-text-dim);\n        }\n        .ed-search-mode { opacity:.65; }\n        .ed-search-mode.active {\n            opacity:1; background:var(--ed-active); color:var(--ed-text-bright);\n            box-shadow:inset 0 0 0 1px var(--ed-focus);\n        }\n        .ed-search-opt { display:flex; align-items:center; gap:3px; cursor:pointer; user-select:none; }\n        .ed-search-opt input { accent-color:var(--ed-focus); margin:0; }\n        .ed-search-file {\n            display:flex; align-items:baseline; gap:6px; padding:4px 14px;\n            font-size:12.5px; color:var(--ed-text-bright); cursor:pointer;\n            background:var(--ed-subtle); border-top:1px solid var(--ed-border);\n        }\n        .ed-search-file:hover { background:var(--ed-hover); }\n        .ed-search-line {\n            display:flex; align-items:baseline; gap:8px; padding:2px 14px 2px 28px;\n            font-size:12px; font-family:var(--ed-font-mono); color:var(--ed-text);\n            cursor:pointer; white-space:nowrap; overflow:hidden;\n        }\n        .ed-search-line:hover { background:var(--ed-hover); }\n        .ed-search-ln { flex:none; width:34px; text-align:right; color:var(--ed-text-dim); font-size:11px; }\n        .ed-search-text { overflow:hidden; text-overflow:ellipsis; }\n\n        /* Inline rename / new entry input in the Explorer */\n        .ed-tree-row.ed-tree-inline { background:var(--ed-active); }\n        .ed-tree-input {\n            flex:1; min-width:0; background:var(--ed-input); color:var(--ed-text-bright);\n            border:1px solid var(--ed-focus); border-radius:2px; padding:1px 4px;\n            font-size:12.5px; font-family:var(--ed-font-ui); outline:none;\n        }\n        .ed-tree-row.ed-flash { animation:ed-flash-row .9s ease-out; }\n        @keyframes ed-flash-row {\n            0% { background:var(--ed-flash); }\n            100% { background:transparent; }\n        }\n\n        /* Quick Open overlay (Ctrl+P) */\n        .ed-quickopen {\n            position:fixed; inset:0; z-index:9998; background:var(--ed-overlay);\n            display:flex; align-items:flex-start; justify-content:center; padding-top:12vh;\n        }\n        .ed-quickopen-box {\n            width:min(620px, 92vw); max-height:60vh; display:flex; flex-direction:column;\n            background:var(--ed-sidebar); border:1px solid var(--ed-focus); border-radius:4px;\n            box-shadow:var(--ed-shadow-box); overflow:hidden;\n        }\n        .ed-quickopen-input {\n            width:100%; box-sizing:border-box; background:var(--ed-input); color:var(--ed-text-bright);\n            border:none; border-bottom:1px solid var(--ed-border); padding:10px 12px;\n            font-size:14px; font-family:var(--ed-font-ui); outline:none;\n        }\n        .ed-quickopen-list { overflow-y:auto; min-height:0; }\n        .ed-quickopen-row {\n            display:flex; align-items:baseline; gap:10px; padding:6px 12px;\n            font-size:12.5px; color:var(--ed-text); cursor:pointer;\n        }\n        .ed-quickopen-row.active, .ed-quickopen-row:hover { background:var(--ed-focus); color:var(--ed-on-accent); }\n        .ed-quickopen-name { flex:none; color:inherit; }\n        .ed-quickopen-path {\n            flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;\n            color:var(--ed-text-dim); font-size:11px;\n        }\n        .ed-quickopen-row.active .ed-quickopen-path { color:var(--ed-on-accent-dim); }\n        .ed-quickopen-empty { padding:10px 12px; font-size:12px; color:var(--ed-text-dim); }\n        .ed-quickopen-hint {\n            margin-left:auto; flex:none; font-size:11px; color:var(--ed-text-dim);\n            font-family:var(--ed-font-mono);\n        }\n        .ed-quickopen-row.active .ed-quickopen-hint { color:var(--ed-on-accent-dim); }\n\n        /* Outline view */\n        .ed-outline { flex:1; min-height:0; overflow-y:auto; padding:4px 0; }\n        .ed-outline-row {\n            display:flex; align-items:center; gap:6px; padding:3px 12px;\n            font-size:12.5px; color:var(--ed-text); cursor:pointer;\n            white-space:nowrap; user-select:none;\n        }\n        .ed-outline-row:hover { background:var(--ed-hover); }\n        .ed-outline-kind {\n            flex:none; width:16px; height:16px; border-radius:3px;\n            display:flex; align-items:center; justify-content:center;\n            font-size:10px; font-weight:700; font-family:var(--ed-font-mono);\n            background:var(--ed-subtle-2); color:var(--ed-text-dim);\n        }\n        .ed-outline-kind.k-function, .ed-outline-kind.k-method { color:var(--ed-syntax-function); }\n        .ed-outline-kind.k-class { color:var(--ed-syntax-builtin); }\n        .ed-outline-kind.k-type { color:var(--ed-syntax-builtin); }\n        .ed-outline-kind.k-heading { color:var(--ed-syntax-keyword); }\n        .ed-outline-kind.k-property { color:var(--ed-syntax-variable); }\n        .ed-outline-name { overflow:hidden; text-overflow:ellipsis; }\n        .ed-outline-empty { padding:12px 16px; font-size:12px; color:var(--ed-text-dim); }\n\n        /* Markdown preview */\n        .ed-md-preview {\n            position:absolute; inset:0; overflow:auto; background:var(--ed-editor);\n            color:var(--ed-text); padding:18px 28px 60px; z-index:2;\n        }\n        .ed-md-body { max-width:900px; margin:0 auto; font-size:14px; line-height:1.65; }\n        .ed-md-body h1, .ed-md-body h2, .ed-md-body h3,\n        .ed-md-body h4, .ed-md-body h5, .ed-md-body h6 {\n            color:var(--ed-text-bright); margin:1.2em 0 .5em; line-height:1.25;\n        }\n        .ed-md-body h1 { font-size:1.9em; border-bottom:1px solid var(--ed-border); padding-bottom:.3em; }\n        .ed-md-body h2 { font-size:1.45em; border-bottom:1px solid var(--ed-border); padding-bottom:.25em; }\n        .ed-md-body a { color:var(--ed-link); }\n        .ed-md-body code {\n            background:var(--ed-subtle-2); padding:1px 5px; border-radius:3px;\n            font-family:var(--ed-font-mono); font-size:.92em;\n        }\n        .ed-md-body pre {\n            background:var(--ed-sidebar); border:1px solid var(--ed-border); border-radius:4px;\n            padding:12px 14px; overflow-x:auto;\n        }\n        .ed-md-body pre code { background:none; padding:0; }\n        .ed-md-body blockquote {\n            margin:.8em 0; padding:.2em 0 .2em 14px; border-left:3px solid var(--ed-focus);\n            color:var(--ed-text-dim);\n        }\n        .ed-md-body table { border-collapse:collapse; margin:.8em 0; }\n        .ed-md-body th, .ed-md-body td { border:1px solid var(--ed-border); padding:6px 10px; }\n        .ed-md-body img { max-width:100%; }\n        .ed-md-body hr { border:none; border-top:1px solid var(--ed-border); margin:1.4em 0; }\n\n        /* CodeMirror search / jump dialogs (Ctrl+F / Ctrl+H / Ctrl+G) */\n        .ed-cm .CodeMirror-dialog {\n            background:var(--ed-sidebar); color:var(--ed-text-bright); border-bottom:1px solid var(--ed-border);\n            font-family:var(--ed-font-ui); font-size:12.5px; padding:4px 8px;\n        }\n        .ed-cm .CodeMirror-dialog-top { border-top:1px solid var(--ed-border); border-bottom:none; }\n        .ed-cm .CodeMirror-dialog input {\n            background:var(--ed-input); color:var(--ed-text-bright); border:1px solid var(--ed-focus);\n            border-radius:2px; padding:2px 6px; font-family:var(--ed-font-mono); font-size:12.5px;\n            outline:none;\n        }\n        .ed-cm .CodeMirror-dialog button {\n            background:var(--ed-btn); color:var(--ed-on-accent); border:none; border-radius:2px;\n            padding:3px 8px; font-size:12px; cursor:pointer; margin-left:4px;\n        }\n        .ed-cm .CodeMirror-search-hint { color:var(--ed-text-dim); }\n        .ed-cm .CodeMirror-search-field { width:220px; }\n\n        /* Source Control view */\n        .ed-scm-commit { flex:none; padding:0 10px 8px; display:flex; flex-direction:column; gap:6px; }\n        .ed-scm-amend { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--ed-text-dim); cursor:pointer; user-select:none; font-family:var(--ed-font-ui); }\n        .ed-scm-amend input { accent-color:var(--ed-focus); margin:0; }\n        .ed-scm-amend input:disabled { opacity:.5; cursor:default; }\n        .ed-scm-msg {\n            width:100%; box-sizing:border-box; background:var(--ed-input);\n            border:1px solid transparent; border-radius:2px; padding:6px 8px;\n            font-size:12.5px; color:var(--ed-text); outline:none; font-family:var(--ed-font-ui);\n            resize:none; line-height:1.4;\n        }\n        .ed-scm-msg:focus { border-color:var(--ed-focus); }\n        .ed-scm-commit-btn {\n            display:flex; align-items:center; justify-content:center; gap:6px;\n            background:var(--ed-btn); border:none; border-radius:2px; color:var(--ed-on-accent);\n            font-size:12.5px; padding:6px 10px; cursor:pointer; font-family:var(--ed-font-ui);\n        }\n        .ed-scm-commit-btn:hover { background:var(--ed-btn-hover); }\n        .ed-scm-commit-btn:disabled { opacity:.5; cursor:default; }\n        .ed-scm-body { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; }\n        .ed-scm-section {\n            flex:none; display:flex; align-items:center; gap:6px;\n            padding:7px 14px 3px; font-size:11px; font-weight:700; letter-spacing:.05em;\n        }\n        .ed-scm-count { color:var(--ed-text-dim); font-weight:400; }\n        .ed-scm-files { flex:none; }\n        .ed-scm-file {\n            display:flex; align-items:center; gap:6px; padding:3px 14px 3px 26px;\n            font-size:12.5px; color:var(--ed-text); cursor:pointer;\n        }\n        .ed-scm-file:hover { background:var(--ed-hover); }\n        .ed-scm-file.selected { background:var(--ed-active); }\n        .ed-scm-letter {\n            flex:none; width:14px; text-align:center; font-size:11px; font-weight:700;\n            font-family:var(--ed-font-mono);\n        }\n        .ed-scm-letter.M, .ed-scm-letter.R { color:var(--ed-git-mod); }\n        .ed-scm-letter.A, .ed-scm-letter.U { color:var(--ed-git-add); }\n        .ed-scm-letter.D, .ed-scm-letter.C { color:var(--ed-git-del); }\n        .ed-scm-path { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n        .ed-scm-dir { color:var(--ed-text-dim); }\n        .ed-scm-file-actions { display:none; gap:2px; }\n        .ed-scm-file:hover .ed-scm-file-actions { display:flex; }\n        .ed-scm-history { flex:1; min-height:40px; }\n        .ed-scm-log { display:flex; flex-direction:column; gap:2px; padding:5px 14px; cursor:pointer; }\n        .ed-scm-log:hover { background:var(--ed-hover); }\n        .ed-scm-log-subject {\n            font-size:12px; color:var(--ed-text);\n            white-space:nowrap; overflow:hidden; text-overflow:ellipsis;\n        }\n        .ed-scm-log-meta { font-size:10.5px; color:var(--ed-text-dim); display:flex; gap:8px; }\n\n        /* Pro sections: BRANCHES / REMOTES / STASH */\n        .ed-scm-sec { cursor:pointer; user-select:none; }\n        .ed-scm-sec:hover { background:var(--ed-hover); }\n        .ed-scm-caret { font-size:9px; color:var(--ed-text-dim); width:10px; flex:none; }\n        .ed-scm-sec-actions { margin-left:auto; display:flex; gap:2px; }\n        .ed-scm-sec-actions .ed-tb-btn { padding:2px 5px; font-size:11px; }\n        .ed-scm-sublabel { padding:6px 14px 2px 26px; font-size:10px; font-weight:700; letter-spacing:.08em; color:var(--ed-text-dim); }\n        .ed-scm-file-current .ed-scm-file-label { color:var(--ed-git-add); }\n        .ed-scm-row-btn { font-size:11px; padding:2px 5px; opacity:0; }\n        .ed-scm-file:hover .ed-scm-row-btn { opacity:1; }\n        .ed-scm-url { font-family:var(--ed-font-mono); font-size:11.5px; color:var(--ed-text-dim); }\n        .ed-scm-stash-clear { color:var(--ed-text-dim); font-size:11.5px; font-style:italic; }\n        .ed-scm-merge-warn {\n            flex:none; display:flex; align-items:center; gap:6px; padding:6px 12px;\n            font-size:11.5px; color:var(--ed-warn); background:var(--ed-warn-soft);\n            border-bottom:1px solid var(--ed-warn-border);\n        }\n        .ed-scm-conflict { background:var(--ed-warn-soft); }\n        .ed-scm-conflict .ed-scm-file-actions { display:inline-flex; }\n\n        /* Clone / new-project form inside modals */\n        .ed-np-form { display:flex; flex-direction:column; gap:6px; }\n        .ed-np-form label { font-size:11.5px; color:var(--ed-text-dim); margin-top:4px; }\n        .ed-np-parent-row { display:flex; gap:6px; align-items:center; }\n        .ed-np-parent-row .ethos-modal-input { flex:1; min-width:0; }\n\n        /* Editor column: tabs + breadcrumbs + editor surface */\n        .ed-maincol { flex:1; min-width:0; display:flex; flex-direction:column; min-height:0; }\n        .ed-tabs {\n            flex:none; display:flex; align-items:stretch; background:var(--ed-tabbar);\n            height:34px; overflow-x:auto; overflow-y:hidden; scrollbar-width:thin;\n        }\n        .ed-tabs::-webkit-scrollbar { height:3px; }\n        .ed-tab {\n            display:flex; align-items:center; gap:6px; padding:0 8px 0 12px; min-width:0; max-width:220px;\n            background:var(--ed-tab-inactive); color:var(--ed-text-dim);\n            border-right:1px solid var(--ed-tab-border); cursor:pointer; font-size:12.5px;\n            position:relative; flex:none;\n        }\n        .ed-tab:hover { color:var(--ed-text); }\n        .ed-tab.active { background:var(--ed-editor); color:var(--ed-text-bright); }\n        .ed-tab.active::before { content:''; position:absolute; top:0; left:0; right:0; height:2px; background:var(--ed-focus); }\n        .ed-tab-icon { flex:none; width:14px; height:14px; display:flex; align-items:center; justify-content:center; color:var(--ed-text-dim); }\n        .ed-tab-icon svg { width:13px; height:13px; fill:currentColor; }\n        .ed-tab-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n        .ed-tab-dot {\n            width:8px; height:8px; border-radius:50%; background:var(--ed-text); flex:none;\n        }\n        .ed-tab-close {\n            border:none; background:none; color:var(--ed-text-dim); font-size:14px; line-height:1;\n            padding:2px 4px; border-radius:4px; cursor:pointer; flex:none;\n        }\n        .ed-tab-close:hover { background:var(--ed-hover-strong); color:var(--ed-text-bright); }\n        .ed-tabs .ed-tab-save {\n            margin-left:auto; margin-right:8px; align-self:center; flex:none;\n            border:1px solid var(--ed-border); border-radius:3px;\n            padding:2px 9px; color:var(--ed-text); background:var(--ed-subtle);\n            font-size:11.5px;\n        }\n        .ed-tabs .ed-tab-save:hover { background:var(--ed-hover); color:var(--ed-text-bright); }\n\n        .ed-breadcrumbs {\n            flex:none; min-height:22px; display:flex; align-items:center; gap:0; padding:0 10px;\n            background:var(--ed-editor); border-bottom:1px solid var(--ed-border);\n            font-size:11.5px; color:var(--ed-text-dim); overflow:hidden; white-space:nowrap;\n        }\n        .ed-breadcrumbs[hidden] { display:none; }\n        .ed-crumb { padding:2px 4px; border-radius:3px; cursor:pointer; }\n        .ed-crumb:hover { background:var(--ed-hover); color:var(--ed-text); }\n        .ed-crumb.current { color:var(--ed-text); cursor:default; }\n        .ed-crumb-sep { margin:0 1px; opacity:.7; }\n        .ed-crumb-actions { margin-left:auto; display:flex; gap:2px; }\n\n        .ed-editors { flex:1; min-height:0; position:relative; overflow:hidden; background:var(--ed-editor); }\n        .ed-editor-pane { position:absolute; inset:0; display:flex; flex-direction:column; }\n        .ed-editor-pane[hidden] { display:none; }\n        .ed-editor-pane .ed-cm { flex:1; min-height:0; }\n        .ed-pane-loading { margin:auto; color:var(--ed-text-dim); font-size:12.5px; }\n        .ed-pane-error {\n            position:absolute; inset:0; display:flex; flex-direction:column;\n            align-items:center; justify-content:center; gap:10px;\n            text-align:center; padding:24px;\n        }\n        .ed-editors-empty {\n            position:absolute; inset:0; display:flex; flex-direction:column;\n            align-items:center; justify-content:center; gap:6px; color:var(--ed-text-dim);\n        }\n        .ed-editors-empty-icon { font-size:44px; opacity:.35; }\n        .ed-editors-empty-hint { font-size:12px; opacity:.8; }\n        .ed-main { flex:1; position:relative; min-height:0; overflow:hidden; }\n        .ed-main .ed-cm, .ed-main .ed-textarea-fb { position:absolute; inset:0; }\n\n        /* CodeMirror (VS Code Dark+) */\n        .ed-cm .CodeMirror {\n            height:100%; background:transparent; color:var(--ed-editor-text);\n            font-family:var(--ed-font-mono); font-size:13.5px; line-height:1.5;\n        }\n        .ed-cm .CodeMirror-gutters { background:transparent; border-right:1px solid var(--ed-border); width:auto; }\n        .ed-cm .CodeMirror-linenumber { color:var(--ed-linenumber); }\n        .ed-cm .CodeMirror-cursor { border-left:2px solid var(--ed-cursor); }\n        .ed-cm .CodeMirror-activeline-background { background:var(--ed-activeline); }\n        .ed-cm .CodeMirror-selected { background:var(--ed-selection); }\n        .ed-cm .CodeMirror-matchingbracket { color:var(--ed-matchbracket); }\n        .ed-cm .CodeMirror-foldGutter { border-right:none; }\n        /* VS Code Dark+ token colors — the editor mounts with theme:'ed-vscode',\n           which makes CodeMirror add the .cm-s-ed-vscode class; CM5 themes are\n           plain CSS (there is no CodeMirror.defineTheme API). */\n        .ed-cm .cm-s-ed-vscode .cm-comment { color:var(--ed-syntax-comment); }\n        .ed-cm .cm-s-ed-vscode .cm-string { color:var(--ed-syntax-string); }\n        .ed-cm .cm-s-ed-vscode .cm-number { color:var(--ed-syntax-number); }\n        .ed-cm .cm-s-ed-vscode .cm-atom { color:var(--ed-syntax-keyword); }\n        .ed-cm .cm-s-ed-vscode .cm-keyword { color:var(--ed-syntax-keyword); }\n        .ed-cm .cm-s-ed-vscode .cm-builtin { color:var(--ed-syntax-builtin); }\n        .ed-cm .cm-s-ed-vscode .cm-variable,\n        .ed-cm .cm-s-ed-vscode .cm-variable-2,\n        .ed-cm .cm-s-ed-vscode .cm-def,\n        .ed-cm .cm-s-ed-vscode .cm-property { color:var(--ed-syntax-variable); }\n        .ed-cm .cm-s-ed-vscode .cm-function { color:var(--ed-syntax-function); }\n        .ed-cm .cm-s-ed-vscode .cm-qualifier { color:var(--ed-syntax-plain); }\n        .ed-cm .cm-s-ed-vscode .cm-operator { color:var(--ed-syntax-plain); }\n        .ed-cm .cm-s-ed-vscode .cm-tag { color:var(--ed-syntax-keyword); }\n        .ed-cm .cm-s-ed-vscode .cm-attribute { color:var(--ed-syntax-variable); }\n        .ed-cm .cm-s-ed-vscode .cm-bracket { color:var(--ed-syntax-bracket); }\n        .ed-cm .cm-s-ed-vscode .cm-punctuation { color:var(--ed-syntax-plain); }\n        .ed-cm .cm-s-ed-vscode .cm-meta { color:var(--ed-syntax-plain); }\n        .ed-cm .cm-s-ed-vscode .cm-error { color:var(--ed-syntax-error); }\n        .ed-cm .cm-s-ed-vscode .CodeMirror-selectedtext { background:var(--ed-selection); }\n        .ed-cm .cm-s-ed-vscode ::selection,\n        .ed-cm .cm-s-ed-vscode ::-moz-selection { background:var(--ed-selection); color:inherit; }\n        .ed-textarea-fb {\n            width:100%; height:100%; box-sizing:border-box; resize:none; border:none; outline:none;\n            background:transparent; color:var(--ed-editor-text); font-family:var(--ed-font-mono);\n            font-size:13.5px; line-height:1.5; padding:4px 8px;\n        }\n\n        /* Git diff gutter + line backgrounds */\n        .ed-cm .CodeMirror-gutter-wrapper .ed-diff-gutter { width:auto; }\n        .ed-diff-mark { display:block; width:4px; height:100%; }\n        .ed-diff-mark.add { background:var(--ed-diff-gutter-add); }\n        .ed-diff-mark.del { background:var(--ed-diff-gutter-del); }\n        .ed-diff-line-add { background:var(--ed-diff-add); }\n        .ed-diff-line-del { background:var(--ed-diff-del); }\n\n        /* Bottom panel (tabs on top, body below) */\n        .ed-panel {\n            flex:none; display:flex; flex-direction:column;\n            border-top:1px solid var(--ed-border); background:var(--ed-panel);\n            position:relative; min-height:0;\n        }\n        /* Closed panel takes no space at all (the tab strip is part of the panel). */\n        .ed-panel[hidden] { display:none; }\n        /* Maximized: the panel fills the workbench and the editor area is hidden. */\n        .ed-panel.ed-panel-max { flex:1 1 auto; height:auto; min-height:0; border-top:none; }\n        .ed-panel-max .ed-panel-resize { display:none; }\n        .ed-content[hidden] { display:none; }\n        .ed-panel-resize { flex:none; height:4px; margin-top:-2px; cursor:row-resize; z-index:2; }\n        .ed-panel-tabs {\n            flex:none; display:flex; align-items:center; gap:0; height:32px; padding:0 6px;\n            border-bottom:1px solid var(--ed-border); background:var(--ed-panel);\n        }\n        .ed-panel-tab {\n            height:100%; border:none; background:none; color:var(--ed-text-dim);\n            font-size:11px; font-weight:600; letter-spacing:.06em; padding:0 10px;\n            cursor:pointer; border-bottom:2px solid transparent; font-family:var(--ed-font-ui);\n            display:flex; align-items:center; gap:6px;\n        }\n        .ed-panel-tab:hover { color:var(--ed-text); }\n        .ed-panel-tab.active { color:var(--ed-text-bright); border-bottom-color:var(--ed-focus); }\n        .ed-panel-tab-dot {\n            width:7px; height:7px; border-radius:50%; background:var(--ed-ok); flex:none;\n        }\n        .ed-panel-tab-dot[data-kind=\"connecting\"] { background:var(--ed-git-mod); }\n        .ed-panel-tab-dot[data-kind=\"reconnecting\"] { background:var(--ed-git-mod); }\n        .ed-panel-tab-dot[data-kind=\"disconnected\"] { background:var(--ed-text-dim); }\n        .ed-panel-tab-dot[data-kind=\"error\"] { background:var(--ed-error); }\n        .ed-panel-status { font-size:11px; color:var(--ed-text-dim); margin-left:4px; white-space:nowrap; }\n        .ed-panel-status[data-kind=\"error\"] { color:var(--ed-error); }\n        .ed-panel-cwd {\n            font-size:11px; color:var(--ed-text-dim); margin-left:8px;\n            overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:220px;\n        }\n        .ed-panel-body { flex:1; min-height:0; overflow:hidden; background:var(--ed-editor); }\n        .ed-panel-body[hidden] { display:none; }\n        .ed-panel-view { width:100%; height:100%; }\n        .ed-panel-view[hidden] { display:none; }\n\n        /* Terminal (split panes) */\n        .ed-term-splits { display:flex; width:100%; height:100%; }\n        .ed-term-pane { flex:1; min-width:0; position:relative; display:flex; flex-direction:column; }\n        .ed-term-pane + .ed-term-pane { border-left:1px solid var(--ed-border); }\n        .ed-term-body { flex:1; min-height:0; width:100%; }\n        .ed-term-body .xterm { padding:4px 8px; }\n        .ed-term-body .xterm-viewport { background:var(--ed-editor) !important; }\n        .ed-term-panebar {\n            position:absolute; top:0; right:0; display:none; align-items:center; gap:4px;\n            padding:2px 6px; background:var(--ed-panebar); border-bottom-left-radius:4px; z-index:5;\n        }\n        .ed-term-pane:hover .ed-term-panebar { display:flex; }\n        .ed-term-pane-label { font-size:10.5px; color:var(--ed-text-dim); font-family:var(--ed-font-mono); }\n        .ed-term-pane-kill {\n            border:none; background:none; color:var(--ed-text-dim); cursor:pointer;\n            font-size:12px; padding:1px 4px; border-radius:3px; line-height:1;\n        }\n        .ed-term-pane-kill:hover { color:var(--ed-text-bright); background:var(--ed-hover-strong); }\n        .ed-term-error { padding:10px 14px; font-size:12.5px; color:var(--ed-error); }\n\n        /* Problems view (real per-file diagnostics) */\n        .ed-out-scroll { width:100%; height:100%; overflow-y:auto; padding:6px 12px; font-family:var(--ed-font-mono); font-size:12px; }\n        .ed-out-row { display:flex; gap:10px; padding:2px 0; align-items:baseline; }\n        .ed-out-msg { color:var(--ed-text); white-space:pre-wrap; word-break:break-word; }\n        .ed-out-src { color:var(--ed-text-dim); font-size:11px; flex:none; }\n        .ed-out-empty { color:var(--ed-text-dim); font-size:12.5px; padding:10px 4px; font-family:var(--ed-font-ui); }\n        .ed-prob-row {\n            display:flex; gap:8px; padding:2px 4px; align-items:baseline;\n            cursor:pointer; border-radius:3px;\n        }\n        .ed-prob-row:hover { background:var(--ed-subtle-2); }\n        .ed-prob-icon { flex:none; width:12px; text-align:center; font-size:11px; }\n        .ed-prob-icon.error { color:var(--ed-error); }\n        .ed-prob-icon.warning { color:var(--ed-warn); }\n        .ed-prob-msg { color:var(--ed-text); white-space:pre-wrap; word-break:break-word; }\n        .ed-prob-loc { color:var(--ed-text-dim); font-size:11px; flex:none; margin-left:auto; }\n        .ed-prob-src { color:var(--ed-text-dim); font-size:11px; flex:none; }\n        .ed-problem-line { background:var(--ed-error-soft) !important; }\n        .ed-problem-line.warn { background:var(--ed-warn-soft) !important; }\n        .ed-sb-item.has-errors { color:var(--ed-error); }\n        .ed-sb-item.has-warnings { color:var(--ed-warn); }\n\n        /* Status bar (VS Code blue) */\n        .ed-statusbar {\n            flex:none; height:22px; background:var(--ed-statusbar); color:var(--ed-on-accent);\n            display:flex; align-items:center; justify-content:space-between;\n            padding:0 6px; font-size:11.5px; font-family:var(--ed-font-ui);\n        }\n        .ed-sb-left, .ed-sb-right { display:flex; align-items:center; height:100%; min-width:0; }\n        .ed-sb-item {\n            display:inline-flex; align-items:center; gap:4px; padding:0 6px; height:100%;\n            cursor:default; white-space:nowrap;\n        }\n        .ed-sb-item:hover { background:var(--ed-sb-hover); }\n        .ed-sb-item.clickable { cursor:pointer; }\n        .ed-sb-branch { font-family:var(--ed-font-mono); }\n\n        /* Shared small buttons */\n        .ed-tb-btn {\n            flex:none; border:none; background:none; color:var(--ed-text-dim); font-size:12px;\n            padding:3px 7px; border-radius:4px; cursor:pointer; line-height:1; font-family:var(--ed-font-ui);\n        }\n        .ed-tb-btn:hover { color:var(--ed-text-bright); background:var(--ed-hover); }\n        .ed-tb-btn.active { color:var(--ed-focus); }\n        .ed-tb-btn:disabled { opacity:.5; cursor:default; }\n\n        /* Loading / error states */\n        .ed-root > .ed-loading { margin:auto; color:var(--ed-text-dim); font-size:13px; }\n        .ed-root[data-testid=\"editor-error\"] { align-items:center; justify-content:center; gap:10px; text-align:center; }\n\n        /* Welcome screen */\n        .ed-welcome {\n            align-items:center; justify-content:flex-start; text-align:center;\n            gap:10px; padding:28px 24px; overflow-y:auto;\n        }\n        .ed-prompt-icon { font-size:36px; line-height:1; }\n        .ed-prompt-title { font-weight:600; font-size:16px; color:var(--ed-text-bright); }\n        .ed-welcome-actions { display:flex; gap:8px; margin-top:4px; }\n        .ed-welcome-divider {\n            display:flex; align-items:center; gap:10px; width:100%; max-width:460px;\n            color:var(--ed-text-dim); font-size:11.5px; margin-top:8px;\n        }\n        .ed-welcome-divider::before, .ed-welcome-divider::after { content:''; flex:1; height:1px; background:var(--ed-border); }\n        .ed-prompt-form { display:flex; gap:8px; width:100%; max-width:460px; }\n        .ed-prompt-input {\n            flex:1; min-width:0; background:var(--ed-input); border:1px solid transparent;\n            border-radius:2px; padding:8px 12px; font-family:var(--ed-font-mono);\n            font-size:13px; color:var(--ed-text); outline:none;\n        }\n        .ed-prompt-input:focus { border-color:var(--ed-focus); }\n        .ed-recents { width:100%; max-width:460px; text-align:left; }\n        .ed-recents-title { font-size:11px; letter-spacing:.08em; color:var(--ed-text-dim); margin-bottom:6px; }\n        .ed-recent-row {\n            display:flex; align-items:center; gap:8px; padding:6px 10px;\n            border-radius:3px; cursor:pointer; font-size:13px; color:var(--ed-text);\n        }\n        .ed-recent-row:hover { background:var(--ed-hover); }\n        .ed-recent-empty { font-size:12px; color:var(--ed-text-dim); padding:4px 10px; }\n        .ed-recent-name { flex:none; font-weight:600; }\n        .ed-recent-path { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ed-text-dim); font-size:11.5px; }\n        .ed-recent-x { border:none; background:none; color:var(--ed-text-dim); font-size:14px; cursor:pointer; padding:2px 5px; border-radius:3px; }\n        .ed-recent-x:hover { color:var(--ed-text-bright); background:var(--ed-hover-strong); }\n\n        /* Binary / too-large states */\n        .ed-root[data-testid=\"editor-binary\"], .ed-root[data-testid=\"editor-toolarge\"] {\n            align-items:center; justify-content:center; gap:10px; text-align:center; padding:24px;\n        }\n        .ed-bin-icon { font-size:36px; line-height:1; }\n        .ed-bin-title { font-weight:600; font-size:15px; color:var(--ed-text-bright); }\n        .ed-bin-msg { font-size:13px; color:var(--ed-text-dim); line-height:1.5; max-width:420px; }\n\n        /* Read-only view (5–20 MB) + image preview (#57) */\n        .ed-readonly-view {\n            position:absolute; inset:0; margin:0; overflow:auto; box-sizing:border-box;\n            padding:6px 10px; background:transparent; color:var(--ed-editor-text);\n            font-family:var(--ed-font-mono); font-size:13.5px; line-height:1.5;\n            white-space:pre; tab-size:4;\n        }\n        .ed-root[data-testid=\"editor-image\"] {\n            align-items:center; justify-content:center; gap:10px; text-align:center; padding:24px;\n        }\n        .ed-pane-image {\n            position:absolute; inset:0; display:flex; flex-direction:column;\n            align-items:center; justify-content:center; gap:10px; text-align:center; padding:24px;\n        }\n        .ed-image-preview-img {\n            max-width:100%; max-height:calc(100% - 56px); object-fit:contain;\n            border-radius:4px; background:var(--ed-img-bg);\n        }\n\n        /* Buttons inside the editor (VS Code style) */\n        .ed-shell .btn-primary { background:var(--ed-btn); border:1px solid transparent; color:var(--ed-on-accent); border-radius:2px; }\n        .ed-shell .btn-primary:hover { background:var(--ed-btn-hover); }\n        .ed-shell .btn-primary:disabled { opacity:.5; }\n        .ed-shell .btn-ghost { background:transparent; border:1px solid var(--ed-border); color:var(--ed-text); border-radius:2px; }\n        .ed-shell .btn-ghost:hover { background:var(--ed-hover); }\n\n        /* Unsaved-changes dialog */\n        .ed-unsaved-overlay {\n            position:fixed; inset:0; z-index:9500; background:var(--ed-overlay);\n            display:flex; align-items:center; justify-content:center;\n        }\n        .ed-unsaved-box {\n            background:var(--ed-modal-bg); border:1px solid var(--ed-border-strong); border-radius:6px;\n            padding:18px 20px; min-width:340px; max-width:460px;\n            box-shadow:var(--ed-shadow-box); font-family:var(--ed-font-ui);\n        }\n        .ed-unsaved-title { font-weight:600; font-size:14px; color:var(--ed-text-bright); margin-bottom:6px; }\n        .ed-unsaved-msg { font-size:13px; color:var(--ed-text-dim); margin-bottom:14px; word-break:break-word; }\n        .ed-unsaved-actions { display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; }\n        .ed-unsaved-actions .ed-ask-saveclose {\n            background:var(--ed-btn); color:var(--ed-on-accent); border:none; border-radius:2px;\n            padding:6px 14px; font-size:12.5px; cursor:pointer;\n        }\n        .ed-unsaved-actions .ed-ask-saveclose:hover { background:var(--ed-btn-hover); }\n        .ed-unsaved-actions .ed-ask-discard, .ed-unsaved-actions .ed-ask-cancel {\n            background:transparent; color:var(--ed-text); border:1px solid var(--ed-border);\n            border-radius:2px; padding:6px 14px; font-size:12.5px; cursor:pointer;\n        }\n        .ed-unsaved-actions .ed-ask-discard:hover, .ed-unsaved-actions .ed-ask-cancel:hover { background:var(--ed-hover); }\n\n        /* Context menus (tree, terminal target) */\n        .ed-tree-menu {\n            position:fixed; z-index:9600; background:var(--ed-menu-bg);\n            border:1px solid var(--ed-border-strong); border-radius:5px;\n            box-shadow:var(--ed-shadow-box); padding:4px; min-width:170px;\n            font-family:var(--ed-font-ui);\n        }\n        .ed-tree-menu-item {\n            display:block; width:100%; text-align:left; border:none; background:none;\n            color:var(--ed-text); font-size:12.5px; padding:5px 10px; border-radius:3px;\n            cursor:pointer; white-space:nowrap;\n        }\n        .ed-tree-menu-item:hover { background:var(--ed-focus); color:var(--ed-on-accent); }\n        .ed-tree-menu-item:focus-visible { outline:2px solid var(--ed-focus); outline-offset:2px; }\n        .ed-tree-menu-item.danger { color:var(--ed-error); }\n        .ed-tree-menu-item.danger:hover { background:var(--ed-error); color:var(--ed-on-accent); }\n        .ed-tree-menu-item.disabled { opacity:.45; cursor:default; }\n        .ed-tree-menu-item.disabled:hover { background:none; color:var(--ed-text); }\n        .ed-tree-menu-sep { height:1px; background:var(--ed-border); margin:4px 6px; }\n        .ed-tree-menu-head { font-size:10.5px; text-transform:uppercase; letter-spacing:.4px; color:var(--ed-text); opacity:.65; padding:6px 10px 2px; white-space:nowrap; }\n        .ed-tree-menu-empty { font-size:12px; color:var(--ed-text); opacity:.6; padding:5px 10px; white-space:nowrap; }\n        @media (prefers-reduced-motion: reduce) { .ed-root * { transition: none !important; animation: none !important; } }\n";

/* Chat dock (the VS Code style assistant panel). Kept apart from _EDITOR_CSS so
   the editor stylesheet stays reviewable: everything here is new surface. */
const _CHAT_CSS = `
        .ed-chat {
            flex:none; width:360px; min-width:260px; display:flex; flex-direction:column;
            background:var(--ed-sidebar); border-left:1px solid var(--ed-border); min-height:0;
        }
        .ed-chat[hidden] { display:none; }
        .ed-chat-resize { flex:none; width:4px; cursor:col-resize; background:transparent; z-index:2; }
        .ed-chat-resize[hidden] { display:none; }
        .ed-chat-resize:hover, .ed-chat-resize.active { background:var(--ed-focus); }
        body.ed-chat-dragging, body.ed-chat-dragging * { cursor:col-resize !important; user-select:none !important; }
        .ed-chat-head {
            flex:none; height:32px; display:flex; align-items:center; justify-content:space-between;
            padding:0 8px 0 14px; font-size:11px; letter-spacing:.08em; color:var(--ed-text-dim);
        }
        .ed-chat-head-actions { display:flex; gap:2px; }
        .ed-chat-pickers { flex:none; display:flex; gap:4px; padding:0 10px 8px; }
        .ed-chat-select {
            flex:1; min-width:0; background:var(--ed-input); color:var(--ed-text);
            border:1px solid var(--ed-border); border-radius:2px; font-size:11.5px;
            font-family:var(--ed-font-ui); padding:3px 4px; outline:none;
        }
        .ed-chat-select:focus { border-color:var(--ed-focus); }
        .ed-chat-ctx { flex:none; display:flex; flex-wrap:wrap; gap:4px; padding:0 10px 6px; }
        .ed-chat-ctx[hidden] { display:none; }
        .ed-chat-chip {
            display:inline-flex; align-items:center; gap:5px; max-width:100%;
            background:var(--ed-chip-bg); border:1px solid var(--ed-chip-border); border-radius:10px;
            padding:1px 8px; font-size:11px; color:var(--ed-text);
        }
        .ed-chat-chip span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .ed-chat-chip button { border:none; background:none; color:var(--ed-text-dim); cursor:pointer; font-size:11px; padding:0; }
        .ed-chat-chip button:hover { color:var(--ed-text-bright); }
        .ed-chat-msgs {
            flex:1; min-height:0; overflow-y:auto; padding:6px 10px 10px;
            display:flex; flex-direction:column; gap:10px;
        }
        .ed-chat-empty { color:var(--ed-text-dim); font-size:12.5px; line-height:1.55; padding:8px 4px; }
        .ed-chat-turn { display:flex; flex-direction:column; gap:4px; }
        .ed-chat-role { font-size:10.5px; letter-spacing:.06em; color:var(--ed-text-dim); text-transform:uppercase; }
        .ed-chat-body { font-size:12.5px; line-height:1.55; color:var(--ed-text); white-space:pre-wrap; word-break:break-word; }
        .ed-chat-turn.user .ed-chat-body {
            background:var(--ed-user-turn-bg); border:1px solid var(--ed-user-turn-border);
            border-radius:4px; padding:6px 9px;
        }
        .ed-chat-turn.error .ed-chat-body { color:var(--ed-error); }
        .ed-chat-code { margin:6px 0; border:1px solid var(--ed-border); border-radius:4px; overflow:hidden; }
        .ed-chat-code-head {
            display:flex; align-items:center; gap:6px; padding:3px 8px;
            background:var(--ed-subtle-2); font-size:10.5px; color:var(--ed-text-dim);
        }
        .ed-chat-code-head .ed-chat-lang { flex:1; font-family:var(--ed-font-mono); }
        .ed-chat-code pre {
            margin:0; padding:8px 10px; overflow-x:auto; background:var(--ed-codeblock-bg);
            font-family:var(--ed-font-mono); font-size:11.5px; line-height:1.5; color:var(--ed-editor-text);
        }
        .ed-chat-code pre code { font-family:inherit; }
        .ed-chat-meta { font-size:10.5px; color:var(--ed-text-dim); }
        .ed-chat-composer { flex:none; border-top:1px solid var(--ed-border); padding:6px 10px 8px; display:flex; flex-direction:column; gap:5px; }
        .ed-chat-tools { display:flex; gap:2px; }
        .ed-chat-input {
            width:100%; box-sizing:border-box; resize:vertical; min-height:58px; max-height:40vh;
            background:var(--ed-input); border:1px solid var(--ed-border); border-radius:3px;
            color:var(--ed-text); font-family:var(--ed-font-ui); font-size:12.5px; line-height:1.5;
            padding:6px 8px; outline:none;
        }
        .ed-chat-input:focus { border-color:var(--ed-focus); }
        .ed-chat-actions { display:flex; align-items:center; gap:6px; }
        .ed-chat-hint.error { color:var(--ed-error); }
        .ed-tb-btn.danger { color:var(--ed-error); }
        .ed-chat-hint { flex:1; min-width:0; font-size:10.5px; color:var(--ed-text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .ed-chat-send, .ed-chat-stop {
            border:none; border-radius:2px; color:var(--ed-on-accent); font-size:12px; padding:5px 12px;
            cursor:pointer; font-family:var(--ed-font-ui); background:var(--ed-btn);
        }
        .ed-chat-send:hover { background:var(--ed-btn-hover); }
        .ed-chat-send:disabled { opacity:.5; cursor:default; }
        .ed-chat-stop { background:var(--ed-btn-danger); }
        .ed-chat-stop[hidden] { display:none; }
        .ed-chat-conn { display:inline-block; width:7px; height:7px; border-radius:50%; background:var(--ed-text-dim); }
        .ed-chat-conn.ok { background:var(--ed-ok); }
        .ed-chat-conn.bad { background:var(--ed-error); }
        .ed-chat-set { flex:1; min-height:0; overflow-y:auto; padding:4px 12px 12px; display:flex; flex-direction:column; gap:8px; }
        .ed-chat-set[hidden] { display:none; }
        .ed-chat-set label { font-size:11px; color:var(--ed-text-dim); display:flex; flex-direction:column; gap:3px; }
        .ed-chat-set input, .ed-chat-set select {
            background:var(--ed-input); color:var(--ed-text); border:1px solid var(--ed-border);
            border-radius:2px; padding:4px 6px; font-size:12px; outline:none;
            font-family:var(--ed-font-ui);
        }
        .ed-chat-set input:focus { border-color:var(--ed-focus); }
        .ed-chat-set-row { display:flex; gap:6px; }
        .ed-chat-set-row > * { flex:1; min-width:0; }
        .ed-chat-set-hint { font-size:11px; color:var(--ed-text-dim); line-height:1.5; }
        .ed-chat-set-actions { display:flex; gap:6px; margin-top:2px; }
        .ed-chat-ab { margin-top:auto; margin-bottom:2px; }
        .ed-chat-ab.on { color:var(--ed-text-bright); box-shadow:inset 2px 0 0 var(--ed-text-bright); }

        /* ── #169: narrow windows — the chat dock becomes an overlay drawer ─────
           The window (not the viewport) is the sizing context, so this is a
           container query on .ed-root (container-name: ed-window). Below 780 px
           the 360 px fixed dock would swallow ~90% of a 400 px window; here it
           overlays the workbench from the right edge and never exceeds the
           window width. The resize grip is drag-irrelevant in drawer mode. */
        @container ed-window (max-width: 780px) {
            .ed-chat {
                position:absolute; top:0; right:0; bottom:0; z-index:40;
                width:min(360px, 100%); min-width:0; max-width:100%;
                box-shadow:var(--ed-shadow-box);
            }
            .ed-chat-resize { display:none; }
        }
`;

// SSH remote-host panel (#305) — welcome-screen host manager + read-only
// project view. Kept apart from _EDITOR_CSS (a single-line JSON string the
// #140 token guard parses) so it can use normal multi-line formatting; every
// colour goes through an --ed-* token like the rest of the package.
const _SSH_CSS = `
        .ed-ssh { width:100%; max-width:460px; text-align:left; display:flex; flex-direction:column; gap:8px; }
        .ed-ssh-row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
        .ed-ssh-select { flex:1; min-width:150px; background:var(--ed-input); color:var(--ed-text); border:1px solid var(--ed-border); border-radius:2px; padding:5px 8px; font-size:12.5px; }
        .ed-ssh-banner { font-size:12px; padding:6px 10px; border-radius:3px; line-height:1.5; border:1px solid var(--ed-border); color:var(--ed-text-dim); display:flex; align-items:center; gap:8px; }
        .ed-ssh-banner.ok { color:var(--ed-ok); border-color:var(--ed-ok); }
        .ed-ssh-banner.err { color:var(--ed-error); border-color:var(--ed-error); background:var(--ed-error-soft); }
        .ed-ssh-banner.warn { color:var(--ed-warn); border-color:var(--ed-warn-border); background:var(--ed-warn-soft); }
        .ed-ssh-banner.lost { color:var(--ed-error); border-color:var(--ed-error); background:var(--ed-error-soft); }
        .ed-ssh-projects { display:flex; flex-direction:column; gap:6px; }
        .ed-ssh-dir-row { display:flex; gap:6px; align-items:center; }
        .ed-ssh-dir { flex:1; min-width:0; }
        .ed-ssh-list { display:flex; flex-direction:column; gap:2px; max-height:220px; overflow-y:auto; }
        .ed-ssh-proj { display:flex; align-items:center; gap:8px; padding:6px 10px; border-radius:3px; cursor:pointer; font-size:13px; color:var(--ed-text); }
        .ed-ssh-proj:hover { background:var(--ed-hover); }
        .ed-ssh-proj-name { flex:none; font-weight:600; }
        .ed-ssh-badges { display:flex; gap:4px; flex-wrap:wrap; margin-left:auto; }
        .ed-ssh-badge { font-size:10px; padding:1px 6px; border-radius:8px; background:var(--ed-chip-bg); border:1px solid var(--ed-chip-border); color:var(--ed-text-dim); white-space:nowrap; }
        .ed-ssh-empty { font-size:12px; color:var(--ed-text-dim); padding:4px 10px; }
        .ed-ssh-ro-note { font-size:11.5px; color:var(--ed-text-dim); margin-top:8px; line-height:1.5; }
        .ed-remote-main { display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:28px 24px; }
        .ed-remote-card { width:100%; max-width:520px; border:1px solid var(--ed-border); border-radius:6px; background:var(--ed-sidebar); padding:18px 20px; display:flex; flex-direction:column; gap:8px; }
        .ed-remote-title { font-size:15px; font-weight:600; color:var(--ed-text-bright); }
        .ed-remote-path { font-family:var(--ed-font-mono); font-size:12px; color:var(--ed-text-dim); word-break:break-all; }
        .ed-remote-meta { font-size:12px; color:var(--ed-text-dim); }
`;

function _ensureStyles() {
    if (document.getElementById('ethos-editor-styles')) return;
    const tag = document.createElement('style');
    tag.id = 'ethos-editor-styles';
    tag.textContent = _EDITOR_CSS + _CHAT_CSS + _SSH_CSS;
    document.head.appendChild(tag);
}

const escapeHtml = (value) => _ctx.escape.html(value);

function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '—';
    const k = 1024, sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (bytes >= k && i < sizes.length - 1) { bytes /= k; i++; }
    return parseFloat(bytes.toFixed(1)) + ' ' + sizes[i];
}

function apiFetch(path, options) { return _ctx.apiFetch(path, options); }
const pickFile = (options) => _ctx.pickFile(options);
const pickFolder = (options) => _ctx.pickFolder(options);
function addNotification(message, kind = 'info') {
    try { _ctx.notifications.toast(String(message), kind); } catch (_) { /* window closing */ }
}
const showFormModal = (options) => _ctx.modal.form(options);
// #225 (P3-04d-6): the last native confirm()/prompt() calls convert to EthOS
// modal flows. ctx.modal exposes confirm/alert/form (no prompt), so the
// prompt-style helper is a single-input form modal: resolves the typed string
// or null on cancel — same contract as window.prompt().
// ctx.modal.confirm is the callback-based unified-confirm dialog and returns
// the dialog element, so wrap it in a promise resolving true/false — the same
// contract as window.confirm() (same pattern as download-manager). The legacy
// `danger` option has no unified-confirm style yet; it is accepted and ignored.
const showConfirmModal = (title, message, options = {}) => new Promise((resolve) => {
    _ctx.modal.confirm({
        title,
        message,
        okText: options.okLabel || 'OK',
        cancelText: options.cancelLabel || 'Cancel',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
    });
});
async function promptModal(title, message, defaultValue = '') {
    const values = await showFormModal({
        title,
        confirmLabel: 'OK',
        bodyHtml: `
            <div class="ed-np-form">
                <label>${escapeHtml(message)}</label>
                <input class="ethos-modal-input" name="value" data-testid="ed-prompt-input"
                       value="${_ctx.escape.attr(String(defaultValue ?? ''))}" spellcheck="false" autocomplete="off">
            </div>`,
    });
    return values ? values.value : null;
}
const connectWs = (url, onMessage, onStatus) => _ctx.ws.connect(url, onMessage, onStatus);
const resolveDefaultTerminalTarget = () => _ctx.terminal.resolveDefaultTarget();
const fetchLogs = (options) => _ctx.logs.fetch(options);
const focusWindow = (element) => _ctx.windows.focusWindow(element);
// #222: the dead `renderTaskbar` wrapper (no caller left after the earlier
// module extractions) was removed — `_ctx.windows.renderTaskbar` stays
// available to callers that need it.
// The core registers close guards per app id; a package window is `pkg-<id>`.
// The module registers its guard while being evaluated, before render() mounts
// the ctx, so queue it and flush on mount.
const _pendingGuards = [];
const registerCloseGuard = (_id, callback) => {
    if (_ctx) { _ctx.windows.registerCloseGuard(_windowId(), callback); return; }
    _pendingGuards.push(callback);
};
const openWindows = {
    entries: () => _ctx.windows.list.entries(),
    get: (key) => _ctx.windows.list.get(key),
};
// ── Constants ──────────────────────────────────────────────────────────────
const BINARY_SNIFF_BYTES = 8192;
// Hard write limit: above this a file never mounts an editor (read-only view).
const MAX_EDIT_SIZE = 5 * 1024 * 1024;
// Read wall (#57): up to this size a file opens in a read-only view; above it
// loading is refused outright.
const MAX_VIEW_SIZE = 20 * 1024 * 1024;
// Extensions that get an <img> preview instead of the "Binary File" screen.
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'];
// SCM auto-refresh (#56): poll git status this often while the Source Control
// view is visible, so external changes surface without a manual ⟳.
const SCM_POLL_MS = 15000;
const TAB_SPACES = '    ';
const WRAP_STORAGE_KEY = 'ethos_editor_wrap';
const SIDEBAR_WIDTH_KEY = 'ethos_editor_sidebar_width';
const SIDEBAR_MIN_W = 180;
const TERM_HEIGHT_KEY = 'ethos_editor_term_height';
const TERM_MIN_H = 120;
const TERM_DEFAULT_H = 240;
const TERM_MAX_SPLITS = 4;
const TERM_TARGET_KEY = 'ethos_editor_term_target';
const SETTINGS_KEY = 'ethos_editor_settings';
const DEFAULT_SETTINGS = {
    fontSize: 13,
    tabSize: 4,
    useTabs: false,
    autoCloseBrackets: true,
    autoSave: false,
    wrap: false,
};

function _loadSettings() {
    try {
        const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
        const merged = { ...DEFAULT_SETTINGS, ...raw };
        // Migrate the legacy per-session wrap flag when settings never stored it.
        if (!Object.prototype.hasOwnProperty.call(raw, 'wrap')
            && localStorage.getItem(WRAP_STORAGE_KEY) === '1') {
            merged.wrap = true;
        }
        return merged;
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

function _persistSettings(patch = {}) {
    Object.assign(_editorSettings, patch);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(_editorSettings)); } catch {}
}

let _editorSettings = _loadSettings();

/** Decode a file buffer, preserving the dominant line ending. */
function _decodeBuffer(buf) {
    let text;
    let encoding;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        encoding = 'utf-8';
    } catch {
        text = new TextDecoder('iso-8859-1').decode(buf);
        encoding = 'latin-1';
    }
    const eol = text.includes('\r\n') ? 'crlf' : 'lf';
    // Normalize mixed endings to the dominant style so CodeMirror works with
    // a single separator and saves round-trip exactly what was loaded.
    text = eol === 'crlf'
        ? text.replace(/\r\n|\r|\n/g, '\r\n')
        : text.replace(/\r\n?/g, '\n');
    return { text, encoding, eol };
}

/** Move the bottom panel back under `.ed-shell` before its parent is replaced. */
function _parkPanel(shell) {
    if (!shell) return null;
    const panel = shell.querySelector('[data-testid="ed-panel"]');
    if (panel && panel.parentElement !== shell) shell.appendChild(panel);
    return panel;
}

/** Release editor state held by a project that is being closed/replaced. */
function _teardownProject(content) {
    const proj = content ? content.querySelector('.ed-proj') : null;
    if (!proj) return;
    for (const t of proj.__tabs || []) {
        const st = _states.get(t.el);
        if (st) { _releaseEditorState(st); _states.delete(t.el); }
    }
    proj.__tabs = [];
}

// ── DOM construction helpers (XSS-safe) ──────────────────────────────────────────
// Dynamic values are built with createElement + textContent (no string parsing).
// Static markup is parsed once via createContextualFragment — a standard DOM
// fragment parser used in place of innerHTML assignments.
function _frag(html) {
    return document.createRange().createContextualFragment(html);
}
function _el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text != null) e.textContent = text;
    return e;
}

// ── Language detection ─────────────────────────────────────────────────────
const LANG_BY_EXT = {
    js: { mode: 'javascript', label: 'JavaScript' },
    mjs: { mode: 'javascript', label: 'JavaScript' },
    cjs: { mode: 'javascript', label: 'JavaScript' },
    jsx: { mode: 'text/jsx', label: 'JavaScript (JSX)' },
    ts: { mode: 'text/typescript', label: 'TypeScript' },
    tsx: { mode: 'text/typescript', label: 'TypeScript (TSX)' },
    json: { mode: 'application/json', label: 'JSON' },
    jsonc: { mode: 'application/json', label: 'JSONC' },
    html: { mode: 'text/html', label: 'HTML' },
    htm: { mode: 'text/html', label: 'HTML' },
    htmx: { mode: 'text/html', label: 'HTML' },
    xml: { mode: 'application/xml', label: 'XML' },
    svg: { mode: 'application/xml', label: 'SVG' },
    css: { mode: 'text/css', label: 'CSS' },
    scss: { mode: 'text/x-scss', label: 'SCSS' },
    less: { mode: 'text/x-less', label: 'Less' },
    py: { mode: 'text/x-python', label: 'Python' },
    rb: { mode: 'text/x-ruby', label: 'Ruby' },
    php: { mode: 'text/x-php', label: 'PHP' },
    java: { mode: 'text/x-java', label: 'Java' },
    kt: { mode: 'text/x-kotlin', label: 'Kotlin' },
    kts: { mode: 'text/x-kotlin', label: 'Kotlin' },
    c: { mode: 'text/x-csrc', label: 'C' },
    h: { mode: 'text/x-csrc', label: 'C' },
    cc: { mode: 'text/x-csrc', label: 'C++' },
    cpp: { mode: 'text/x-csrc', label: 'C++' },
    hpp: { mode: 'text/x-csrc', label: 'C++' },
    cs: { mode: 'text/x-csharp', label: 'C#' },
    go: { mode: 'text/x-go', label: 'Go' },
    rs: { mode: 'text/x-rustsrc', label: 'Rust' },
    sh: { mode: 'text/x-sh', label: 'Shell' },
    bash: { mode: 'text/x-sh', label: 'Shell' },
    zsh: { mode: 'text/x-sh', label: 'Shell' },
    fish: { mode: 'text/x-sh', label: 'Shell' },
    sql: { mode: 'text/x-sql', label: 'SQL' },
    md: { mode: 'gfm', label: 'Markdown' },
    markdown: { mode: 'gfm', label: 'Markdown' },
    yaml: { mode: 'yaml', label: 'YAML' },
    yml: { mode: 'yaml', label: 'YAML' },
    toml: { mode: 'text/x-toml', label: 'TOML' },
    // CodeMirror 5 has no ini/graphql/gitignore modes — plain text.
    ini: { mode: null, label: 'INI' },
    conf: { mode: null, label: 'Config' },
    cfg: { mode: null, label: 'Config' },
    env: { mode: null, label: 'Env' },
    dockerfile: { mode: 'text/x-dockerfile', label: 'Dockerfile' },
    lua: { mode: 'text/x-lua', label: 'Lua' },
    pl: { mode: 'text/x-perl', label: 'Perl' },
    pm: { mode: 'text/x-perl', label: 'Perl' },
    r: { mode: 'text/x-rsrc', label: 'R' },
    swift: { mode: 'text/x-swift', label: 'Swift' },
    dart: { mode: 'application/dart', label: 'Dart' },
    graphql: { mode: null, label: 'GraphQL' },
    gql: { mode: null, label: 'GraphQL' },
    vue: { mode: 'text/html', label: 'Vue' },
    svelte: { mode: 'text/html', label: 'Svelte' },
    docker: { mode: 'text/x-dockerfile', label: 'Dockerfile' },
    gitignore: { mode: null, label: 'Git Ignore' },
    log: { mode: null, label: 'Log' },
    txt: { mode: null, label: 'Plain Text' },
};

function _detectMode(path) {
    const base = path.split('/').pop().toLowerCase();
    if (base === 'dockerfile') return LANG_BY_EXT.dockerfile;
    if (base === '.gitignore' || base === '.dockerignore') return LANG_BY_EXT.gitignore;
    const dot = base.lastIndexOf('.');
    if (dot < 0) return null;
    return LANG_BY_EXT[base.slice(dot + 1)] || null;
}

// ── Shared helpers ─────────────────────────────────────────────────────────
function _nameOf(path) { return path.replace(/\/+$/, '').split('/').pop() || path; }

// ── File-type badges (Explorer / tabs / quick open) ────────────────────────
// Compact monogram badges are far more scannable than one generic file icon.
const _FILE_BADGES = {
    py: ['PY', '#3572A5'], pyw: ['PY', '#3572A5'],
    js: ['JS', '#F1E05A', '#1E1E1E'], mjs: ['JS', '#F1E05A', '#1E1E1E'], cjs: ['JS', '#F1E05A', '#1E1E1E'],
    jsx: ['JSX', '#61DAFB', '#1E1E1E'], ts: ['TS', '#3178C6'], tsx: ['TSX', '#3178C6'],
    json: ['{}', '#CBCB41', '#1E1E1E'], jsonc: ['{}', '#CBCB41', '#1E1E1E'],
    md: ['MD', '#519ABA'], markdown: ['MD', '#519ABA'],
    html: ['<>', '#E34C26'], htm: ['<>', '#E34C26'], xml: ['XML', '#8CB4DB'], svg: ['SVG', '#FFB13B', '#1E1E1E'],
    css: ['CSS', '#563D7C'], scss: ['SC', '#C6538C'], less: ['LS', '#1D365D'],
    yml: ['YML', '#CB171E'], yaml: ['YML', '#CB171E'], toml: ['TML', '#9C4221'],
    sh: ['SH', '#89E051', '#1E1E1E'], bash: ['SH', '#89E051', '#1E1E1E'], zsh: ['SH', '#89E051', '#1E1E1E'],
    go: ['GO', '#00ADD8'], rs: ['RS', '#DEA584', '#1E1E1E'], java: ['JV', '#B07219'],
    kt: ['KT', '#A97BFF'], kts: ['KT', '#A97BFF'], c: ['C', '#777777'], h: ['H', '#777777'],
    cc: ['C++', '#F34B7D'], cpp: ['C++', '#F34B7D'], hpp: ['C++', '#F34B7D'], cs: ['C#', '#178600'],
    rb: ['RB', '#CC342D'], php: ['PHP', '#4F5D95'], sql: ['SQL', '#E38C00'], lua: ['LUA', '#4B4B99'],
    r: ['R', '#276DC3'], swift: ['SW', '#F05138'], dart: ['DT', '#00B4AB'],
    vue: ['V', '#41B883'], svelte: ['SV', '#FF3E00'], dockerfile: ['DK', '#2496ED'],
    png: ['IMG', '#A074C4'], jpg: ['IMG', '#A074C4'], jpeg: ['IMG', '#A074C4'], gif: ['IMG', '#A074C4'],
    webp: ['IMG', '#A074C4'], bmp: ['IMG', '#A074C4'], ico: ['IMG', '#A074C4'], avif: ['IMG', '#A074C4'],
    tiff: ['IMG', '#A074C4'], heic: ['IMG', '#A074C4'],
    bin: ['BIN', '#6E7681'], exe: ['EXE', '#4B5563'], dll: ['DLL', '#4B5563'], so: ['SO', '#4B5563'],
    iso: ['ISO', '#8B5CF6'], dmg: ['DMG', '#8B5CF6'], apk: ['APK', '#3DDC84', '#1E1E1E'],
    pem: ['KEY', '#D97706'], key: ['KEY', '#D97706'], crt: ['CRT', '#D97706'],
    csv: ['CSV', '#237346'], tsv: ['CSV', '#237346'],
    zip: ['ZIP', '#AF7E2E'], tar: ['ZIP', '#AF7E2E'], gz: ['GZ', '#AF7E2E'], tgz: ['GZ', '#AF7E2E'],
    bz2: ['BZ2', '#AF7E2E'], xz: ['XZ', '#AF7E2E'], '7z': ['7Z', '#AF7E2E'], rar: ['RAR', '#AF7E2E'],
    pdf: ['PDF', '#EC1C24'], txt: ['TXT', '#6E7681'], log: ['LOG', '#6E7681'],
    env: ['ENV', '#ECD53F', '#1E1E1E'], lock: ['🔒', '#8A8A8A'], ini: ['INI', '#6E7681'],
    cfg: ['CFG', '#6E7681'], conf: ['CFG', '#6E7681'], graphql: ['GQL', '#E10098'], gql: ['GQL', '#E10098'],
};

function _fileBadge(name) {
    const lower = name.toLowerCase();
    if (lower === 'dockerfile') return _FILE_BADGES.dockerfile;
    if (lower === 'makefile' || lower === 'gnumakefile') return ['MK', '#427819'];
    if (lower === 'license' || lower === 'licence') return ['©', '#CBCB41', '#1E1E1E'];
    if (lower === '.gitignore' || lower === '.dockerignore') return ['GIT', '#F54D27'];
    if (lower === 'readme.md' || lower.startsWith('readme')) {
        if (lower.endsWith('.md')) return _FILE_BADGES.md;
    }
    const dot = lower.lastIndexOf('.');
    if (dot < 0) return ['FILE', '#5A5A5A'];
    return _FILE_BADGES[lower.slice(dot + 1)] || ['FILE', '#5A5A5A'];
}

function _fileIconEl(path) {
    const [label, bg, fg] = _fileBadge(_nameOf(path));
    const span = _el('span', 'ed-file-badge', label);
    span.style.background = bg;
    if (fg) span.style.color = fg;
    span.dataset.extLabel = label;
    return span;
}

/** Per-container editor state (single-file container or editor pane). */
const _states = new WeakMap();

/**
 * Per-shell cleanup registry. Editor init attaches window-level listeners
 * (menubar mousedown/keydown, shortcuts, terminal toggle, sidebar resize);
 * none of them belong to the shell's DOM, so closing the window must detach
 * them explicitly or they accumulate for the whole session.
 */
const _shellCleanups = new WeakMap(); // shellEl → [fn]

function _shellOnDispose(shell, fn) {
    if (!shell) return;
    const arr = _shellCleanups.get(shell) || [];
    arr.push(fn);
    _shellCleanups.set(shell, arr);
}

function _disposeShellCleanups(shell) {
    const arr = _shellCleanups.get(shell);
    if (!arr) return;
    for (const fn of arr) { try { fn(); } catch {} }
    _shellCleanups.delete(shell);
}

/** Drop editor state references (CodeMirror + resize observer) on tab/window close. */
function _releaseEditorState(st) {
    if (!st) return;
    if (st.__autosaveTimer) { clearTimeout(st.__autosaveTimer); delete st.__autosaveTimer; }
    if (st.__findTimer) { clearTimeout(st.__findTimer); delete st.__findTimer; }
    if (st.__outlineHandler && st.cm) {
        try { st.cm.off('change', st.__outlineHandler); } catch {}
        delete st.__outlineHandler;
    }
    if (st.__findChange && st.cm) {
        try { st.cm.off('change', st.__findChange); } catch {}
        delete st.__findChange;
    }
    if (st.__previewHandler && st.cm) {
        try { st.cm.off('change', st.__previewHandler); } catch {}
        delete st.__previewHandler;
    }
    if (st.resizeObserver) { try { st.resizeObserver.disconnect(); } catch {} delete st.resizeObserver; }
    delete st.cm;
}

// ── Project shell & side views (#224, P3-04d-5) ─────────────────────────────
// The entry/single-file/workbench rendering (openEditorForPath, renderEditor,
// welcome screen, _loadFile/_renderSingle, read-only/image preview and
// _openProject) lives in frontend/project-shell.js; the side views (activity
// bar wiring, file tree, search, outline, side resize) live in
// frontend/side-views.js. render() loads both through the package UI asset
// endpoint and instantiates them with the shared _host object first, so the
// sibling modules can destructure their symbols at factory-creation time.
// This file keeps the entry point, the host/helpers/settings and the two
// close guards below.

// ── Source Control view / SCM auto-refresh / pro git (#223) ───────────────
// The SCM view, its auto-refresh poll, conflict resolution and the pro-git
// sections (branches / remotes / stash / merge / rebase) live in
// frontend/scm.js and frontend/scm-git.js (#223). render() loads both through
// the package UI asset endpoint; their symbols (`_initScmView`, `_refreshGit`,
// `_scmPollStart`/`_scmPollStop`, `_updateStatusBar`) join `_host` there.

// ── Tabs ───────────────────────────────────────────────────────────────────
// ── Tabs / breadcrumbs / tree reveal live in frontend/tabs.js and the
// editor mount / find-replace / multi-cursor / save-as code in
// frontend/find.js (#218). render() loads both through the package UI
// asset endpoint and instantiates them with the shared _host object;
// the `let` bindings near the top of this file are assigned from there.
// ── Status bar / diff gutter markers / file-conflict dialog (#223) ────────
// `_askFileConflict`, the status-bar renderers and the inline git diff
// markers live in frontend/editor-status.js (#223); they join `_host` there.
// ── Bottom panel ─────────────────────────────────────────────────────────────
// The bottom panel (terminal splits, Output, Problems, Debug Console) lives in
// frontend/terminal.js (#220, P3-04d-1). render() loads it through the package
// UI asset endpoint and instantiates it with the shared _host object; the
// `let` bindings near the top of this file are assigned from there.
// `_termFlushPendingCommand` moved to terminal.js (#222) — it is terminal-side;
// chat.js calls it lazily through the host. `_eventRow` moved to shell-menus.js (#221).

// ── Shell menus & palette (#221, P3-04d-2) ──────────────────────────────────
// The tree context menu, unsaved-changes dialog, menu bar, editor settings,
// indent picker, font zoom, Help modals and the Quick Open / command palette
// overlays live in frontend/shell-menus.js and frontend/shell-palette.js.
// render() loads them through the package UI asset endpoint and instantiates
// them with the shared _host object; the `let` bindings near the top of this
// file are assigned from there. The page-level and window close guards below
// stay in this file (entry point).

// ── Page-level unsaved-changes guard ────────────────────────────────────
// The close guard below only covers in-SPA window closes. A page unload
// (browser refresh / tab close, the server-restart auto-refresh, the JWT-401
// reload in core/api.js) would otherwise discard dirty edits silently.
window.addEventListener('beforeunload', (e) => {
    for (const el of document.querySelectorAll('.ed-content, .ed-editor-pane')) {
        const st = _states.get(el);
        if (st && st.dirty && !st.binary) {
            e.preventDefault();
            e.returnValue = ''; // required for the browser to show the dialog
            return;
        }
    }
});

// ── Window close guard ─────────────────────────────────────────────────────
registerCloseGuard('editor', (winEl) => {
    const containers = [winEl.querySelector('.ed-content'),
        ...winEl.querySelectorAll('.ed-editor-pane')].filter(Boolean);
    let dirtyPair = null;
    for (const c of containers) {
        const st = _states.get(c);
        if (st && st.dirty && !st.binary) { dirtyPair = [c, st]; break; }
    }
    if (dirtyPair) {
        const [c, st] = dirtyPair;
        _askUnsavedChanges(c, st, () => { winEl.querySelector('.close-btn')?.click(); });
        return false;
    }
    for (const c of containers) {
        const st = _states.get(c);
        if (!st) continue;
        _releaseEditorState(st);
        _states.delete(c);
    }
    const shell = winEl.querySelector('.ed-shell');
    if (shell) {
        const ts = _termStates.get(shell);
        if (ts) _disposeTermState(ts);
        // Detach window-level listeners registered by editor init (menubar,
        // shortcuts, terminal toggle, sidebar resize) — they outlive the DOM.
        _disposeShellCleanups(shell);
    }
    return true;
});

// ── Package entry point ───────────────────────────────────────────────────────
export async function render(container, ctx) {
    _ctx = ctx;
    _ensureStyles();
    await _initSubmodules();
    while (_pendingGuards.length) ctx.windows.registerCloseGuard(_windowId(), _pendingGuards.shift());
    ctx.log('info', 'Code Editor opened');
    // File Station / the desktop hand a path over via `window.__fmEditorCtx`,
    // which renderEditor() consumes and clears itself.
    _renderEditor(container);
}

// The core cannot import this module, so it calls back through this global to
// focus/reuse an open editor instead of spawning windows blindly.
window.__ethosEditorOpen = (path) => _openEditorForPath(path);
