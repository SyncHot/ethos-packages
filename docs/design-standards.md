# EthOS visual design standard

Status: 2026-12-28 · canonical for **every EthOS window** — core apps (ethos-nas) and
native packages (ethos-packages). Tracked in ethos-packages#468.

One visual language for the whole product. This document is the human-readable
standard; the agent-facing contracts are `.github/skills/package-ui/SKILL.md`
(layout + skeleton), `.github/skills/package-theme/SKILL.md` (palette) and
`.github/skills/package-icon/SKILL.md` (icons). Where this document and a skill
disagree, the skill wins for packages and `ethos-nas/docs/app-ui.md` wins for
core apps — fix this document, do not fork the rules.

| Surface | Implementation | Reference |
|---|---|---|
| Core apps (ethos-nas) | `frontend/static/css/ethos-ui.css` (`.ui-*`) + `core/ui-shell.js` (`mountShell()`) | any shell app; contract in `ethos-nas/docs/app-ui.md` |
| Native packages | per-package token block (`--pkg-*` or prefixed equivalent) + shared shell layout | `backup-manager/frontend/app.js` (newest), `ethos-antivirus/frontend/app.js` (canonical), `domains`, `vmm` |
| Port/iframe UIs | own origin, `?theme=light\|dark` + `prefers-color-scheme` fallback | package README |

## 1. One visual language — no new languages

Every window reuses the same layout and metrics: 218 px rail, text-only nav,
panels, summary tiles, tables, tags, status pill. A one-off layout is a review
blocker. Core apps express the shell with EthOS theme tokens (`--ui-*`);
packages express the same contract with their own token block (§3). Copy a
reference package's *layout and tokens* — never its *content*.

**Exception registry (closed — do not extend):**

| App | Exception |
|---|---|
| `ethos-video` | cinema/media layout: full-bleed nav / bottom tab bar, backdrop hero, poster shelves, immersive player. Still: theme variables, both palettes, `ctx.notifications`, `ctx.progress`, `ctx.modal.confirm`, `ctx.pickFolder`, `data-testid`; Settings/popovers keep the panel/tag vocabulary |
| `ethos-music` | media layout: bottom tab bar, cover cards, mini player, immersive player; same obligations as above plus `ctx.share` and cheap long lists (`chunkedList`, `content-visibility`) |
| `files.js`, `terminal.js`, login overlay (core) | documented core exceptions — explorer panes / xterm surface / pre-desktop overlay |

New packages and redesigns must not copy an exception.

## 2. Typography

**Font stacks** (the only two):

```css
/* UI text — set once on the package root / .ui-shell */
font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
/* paths, keys, numeric values, tags, small buttons */
font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
```

No webfonts, no other families. Buttons/inputs/selects inherit (`font-family: inherit`).

**Scale** (px; weights and letter-spacing as noted):

| Element | Size / weight | Notes |
|---|---|---|
| Page title `h1` | `clamp(22px, 3.4vw, 30px)`, ls `-0.02em` | one per view, `margin:0` |
| Subtitle | 12 px, muted, lh 1.5 | directly under `h1` |
| Status line | 12 px / 600, accent; `.error` red, `.warn` amber; min-height 18 px | the `role="status"` line under the header |
| Panel title `h2` | 13 px | inside panels |
| Brand name | 14 px, ls `-0.01em`; “EthOS package” line 10 px muted | rail brand, with 26 px emoji |
| Nav item | 12 px / 600 | text-only, no icons |
| Summary label | 9 px uppercase, ls `0.1em`, muted | tile caption |
| Summary value | 20 px, `font-variant-numeric: tabular-nums` | tile value |
| Table body | 11 px | cells `8px 9px`, border-bottom |
| Table header | 9 px uppercase, ls `0.08em`, muted, nowrap | |
| Button | 11 px / 600; `.small` 10 px mono | min-height 32 px |
| Input / select | 12 px mono | paths and keys |
| Field label | 10 px uppercase, ls `0.09em`, muted | or 12 px/600 in dense forms |
| Tag pill | 10 px mono | states (§5) |
| Rail-foot status pill | 10 px / 700 | ready / starting / offline |
| Hint / foot note | 10 px, lh 1.5–1.6, muted | |

Numbers that align in columns get `tabular-nums` and right alignment (`.num`).

## 3. Color tokens — “one rule, no drift”

Every native package styles with **its own palette tokens**: a `--pkg-*` block
(or a consistently prefixed equivalent such as `--bm-*`, `--av-*`, `--dc-*`)
with **≥ 8 variables**, a light base on the root, a `:root.dark` override and
`color-scheme` in both palettes. Component rules reference only the package's
own tokens.

**Required vocabulary** (light / dark values follow the reference packages):

| Token | Role |
|---|---|
| `--pkg-bg` | window background (radial glow optional via `--pkg-glow-1/2`) |
| `--pkg-side-bg` | rail background (may be translucent) |
| `--pkg-panel` | panel / card surface |
| `--pkg-surface` | tiles, buttons, inset surfaces |
| `--pkg-input-bg` | input / select background |
| `--pkg-border` | all borders |
| `--pkg-text` / `--pkg-muted` | primary / secondary text |
| `--pkg-accent` + `-soft` + `-border` | accent, active nav fill, primary button |
| `--pkg-green` / `--pkg-red` / `--pkg-amber` each with `-soft` + `-border` | ok / bad / warn states (pills, tags, callouts) |
| `--pkg-hover` | hover wash |
| `--pkg-tag-bg` / `-border` / `-text` | neutral tag pill |

Rules:

- **Own tokens are the palette.** EthOS host variables (`--text-*`,
  `--surface-*`, `--bg-*`) are *not* a package palette — styling with them
  instead of your own block is contract drift. The media exceptions may
  reference host variables **in addition to** their token block, never as a
  substitute.
- **No raw literals outside the token block** — no `#hex`/`rgba()` in component
  rules; every rule must survive a theme change untouched.
- No teal/purple gradients, no glassmorphism, no accent other than the token.
- Translucency and glow gradients need a lighter variant in light mode (dark
  radials over white look like dirt) — keep them in `--pkg-glow-*`.
- Contrast: body/secondary text ≥ 4.5:1, large text ≥ 3:1, focus rings visible
  on both surfaces.

**Core apps** use the shared `--ui-*` vocabulary from `ethos-ui.css`
(`--ui-accent(-soft/-border)`, `--ui-ok/bad/warn/info` each with `-soft`/
`-border`, `--ui-panel`, `--ui-surface`, `--ui-side-bg`, `--ui-input-bg`,
`--ui-border`, `--ui-hover`, `--ui-selection`, `--ui-glow-1/2`) plus the host
theme layer (`--bg-primary`, `--surface-0..2`, `--text-1..3`). Never hardcode a
colour in an app template.

## 4. Layout metrics

| Part | Rule |
|---|---|
| Root | `display:flex; height:100%; overflow:hidden`; palette scoped to the root element; safe-area padding `env(safe-area-inset-*)` |
| Rail | `flex:none; width:218px; padding:20px 14px; border-right; overflow-y:auto` |
| Brand | 26 px emoji + product name (14 px) + `EthOS package` (10 px muted); window title stays with the window manager |
| Nav | text-only buttons, `9px 11px`, radius 9 px, gap 2 px, 12 px/600; `.is-active` = `--pkg-accent-soft` + text colour (never a solid accent block); `:focus-visible` ring |
| Foot | pinned with `margin-top:auto`: status pill (ready / starting / offline) + one short 10 px note |
| Main | `flex:1; min-width:0; overflow-y:auto; padding:24px 28px 32px` |
| Header | `h1` (§2) + 12 px muted subtitle + one `role="status"` line |
| Views | flex column, `gap:14px`, `margin-top:16px` |
| Panel | `padding:17px 18px; border:1px solid border; border-radius:15px; background:panel` |
| Summary | grid `repeat(4, 1fr)`, gap 9 px; tile `padding:11px`, radius 10 px, surface bg; 9 px uppercase label + 20 px tabular value |
| Table | 11 px; cells `8px 9px`; header 9 px uppercase muted; `.num` right-aligned tabular, `.path` mono break-all, `.actions` right nowrap; last row no border |
| Buttons | `padding:8px 13px`, radius 9 px, min-height 32 px, 11 px/600; `.primary` = accent-soft + accent-border; `.danger` = red; `.small` = `4px 9px`, 10 px mono |
| Inputs | `padding:9px 11px`, radius 9 px, 12 px mono, input-bg |
| Tags | inline-flex, `3px 8px`, radius 999 px, 10 px mono, nowrap |
| Empty state | dashed border, `padding:24px`, centered, muted 11 px, radius 11 px |
| Callout (startup/warn) | `9px 11px`, radius 9 px, amber-soft bg + amber border; `.error` red variant; 11 px lh 1.55 |

## 5. Components and states

- **Status pill** (rail foot): `ready` green / `starting` amber / `offline` red —
  soft bg + semantic border + semantic text, never solid fills with white text.
- **Tags**: `.is-ok` / `.is-bad` / `.is-warn` / `.is-info` map to the green/red/
  amber/accent token triplets. States are tags and text — **no emoji icons** in
  content, nav or anything notification-shaped (emoji belong to the brand only).
- **Loading**: skeleton rows while fetching; **error**: visible error state with
  the failing action named; **empty**: dashed empty state. Never a dead screen.
- **Data tables sort** (#193): sortable headers (`dc-sort` pattern, buttons
  inherit header typography) or an explicit control — or the fixed-small-list
  escape hatch documented in the ticket.
- **Icons**: core apps use `uiIcon(name, size)`; packages use the manifest icon
  for identity only. Interactive elements carry `data-testid`.

## 6. Themes — light and dark are mandatory

EthOS persists one theme for the whole session: `<html>` carries `light` or
`dark` (`localStorage['ethos-theme']`, topbar toggle flips it at runtime).

- Native packages: light palette on the root, `:root.dark` override, both with
  `color-scheme`. No dark-only palettes.
- Port/iframe UIs: receive `?theme=light|dark` and must also fall back to
  `prefers-color-scheme`.
- Screenshot every window in **light and dark** before publishing — both themes
  are part of the shell, not an afterthought.

## 7. Feedback — one Notification Center, one progress, one modal

Packages plug into EthOS; they never build their own feedback UI (a local
notification UI is a review blocker — it double-renders the unread count):

```js
ctx.notifications.toast('Scan finished', 'success');   // transient toast
ctx.notifications.emit({ kind: 'info', title: '…', message: '…',
  action: { label: 'Open', appId: 'pkg-antivirus' } }); // persisted in the sheet
ctx.progress.startTask();                              // long work → shared panel
ctx.modal.confirm({ … });                              // confirms — never hand-roll
ctx.pickFolder({ roots: ['/home', '/mnt', '/media'] }); // path selection
ctx.log('info', 'Scan started', path);                 // one log system (EthOS Logs app)
```

- Long-running work: `ctx.progress.startTask()` then **one** `emit()` at the end.
- Dialogs go through `ctx.modal.{confirm,alert,form}` only — no package ships
  its own overlay with hand-rolled Escape/Enter/backdrop handling (#194).
- Backend/container logs go to stdout/stderr; a package never ships a log viewer.
- Full contract: `ethos-nas/docs/notifications.md`, `docs/logs.md`.

## 8. Responsiveness — window width, not viewport (#170/#171)

A native package renders as a blob module inside a resizable ethos-nas window
(`MIN_WIN_W = 400 px`), so `@media (max-width: …)` answers to the **browser
viewport** and never fires when the window narrows on a wide desktop.

- Declare the mount element as a **named inline-size container** in `render()`
  (`container-name: pkg-window; container-type: inline-size`) and key the width
  breakpoint on `@container (max-width: 780px)`.
- Keep one height rule as `@media (max-height: 500px)` — landscape phones are
  fullscreen, where viewport ≈ window. One ruleset feeds both at-rules.
- Compact layout: rail becomes a horizontal strip (`width:auto`, row, overflow-x
  auto), foot note hides, nav goes row + nowrap, grids collapse to one column,
  main padding drops to 16 px.
- Touch targets ≥ 32 px (44 px under `hover:none`); safe-area insets respected
  on shell edges.
- Guards pin the pattern as source assertions (`tests/test_mobile_p3.py`,
  `ethos-editor/tests/test_editor_chat_responsive.py`).

## 9. Accessibility

- `data-testid` on every interactive element (tests + Playwright).
- Typed `:focus-visible` ring — `outline:2px solid var(--pkg-accent);
  outline-offset:1–2px` — visible in both themes (#189).
- Keyboard operability for nav, tables (sorting controls) and dialogs; the
  status line is `role="status"`; icon-only buttons get an accessible name.
- Contrast per §3.

## 10. Identity — manifest, icon, window

- `manifest.name` is the human-readable product name (no package id, no `pkg-`
  prefix); EthOS renders the window header and taskbar entry from `name` +
  `icon_url`. Bump the version so installed clients refresh the identity.
- `icon.svg`: 256×256 viewBox, rounded-square background (`rx="56"`), no text,
  legible at 20 px; absolute HTTPS `icon_url`; listed in `files[]`. The emoji
  `icon` stays as the desktop-shortcut fallback.
- Native modules must not set the window title themselves.

## 11. Known deviations (audit 2026-12-28)

| App | Deviation | Fix |
|---|---|---|
| **Failover** (`ethos-twin`) | Own 6-variable `--twin-*` token block (no semantic variants); hardcoded `#16a34a`/`#f59e0b`/`#dc2626` outside the token block; emoji status icons in content (🔍✅⚠️❌); `.twin-card` (radius 12, `max-width:560px`) instead of panels/summary/tags; `h2`/`h3` headers, no subtitle / `role="status"` line; rail without brand emoji, foot pill or note; active nav = solid accent; zero responsive rules (218 px rail clips in narrow windows); no `ctx.modal.confirm`; `setInterval` poller never cleaned up | ethos-packages#469 |

The audit is a snapshot — re-run it after #469 lands and delete the row when
the app conforms. Any new deviation found during review gets added here **and**
a ticket in the same session; “it looks fine” is not a review outcome.

## 12. Where the rules live

| Artifact | Audience |
|---|---|
| `docs/design-standards.md` (this file) | humans — the full standard |
| `.github/skills/package-ui/SKILL.md` | agents — layout contract, skeleton, class inventory, definition of done |
| `.github/skills/package-theme/SKILL.md` | agents — palette rule, contrast, token block |
| `.github/skills/package-icon/SKILL.md` | agents — icon + identity |
| `AGENTS.md` → “Native package UI shell (mandatory)” | agents — review gate summary |
| `ethos-nas/docs/app-ui.md` + `frontend/static/css/ethos-ui.css` + `tests/test_app_ui.py` | core apps — the same shell, `.ui-*` implementation |

## Definition of done

- [ ] Native module renders with no iframe and no page errors.
- [ ] Rail is 218 px, text-only nav, active item (accent-soft), status pill + note in the foot.
- [ ] Content uses panels/summary/tables/tags; no custom cards with different radii or fonts.
- [ ] Typography matches §2; zero literals outside the token block; ≥ 8 tokens, both palettes.
- [ ] Long actions use `ctx.progress`; confirms use `ctx.modal`; feedback via `ctx.notifications`.
- [ ] Light **and** dark screenshots match AntiVirus/Backup Manager.
- [ ] `:focus-visible` ring typed and visible in both themes; `data-testid` on interactive elements.
- [ ] ≤ 780 px window renders as a horizontal strip with one-column grids (`@container`); `@media (max-height:500px)` applies the same compact layout; safe-area insets respected.
- [ ] Data tables offer sorting or document the escape hatch (#193).
- [ ] Version + changelog bumped; `ethos-pack build/readme/lint/sign/verify` passes.

## Do not

- Do not hard-code surface/text colours outside the token block.
- Do not style with EthOS host variables or a literal palette instead of your own token block.
- Do not use teal/purple gradients, glassmorphism, or a different accent.
- Do not add a second progress component, modal system, toast or log viewer.
- Do not put emoji icons in the nav, content or notification shapes (brand emoji only).
- Do not copy another package's *content*; copy only the layout and tokens.
- Do not extend the exception registry (§1) without a documented approval.

## Appendix A: Reference Screenshots

Light / dark reference windows for the canonical shell. Screenshots are stored in `docs/design-standards/assets/`.

**Backup Manager**
- Light overview: `docs/design-standards/assets/backup-manager-overview-light.png`
- Dark overview: `docs/design-standards/assets/backup-manager-overview-dark.png`

**EthOS Antivirus**
- Light overview: `docs/design-standards/assets/antivirus-overview-light.png`
- Dark overview: `docs/design-standards/assets/antivirus-overview-dark.png`

See `docs/design-standards-cheat-sheet.md` for a one-page quick review.

## Appendix B: Cheat Sheet

A one-page quick reference is maintained at `docs/design-standards-cheat-sheet.md`.
