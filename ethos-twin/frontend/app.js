// Failover UI (package: ethos-twin)
// Visual contract: shared EthOS package shell — docs/design-standards.md,
// skill .github/skills/package-ui. References: backup-manager (newest),
// ethos-antivirus (canonical). API contract unchanged: ctx.proxy
// GET/POST /api/twin/config, GET /api/twin/status (#469).

/* #170 — window-width responsiveness: the package renders as a blob module
   inside a resizable ethos-nas window (MIN_WIN_W = 400 px), so the compact
   layout must key on the WINDOW width, not the browser viewport. render()
   declares the mount element as a named inline-size container (`tw-window`);
   the width breakpoint is a @container query. The height breakpoint stays
   @media — landscape phones (812×375) are fullscreen, where viewport ≈ window.
   One ruleset feeds both at-rules (no duplication). Pattern: backup-manager
   #170 (`bm-window`), documented in skill package-ui. */
const COMPACT_RULES = `
    .tw-root { flex-direction: column; }
    .tw-side { width: auto; flex-direction: row; align-items: center; gap: 10px; padding: 10px 12px; border-right: 0; border-bottom: 1px solid var(--tw-border); overflow-x: auto; scrollbar-width: thin; -webkit-overflow-scrolling: touch; }
    .tw-brand { padding: 0; }
    .tw-brand small, .tw-side-note { display: none; }
    .tw-nav { flex-direction: row; }
    .tw-nav-item { white-space: nowrap; }
    .tw-side-foot { margin: 0 0 0 auto; padding: 0; }
    .tw-main { padding: 16px; }
    .tw-summary, .tw-fields { grid-template-columns: 1fr; }
`;

const STYLE = `
.tw-root {
    color-scheme: light;
    --tw-bg: #eef2f7;
    --tw-side-bg: rgba(255, 255, 255, 0.88);
    --tw-panel: #ffffff;
    --tw-surface: #f4f5f7;
    --tw-input-bg: #ffffff;
    --tw-border: #e3e5e8;
    --tw-text: #1f2430;
    --tw-muted: #5b6472;
    --tw-accent: #2563eb;
    --tw-accent-soft: rgba(37, 99, 235, 0.10);
    --tw-accent-border: rgba(37, 99, 235, 0.45);
    --tw-green: #15803d;
    --tw-green-soft: rgba(21, 128, 61, 0.12);
    --tw-green-border: rgba(21, 128, 61, 0.35);
    --tw-red: #b91c1c;
    --tw-red-soft: rgba(185, 28, 28, 0.08);
    --tw-red-border: rgba(185, 28, 28, 0.32);
    --tw-amber: #b45309;
    --tw-amber-soft: rgba(180, 83, 9, 0.10);
    --tw-amber-border: rgba(180, 83, 9, 0.30);
    --tw-hover: rgba(15, 23, 42, 0.06);
    --tw-tag-bg: rgba(37, 99, 235, 0.08);
    --tw-tag-border: rgba(37, 99, 235, 0.28);
    --tw-tag-text: #1e40af;
    --tw-glow-1: rgba(37, 99, 235, 0.08);
    --tw-glow-2: rgba(21, 128, 61, 0.06);
    display: flex; height: 100%; overflow: hidden;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    background: radial-gradient(1100px 480px at 88% -12%, var(--tw-glow-1), transparent 60%),
                radial-gradient(900px 420px at -12% 112%, var(--tw-glow-2), transparent 55%),
                var(--tw-bg);
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    color: var(--tw-text);
}
.tw-root, .tw-root * { box-sizing: border-box; }
.tw-root [hidden] { display: none !important; }
.tw-root button, .tw-root input, .tw-root select { font-family: inherit; }
:root.dark .tw-root {
    color-scheme: dark;
    --tw-bg: #08111d;
    --tw-side-bg: rgba(2, 6, 23, 0.45);
    --tw-panel: rgba(148, 163, 184, 0.07);
    --tw-surface: rgba(15, 23, 42, 0.45);
    --tw-input-bg: rgba(2, 6, 23, 0.55);
    --tw-border: rgba(148, 163, 184, 0.22);
    --tw-text: #e2e8f0;
    --tw-muted: #94a3b8;
    --tw-accent: #38bdf8;
    --tw-accent-soft: rgba(56, 189, 248, 0.14);
    --tw-accent-border: rgba(56, 189, 248, 0.55);
    --tw-green: #4ade80;
    --tw-green-soft: rgba(74, 222, 128, 0.14);
    --tw-green-border: rgba(74, 222, 128, 0.45);
    --tw-red: #f87171;
    --tw-red-soft: rgba(248, 113, 113, 0.12);
    --tw-red-border: rgba(248, 113, 113, 0.45);
    --tw-amber: #fbbf24;
    --tw-amber-soft: rgba(251, 191, 36, 0.10);
    --tw-amber-border: rgba(251, 191, 36, 0.45);
    --tw-hover: rgba(148, 163, 184, 0.09);
    --tw-tag-bg: rgba(56, 189, 248, 0.10);
    --tw-tag-border: rgba(56, 189, 248, 0.25);
    --tw-tag-text: #bae6fd;
    --tw-glow-1: rgba(56, 189, 248, 0.16);
    --tw-glow-2: rgba(74, 222, 128, 0.10);
}

/* Rail */
.tw-side { flex: none; width: 218px; display: flex; flex-direction: column; gap: 16px; padding: 20px 14px; border-right: 1px solid var(--tw-border); background: var(--tw-side-bg); overflow-y: auto; }
.tw-brand { display: flex; align-items: center; gap: 10px; padding: 0 8px; }
.tw-brand-icon { font-size: 26px; line-height: 1; }
.tw-brand strong { display: block; font-size: 14px; letter-spacing: -0.01em; }
.tw-brand small { display: block; color: var(--tw-muted); font-size: 10px; }
.tw-nav { display: flex; flex-direction: column; gap: 2px; }
.tw-nav-item { display: block; width: 100%; padding: 9px 11px; border: 0; border-radius: 9px; background: transparent; color: var(--tw-muted); font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; }
.tw-nav-item:hover { background: var(--tw-hover); color: var(--tw-text); }
.tw-nav-item.is-active { background: var(--tw-accent-soft); color: var(--tw-text); }
.tw-nav-item:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 1px; }
.tw-side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding: 0 8px; }
.tw-side-note { color: var(--tw-muted); font-size: 10px; line-height: 1.6; }
.tw-pill { align-self: flex-start; padding: 5px 10px; border-radius: 999px; font-size: 10px; font-weight: 700; border: 1px solid var(--tw-border); white-space: nowrap; }
.tw-pill.ready { color: var(--tw-green); border-color: var(--tw-green-border); background: var(--tw-green-soft); }
.tw-pill.starting { color: var(--tw-amber); border-color: var(--tw-amber-border); background: var(--tw-amber-soft); }
.tw-pill.offline { color: var(--tw-red); border-color: var(--tw-red-border); background: var(--tw-red-soft); }

/* Main + header */
.tw-main { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 28px 32px; }
.tw-main h1 { margin: 0; font-size: clamp(22px, 3.4vw, 30px); letter-spacing: -0.02em; }
.tw-page-sub { margin: 4px 0 0; color: var(--tw-muted); font-size: 12px; line-height: 1.5; }
.tw-status { min-height: 18px; margin: 12px 0 0; color: var(--tw-accent); font-size: 12px; font-weight: 600; }
.tw-status.error { color: var(--tw-red); }
.tw-status.warn { color: var(--tw-amber); }
.tw-view { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }

/* Panels */
.tw-panel { padding: 17px 18px; border: 1px solid var(--tw-border); border-radius: 15px; background: var(--tw-panel); }
.tw-panel h2 { margin: 0 0 3px; font-size: 13px; }
.tw-muted { margin: 0; color: var(--tw-muted); font-size: 11px; line-height: 1.55; }

/* Summary tiles */
.tw-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; }
.tw-summary > div { padding: 11px; border: 1px solid var(--tw-border); border-radius: 10px; background: var(--tw-surface); }
.tw-summary span { display: block; font-size: 9px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tw-muted); margin-bottom: 4px; }
.tw-summary strong { font-size: 20px; font-variant-numeric: tabular-nums; }
.tw-summary .tw-tag { display: inline-flex; font-size: 10px; letter-spacing: normal; text-transform: none; margin: 3px 0 0; }

/* Key-value rows + callout */
.tw-kv { display: flex; flex-direction: column; gap: 9px; margin-top: 12px; }
.tw-kv-row { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
.tw-kv-label { flex: none; width: 150px; font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--tw-muted); }
.tw-kv-value { font-size: 12px; font-variant-numeric: tabular-nums; }
.tw-callout { margin-top: 12px; padding: 9px 11px; border: 1px solid var(--tw-amber-border); border-radius: 9px; background: var(--tw-amber-soft); color: var(--tw-muted); font-size: 11px; line-height: 1.55; }
.tw-callout.error { border-color: var(--tw-red-border); background: var(--tw-red-soft); }

/* Settings form */
.tw-fields { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px 12px; margin-top: 12px; }
.tw-field { display: flex; flex-direction: column; gap: 5px; }
.tw-field label { font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--tw-muted); }
.tw-input, .tw-select { padding: 9px 11px; border: 1px solid var(--tw-border); border-radius: 9px; background: var(--tw-input-bg); color: var(--tw-text); font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; min-width: 0; }
.tw-input:focus-visible, .tw-select:focus-visible, .tw-btn:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 2px; }
.tw-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 14px; }
.tw-btn { padding: 8px 13px; border: 1px solid var(--tw-border); border-radius: 9px; background: var(--tw-surface); color: var(--tw-text); font-size: 11px; font-weight: 600; cursor: pointer; min-height: 32px; }
.tw-btn:hover:not(:disabled) { border-color: var(--tw-accent); }
.tw-btn:disabled { opacity: 0.5; cursor: wait; }
.tw-btn.primary { border-color: var(--tw-accent-border); background: var(--tw-accent-soft); }
.tw-hint { margin: 8px 0 0; color: var(--tw-muted); font-size: 10px; line-height: 1.5; }

/* Tags */
.tw-tag { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--tw-tag-border); background: var(--tw-tag-bg); color: var(--tw-tag-text); font: 10px ui-monospace, monospace; white-space: nowrap; }
.tw-tag.is-ok { border-color: var(--tw-green-border); background: var(--tw-green-soft); color: var(--tw-green); }
.tw-tag.is-bad { border-color: var(--tw-red-border); background: var(--tw-red-soft); color: var(--tw-red); }
.tw-tag.is-warn { border-color: var(--tw-amber-border); background: var(--tw-amber-soft); color: var(--tw-amber); }
.tw-tag.is-info { border-color: var(--tw-accent-border); background: var(--tw-accent-soft); color: var(--tw-accent); }

/* Sparkline */
.tw-sparkline { margin-top: 12px; }
.tw-sparkline svg { width: 100%; height: 36px; display: block; }
.tw-sparkline polyline { stroke: var(--tw-accent); stroke-width: 1.5; fill: none; stroke-linejoin: round; stroke-linecap: round; }
.tw-sparkline-label { font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--tw-muted); margin-bottom: 4px; display: block; }

@container tw-window (max-width: 780px) {${COMPACT_RULES}}
@media (max-height: 500px) {${COMPACT_RULES}}
`;

function makeField(labelText, type, testid, placeholder) {
  const wrap = document.createElement('div');
  wrap.className = 'tw-field';
  const label = document.createElement('label');
  label.textContent = labelText;
  label.htmlFor = testid;
  const input = document.createElement('input');
  input.className = 'tw-input';
  input.type = type;
  input.id = testid;
  input.dataset.testid = testid;
  if (placeholder) input.placeholder = placeholder;
  if (type === 'number') { input.min = '1'; input.max = '65535'; }
  wrap.append(label, input);
  return { wrap, input };
}

function makeSelect(labelText, testid, options) {
  const wrap = document.createElement('div');
  wrap.className = 'tw-field';
  const label = document.createElement('label');
  label.textContent = labelText;
  label.htmlFor = testid;
  const select = document.createElement('select');
  select.className = 'tw-select';
  select.id = testid;
  select.dataset.testid = testid;
  options.forEach((opt) => {
    const o = document.createElement('option');
    o.value = opt;
    o.textContent = opt;
    select.appendChild(o);
  });
  wrap.append(label, select);
  return { wrap, select };
}

// Unified confirm dialog (skill package-ui: ctx.modal only, never a hand-rolled
// overlay). Falls back to window.confirm on cores without ctx.modal.
function confirmDialog(ctx, title, message, okText) {
  if (ctx && ctx.modal && typeof ctx.modal.confirm === 'function') {
    return new Promise((resolve) => {
      ctx.modal.confirm({
        title, message, okText,
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
  }
  return Promise.resolve(window.confirm(`${title}\n\n${message}`));
}

function toast(ctx, kind, message) {
  if (ctx && ctx.notifications && typeof ctx.notifications.toast === 'function') {
    ctx.notifications.toast(message, kind);
  }
}

// Summary tile builder (label + value cell).
function makeTile(labelText, testid) {
  const cell = document.createElement('div');
  const label = document.createElement('span');
  label.textContent = labelText;
  const value = document.createElement('strong');
  value.dataset.testid = testid;
  value.textContent = '-';
  cell.append(label, value);
  return { cell, value };
}

// Summary tile whose value is a state tag (no emoji — design standard §5).
function makeTagTile(labelText, testid) {
  const cell = document.createElement('div');
  const label = document.createElement('span');
  label.textContent = labelText;
  const tag = document.createElement('span');
  tag.className = 'tw-tag';
  tag.dataset.testid = testid;
  tag.textContent = '—';
  cell.append(label, tag);
  return { cell, tag };
}

// Key-value row builder for the details panel.
function makeKvRow(labelText, testid) {
  const row = document.createElement('div');
  row.className = 'tw-kv-row';
  const label = document.createElement('span');
  label.className = 'tw-kv-label';
  label.textContent = labelText;
  const value = document.createElement('span');
  value.className = 'tw-kv-value';
  value.dataset.testid = testid;
  value.textContent = '-';
  row.append(label, value);
  return { row, value };
}

// Pure status→tag-kind mapping (keeps render() small and testable).
function statusTagKind(status) {
  if (status === 'active') return 'is-ok';
  if (status === 'degraded') return 'is-warn';
  return 'is-bad';
}

function setTag(el, text, kind) {
  el.textContent = text;
  el.className = `tw-tag${kind ? ` ${kind}` : ''}`;
}

export function render(container, ctx) {
  container.replaceChildren();
  // #170 — declare the mount element as a named inline-size container so the
  // shell's @container rules key on the window width, not the viewport.
  container.style.containerType = 'inline-size';
  container.style.containerName = 'tw-window';

  const style = document.createElement('style');
  style.textContent = STYLE;
  const root = document.createElement('div');
  root.className = 'tw-root';

  // --- Rail: brand + text-only nav + pinned foot (status pill + note) ---
  const side = document.createElement('div');
  side.className = 'tw-side';
  const brand = document.createElement('div');
  brand.className = 'tw-brand';
  const brandIcon = document.createElement('span');
  brandIcon.className = 'tw-brand-icon';
  brandIcon.textContent = ctx?.pkg?.icon || '🔄';
  const brandText = document.createElement('div');
  const brandName = document.createElement('strong');
  brandName.textContent = ctx?.pkg?.name || 'Failover';
  const brandSub = document.createElement('small');
  brandSub.textContent = `EthOS package · v${ctx?.pkg?.version || '0.2.0'}`;
  brandText.append(brandName, brandSub);
  brand.append(brandIcon, brandText);

  const nav = document.createElement('div');
  nav.className = 'tw-nav';
  nav.dataset.testid = 'twin-nav';
  const navBtn = document.createElement('button');
  navBtn.className = 'tw-nav-item is-active';
  navBtn.dataset.testid = 'twin-nav-pair-status';
  navBtn.textContent = 'Pair status';
  nav.appendChild(navBtn);

  const foot = document.createElement('div');
  foot.className = 'tw-side-foot';
  const footPill = document.createElement('span');
  footPill.className = 'tw-pill starting';
  footPill.dataset.testid = 'twin-foot-pill';
  footPill.textContent = 'starting';
  const footNote = document.createElement('div');
  footNote.className = 'tw-side-note';
  footNote.textContent = 'Active/passive HA pair · heartbeat every 30 s, polled every 5 s.';
  foot.append(footPill, footNote);

  side.append(brand, nav, foot);

  // --- Main: h1 + subtitle + role=status line ---
  const main = document.createElement('div');
  main.className = 'tw-main';
  const h1 = document.createElement('h1');
  h1.textContent = 'Failover';
  const sub = document.createElement('p');
  sub.className = 'tw-page-sub';
  sub.textContent = 'Active/passive pair with automatic failover monitoring.';
  const statusLine = document.createElement('p');
  statusLine.className = 'tw-status';
  statusLine.dataset.testid = 'twin-status-line';
  statusLine.setAttribute('role', 'status');
  statusLine.textContent = 'Loading pair status…';

  const view = document.createElement('div');
  view.className = 'tw-view';

  // Summary tiles: roles as values, states as tags (no emoji — design standard §5).
  const summary = document.createElement('div');
  summary.className = 'tw-summary';
  summary.dataset.testid = 'twin-summary';
  const tMyRole = makeTile('My role', 'twin-my-role');
  const tPeerRole = makeTile('Peer role', 'twin-peer-role');
  const tStatusCell = makeTagTile('Status', 'twin-status-tag');
  const tReachCell = makeTagTile('Peer reachable', 'twin-reach-tag');
  const statusTag = tStatusCell.tag;
  const reachTag = tReachCell.tag;
  summary.append(tMyRole.cell, tPeerRole.cell, tStatusCell.cell, tReachCell.cell);

  // Pair details panel.
  const details = document.createElement('div');
  details.className = 'tw-panel';
  details.dataset.testid = 'twin-details';
  const detailsTitle = document.createElement('h2');
  detailsTitle.textContent = 'Pair details';
  const detailsMuted = document.createElement('p');
  detailsMuted.className = 'tw-muted';
  detailsMuted.textContent = 'Heartbeat and reachability as reported by the local monitor.';
  const kv = document.createElement('div');
  kv.className = 'tw-kv';
  const kHeartbeat = makeKvRow('Last heartbeat', 'twin-heartbeat');
  const kEndpoint = makeKvRow('Peer endpoint', 'twin-peer-endpoint');
  const sparkWrap = document.createElement('div');
  sparkWrap.className = 'tw-sparkline';
  sparkWrap.dataset.testid = 'twin-heartbeat-sparkline';
  const sparkLabel = document.createElement('span');
  sparkLabel.className = 'tw-sparkline-label';
  sparkLabel.textContent = 'Heartbeat history';
  const sparkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sparkSvg.setAttribute('viewBox', '0 0 100 20');
  sparkSvg.setAttribute('preserveAspectRatio', 'none');
  const sparkPoly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  sparkPoly.setAttribute('points', '');
  sparkSvg.appendChild(sparkPoly);
  sparkWrap.append(sparkLabel, sparkSvg);
  const reason = document.createElement('div');
  reason.className = 'tw-callout';
  reason.dataset.testid = 'twin-degradation-reason';
  reason.hidden = true;
  details.append(detailsTitle, detailsMuted, kv, sparkWrap, reason);

  // Peer settings panel.
  const settings = document.createElement('div');
  settings.className = 'tw-panel';
  settings.dataset.testid = 'twin-settings';
  const settingsTitle = document.createElement('h2');
  settingsTitle.textContent = 'Peer settings';
  const settingsMuted = document.createElement('p');
  settingsMuted.className = 'tw-muted';
  settingsMuted.textContent = 'Where the peer lives and which role this NAS plays. Saving asks for confirmation.';
  const fields = document.createElement('div');
  fields.className = 'tw-fields';
  const fHost = makeField('Peer host', 'text', 'twin-peer-host', '192.168.1.20 or hostname');
  const fPort = makeField('Peer port', 'number', 'twin-peer-port', '80');
  const fRole = makeSelect('Role', 'twin-role', ['active', 'passive']);
  const fMyHost = makeField('My host (optional)', 'text', 'twin-my-host', 'this NAS name / IP');
  fields.append(fHost.wrap, fPort.wrap, fRole.wrap, fMyHost.wrap);
  const actions = document.createElement('div');
  actions.className = 'tw-actions';
  const testBtn = document.createElement('button');
  testBtn.className = 'tw-btn';
  testBtn.dataset.testid = 'twin-test-connection';
  testBtn.textContent = 'Test connection';
  actions.appendChild(testBtn);
  const saveBtn = document.createElement('button');
  saveBtn.className = 'tw-btn primary';
  saveBtn.dataset.testid = 'twin-save';
  saveBtn.textContent = 'Save peer settings';
  actions.appendChild(saveBtn);
  const hint = document.createElement('p');
  hint.className = 'tw-hint';
  hint.textContent = 'Pair status updates within 30 s of saving.';
  settings.append(settingsTitle, settingsMuted, fields, actions, hint);

  view.append(summary, details, settings);
  main.append(h1, sub, statusLine, view);
  root.append(side, main);
  container.append(style, root);

  // --- Behaviour (API contract unchanged) ---
  let pollTimer = null;
  let prevStatus = null;   // last rendered pair status (transition toasts)
  let fetchFailed = false; // error-toast only on the ok→fail transition

  function setFootPill(state, text) {
    footPill.className = `tw-pill ${state}`;
    footPill.textContent = text;
  }

  function setStatusLine(text, kind) {
    statusLine.textContent = text;
    statusLine.className = `tw-status${kind ? ` ${kind}` : ''}`;
  }

  async function loadConfig() {
    try {
      const cfg = await ctx.proxy('/api/twin/config');
      fHost.input.value = cfg.peer_host || '';
      fPort.input.value = cfg.peer_port ?? 80;
      fRole.select.value = cfg.role || 'active';
      fMyHost.input.value = cfg.my_host || '';
      kEndpoint.value = `${cfg.peer_host || '-'}:${cfg.peer_port ?? 80}`;
    } catch {
      // config endpoint unavailable (older backend) — leave field defaults
    }
  }

  async function save() {
    const portNum = parseInt(fPort.input.value, 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setStatusLine('Peer port must be a number between 1 and 65535.', 'error');
      fPort.input.focus();
      return;
    }
    const cfg = {
      peer_host: fHost.input.value.trim(),
      peer_port: portNum,
      role: fRole.select.value,
      my_host: fMyHost.input.value.trim(),
    };
    const ok = await confirmDialog(
      ctx,
      'Save peer settings',
      `Peer ${cfg.peer_host || '(unset)'}:${cfg.port ?? cfg.peer_port} · role ${cfg.role}. ` +
      'The pair status updates within 30 s.',
      'Save',
    );
    if (!ok) return;
    saveBtn.disabled = true;
    try {
      await ctx.proxy('/api/twin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg),
      });
      setStatusLine(`Saved at ${new Date().toLocaleTimeString()} — pair status updates within 30 s.`);
      toast(ctx, 'success', 'Peer settings saved');
    } catch (e) {
      setStatusLine(`Save failed: ${e?.detail || e?.message || e}`, 'error');
      toast(ctx, 'error', 'Failed to save peer settings');
    } finally {
      saveBtn.disabled = false;
    }
  }

  async function testConnection() {
    const host = fHost.input.value.trim();
    if (!host) {
      setStatusLine('Peer host is required to test connection.', 'error');
      toast(ctx, 'warning', 'Peer host is required');
      return;
    }
    const portNum = parseInt(fPort.input.value, 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setStatusLine('Peer port must be a number between 1 and 65535.', 'error');
      fPort.input.focus();
      return;
    }
    testBtn.disabled = true;
    testBtn.textContent = 'Testing…';
    let task = null;
    try {
      if (ctx.progress && ctx.progress.startTask) {
        task = ctx.progress.startTask({
          appId: 'pkg-ethos-twin',
          title: 'Test connection',
          detail: `Probing peer ${host}:${portNum}…`,
          testIdPrefix: 'twin-test',
        });
      }
      const res = await ctx.proxy('/api/twin/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ peer_host: host, peer_port: portNum }),
      });
      if (res.ok) {
        toast(ctx, 'success', 'Peer reachable');
        setStatusLine('Test connection succeeded — peer is reachable.');
        if (task) task.finish('done', { detail: 'Peer reachable', percent: 100 });
      } else {
        toast(ctx, 'error', res.detail || 'Peer unreachable');
        setStatusLine('Test connection failed — peer unreachable.', 'error');
        if (task) task.finish('failed', { detail: res.detail || 'Peer unreachable' });
      }
    } catch (e) {
      toast(ctx, 'error', 'Test connection error');
      setStatusLine(`Test connection error: ${e?.message || e}`, 'error');
      if (task) task.finish('failed', { detail: `Test failed: ${e?.message || e}` });
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = 'Test connection';
    }
  }
  testBtn.addEventListener('click', testConnection);
  saveBtn.addEventListener('click', save);

  async function load() {
    try {
      const data = await ctx.proxy('/api/twin/status');
      fetchFailed = false;

      tMyRole.value.textContent = data.my_role || '-';
      tPeerRole.value.textContent = data.peer_role || '-';
      const status = data.status || 'unknown';
      if (status === 'unknown') {
        setTag(statusTag, 'starting', 'is-warn');
        setTag(reachTag, '—', '');
        kHeartbeat.value = '-';
        if (sparkPoly) sparkPoly.setAttribute('points','');
        reason.hidden = true;
        setFootPill('starting', 'starting');
        setStatusLine('Starting pair status…');
      } else {
        setFootPill('ready', 'ready');
        setTag(statusTag, status, statusTagKind(status));
      const reachable = data.peer_reachable;
      if (reachable === true) setTag(reachTag, 'yes', 'is-ok');
      else if (reachable === false) setTag(reachTag, 'no', 'is-bad');
      else setTag(reachTag, '—', '');
      kHeartbeat.value = data.last_heartbeat
        ? new Date(data.last_heartbeat * 1000).toLocaleString()
        : '-';
      // Update heartbeat sparkline
      const hist = Array.isArray(data.heartbeat_history) ? data.heartbeat_history : [];
      if (hist.length > 1 && sparkPoly) {
        const min = Math.min(...hist);
        const max = Math.max(...hist);
        const range = max - min || 1;
        const points = hist.map((ts, i) => {
          const x = (i / (hist.length - 1)) * 100;
          const y = 20 - ((ts - min) / range) * 20;
          return `${x},${y}`;
        }).join(' ');
        sparkPoly.setAttribute('points', points);
      } else if (sparkPoly) {
        sparkPoly.setAttribute('points', '');
      }
      if (status === 'degraded') {
        const age = Math.round(Date.now() / 1000 - (data.last_successful_heartbeat || 0));
        reason.textContent = `Peer unreachable for ${age}s (>90s threshold).`;
        reason.className = 'tw-callout';
        reason.hidden = false;
        setStatusLine('Pair degraded — peer unreachable.', 'warn');
      } else {
        reason.hidden = true;
        if (status === 'active') setStatusLine(`Pair active · updated ${new Date().toLocaleTimeString()}`);
        else setStatusLine(`Updated ${new Date().toLocaleTimeString()}`);
      }
      // Notify once on a live transition into degraded (not on first load, not every poll).
      if (prevStatus !== null && status === 'degraded' && prevStatus !== 'degraded') {
        toast(ctx, 'warning', 'Peer unreachable — HA pair degraded');
      }
      prevStatus = status;
      }
    } catch {
      tMyRole.value.textContent = '-';
      tPeerRole.value.textContent = '-';
      setTag(statusTag, 'error', 'is-bad');
      setTag(reachTag, '—', '');
      kHeartbeat.value = '-';
      if (sparkPoly) sparkPoly.setAttribute('points', '');
      reason.hidden = true;
      setFootPill('offline', 'offline');
      setStatusLine('Could not reach the Failover service.', 'error');
      // One toast per outage, not one per 5 s poll.
      if (!fetchFailed) {
        fetchFailed = true;
        toast(ctx, 'error', 'Failed to fetch pair status');
      }
    }
  }

  load();
  loadConfig();
  pollTimer = setInterval(load, 5000);

  // Engine contract: returning a function tears the view down (pattern:
  // ethos-antivirus / domains) — clear the poller so it cannot leak.
  return () => {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  };
}
