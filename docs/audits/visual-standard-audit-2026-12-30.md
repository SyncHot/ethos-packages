# Visual standard audit 2026-12-30

Automated audit of frontend/app.js for emoji in content, colours outside token blocks, and missing @container rules.
Related to design-standards.md §8 and #468.

## Summary
- Packages scanned: 24
- Missing @container responsive rules: 4
- Packages with emoji in content: 15
- Packages with colour literals outside token block: 5

## Details per package
### backup-manager
- Emoji in content: 6
  - `lass="bm-brand-icon" aria-hidden="true">🔄</span>
                <div><strong>Ba`
  - `${schedule.type === 'docker-compose' ? '🐳 Docker projects' : '📁 Folder'} · ${ret`
  - `ocker-compose' ? '🐳 Docker projects' : '📁 Folder'} · ${retentionText(schedule.re`
- Colour literals outside token block: 0
- @container rule present: yes

### domains
- Emoji in content: 1
  - `lass="dm-brand-icon" aria-hidden="true">🌐</span>
                <div><strong>Do`
- Colour literals outside token block: 0
- @container rule present: yes

### download-manager
- Emoji in content: 0
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-antivirus
- Emoji in content: 4
  - `lass="av-brand-icon" aria-hidden="true">🛡️</span>
                <div><strong>A`
  - `class="av-scan-icon" aria-hidden="true">🛡️</span>
                        <span>`
  - `class="av-scan-icon" aria-hidden="true">📁</span>
                        <span>C`
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-backup-vault
- Emoji in content: 4
  - `="bv-brand"><span class="bv-brand-icon">🗄️</span><span><strong>Backup Vault</str`
  - `bv-empty">
  <div class="bv-empty-icon">🗄️</div>
  <h3>No vault directory config`
  - `bv-empty">
  <div class="bv-empty-icon">📭</div>
  <h3>No generations yet</h3>
  `
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-books
- Emoji in content: 14
  - `st glyph = book.kind === 'audiobook' ? '🎧' : (book.format === 'pdf' ? '📄' : '📖')`
  - `book' ? '🎧' : (book.format === 'pdf' ? '📄' : '📖');
    return `<span class="bk-p`
  - `? '🎧' : (book.format === 'pdf' ? '📄' : '📖');
    return `<span class="bk-poster `
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-cleaner
- Emoji in content: 0
- Colour literals outside token block: 3
  - L130: .dc-btn.primary { background: var(--dc-accent); border-color: var(--dc-accent); color: #ffffff; }
  - L199: .dc-map-cell text { fill: #ffffff; font-size: 12px; font-weight: 700; pointer-events: none; }
  - L207: background: var(--dc-panel); box-shadow: 0 -6px 20px rgba(15, 23, 42, 0.08);
- @container rule present: yes

### ethos-docker
- Emoji in content: 1
  - `lass="dk-brand-icon" aria-hidden="true">🐳</span>
                    <div><stron`
- Colour literals outside token block: 3
  - L29: radial-gradient(circle at 8% 4%, var(--dk-glow-1, rgba(37, 99, 235, 0.08)), transparent 40%),
  - L30: radial-gradient(circle at 92% 96%, var(--dk-glow-2, rgba(21, 128, 61, 0.06)), transparent 40%),
  - L115: .dk-btn.primary { background: var(--dk-accent); border-color: var(--dk-accent); color: #fff; }
- @container rule present: yes

### ethos-editor
- Emoji in content: 1
  - ` ['ENV', '#ECD53F', '#1E1E1E'], lock: ['🔒', '#8A8A8A'], ini: ['INI', '#6E7681'],`
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-git-diff
- Emoji in content: 2
  - `dren(_el('div', 'gd-empty', 'No changes 🎉'));
        return;
    }
    box.appe`
  - `" title="Refresh status + current diff">🔄</button>
                <span class="`
- Colour literals outside token block: 0
- @container rule present: no
- **Missing @container** (deviation)

### ethos-kanban
- Emoji in content: 9
  - `kb-text-1);">
                    <span>🗂️</span> Kanban
                </h2>
 `
  - `ete-board" title="Delete current board">🗑</button>
                <div style="f`
  - `ta-kanban-act="refresh" title="Refresh">🔄</button>
            </div>

         `
- Colour literals outside token block: 0
- @container rule present: no
- **Missing @container** (deviation)

### ethos-music
- Emoji in content: 0
- Colour literals outside token block: 0
- @container rule present: no

### ethos-photos
- Emoji in content: 0
- Colour literals outside token block: 0
- @container rule present: no
- **Missing @container** (deviation)

### ethos-replication
- Emoji in content: 2
  - `rp-empty">
  <div class="rp-empty-icon">🗂️➡️🖥️</div>
  <h3>No sync jobs yet</h3>`
  - `mpty">
  <div class="rp-empty-icon">🗂️➡️🖥️</div>
  <h3>No sync jobs yet</h3>
  <`
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-sticky-notes
- Emoji in content: 5
  - `lass="sn-brand-icon" aria-hidden="true">🗒️</span>
                <div><strong>S`
  - `ed) badges.push('<span class="sn-badge">📌 Pinned</span>');
        if (note.due_`
  - `n note' : 'Pin note'}">${note.pinned ? '📌' : '📍'}</button>
                    <`
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-surveillance
- Emoji in content: 3
  - `            <span class="sv-brand-icon">📹</span>
                <div><strong>Ca`
  - `          <span style="font-size:22px;">📷</span>
            <b>${esc(cam.name)}`
  - `p="${escAttr(cam.id)}" title="Snapshot">📷</button>
        </div>
    </div>`;
}`
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-twin
- Emoji in content: 0
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-velvet
- Emoji in content: 1
  - `lass="vl-brand-icon" aria-hidden="true">🍑</span>
      <div><strong>Velvet</stro`
- Colour literals outside token block: 0
- @container rule present: yes

### ethos-video
- Emoji in content: 0
- Colour literals outside token block: 0
- @container rule present: no

### ethos-vpn
- Emoji in content: 1
  - `lass="vp-brand-icon" aria-hidden="true">🛡️</span>
                <div><strong>W`
- Colour literals outside token block: 0
- @container rule present: yes

### mail-server
- Emoji in content: 0
- Colour literals outside token block: 1
  - L169: .ms-btn.primary { background: var(--ms-accent); border-color: var(--ms-accent); color: #fff; }
- @container rule present: yes

### tailscale
- Emoji in content: 0
- Colour literals outside token block: 0
- @container rule present: no
- **Missing @container** (deviation)

### task-scheduler
- Emoji in content: 0
- Colour literals outside token block: 2
  - L2: .ts-root{color-scheme:light;--ts-bg:#eef2f7;--ts-side-bg:rgba(255,255,255,.88);--ts-panel:#fff;--ts-surface:#f4f5f7;--ts
  - L3: :root.dark .ts-root{color-scheme:dark;--ts-bg:#08111d;--ts-side-bg:rgba(2,6,23,.45);--ts-panel:rgba(148,163,184,.07);--t
- @container rule present: yes

### vmm
- Emoji in content: 3
  - ` <span class="glyph" aria-hidden="true">🖥️</span>
                <div><strong>V`
  - `: '0'}">
                ${entry.dir ? '📁' : '💿'} ${esc(entry.name)}${entry.dir `
  - `">
                ${entry.dir ? '📁' : '💿'} ${esc(entry.name)}${entry.dir ? '' :`
- Colour literals outside token block: 1
  - L85: .vmm-btn.primary { background: var(--vmm-accent); border-color: var(--vmm-accent); color: #fff; }
- @container rule present: yes
