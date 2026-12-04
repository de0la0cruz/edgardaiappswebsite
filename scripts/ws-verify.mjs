// Usage: node scripts/ws-verify.mjs <baseUrl> <host> [waitSec]  — opens the dashboard WebSocket and prints the first cf_agent_state with a heartbeat
const [base, host = "studio", wait = "75"] = process.argv.slice(2);
const u = base.replace(/^http/, "ws") + "/agents/host-status-agent/" + host;
const ws = new WebSocket(u); let first = null, got = false;
const t = setTimeout(() => { console.log(JSON.stringify({ ok: false, host, reason: "timeout", first })); process.exit(2); }, Number(wait) * 1000);
ws.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.type !== "cf_agent_state") return;
  if (!got) { got = true; first = m.state?.lastHeartbeat ?? null; return; }   // initial snapshot; wait for a NEW broadcast
  if (m.state?.lastHeartbeat !== first) { console.log(JSON.stringify({ ok: true, host, via: "websocket", lastHeartbeat: m.state.lastHeartbeat, beats: m.state.beats })); clearTimeout(t); ws.close(); process.exit(0); } } catch {} };
ws.onerror = (e) => { console.log(JSON.stringify({ ok: false, host, reason: String(e.message || e) })); process.exit(1); };
