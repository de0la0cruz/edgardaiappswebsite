// edgardaiappswebsite — Edgar's AI Applications · Owner Control Room
// Cloudflare Worker + Agents SDK (SQLite-backed Durable Objects).
// Public read (graphical status only); all writes require the WRITE_KEY secret (header x-edgar-key).
// AGNG2 is pointer-only: the registry carries names/flags only, never content, paths or PII.
import { Agent, routeAgentRequest, type Connection, type ConnectionContext } from "agents";
import REGISTRY from "./registry.json";

type Env = {
  HostStatusAgent: DurableObjectNamespace<HostStatusAgent>;
  AppRegistryAgent: DurableObjectNamespace<AppRegistryAgent>;
  JobQueueAgent: DurableObjectNamespace<JobQueueAgent>;
  AI: Ai;
  WRITE_KEY?: string;
};

const HOSTS = ["studio", "mini", "air", "box"] as const;
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d, null, 1), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function authorized(req: Request, env: Env): boolean {
  const want = env.WRITE_KEY || "";
  const got = req.headers.get("x-edgar-key") || "";
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : v == null ? "" : String(v).slice(0, max));
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : null);

// ───────────────────────── HostStatusAgent (instances: studio | mini | air | box)
type HostState = {
  host: string; hostname: string; freeDiskGiB: number | null; ollamaUp: boolean; lastRun: string;
  runningApps: string[]; models: string[]; lastHeartbeat: string | null; beats: number;
};
export class HostStatusAgent extends Agent<Env, HostState> {
  initialState: HostState = { host: "", hostname: "", freeDiskGiB: null, ollamaUp: false, lastRun: "", runningApps: [], models: [], lastHeartbeat: null, beats: 0 };

  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS heartbeats (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, body TEXT NOT NULL)`;
  }
  shouldConnectionBeReadonly(_c: Connection, _ctx: ConnectionContext) { return true; } // dashboards watch, never write

  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname.endsWith("/heartbeat")) {
      if (!authorized(req, this.env)) return json({ ok: false, error: "unauthorized" }, 401);
      let b: any;
      try { b = await req.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
      const at = new Date().toISOString();
      const s: HostState = {
        host: this.name, hostname: str(b.hostname, 80), freeDiskGiB: num(b.freeDiskGiB), ollamaUp: !!b.ollamaUp,
        lastRun: str(b.lastRun, 120), runningApps: Array.isArray(b.runningApps) ? b.runningApps.slice(0, 60).map((x: unknown) => str(x, 80)) : [],
        models: Array.isArray(b.models) ? b.models.slice(0, 30).map((x: unknown) => str(x, 80)) : [],
        lastHeartbeat: at, beats: (this.state.beats || 0) + 1,
      };
      this.sql`INSERT INTO heartbeats (at, body) VALUES (${at}, ${JSON.stringify(s)})`;
      this.sql`DELETE FROM heartbeats WHERE id NOT IN (SELECT id FROM heartbeats ORDER BY id DESC LIMIT 500)`;
      this.setState(s); // persists + broadcasts cf_agent_state to every connected dashboard
      return json({ ok: true, host: this.name, at, beats: s.beats });
    }
    if (req.method === "GET") {
      const recent = this.sql<{ at: string }>`SELECT at FROM heartbeats ORDER BY id DESC LIMIT 10`;
      return json({ ...this.state, host: this.name, recent: recent.map((r) => r.at) });
    }
    return json({ ok: false, error: "method not allowed" }, 405);
  }
}

// ───────────────────────── AppRegistryAgent (instance: registry)
type RegState = { count: number; built: string; updatedAt: string; quarantined: number; pointerLinks: number };
export class AppRegistryAgent extends Agent<Env, RegState> {
  initialState: RegState = { count: 0, built: "", updatedAt: "", quarantined: 0, pointerLinks: 173 };
  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS apps (slug TEXT PRIMARY KEY, body TEXT NOT NULL, updated TEXT NOT NULL)`;
    if (this.state.built !== (REGISTRY as any).built) this.seed((REGISTRY as any).apps, (REGISTRY as any).built);
  }
  shouldConnectionBeReadonly() { return true; }
  private seed(apps: any[], built: string) {
    const now = new Date().toISOString();
    for (const a of apps) {
      if (!a || typeof a.slug !== "string") continue;
      this.sql`INSERT INTO apps (slug, body, updated) VALUES (${a.slug}, ${JSON.stringify(a)}, ${now}) ON CONFLICT(slug) DO UPDATE SET body=excluded.body, updated=excluded.updated`;
    }
    const all = this.sql<{ body: string }>`SELECT body FROM apps`;
    this.setState({ count: all.length, built, updatedAt: now, quarantined: all.filter((r) => JSON.parse(r.body).quarantined).length, pointerLinks: (REGISTRY as any).pointerLinks ?? 173 });
  }
  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname.endsWith("/update")) {
      if (!authorized(req, this.env)) return json({ ok: false, error: "unauthorized" }, 401);
      const b: any = await req.json().catch(() => null);
      if (!b || !Array.isArray(b.apps)) return json({ ok: false, error: "expected {apps:[...]}" }, 400);
      // Incremental upsert; strip anything that is not public metadata.
      const clean = b.apps.slice(0, 500).map((a: any) => ({
        slug: str(a.slug, 100), title: str(a.title, 120), group: str(a.group, 80), role: str(a.role, 160),
        hosts: Array.isArray(a.hosts) ? a.hosts.map((h: unknown) => str(h, 10)) : [], repo: a.repo ? str(a.repo, 100) : undefined,
        head: a.head ? str(a.head, 40) : undefined, quarantined: !!a.quarantined || undefined, private: !!a.private || undefined,
      }));
      this.seed(clean, str(b.built, 40) || new Date().toISOString());
      return json({ ok: true, upserted: clean.length, count: this.state.count });
    }
    const rows = this.sql<{ body: string }>`SELECT body FROM apps ORDER BY slug`;
    return json({ ...this.state, apps: rows.map((r) => JSON.parse(r.body)) });
  }
}

// ───────────────────────── JobQueueAgent (instance: jobs) — one pen per job, no work stealing
type JobState = { claimed: number; completed: number; last: { id: string; app: string; host: string; status: string; at: string } | null };
export class JobQueueAgent extends Agent<Env, JobState> {
  initialState: JobState = { claimed: 0, completed: 0, last: null };
  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, app TEXT, host TEXT, status TEXT, claimed_at TEXT, completed_at TEXT, summary TEXT)`;
  }
  shouldConnectionBeReadonly() { return true; }
  private refresh(last: JobState["last"]) {
    const c = this.sql<{ n: number }>`SELECT COUNT(*) AS n FROM jobs WHERE status='claimed'`[0]?.n ?? 0;
    const d = this.sql<{ n: number }>`SELECT COUNT(*) AS n FROM jobs WHERE status!='claimed'`[0]?.n ?? 0;
    this.setState({ claimed: c, completed: d, last });
  }
  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = new Date().toISOString();
    if (req.method === "POST" && (url.pathname.endsWith("/claim") || url.pathname.endsWith("/complete"))) {
      if (!authorized(req, this.env)) return json({ ok: false, error: "unauthorized" }, 401);
      const b: any = await req.json().catch(() => ({}));
      const id = str(b.id, 120), host = str(b.host, 10), app = str(b.app, 100);
      if (!id || !(HOSTS as readonly string[]).includes(host)) return json({ ok: false, error: "need id + host (studio|mini|air|box)" }, 400);
      const cur = this.sql<{ host: string; status: string }>`SELECT host, status FROM jobs WHERE id=${id}`[0];
      if (url.pathname.endsWith("/claim")) {
        if (cur && cur.status === "claimed" && cur.host !== host) return json({ ok: false, error: "locked", holder: cur.host }, 409);
        this.sql`INSERT INTO jobs (id, app, host, status, claimed_at) VALUES (${id}, ${app}, ${host}, 'claimed', ${now})
                 ON CONFLICT(id) DO UPDATE SET host=excluded.host, app=excluded.app, status='claimed', claimed_at=excluded.claimed_at, completed_at=NULL`;
        this.refresh({ id, app, host, status: "claimed", at: now });
        return json({ ok: true, id, host, status: "claimed" });
      }
      if (!cur) return json({ ok: false, error: "unknown job" }, 404);
      if (cur.host !== host) return json({ ok: false, error: "not your pen", holder: cur.host }, 409);
      const status = ["done", "failed", "skipped"].includes(b.status) ? b.status : "done";
      this.sql`UPDATE jobs SET status=${status}, completed_at=${now}, summary=${str(b.summary, 500)} WHERE id=${id}`;
      this.refresh({ id, app, host, status, at: now });
      return json({ ok: true, id, status });
    }
    const rows = this.sql`SELECT * FROM jobs ORDER BY COALESCE(completed_at, claimed_at) DESC LIMIT 50`;
    return json({ ...this.state, jobs: rows });
  }
}

// ───────────────────────── HTML (owner control room + /app/[slug])
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const CSS = `:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;font:15px/1.45 -apple-system,system-ui,sans-serif;background:#0b0d12;color:#e6e8ee}
header{padding:18px 20px;border-bottom:1px solid #222838;display:flex;gap:12px;align-items:baseline;flex-wrap:wrap}h1{font-size:20px;margin:0}
.muted{color:#8b93a7;font-size:13px}main{padding:16px 20px;max-width:1200px;margin:auto}h2{font-size:15px;text-transform:uppercase;letter-spacing:.08em;color:#8b93a7;margin:22px 0 10px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}.card{background:#131722;border:1px solid #222838;border-radius:12px;padding:14px}
.card h3{margin:0 0 6px;font-size:16px;display:flex;justify-content:space-between}.dot{width:10px;height:10px;border-radius:50%;display:inline-block;background:#555}
.ok{background:#2ecc71}.warn{background:#f1c40f}.bad{background:#e74c3c}.kv{display:flex;justify-content:space-between;font-size:13px;padding:2px 0}
.apps{grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}.app{display:block;text-decoration:none;color:inherit;background:#131722;border:1px solid #222838;border-radius:10px;padding:10px;font-size:13px}
.app:hover{border-color:#4a6cf7}.tag{font-size:11px;padding:1px 6px;border-radius:6px;background:#222838;color:#aab;margin-left:4px}.q{background:#4a1d1d;color:#f99}
input{background:#131722;border:1px solid #222838;color:#e6e8ee;border-radius:8px;padding:8px 10px;width:100%;max-width:360px}a{color:#8fb0ff}`;

function page(title: string, body: string, script = "") {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body>${body}${script ? `<script>${script}</script>` : ""}</body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

function dashboard() {
  const apps: any[] = (REGISTRY as any).apps;
  const groups = [...new Set(apps.map((a) => a.group.split("/")[0]))];
  const grid = apps.map((a) => `<a class="app" data-s="${esc((a.title + " " + a.group).toLowerCase())}" href="/app/${esc(a.slug)}"><b>${esc(a.title)}</b>${a.quarantined ? '<span class="tag q">AGNG2 pointer</span>' : ""}${a.private ? '<span class="tag">private</span>' : ""}<div class="muted">${esc(a.group)} · ${esc(a.hosts.join(", "))}</div></a>`).join("");
  const hostCards = HOSTS.map((h) => `<div class="card" id="h-${h}"><h3>${h.toUpperCase()} <span class="dot" id="d-${h}"></span></h3>
<div class="kv"><span>Free disk</span><b id="disk-${h}">—</b></div><div class="kv"><span>Ollama</span><b id="ol-${h}">—</b></div>
<div class="kv"><span>Last heartbeat</span><b id="hb-${h}">never</b></div><div class="kv"><span>Running apps</span><b id="ra-${h}">—</b></div>
<div class="kv"><span>Heartbeats</span><b id="n-${h}">0</b></div><div class="muted" id="lr-${h}"></div></div>`).join("");
  const body = `<header><h1>Edgar's AI Applications · Owner Control Room</h1><span class="muted">live via Cloudflare Durable Objects · <span id="conn">connecting…</span></span></header><main>
<h2>Hosts</h2><div class="grid">${hostCards}</div>
<h2>Registry · <span id="regc">${apps.length}</span> apps · ${(REGISTRY as any).pointerLinks} pointer links · groups: ${esc(groups.join(", "))}</h2>
<div class="grid"><div class="card"><h3>Jobs</h3><div class="kv"><span>Claimed (pen held)</span><b id="jc">0</b></div><div class="kv"><span>Completed</span><b id="jd">0</b></div><div class="muted" id="jl">no jobs yet</div></div>
<div class="card"><h3>Policy</h3><div class="muted">Zero deletions · fast-forward only · AGNG2 pointer-only · writes need owner key · registry built ${esc((REGISTRY as any).built)}</div></div></div>
<h2>Apps</h2><input id="f" placeholder="Filter apps…"><div class="grid apps" style="margin-top:10px">${grid}</div></main>`;
  const script = `const H=${JSON.stringify(HOSTS)};const $=i=>document.getElementById(i);
function ago(t){if(!t)return'never';const s=(Date.now()-Date.parse(t))/1000;return s<90?Math.round(s)+'s ago':s<5400?Math.round(s/60)+'m ago':Math.round(s/3600)+'h ago'}
const last={};function renderHost(h,s){if(!s)return;last[h]=s;$('disk-'+h).textContent=s.freeDiskGiB==null?'—':s.freeDiskGiB.toFixed(1)+' GiB';$('ol-'+h).textContent=s.ollamaUp?'up'+(s.models&&s.models.length?' · '+s.models.length+' models':''):'down';
$('ra-'+h).textContent=(s.runningApps||[]).length;$('n-'+h).textContent=s.beats||0;$('lr-'+h).textContent=s.lastRun||'';tick()}
function tick(){for(const h of H){const s=last[h];$('hb-'+h).textContent=ago(s&&s.lastHeartbeat);const age=s&&s.lastHeartbeat?(Date.now()-Date.parse(s.lastHeartbeat))/1000:1e9;
$('d-'+h).className='dot '+(age<180?(s.ollamaUp?'ok':'warn'):age<900?'warn':'bad')}}setInterval(tick,5000);
function renderJobs(s){if(!s)return;$('jc').textContent=s.claimed;$('jd').textContent=s.completed;if(s.last)$('jl').textContent='last: '+s.last.id+' · '+s.last.host+' · '+s.last.status+' · '+ago(s.last.at)}
let open=0;function ws(path,fn){const p=(location.protocol==='https:'?'wss://':'ws://')+location.host+path;const w=new WebSocket(p);
w.onopen=()=>{open++;$('conn').textContent='live ('+open+' sockets)'};w.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type==='cf_agent_state')fn(m.state)}catch{}};
w.onclose=()=>{open--;$('conn').textContent='reconnecting…';setTimeout(()=>ws(path,fn),3000)}}
for(const h of H){fetch('/agents/host-status-agent/'+h).then(r=>r.json()).then(s=>renderHost(h,s)).catch(()=>{});ws('/agents/host-status-agent/'+h,s=>renderHost(h,s))}
fetch('/agents/job-queue-agent/jobs').then(r=>r.json()).then(renderJobs).catch(()=>{});ws('/agents/job-queue-agent/jobs',renderJobs);
fetch('/agents/app-registry-agent/registry').then(r=>r.json()).then(s=>{if(s.count)$('regc').textContent=s.count}).catch(()=>{});
$('f').oninput=e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('.app').forEach(a=>a.style.display=a.dataset.s.includes(q)?'':'none')};`;
  return page("Edgar's AI Applications · Owner Control Room", body, script);
}

function appPage(slug: string) {
  const a = (REGISTRY as any).apps.find((x: any) => x.slug === slug);
  if (!a) return page("Not found", `<main><h1>No app “${esc(slug)}”</h1><p><a href="/">← control room</a></p></main>`);
  const body = `<header><h1>${esc(a.title)}</h1><span class="muted"><a href="/">← control room</a></span></header><main><div class="grid">
<div class="card"><h3>Overview</h3><div class="kv"><span>Group</span><b>${esc(a.group)}</b></div><div class="kv"><span>Hosts</span><b>${esc(a.hosts.join(", ") || "—")}</b></div>
${a.repo ? `<div class="kv"><span>Repo</span><b><a href="https://github.com/${esc(a.repo)}">${esc(a.repo)}</a></b></div><div class="kv"><span>HEAD</span><b>${esc(a.head)}</b></div>` : ""}
<p class="muted">${esc(a.role)}</p>${a.quarantined ? '<p><span class="tag q">AGNG2 QUARANTINED · pointer-only</span></p>' : ""}</div>
<div class="card"><h3>Live hosts</h3>${a.hosts.map((h: string) => `<div class="kv"><span>${esc(h)}</span><b id="hb-${esc(h)}">…</b></div>`).join("") || '<span class="muted">no host paths</span>'}</div>
<div class="card"><h3>Run locally</h3><div class="muted">On the host: <code>~/Desktop/Edgar's AI Applications/run.exe --info ${esc(a.title)}</code></div></div></div></main>`;
  const script = `for(const h of ${JSON.stringify(a.hosts.filter((h: string) => (HOSTS as readonly string[]).includes(h)))}){fetch('/agents/host-status-agent/'+h).then(r=>r.json()).then(s=>{document.getElementById('hb-'+h).textContent=s.lastHeartbeat?('heartbeat '+new Date(s.lastHeartbeat).toLocaleString()+(s.ollamaUp?' · ollama up':' · ollama down')):'no heartbeat yet'})}`;
  return page(`${a.title} · Edgar's AI Applications`, body, script);
}

// ───────────────────────── Worker entry
const ALLOWED: Record<string, string[]> = { "host-status-agent": [...HOSTS], "app-registry-agent": ["registry"], "job-queue-agent": ["jobs"] };
const ALIAS: Record<string, string> = { hoststatusagent: "host-status-agent", appregistryagent: "app-registry-agent", jobqueueagent: "job-queue-agent" };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    let url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "agents" && parts[1]) {
      const ns = ALIAS[parts[1].toLowerCase()] || parts[1];
      if (!ALLOWED[ns] || !ALLOWED[ns].includes(parts[2] || "")) return json({ ok: false, error: "unknown agent/instance", allowed: ALLOWED }, 404);
      if (ns !== parts[1]) { parts[1] = ns; url.pathname = "/" + parts.join("/"); req = new Request(url.toString(), req); }
      return (await routeAgentRequest(req, env)) ?? json({ ok: false, error: "not routed" }, 404);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") return dashboard();
    if (parts[0] === "app" && parts[1]) return appPage(decodeURIComponent(parts[1]));
    if (url.pathname === "/api/registry") return json(REGISTRY);
    if (url.pathname === "/health") return json({ ok: true, app: "edgardaiappswebsite", apps: (REGISTRY as any).count, writeKeyConfigured: !!env.WRITE_KEY });
    return json({ ok: false, error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
