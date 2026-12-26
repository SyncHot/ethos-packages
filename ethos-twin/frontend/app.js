// EthOS Twin UI
const STYLE = `
.twin-root { color-scheme: light; --twin-bg:#f3f4f6; --twin-panel:#fff; --twin-text:#111827; --twin-muted:#6b7280; --twin-accent:#2563eb; --twin-border:#e5e7eb; height:100%; display:flex; font-family:ui-sans-serif,system-ui,sans-serif; }
:root.dark .twin-root { color-scheme:dark; --twin-bg:#0f172a; --twin-panel:rgba(15,23,42,0.6); --twin-text:#e2e8f0; --twin-muted:#94a3b8; --twin-accent:#38bdf8; --twin-border:rgba(148,163,184,0.2); }
.twin-rail { width:218px; border-right:1px solid var(--twin-border); padding:16px; background:var(--twin-bg); }
.twin-main { flex:1; padding:24px 28px; color:var(--twin-text); }
.twin-card { background:var(--twin-panel); border:1px solid var(--twin-border); border-radius:12px; padding:16px; }
.twin-pill { display:inline-block; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; background:var(--twin-accent); color:white; }
.twin-muted { color:var(--twin-muted); font-size:13px; }
`;
export function render(container, ctx) {
  container.replaceChildren();
  const style = document.createElement('style');
  style.textContent = STYLE;
  const root = document.createElement('div');
  root.className = 'twin-root';
  root.innerHTML = `
    <div class="twin-rail"><div>EthOS Twin</div><div class="twin-muted">v${ctx?.pkg?.version || '0.1.0'}</div></div>
    <div class="twin-main"><h2 style="margin-top:0">Pair status</h2><div class="twin-card">
      <div><strong>My role:</strong> <span id="my-role">-</span></div>
      <div><strong>Peer role:</strong> <span id="peer-role">-</span></div>
      <div><strong>Status:</strong> <span id="status-pill" class="twin-pill">unknown</span></div>
      <div class="twin-muted" style="margin-top:8px">Last heartbeat: <span id="heartbeat">-</span></div>
      <div class="twin-muted">Peer reachable: <span id="peer-reach">-</span></div>
    </div></div>`;
  container.append(style, root);
  const myRoleEl = root.querySelector('#my-role');
  const peerRoleEl = root.querySelector('#peer-role');
  const statusPill = root.querySelector('#status-pill');
  const heartbeatEl = root.querySelector('#heartbeat');
  const peerReachEl = root.querySelector('#peer-reach');
  async function load() {
    try {
      const res = await fetch('/api/twin/status');
      if (!res.ok) throw new Error('fetch failed');
      const data = await res.json();
      myRoleEl.textContent = data.my_role || '-';
      peerRoleEl.textContent = data.peer_role || '-';
      statusPill.textContent = data.status || 'unknown';
      const ts = data.last_heartbeat ? new Date(data.last_heartbeat * 1000).toLocaleString() : '-';
      heartbeatEl.textContent = ts;
      peerReachEl.textContent = data.peer_reachable === true ? 'yes' : data.peer_reachable === false ? 'no' : '-';
    } catch (e) {
      myRoleEl.textContent = '-';
      peerRoleEl.textContent = '-';
      statusPill.textContent = 'error';
      heartbeatEl.textContent = '—';
      peerReachEl.textContent = '—';
    }
  }
  load();
  setInterval(load, 5000);
}