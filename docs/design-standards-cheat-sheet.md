# EthOS Design Standards – Quick Cheat Sheet

**One visual language for every EthOS window.** See `docs/design-standards.md` for full spec.

## Layout
- Rail 218 px, text-only nav, 9 px 11 px buttons, radius 9 px
- Main padding 24 px 28 px 32 px; views gap 14 px
- Panel: 17 px 18 px pad, 1 px border, radius 15 px, bg = `--pkg-panel`
- Summary grid 4 cols, tile pad 11 px, radius 10 px

## Typography
- UI: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`
- Mono: `ui-monospace, SFMono-Regular, Menlo, monospace`
- H1 22–30 px clamp, subtitle 12 px muted, nav 12 px/600, table body 11 px, label 10 px uppercase

## Tokens (≥8, own block)
`--pkg-bg`, `--pkg-side-bg`, `--pkg-panel`, `--pkg-surface`, `--pkg-input-bg`, `--pkg-border`, `--pkg-text`, `--pkg-muted`, `--pkg-accent(+soft/border)`, `--pkg-green/red/amber(+soft/border)`, `--pkg-hover`, `--pkg-tag-*`
- Light base on root, `:root.dark` override, `color-scheme` both
- No raw hex/rgba outside token block

## Components
- Status pill rail foot: ready green / starting amber / offline red
- Tags `.is-ok/.is-bad/.is-warn/.is-info` map to semantic tokens; no emoji in content/nav
- Buttons min-height 32 px, primary = accent-soft + accent-border
- Inputs 12 px mono, radius 9 px
- Empty state dashed border, 24 px pad
- Callout amber/red soft bg + border

## Themes
- Both light & dark mandatory, persisted `<html>` theme
- Screenshots every window in both themes before publish
- Port/iframe UIs: `?theme=light|dark` + `prefers-color-scheme` fallback

## Feedback
- `ctx.notifications.toast/emit`, `ctx.progress.startTask()`, `ctx.modal.confirm/alert/form`
- No package-local notification UI, modal or log viewer

## Responsiveness
- `@container (max-width:780px)` compact: rail horizontal strip, grids 1 col, main pad 16 px
- Touch targets ≥32 px, safe-area insets respected

## Accessibility
- `data-testid` on every interactive element
- `:focus-visible` ring 2 px solid accent, offset 1–2 px, visible both themes
- Contrast body ≥4.5:1, large ≥3:1

## Definition of Done
- Rail 218 px, text nav, status pill + note
- Panels/summary/tables/tags, no custom cards
- Typography §2, ≥8 tokens, both palettes
- `ctx.progress`, `ctx.modal`, `ctx.notifications`
- Light & dark screenshots match reference
- Focus ring + `data-testid` present
- Responsive ≤780 px container, `@media (max-height:500px)` compact
- Version bumped, `ethos-pack build/readme/lint/sign/verify` passes

**Reference:** Backup Manager, EthOS Antivirus – see appendix screenshots.