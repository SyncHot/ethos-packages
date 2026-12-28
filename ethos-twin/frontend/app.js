// Failover UI (package: ethos-twin)
const STYLE = `
.twin-root { color-scheme: light; --twin-bg:#f3f4f6; --twin-panel:#fff; --twin-text:#111827; --twin-muted:#6b7280; --twin-accent:#2563eb; --twin-border:#e5e7eb; height:100%; display:flex; font-family:ui-sans-serif,system-ui,sans-serif; }
:root.dark .twin-root { color-scheme:dark; --twin-bg:#0f172a; --twin-panel:rgba(15,23,42,0.6); --twin-text:#e2e8f0; --twin-muted:#94a3b8; --twin-accent:#38bdf8; --twin-border:rgba(148,163,184,0.2); }
.twin-rail { width:218px; border-right:1px solid var(--twin-border); padding:20px 14px; overflow-y:auto; background:var(--twin-bg); }
.twin-main { flex:1; min-width:0; overflow-y:auto; padding:24px 28px 32px; color:var(--twin-text); }
.twin-card { background:var(--twin-panel); border:1px solid var(--twin-border); border-radius:12px; padding:16px; margin-bottom:16px; max-width:560px; }
.twin-card h3 { margin:0 0 14px; font-size:14px; }
.twin-pill { display:inline-block; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; background:var(--twin-accent); color:white; }
.twin-pill.ok { background:#16a34a; }
.twin-pill.warn { background:#f59e0b; }
.twin-pill.err { background:#dc2626; }
.twin-muted { color:var(--twin-muted); font-size:13px; }
.twin-icon { margin-right:6px; }
.twin-nav { display:flex; flex-direction:column; gap:4px; margin-top:16px; }
.twin-nav-item { text-align:left; width:100%; padding:9px 11px; border:none; border-radius:9px; background:transparent; color:var(--twin-text); font-family:inherit; font-size:12px; font-weight:600; cursor:pointer; }
.twin-nav-item:hover { background:var(--twin-border); }
.twin-nav-item.is-active { background:var(--twin-accent); color:white; }
.twin-field { display:flex; flex-direction:column; gap:5px; margin-bottom:13px; }
.twin-field label { font-size:12px; font-weight:600; color:var(--twin-muted); }
.twin-input, .twin-select { padding:8px 10px; border:1px solid var(--twin-border); border-radius:8px; background:var(--twin-bg); color:var(--twin-text); font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:13px; }
.twin-input:focus, .twin-select:focus { outline:2px solid var(--twin-accent); outline-offset:-1px; }
.twin-btn { padding:9px 18px; border:none; border-radius:8px; background:var(--twin-accent); color:#fff; font-family:inherit; font-size:13px; font-weight:600; cursor:pointer; }
.twin-btn:hover { opacity:0.9; }
.twin-btn:disabled { opacity:0.5; cursor:default; }
.twin-msg { font-size:12px; margin-top:10px; min-height:16px; }
.twin-msg.ok { color:#16a34a; }
.twin-msg.err { color:#dc2626; }
`;

function makeField(labelText, type, testid, placeholder) {
  const wrap = document.createElement('div');
  wrap.className = 'twin-field';
  const label = document.createElement('label');
  label.textContent = labelText;
  label.htmlFor = testid;
  const input = document.createElement('input');
  input.className = 'twin-input';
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
  wrap.className = 'twin-field';
  const label = document.createElement('label');
  label.textContent = labelText;
  label.htmlFor = testid;
  const select = document.createElement('select');
  select.className = 'twin-select';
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

export function render(container, ctx) {
  container.replaceChildren();
  const style = document.createElement('style');
  style.textContent = STYLE;
  const root = document.createElement('div');
  root.className = 'twin-root';

  const rail = document.createElement('div');
  rail.className = 'twin-rail';
  const railTitle = document.createElement('div');
  railTitle.textContent = 'Failover';
  const railVersion = document.createElement('div');
  railVersion.className = 'twin-muted';
  railVersion.textContent = `v${ctx?.pkg?.version || '0.1.0'}`;
  const nav = document.createElement('div');
  nav.className = 'twin-nav';
  nav.dataset.testid = 'twin-nav';
  const navBtn = document.createElement('button');
  navBtn.className = 'twin-nav-item is-active';
  navBtn.dataset.testid = 'twin-nav-pair-status';
  navBtn.textContent = 'Pair status';
  nav.appendChild(navBtn);
  rail.append(railTitle, railVersion, nav);

  const main = document.createElement('div');
  main.className = 'twin-main';
  const h2 = document.createElement('h2');
  h2.style.marginTop = '0';
  h2.textContent = 'Pair status';
  main.appendChild(h2);

  const card = document.createElement('div');
  card.className = 'twin-card';

  const rowMy = document.createElement('div');
  rowMy.innerHTML = '<strong>My role:</strong> ';
  const myRoleEl = document.createElement('span');
  myRoleEl.id = 'my-role';
  myRoleEl.textContent = '-';
  rowMy.appendChild(myRoleEl);

  const rowPeer = document.createElement('div');
  rowPeer.innerHTML = '<strong>Peer role:</strong> ';
  const peerRoleEl = document.createElement('span');
  peerRoleEl.id = 'peer-role';
  peerRoleEl.textContent = '-';
  rowPeer.appendChild(peerRoleEl);

  const statusIcon = document.createElement('span');
  statusIcon.id = 'status-icon';
  statusIcon.className = 'twin-icon';
  statusIcon.textContent = '🔍';

  const statusPill = document.createElement('span');
  statusPill.id = 'status-pill';
  statusPill.className = 'twin-pill';
  statusPill.textContent = 'unknown';

  const rowStatus = document.createElement('div');
  const statusLabel = document.createElement('strong');
  statusLabel.textContent = 'Status:';
  rowStatus.append(statusLabel, statusIcon, statusPill);

  const heartbeatWrap = document.createElement('div');
  heartbeatWrap.className = 'twin-muted';
  heartbeatWrap.style.marginTop = '8px';
  heartbeatWrap.textContent = 'Last heartbeat: ';
  const heartbeatEl = document.createElement('span');
  heartbeatEl.id = 'heartbeat';
  heartbeatEl.textContent = '-';
  heartbeatWrap.appendChild(heartbeatEl);

  const peerWrap = document.createElement('div');
  peerWrap.className = 'twin-muted';
  const peerLabel = document.createElement('span');
  peerLabel.textContent = 'Peer reachable: ';
  const peerReachIcon = document.createElement('span');
  peerReachIcon.id = 'peer-reach-icon';
  peerReachIcon.className = 'twin-icon';
  peerReachIcon.textContent = '-';
  const peerReachEl = document.createElement('span');
  peerReachEl.id = 'peer-reach';
  peerReachEl.textContent = '-';
  peerWrap.append(peerLabel, peerReachIcon, peerReachEl);

  const reasonEl = document.createElement('div');
  reasonEl.id = 'degradation-reason';
  reasonEl.className = 'twin-muted';
  reasonEl.style.marginTop = '4px';

  card.append(rowMy, rowPeer, rowStatus, heartbeatWrap, peerWrap, reasonEl);
  main.appendChild(card);

  // --- Peer settings card ---
  const settings = document.createElement('div');
  settings.className = 'twin-card';
  settings.dataset.testid = 'twin-settings';
  const settingsTitle = document.createElement('h3');
  settingsTitle.textContent = 'Peer settings';
  settings.appendChild(settingsTitle);

  const fHost = makeField('Peer host', 'text', 'twin-peer-host', '192.168.1.20 or hostname');
  const fPort = makeField('Peer port', 'number', 'twin-peer-port', '80');
  const fRole = makeSelect('Role', 'twin-role', ['active', 'passive']);
  const fMyHost = makeField('My host (optional)', 'text', 'twin-my-host', 'this NAS name / IP');
  const saveBtn = document.createElement('button');
  saveBtn.className = 'twin-btn';
  saveBtn.dataset.testid = 'twin-save';
  saveBtn.textContent = 'Save';
  const msg = document.createElement('div');
  msg.className = 'twin-msg';
  msg.id = 'twin-msg';
  settings.append(fHost.wrap, fPort.wrap, fRole.wrap, fMyHost.wrap, saveBtn, msg);
  main.appendChild(settings);

  root.append(rail, main);
  container.append(style, root);

  function toast(kind, message) {
    if (ctx && ctx.notifications && typeof ctx.notifications.toast === 'function') {
      ctx.notifications.toast(message, kind);
    }
  }

  async function loadConfig() {
    try {
      const cfg = await ctx.proxy('/api/twin/config');
      fHost.input.value = cfg.peer_host || '';
      fPort.input.value = cfg.peer_port ?? 80;
      fRole.select.value = cfg.role || 'active';
      fMyHost.input.value = cfg.my_host || '';
    } catch {
      // config endpoint unavailable (older backend) — leave field defaults
    }
  }

  async function save() {
    const portNum = parseInt(fPort.input.value, 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      msg.textContent = 'Peer port must be a number between 1 and 65535.';
      msg.className = 'twin-msg err';
      return;
    }
    const cfg = {
      peer_host: fHost.input.value.trim(),
      peer_port: portNum,
      role: fRole.select.value,
      my_host: fMyHost.input.value.trim(),
    };
    saveBtn.disabled = true;
    try {
      await ctx.proxy('/api/twin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg),
      });
      msg.textContent = 'Saved. Pair status updates within 30 s.';
      msg.className = 'twin-msg ok';
      toast('success', 'Peer settings saved');
    } catch (e) {
      msg.textContent = `Save failed: ${e?.detail || e?.message || e}`;
      msg.className = 'twin-msg err';
      toast('error', 'Failed to save peer settings');
    } finally {
      saveBtn.disabled = false;
    }
  }
  saveBtn.addEventListener('click', save);

  let prevStatus = null;
  async function load() {
    try {
      const data = await ctx.proxy('/api/twin/status');
      myRoleEl.textContent = data.my_role || '-';
      peerRoleEl.textContent = data.peer_role || '-';
      const status = data.status || 'unknown';
      statusPill.textContent = status;
      statusPill.className = 'twin-pill';
      if (status === 'active') { statusPill.classList.add('ok'); statusIcon.textContent = '✅'; }
      else if (status === 'degraded') { statusPill.classList.add('warn'); statusIcon.textContent = '⚠️'; }
      else if (status === 'error' || status === 'unknown') { statusPill.classList.add('err'); statusIcon.textContent = '❌'; }
      const ts = data.last_heartbeat ? new Date(data.last_heartbeat * 1000).toLocaleString() : '-';
      heartbeatEl.textContent = ts;
      const reachable = data.peer_reachable;
      peerReachEl.textContent = reachable === true ? 'yes' : reachable === false ? 'no' : '-';
      peerReachIcon.textContent = reachable === true ? '✅' : reachable === false ? '❌' : '🔍';
      if (status === 'degraded') {
        const age = (Date.now()/1000 - (data.last_successful_heartbeat || 0));
        reasonEl.textContent = `Peer unreachable for ${Math.round(age)}s (>90s threshold).`;
      } else {
        reasonEl.textContent = '';
      }
      // Notify once on a live transition into degraded (not on first load, not every poll).
      if (prevStatus !== null && status === 'degraded' && prevStatus !== 'degraded') {
        toast('warning', 'Peer unreachable — HA pair degraded');
      }
      prevStatus = status;
    } catch {
      myRoleEl.textContent = '-';
      peerRoleEl.textContent = '-';
      statusPill.textContent = 'error';
      statusPill.className = 'twin-pill err';
      statusIcon.textContent = '❌';
      heartbeatEl.textContent = '—';
      peerReachEl.textContent = '—';
      peerReachIcon.textContent = '❌';
      reasonEl.textContent = '';
      toast('error', 'Failed to fetch status');
    }
  }
  load();
  loadConfig();
  setInterval(load, 5000);
}