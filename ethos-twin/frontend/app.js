// EthOS Twin UI
const STYLE = `
.twin-root { color-scheme: light; --twin-bg:#f3f4f6; --twin-panel:#fff; --twin-text:#111827; --twin-muted:#6b7280; --twin-accent:#2563eb; --twin-border:#e5e7eb; height:100%; display:flex; font-family:ui-sans-serif,system-ui,sans-serif; }
:root.dark .twin-root { color-scheme:dark; --twin-bg:#0f172a; --twin-panel:rgba(15,23,42,0.6); --twin-text:#e2e8f0; --twin-muted:#94a3b8; --twin-accent:#38bdf8; --twin-border:rgba(148,163,184,0.2); }
.twin-rail { width:218px; border-right:1px solid var(--twin-border); padding:20px 14px; overflow-y:auto; background:var(--twin-bg); }
.twin-main { flex:1; padding:24px 28px; color:var(--twin-text); }
.twin-card { background:var(--twin-panel); border:1px solid var(--twin-border); border-radius:12px; padding:16px; }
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
`;
export function render(container, ctx) {
  container.replaceChildren();
  const style = document.createElement('style');
  style.textContent = STYLE;
  const root = document.createElement('div');
  root.className = 'twin-root';

  const rail = document.createElement('div');
  rail.className = 'twin-rail';
  const railTitle = document.createElement('div');
  railTitle.textContent = 'EthOS Twin';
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
  root.append(rail, main);
  container.append(style, root);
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
      if (ctx && ctx.notifications && typeof ctx.notifications.toast === 'function') {
        ctx.notifications.toast('Failed to fetch status', 'error');
      }
    }
  }
  load();
  setInterval(load, 5000);
}