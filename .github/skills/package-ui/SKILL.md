---
name: package-ui
description: "Build or restyle an EthOS Package Center app window. Use for new native packages, UI redesigns, or when a package does not look like AntiVirus / Backup Manager."
argument-hint: "Which package window needs the shared shell?"
---

# Shared package window shell

Package Center is one product. Every native package window must look and behave like the reference
implementations — **`backup-manager/frontend/app.js`** (newest) and
**`ethos-antivirus/frontend/app.js`** (canonical). `domains` and `vmm` follow the same shell.

Do not invent a second visual language: same rail width, same tokens, same panels, same table and
button sizes. Only the content and the product emoji change.

Human-readable standard — typography scale, token vocabulary, layout metrics, exception registry
and the known-deviation audit: **`docs/design-standards.md`**. This skill stays the agent-facing
contract; the doc is the reviewable summary.

## Contract

| Part | Rule |
|---|---|
| `ui.mode` | `native` (files-only module, `export function render(container, ctx)`) |
| Theme | Light palette on the root; `:root.dark .<prefix>-root` overrides. `color-scheme` in both. |
| Rail | `flex:none; width:218px; padding:20px 14px; border-right:1px solid var(--border); overflow-y:auto` |
| Brand | 26 px emoji + human product name + `EthOS package` / version line |
| Nav | Text-only buttons, 12 px / 600, `padding:9px 11px`, `border-radius:9px`, active `.is-active` |
| Foot | `margin-top:auto`; status pill (`ready` / `starting` / `offline`) + one short note |
| Main | `flex:1; min-width:0; overflow-y:auto; padding:24px 28px 32px` |
| Header | `<h1>` `clamp(22px, 3.4vw, 30px)`; 12 px muted subtitle; one `role="status"` line |
| Views | `display:flex; flex-direction:column; gap:14px; margin-top:16px` |
| Responsive | ≤780 px: rail becomes a horizontal strip, foot note hides, grids collapse to one column |
| Progress | `ctx.progress.startTask(...).update(...)/.finish(...)`; never a hand-rolled progress bar |
| Dialogs | `ctx.modal.confirm/alert/form`; never a second modal implementation |

### Theme vocabulary — one rule, no drift

Every native package styles with **its own palette tokens**: the `--pkg-*` block below (or a
consistently prefixed equivalent such as `--dc-*`, `--av-*`) with **≥ 8 variables**, a light base on
the root, a `:root.dark` override and `color-scheme` in both palettes. Component rules reference
only the package's own tokens.

- EthOS host variables (`--text-*`, `--surface-*`, `--bg-*`, `--border-*`, `--accent*`) are **not**
  a package palette. Styling with them *instead of* own tokens is contract drift: it follows the
  host theme but breaks the per-package checklist and makes a redesign learn a new vocabulary per
  app. The documented media exceptions (`ethos-video`, `ethos-music`) may reference host variables
  **in addition to** their own token block, never as a substitute.
- A raw literal palette (hard-coded hex/rgba outside the token block) is the same drift in the other
  direction — every rule has to be touched by a theme change.
- Either/or, with no third option: **own tokens, both themes** — or the package is not shippable.
- Enforced by S16 in the core QA sweep (`ethos-nas` → `scripts/ethos-qa static`): ≥ 8 own variables
  plus a theme switch required; host-variable-only styles warn ("contract drift"), literal-only
  styles warn, no tokens at all is an error.

## Skeleton

Copy this and replace `<prefix>`/`<Product>`; keep the class names and values identical.

### Tokens

```css
.<prefix>-root {
    color-scheme: light;
    --pkg-bg: #eef2f7;
    --pkg-side-bg: rgba(255, 255, 255, 0.88);
    --pkg-panel: #ffffff;
    --pkg-surface: #f4f5f7;
    --pkg-input-bg: #ffffff;
    --pkg-border: #e3e5e8;
    --pkg-text: #1f2430;
    --pkg-muted: #5b6472;
    --pkg-accent: #2563eb;
    --pkg-accent-soft: rgba(37, 99, 235, 0.10);
    --pkg-accent-border: rgba(37, 99, 235, 0.45);
    --pkg-green: #15803d;
    --pkg-green-soft: rgba(21, 128, 61, 0.12);
    --pkg-green-border: rgba(21, 128, 61, 0.35);
    --pkg-red: #b91c1c;
    --pkg-red-soft: rgba(185, 28, 28, 0.08);
    --pkg-red-border: rgba(185, 28, 28, 0.32);
    --pkg-amber: #b45309;
    --pkg-amber-soft: rgba(180, 83, 9, 0.10);
    --pkg-amber-border: rgba(180, 83, 9, 0.30);
    --pkg-hover: rgba(15, 23, 42, 0.06);
    display: flex;
    height: 100%;
    overflow: hidden;
    background:
        radial-gradient(circle at 8% 4%, var(--pkg-glow-1, rgba(37, 99, 235, 0.08)), transparent 40%),
        radial-gradient(circle at 92% 96%, var(--pkg-glow-2, rgba(21, 128, 61, 0.06)), transparent 40%),
        var(--pkg-bg);
    color: var(--pkg-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .<prefix>-root {
    color-scheme: dark;
    --pkg-bg: #08111d;
    --pkg-side-bg: rgba(2, 6, 23, 0.45);
    --pkg-panel: rgba(148, 163, 184, 0.07);
    --pkg-surface: rgba(15, 23, 42, 0.45);
    --pkg-input-bg: rgba(2, 6, 23, 0.55);
    --pkg-border: rgba(148, 163, 184, 0.22);
    --pkg-text: #e2e8f0;
    --pkg-muted: #94a3b8;
    --pkg-accent: #38bdf8;
    --pkg-accent-soft: rgba(56, 189, 248, 0.14);
    --pkg-accent-border: rgba(56, 189, 248, 0.55);
    --pkg-green: #4ade80;
    --pkg-green-soft: rgba(74, 222, 128, 0.14);
    --pkg-green-border: rgba(74, 222, 128, 0.45);
    --pkg-red: #f87171;
    --pkg-red-soft: rgba(248, 113, 113, 0.12);
    --pkg-red-border: rgba(248, 113, 113, 0.45);
    --pkg-amber: #fbbf24;
    --pkg-amber-soft: rgba(251, 191, 36, 0.10);
    --pkg-amber-border: rgba(251, 191, 36, 0.45);
    --pkg-hover: rgba(148, 163, 184, 0.09);
}
/* Typed keyboard focus ring (#189): one scoped catch-all per shell. The accent
   token is defined in both theme blocks above, so the ring renders in light and
   dark alike; never ship `outline:none` without a replacement like this. */
.<prefix>-root :focus-visible { outline: 2px solid var(--pkg-accent); outline-offset: 2px; }
```

### Markup

```html
<div class="<prefix>-root">
  <aside class="<prefix>-side">
    <div class="<prefix>-brand">
      <span class="<prefix>-brand-icon" aria-hidden="true">🧩</span>
      <div><strong>Product name</strong><small>EthOS package</small></div>
    </div>
    <nav class="<prefix>-nav" aria-label="Product sections">
      <button class="<prefix>-nav-item is-active" type="button">Overview</button>
      <!-- one text-only button per section -->
    </nav>
    <div class="<prefix>-side-foot">
      <span class="<prefix>-pill starting" role="status" aria-live="polite">Connecting…</span>
      <span class="<prefix>-side-note">One short sentence about the data.</span>
    </div>
  </aside>
  <main class="<prefix>-main">
    <header>
      <h1>Overview</h1>
      <p class="<prefix>-page-sub">One-line description.</p>
      <p class="<prefix>-status" role="status" aria-live="polite">Ready.</p>
    </header>
    <div class="<prefix>-view">
      <section class="<prefix>-panel"> … </section>
    </div>
  </main>
</div>
```

## Required class inventory

Use these names (prefix them consistently, e.g. `bm-`, `av-`, `dm-`, `vm-`). Values are part of the
contract, not suggestions.

| Class | Purpose / key values |
|---|---|
| `.sidebar` family | `218px`, `20px 14px`, `border-right`, brand/nav/foot |
| `.nav-item` | `padding:9px 11px`, `radius 9px`, `12px/600`, `.is-active` = accent-soft |
| `.pill` | `5px 10px`, `radius 999px`, `10px/700`; tones `ready/starting/offline` |
| `.status` | `min-height:18px`, `12px/600`, accent; `.error` red, `.warn` amber |
| `.panel` | `padding:17px 18px`, `radius 15px`, `border 1px`, panel background |
| `.summary` | 4 equal tiles; `9px` uppercase labels, `20px` tabular values |
| `.toolbar` | title block left, `.row` of `.btn`s right, wraps |
| `.table` | `11px`; `8px 9px` cells; `9px` uppercase headers; `.path` mono, `.num` right, `.actions` right |
| `.btn` | `8px 13px`, `radius 9px`, `11px/600`, `min-height:32px`; `.primary`, `.danger`, `.small` (`4px 9px`, `10px`, `min-height:32px`) |
| `.input` | `9px 11px`, `radius 9px`, `12px` monospace |
| `.field` | label uppercase `10px`; 6 px gap; `.fields` 2-column grid, `.full` spans |
| `.tag` | `3px 8px`, `radius 999px`, `10px` mono; `is-ok/is-bad/is-warn/is-info` |
| `.empty` | dashed border, `24px` padding, centered `11px` muted |
| `.startup` | amber callout (`9px 11px`, `radius 9px`); `.error` red, `.info` blue |
| `.def-grid` | auto-fit cards (label + value) for read-only facts |
| `.form-actions` | right-aligned buttons, top border |

## Table sorting standard (ethos-packages#193)

Every **data table** in a native package must offer user-facing sorting. Two accepted forms:

1. **Sortable column headers** — `<th><button class="xx-sort" data-action="sort"
   data-sort="<key>">…</button></th>` toggling asc/desc, with `aria-sort` on the `<th>` and the typed
   `:focus-visible` ring. Reference implementation: `ethos-cleaner/frontend/app.js` (`.dc-sort`,
   header buttons + drill links). Use for tables whose columns are directly comparable (name, size,
   date, status).
2. **Explicit sort control** — a select/segmented control in the toolbar with
   `data-testid="<pkg>-sort"` when header sorting does not fit the semantics (e.g. queue order that
   drag-and-drop also edits). Reference: `download-manager` (`dm-sort`).

Rules of thumb:

- Sorting is client-side over the loaded rows; no server round-trip unless the table is paginated.
- Sort buttons inherit header typography (`font: inherit; letter-spacing: inherit`) — copy `.dc-sort`
  CSS, do not invent a second style.
- Every sort control gets a `data-testid` for Playwright tests.
- **Escape hatch:** fixed, small system lists (≲10 rows, not user-generated) may stay unsorted —
  document the reason in the package; do not add sort UI for noise.

Rollout: packages whose tables have neither form get their own child ticket of #193 (one per
package). `download-manager` and `ethos-books` already comply (explicit controls); `ethos-cleaner`
is the reference implementation — it is **not** an exception.

## Mobile polish — safe area, touch targets, landscape (ethos-packages#171)

Phone coverage happens through the EthOS PWAs, but native windows can still be opened fullscreen on
a phone. Three small rules keep every shell usable there; `backup-manager` and `ethos-music` are the
reference implementations, the pattern is for **all** shells:

1. **Safe area (notch / home indicator).** Respect `env(safe-area-inset-*)` on the edges the shell
   owns — pattern: ethos-nas `frontend/static/css/books.css`. Shell root: one line covers all four
   insets (`.bm-root { padding: env(safe-area-inset-top) env(safe-area-inset-right)
   env(safe-area-inset-bottom) env(safe-area-inset-left); }`); bottom bars add the inset to their
   own padding (`.em-nav { padding: … calc(8px + env(safe-area-inset-bottom)) }`). `ethos-video`
   already does this in its player; remaining shells adopt it the same way.
2. **Touch targets.** Interactive controls keep `min-height: 32px` on desktop (desktop-first
   compromise — dense table buttons stay compact); under `@media (hover: none)` raise buttons and
   nav items to the 44 px platform minimum (`.bm-btn, .bm-btn.small { min-height: 44px }`,
   `.bm-nav-item { min-height: 44px; display:flex; align-items:center }`). Icon-only controls get
   ≥32 px hit boxes on touch.
3. **Landscape / short viewports.** Width-based breakpoints alone put the desktop rail on an
   812×375 landscape phone. Key the compact layout on height too:
   `@media (max-width: 780px), (max-height: 500px) { … }`. The horizontal nav strip gets
   `scrollbar-width: thin; -webkit-overflow-scrolling: touch` so off-screen positions are
   discoverable.

## Window-width responsiveness — container queries (ethos-packages#170)

A native package renders as a blob module **inside** a resizable ethos-nas window
(`.window-body`, `MIN_WIN_W = 400`), not in an iframe and not at viewport scale.
`@media (max-width: …)` therefore answers to the **browser viewport**, so narrowing
the window on a wide desktop never triggers the compact layout — the 218 px rail
stays and gets clipped. Key width breakpoints on the **window** instead:

1. **Declare the mount element as a named container** in `render(container, ctx)`:
   `container.style.containerType = 'inline-size';`
   `container.style.containerName = '<pkg>-window';` (e.g. `bm-window`, `ed-window`).
   Declare it on the *mount element*, not on your root: a container cannot query
   itself, and shell rules usually restyle the root too (`flex-direction`).
2. **Width breakpoint → `@container`:** `@container bm-window (max-width: 780px) { … }`.
3. **Height breakpoint stays `@media`:** landscape phones (812×375) are fullscreen,
   where viewport ≈ window — keep `@media (max-height: 500px)` for the compact layout.
4. **No duplication:** keep the compact ruleset in one string (e.g.
   `const COMPACT_RULES = \`…\`;`) and interpolate it into both at-rules
   (`backup-manager` reference; `ethos-editor` #169 was the first adopter).

Guards pin the pattern as source assertions (`tests/test_mobile_p3.py`,
`ethos-editor/tests/test_editor_chat_responsive.py`). Rendered proof harness:
`docs/audits/assets/ui-audit-170/` (400 px window @ 1280 px viewport, before/after).

## Definition of done

- [ ] Native module renders with no iframe and no page errors.
- [ ] Rail is 218 px, text-only nav, active item, status pill + note in the foot.
- [ ] Content uses panels/summary/tables/tags; no custom cards with different radii or fonts.
- [ ] Long actions use `ctx.progress`; confirms use `ctx.modal`.
- [ ] Light **and** dark screenshots match AntiVirus/Backup Manager.
- [ ] Keyboard focus shows the typed `:focus-visible` ring (accent token, both themes) —
      skeleton rule above (#189).
- [ ] ≤780 px renders as a horizontal strip with one-column grids; the width breakpoint is a
      `@container` query on the mount element (#170), and `@media (max-height: 500px)`
      applies the same compact layout (landscape phones).
- [ ] Safe-area insets respected on shell edges; touch controls ≥32 px (44 px under `hover:none`).
- [ ] Every interactive element has a `data-testid` (or a stable action attribute) for tests.
- [ ] Data tables offer sorting — sortable headers (`dc-sort` pattern) or an explicit control — or the
      fixed-small-list escape hatch is documented (#193).
- [ ] Version + changelog bumped; `ethos-pack build/sign/verify` passes.

## Do not

- Do not hard-code surface/text colours outside the token block.
- Do not style with EthOS host variables or a literal palette instead of your own token block
  (see "Theme vocabulary — one rule, no drift" above).
- Do not use teal/purple gradients, glassmorphism, or a different accent.
- Do not add a second progress component or modal system. Dialogs go through
  `ctx.modal.{confirm,alert,form}` only — no package ships its own overlay with
  hand-rolled Escape/Enter/backdrop handling. (Decision #194: ethos-photos' bulk-share
  dialog was the last custom overlay (`ps-share-overlay`); it migrated to
  `ctx.modal.form`, so no native package keeps a modal exception.)
- Do not put emoji icons in the nav (brand emoji only).
- Do not copy another package's *content*; copy only the layout and tokens.

## Legacy exceptions

`ethos-video` (cinema media layout) and `ethos-music` (Spotify-style media layout) may keep their
own layout. Any **new**
native package or redesign must follow this skill; do not extend the exception.

`ethos-video` is the documented media exception: full-bleed top nav / bottom tab bar on phones,
backdrop hero, poster shelves, detail page, immersive player. It still uses the EthOS theme
variables and both palettes, `ctx.notifications`, `ctx.progress`, `ctx.modal.confirm`,
`ctx.pickFolder` and `data-testid`; Settings and popovers keep the panel/tag/token vocabulary.

`ethos-music` follows the same media pattern — a bottom tab bar matching the EthOS Music phone app,
cover cards, a mini player and an immersive full-screen player. It uses the EthOS theme variables
and both palettes, `ctx.notifications`, `ctx.progress`, `ctx.share` and `data-testid`, and keeps long
lists cheap (`chunkedList`, `content-visibility`) so a big library still opens instantly.
