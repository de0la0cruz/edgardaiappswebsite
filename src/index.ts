// edgardaiappswebsite — Edgar's AI Applications · Owner Control Room
// Cloudflare Worker + Agents SDK (SQLite-backed Durable Objects).
// Public read (graphical status only); all writes require the WRITE_KEY secret (header x-edgar-key), except POST /agents/app-heartbeat-agent/<slug>/beat (public by design; see GO-LIVE.md).
// AGNG2 is pointer-only: the registry carries names/flags only, never content, paths or PII.
import { Agent, routeAgentRequest, getAgentByName, type Connection, type ConnectionContext } from "agents";
import REGISTRY from "./registry.json";
import MONITOR from "./monitor-site.json";

type Env = {
  HostStatusAgent: DurableObjectNamespace<HostStatusAgent>;
  AppRegistryAgent: DurableObjectNamespace<AppRegistryAgent>;
  JobQueueAgent: DurableObjectNamespace<JobQueueAgent>;
  AppHeartbeatAgent: DurableObjectNamespace<AppHeartbeatAgent>;
  AI: Ai;
  WRITE_KEY: string; // wrangler secret (empty → all writes refused)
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

// Host freshness windows (seconds), as already used on the v2 cards:
//   ok window  = 180  (3 min) — green when a fresh beat also has Ollama up
//   warn window = 900  (15 min)
// Past the warn window a host is "asleep" (grey), not "bad".
// "bad" only when the host reports an error, or it has been silent more than 6 hours.
const HOST_OK_SEC = 180;
const HOST_WARN_SEC = 900;
const HOST_SILENT_BAD_SEC = 6 * 3600;
type HostTone = "ok" | "warn" | "asleep" | "bad";
function classifyHostStatus(s: { lastHeartbeat?: string | null; ollamaUp?: boolean; error?: string | null }, now = Date.now()): HostTone {
  if (s && s.error) return "bad";
  const t = s && s.lastHeartbeat ? Date.parse(s.lastHeartbeat) : NaN;
  const age = Number.isFinite(t) ? (now - t) / 1000 : Number.POSITIVE_INFINITY;
  if (age > HOST_SILENT_BAD_SEC) return "bad";
  if (age >= HOST_WARN_SEC) return "asleep";
  if (age < HOST_OK_SEC) return s && s.ollamaUp ? "ok" : "warn";
  return "warn";
}
function hostAgeSec(s: { lastHeartbeat?: string | null }, now = Date.now()): number | null {
  const t = s && s.lastHeartbeat ? Date.parse(s.lastHeartbeat) : NaN;
  return Number.isFinite(t) ? (now - t) / 1000 : null;
}
const HOST_TONE_JS = `const HOST_OK_SEC=${HOST_OK_SEC},HOST_WARN_SEC=${HOST_WARN_SEC},HOST_SILENT_BAD_SEC=${HOST_SILENT_BAD_SEC};
function hostTone(s){if(s&&s.error)return'bad';const age=s&&s.lastHeartbeat?(Date.now()-Date.parse(s.lastHeartbeat))/1000:1e9;if(age>HOST_SILENT_BAD_SEC)return'bad';if(age>=HOST_WARN_SEC)return'asleep';if(age<HOST_OK_SEC)return(s&&s.ollamaUp)?'ok':'warn';return'warn'}`;

// ───────────────────────── HostStatusAgent (instances: studio | mini | air | box)
type HostState = {
  host: string; hostname: string; freeDiskGiB: number | null; ollamaUp: boolean; lastRun: string;
  runningApps: string[]; models: string[]; lastHeartbeat: string | null; beats: number;
  error: string | null;
};
export class HostStatusAgent extends Agent<Env, HostState> {
  initialState: HostState = { host: "", hostname: "", freeDiskGiB: null, ollamaUp: false, lastRun: "", runningApps: [], models: [], lastHeartbeat: null, beats: 0, error: null };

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
        error: str(b.error, 200) || null,
      };
      this.sql`INSERT INTO heartbeats (at, body) VALUES (${at}, ${JSON.stringify(s)})`;
      this.sql`DELETE FROM heartbeats WHERE id NOT IN (SELECT id FROM heartbeats ORDER BY id DESC LIMIT 500)`;
      this.setState(s); // persists + broadcasts cf_agent_state to every connected dashboard
      return json({ ok: true, host: this.name, at, beats: s.beats });
    }
    if (req.method === "GET") {
      const recent = this.sql<{ at: string }>`SELECT at FROM heartbeats ORDER BY id DESC LIMIT 10`;
      const snap = { ...this.state, host: this.name };
      return json({ ...snap, recent: recent.map((r) => r.at), status: classifyHostStatus(snap), ageSec: hostAgeSec(snap) });
    }
    return json({ ok: false, error: "method not allowed" }, 405);
  }
}

// ───────────────────────── AppRegistryAgent
// Instances: "main" (alias "registry", the original instance — kept) + per-group facets "group-<facet>".
// The bundled src/registry.json (built by scripts/build-registry.py) is AUTHORITATIVE on every deploy and every read:
// SQL holds only a live overlay (status/notes posted via /update); app identity always comes from the bundle.
const FACETS: Record<string, (g: string) => boolean> = {
  "01-core-hubs": (g) => g === "01-core-hubs",
  "gbotar0-apps": (g) => g === "01-core-hubs/gbotar0-apps",
  "chaucer-apps": (g) => g === "01-core-hubs/chaucer-apps",
  "02-independent-bot-apps": (g) => g.startsWith("02-independent-bot-apps"),
  "03-extraneous-desktop-and-icloud-apps": (g) => g.startsWith("03-extraneous-desktop-and-icloud-apps"),
};
const REG_APPS: any[] = (REGISTRY as any).apps;
const facetOf = (g: string) => Object.keys(FACETS).find((f) => FACETS[f](g)) || "other";
function sliceFor(instance: string): any[] {
  if (instance.startsWith("group-")) { const f = FACETS[instance.slice(6)]; return f ? REG_APPS.filter((a) => f(a.group)) : []; }
  return REG_APPS;
}
type RegState = { count: number; built: string; updatedAt: string; quarantined: number; pointerLinks: number; facet: string; overlayRevision: number };
export class AppRegistryAgent extends Agent<Env, RegState> {
  initialState: RegState = { count: 0, built: "", updatedAt: "", quarantined: 0, pointerLinks: 173, facet: "main", overlayRevision: 0 };
  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS apps (slug TEXT PRIMARY KEY, body TEXT NOT NULL, updated TEXT NOT NULL)`; // v0 table, kept (no deletions)
    this.sql`CREATE TABLE IF NOT EXISTS overlay (slug TEXT PRIMARY KEY, body TEXT NOT NULL, updated TEXT NOT NULL)`;
    const slice = sliceFor(this.name);
    const built = (REGISTRY as any).built;
    // Re-assert the bundle on every start (every deploy restarts the object).
    if (this.state.built !== built || this.state.count !== slice.length)
      this.setState({ ...this.state, count: slice.length, built, updatedAt: new Date().toISOString(), quarantined: slice.filter((a) => a.quarantined).length,
        pointerLinks: (REGISTRY as any).pointerLinks ?? 173, facet: this.name.startsWith("group-") ? this.name.slice(6) : "main" });
  }
  shouldConnectionBeReadonly() { return true; }
  private view() {
    const slice = sliceFor(this.name);
    const ov = new Map(this.sql<{ slug: string; body: string }>`SELECT slug, body FROM overlay`.map((r) => [r.slug, JSON.parse(r.body)]));
    return slice.map((a) => (ov.has(a.slug) ? { ...a, live: ov.get(a.slug) } : a));
  }
  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname.endsWith("/update")) {
      if (!authorized(req, this.env)) return json({ ok: false, error: "unauthorized" }, 401);
      const b: any = await req.json().catch(() => null);
      if (!b || !Array.isArray(b.apps)) return json({ ok: false, error: "expected {apps:[{slug, status?, note?}]}" }, 400);
      const known = new Set(sliceFor(this.name).map((a) => a.slug)); const now = new Date().toISOString(); let n = 0;
      for (const a of b.apps.slice(0, 500)) {
        const slug = str(a?.slug, 100);
        if (!known.has(slug)) continue; // the bundle is authoritative: unknown slugs are ignored, never created
        const live = { status: str(a.status, 40), note: str(a.note, 200), host: str(a.host, 10), at: now };
        this.sql`INSERT INTO overlay (slug, body, updated) VALUES (${slug}, ${JSON.stringify(live)}, ${now}) ON CONFLICT(slug) DO UPDATE SET body=excluded.body, updated=excluded.updated`; n++;
      }
      this.setState({ ...this.state, updatedAt: now, overlayRevision: (this.state.overlayRevision || 0) + 1 });
      return json({ ok: true, overlaid: n, ignoredUnknown: b.apps.length - n });
    }
    return json({ ...this.state, apps: this.view() });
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
    const h = url.searchParams.get("host");
    if (h) { // a host resuming after sleep asks which pens it still holds — it continues those instead of claiming new ones
      const held = this.sql`SELECT * FROM jobs WHERE host=${h} AND status='claimed' ORDER BY claimed_at`;
      return json({ host: h, held });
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
.ok{background:#2ecc71}.warn{background:#f1c40f}.asleep{background:#8b93a7}.bad{background:#e74c3c}.kv{display:flex;justify-content:space-between;font-size:13px;padding:2px 0}
.apps{grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}.app{display:block;text-decoration:none;color:inherit;background:#131722;border:1px solid #222838;border-radius:10px;padding:10px;font-size:13px}
.app:hover{border-color:#4a6cf7}.tag{font-size:11px;padding:1px 6px;border-radius:6px;background:#222838;color:#aab;margin-left:4px}.q{background:#4a1d1d;color:#f99}
input{background:#131722;border:1px solid #222838;color:#e6e8ee;border-radius:8px;padding:8px 10px;width:100%;max-width:360px}a{color:#8fb0ff}`;

function page(title: string, body: string, script = "", status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body>${body}${script ? `<script>${script}</script>` : ""}</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

function dashboard() {
  const apps: any[] = (REGISTRY as any).apps;
  const groups = [...new Set(apps.map((a) => a.group.split("/")[0]))];
  const grid = apps.map((a) => `<a class="app" data-s="${esc((a.title + " " + a.group).toLowerCase())}" href="/app/${esc(a.slug)}"><b>${esc(a.title)}</b>${a.quarantined ? '<span class="tag q">AGNG2 pointer</span>' : ""}${a.private ? '<span class="tag">private</span>' : ""}<div class="muted">${esc(a.group)} · ${esc(a.hosts.join(", "))}</div></a>`).join("");
  const hostCards = HOSTS.map((h) => `<div class="card" id="h-${h}"><h3>${h.toUpperCase()} <span class="dot" id="d-${h}"></span></h3>
<div class="kv"><span>Free disk</span><b id="disk-${h}">—</b></div><div class="kv"><span>Ollama</span><b id="ol-${h}">—</b></div>
<div class="kv"><span>Last heartbeat</span><b id="hb-${h}">never</b></div><div class="kv"><span>Running apps</span><b id="ra-${h}">—</b></div>
<div class="kv"><span>Heartbeats</span><b id="n-${h}">0</b></div><div class="muted" id="lr-${h}"></div></div>`).join("");
  const body = `<header><h1>Edgar's AI Applications · Owner Control Room</h1><span class="muted">live via Cloudflare Durable Objects · <span id="conn">connecting…</span></span>${NAV}</header><main>
<h2>Hosts</h2><p class="muted">Green = fresh (&lt; 3 min, Ollama up) · yellow = warn · grey = asleep (past 15 min) · red = error or silent &gt; 6 h</p><div class="grid">${hostCards}</div>
<h2>Registry · <span id="regc">${apps.length}</span> apps · ${(REGISTRY as any).pointerLinks} pointer links · groups: ${esc(groups.join(", "))}</h2>
<div class="grid"><div class="card"><h3>Jobs</h3><div class="kv"><span>Claimed (pen held)</span><b id="jc">0</b></div><div class="kv"><span>Completed</span><b id="jd">0</b></div><div class="muted" id="jl">no jobs yet</div></div>
<div class="card"><h3>Policy</h3><div class="muted">Zero deletions · fast-forward only · AGNG2 pointer-only · writes need owner key · registry built ${esc((REGISTRY as any).built)}</div></div></div>
<h2>Apps</h2><input id="f" placeholder="Filter apps…"><div class="grid apps" style="margin-top:10px">${grid}</div></main>`;
  const script = `${HOST_TONE_JS}
const H=${JSON.stringify(HOSTS)};const $=i=>document.getElementById(i);
function ago(t){if(!t)return'never';const s=(Date.now()-Date.parse(t))/1000;return s<90?Math.round(s)+'s ago':s<5400?Math.round(s/60)+'m ago':Math.round(s/3600)+'h ago'}
const last={};function renderHost(h,s){if(!s)return;last[h]=s;$('disk-'+h).textContent=s.freeDiskGiB==null?'—':s.freeDiskGiB.toFixed(1)+' GiB';$('ol-'+h).textContent=s.ollamaUp?'up'+(s.models&&s.models.length?' · '+s.models.length+' models':''):'down';
$('ra-'+h).textContent=(s.runningApps||[]).length;$('n-'+h).textContent=s.beats||0;$('lr-'+h).textContent=s.lastRun||'';tick()}
function tick(){for(const h of H){const s=last[h];$('hb-'+h).textContent=ago(s&&s.lastHeartbeat);$('d-'+h).className='dot '+hostTone(s)}}setInterval(tick,5000);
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
  if (!a) return page("Not found", `<main><h1>No app “${esc(slug)}”</h1><p><a href="/">← control room</a></p></main>`, "", 404);
  const body = `<header><h1>${esc(a.title)}</h1><span class="muted"><a href="/">← control room</a></span></header><main><div class="grid">
<div class="card"><h3>Overview</h3><div class="kv"><span>Group</span><b>${esc(a.group)}</b></div><div class="kv"><span>Hosts</span><b>${esc(a.hosts.join(", ") || "—")}</b></div>
${a.repo ? `<div class="kv"><span>Repo</span><b><a href="https://github.com/${esc(a.repo)}">${esc(a.repo)}</a></b></div><div class="kv"><span>HEAD</span><b>${esc(a.head)}</b></div>` : ""}
<p class="muted">${esc(a.role)}</p>${a.quarantined ? '<p><span class="tag q">AGNG2 QUARANTINED · pointer-only</span></p>' : ""}</div>
<div class="card"><h3>Live hosts</h3>${a.hosts.map((h: string) => `<div class="kv"><span>${esc(h)}</span><b id="hb-${esc(h)}">…</b></div>`).join("") || '<span class="muted">no host paths</span>'}</div>
<div class="card"><h3>Run locally</h3><div class="muted">On the host: <code>~/Desktop/Edgar's AI Applications/run.exe --info ${esc(a.title)}</code></div></div></div></main>`;
  const script = `for(const h of ${JSON.stringify(a.hosts.filter((h: string) => (HOSTS as readonly string[]).includes(h)))}){fetch('/agents/host-status-agent/'+h).then(r=>r.json()).then(s=>{document.getElementById('hb-'+h).textContent=s.lastHeartbeat?('heartbeat '+new Date(s.lastHeartbeat).toLocaleString()+(s.ollamaUp?' · ollama up':' · ollama down')):'no heartbeat yet'})}`;
  return page(`${a.title} · Edgar's AI Applications`, body, script);
}


const NAV = `<nav class="muted" style="width:100%">→ <a href="/">control room</a> · <a href="/topology">topology</a> · ${Object.keys(FACETS).map((f) => `<a href="/group/${f}">${f}</a>`).join(" · ")}</nav>`;

function groupPage(name: string) {
  const f = FACETS[name];
  if (!f) return page("Unknown group", `<header><h1>No group “${esc(name)}”</h1>${NAV}</header>`);
  const apps = REG_APPS.filter((a) => f(a.group));
  const hosts = [...new Set(apps.flatMap((a) => a.hosts))].filter((h) => (HOSTS as readonly string[]).includes(h));
  const body = `<header><h1>Group · ${esc(name)}</h1><span class="muted">${apps.length} apps · facet instance <code>group-${esc(name)}</code> · <span id="conn">connecting…</span></span>${NAV}</header><main>
<h2>Hosts in this slice</h2><div class="grid">${hosts.map((h) => `<div class="card"><h3>${h.toUpperCase()} <span class="dot" id="d-${h}"></span></h3><div class="kv"><span>Last heartbeat</span><b id="hb-${h}">…</b></div></div>`).join("")}</div>
<h2>Apps</h2><div class="grid apps">${apps.map((a) => `<a class="app" href="/app/${esc(a.slug)}"><b>${esc(a.title)}</b>${a.quarantined ? '<span class="tag q">AGNG2 pointer</span>' : ""}${a.private ? '<span class="tag">private</span>' : ""}<div class="muted">${esc(a.hosts.join(", "))}</div><div class="muted" id="lv-${esc(a.slug)}"></div></a>`).join("")}</div></main>`;
  const script = `${HOST_TONE_JS}
const $=i=>document.getElementById(i);let open=0;
function ws(p,fn){const w=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+p);w.onopen=()=>{open++;$('conn').textContent='live ('+open+')'};
w.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type==='cf_agent_state')fn(m.state)}catch{}};w.onclose=()=>{open--;setTimeout(()=>ws(p,fn),3000)}}
function host(h,s){if(!s)return;$('hb-'+h).textContent=s.lastHeartbeat?(Math.round((Date.now()-Date.parse(s.lastHeartbeat))/1000)+'s ago'):'never';$('d-'+h).className='dot '+hostTone(s)}
for(const h of ${JSON.stringify(hosts)}){fetch('/agents/host-status-agent/'+h).then(r=>r.json()).then(s=>host(h,s));ws('/agents/host-status-agent/'+h,s=>host(h,s))}
function overlay(){fetch('/agents/app-registry-agent/group-${name}').then(r=>r.json()).then(d=>{for(const a of d.apps||[])if(a.live){const el=$('lv-'+a.slug);if(el)el.textContent=a.live.status+(a.live.note?' · '+a.live.note:'')}})}
overlay();ws('/agents/app-registry-agent/group-${name}',overlay);`;
  return page(`${name} · Edgar's AI Applications`, body, script);
}

function topologyPage() {
  // Pure projection: hosts → groups → apps from the bundled registry; host colours come from the existing WebSocket stream. No new storage.
  const facets = Object.keys(FACETS);
  const data = { hosts: HOSTS, facets, apps: REG_APPS.map((a) => ({ s: a.slug, t: a.title, f: facetOf(a.group), h: a.hosts, q: !!a.quarantined, p: !!a.private })) };
  const body = `<header><h1>Rhizome topology</h1><span class="muted">hosts → groups → apps · ${REG_APPS.length} apps · <span id="conn">connecting…</span></span>${NAV}</header>
<main style="max-width:none"><svg id="g" width="100%" style="background:#0f1219;border:1px solid #222838;border-radius:12px"></svg><p class="muted">Click an app node to open its page. Green = heartbeat &lt; 3 min · yellow = warn · grey = asleep (past 15 min) · red = error or silent &gt; 6 h.</p></main>`;
  const script = `${HOST_TONE_JS}
const D=${JSON.stringify(data)};const NS='http://www.w3.org/2000/svg';const svg=document.getElementById('g');
const W=Math.max(900,svg.clientWidth||900),rowH=13,H=Math.max(520,D.apps.length*rowH+40);svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('height',H);
const X=[90,W*0.36,W*0.62];const pos={};const el=(t,a,p)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);(p||svg).appendChild(e);return e};
const edges=el('g',{}),nodes=el('g',{});
D.hosts.forEach((h,i)=>{pos['h:'+h]=[X[0],80+i*(H-160)/3]});
D.facets.forEach((f,i)=>{pos['f:'+f]=[X[1],60+i*(H-120)/(D.facets.length-1)]});
const sorted=[...D.apps].sort((a,b)=>D.facets.indexOf(a.f)-D.facets.indexOf(b.f)||a.t.localeCompare(b.t));
sorted.forEach((a,i)=>{pos['a:'+a.s]=[X[2],20+i*rowH]});
const hf=new Set();for(const a of D.apps)for(const h of a.h)if(D.hosts.includes(h))hf.add(h+'|'+a.f);
for(const k of hf){const[h,f]=k.split('|');const[a,b]=[pos['h:'+h],pos['f:'+f]];if(a&&b)el('path',{d:'M'+a[0]+','+a[1]+' C'+(a[0]+150)+','+a[1]+' '+(b[0]-150)+','+b[1]+' '+b[0]+','+b[1],stroke:'#2d3a5c','stroke-width':1.5,fill:'none','data-h':h},edges)}
for(const a of sorted){const[p,q]=[pos['f:'+a.f],pos['a:'+a.s]];if(p&&q)el('path',{d:'M'+p[0]+','+p[1]+' C'+(p[0]+120)+','+p[1]+' '+(q[0]-120)+','+q[1]+' '+q[0]+','+q[1],stroke:a.q?'#5a2a2a':'#1f2638','stroke-width':0.6,fill:'none'},edges)}
D.hosts.forEach(h=>{const[x,y]=pos['h:'+h];el('circle',{cx:x,cy:y,r:22,fill:'#444',id:'n-'+h},nodes);const t=el('text',{x:x,y:y+4,'text-anchor':'middle',fill:'#fff','font-size':11},nodes);t.textContent=h});
D.facets.forEach(f=>{const[x,y]=pos['f:'+f];el('rect',{x:x-8,y:y-9,width:16,height:18,rx:4,fill:'#4a6cf7'},nodes);const t=el('text',{x:x+14,y:y+4,fill:'#cdd5ee','font-size':12},nodes);t.textContent=f+' ('+D.apps.filter(a=>a.f===f).length+')'});
for(const a of sorted){const[x,y]=pos['a:'+a.s];const g=el('a',{href:'/app/'+a.s},nodes);el('circle',{cx:x,cy:y,r:3.5,fill:a.q?'#e74c3c':a.p?'#8b93a7':'#2ecc71'},g);const t=el('text',{x:x+8,y:y+3.5,fill:'#aab','font-size':10},g);t.textContent=a.t}
let open=0;function paint(h,s){const c=document.getElementById('n-'+h);if(!c||!s)return;const tone=hostTone(s);c.setAttribute('fill',{ok:'#27ae60',warn:'#d4ac0d',asleep:'#8b93a7',bad:'#c0392b'}[tone]);
document.querySelectorAll('path[data-h="'+h+'"]').forEach(p=>p.setAttribute('stroke',tone==='ok'?'#2e7d4f':tone==='asleep'?'#555c6e':'#5a4a1d'))}
for(const h of D.hosts){fetch('/agents/host-status-agent/'+h).then(r=>r.json()).then(s=>paint(h,s));
(function ws(){const w=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/agents/host-status-agent/'+h);w.onopen=()=>{open++;document.getElementById('conn').textContent='live ('+open+' sockets)'};
w.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type==='cf_agent_state')paint(h,m.state)}catch{}};w.onclose=()=>{open--;setTimeout(ws,3000)}})()}`;
  return page("Rhizome topology · Edgar's AI Applications", body, script);
}

// ───────────────────────── AppHeartbeatAgent — one instance per app slug, per agent slug, and `private-seat`
// POST /agents/app-heartbeat-agent/<slug>/beat is PUBLIC (no key), per GO-LIVE.md. Body: {kind:"app"|"agent", host?, version?, userPlayable?, ollamaPlayable?, uptimeSec?, error?}.
// `at` is always the server receive time. A slug may hold two beats (kind app + kind agent: `gbotar0` is both).
// The agent holds NO Agent state and refuses WebSockets, so nothing is broadcast; reads are only via the aggregated GET /api/heartbeats (owner sign-in).
// Durable Objects cannot be listed, so each beat is also mirrored into one internal aggregate instance (INDEX_NAME, not routable from outside).
const AGENT_SLUGS = ["gbotar0", "gbotr1", "gbotm1", "gbotf1", "gbotq1", "gbots1", "gbotl1", "gbotx1", "gbote1", "gbotv1", "private-seat"] as const; // the 11 bots; `private-seat` is the 11th
const APP_SLUGS: string[] = REG_APPS.map((a) => a.slug);
// Private entries: server blanks host, version and error. (le-droit-de-revenir is masked here without touching the registry, so no private-app-NN is renumbered.)
const PRIVATE_EXTRA = new Set(["private-seat", "le-droit-de-revenir"]);
const isPrivateSlug = (slug: string, kind: string) =>
  PRIVATE_EXTRA.has(slug) || /^private-app-\d+$/.test(slug) || (kind === "app" && REG_APPS.some((a) => a.slug === slug && a.private));
type Beat = { slug: string; kind: "app" | "agent"; host: string; at: string; version: string; userPlayable: boolean; ollamaPlayable: boolean; uptimeSec: number | null; error: string };
const INDEX_NAME = "__index";
const maskBeat = (b: Beat): Beat => (isPrivateSlug(b.slug, b.kind) ? { ...b, host: "", version: "", error: "" } : b);
export class AppHeartbeatAgent extends Agent<Env, {}> {
  initialState: {} = {};
  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS beats (slug TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (slug, kind))`;
  }
  shouldConnectionBeReadonly() { return true; }
  onConnect(connection: Connection) { connection.close(1008, "not available"); }
  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (this.name === INDEX_NAME) { // internal aggregate (reached only through env, never via /agents/*)
      if (req.method === "POST" && url.pathname.endsWith("/__record")) {
        const b: Beat = await req.json();
        this.sql`INSERT INTO beats (slug, kind, body, at) VALUES (${b.slug}, ${b.kind}, ${JSON.stringify(b)}, ${b.at}) ON CONFLICT(slug, kind) DO UPDATE SET body=excluded.body, at=excluded.at`;
        return json({ ok: true });
      }
      if (req.method === "GET" && url.pathname.endsWith("/__list")) {
        return json({ beats: this.sql<{ body: string }>`SELECT body FROM beats`.map((r) => JSON.parse(r.body)) });
      }
      return json({ ok: false, error: "not found" }, 404);
    }
    if (req.method === "POST" && url.pathname.endsWith("/beat")) {
      const slug = this.name;
      let b: any;
      try { b = await req.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
      if (!b || typeof b !== "object") return json({ ok: false, error: "bad json" }, 400);
      const isApp = APP_SLUGS.includes(slug), isAgent = (AGENT_SLUGS as readonly string[]).includes(slug);
      const kind = b.kind === "app" || b.kind === "agent" ? b.kind : isApp && !isAgent ? "app" : isAgent && !isApp ? "agent" : "";
      if (!kind) return json({ ok: false, error: 'body.kind must be "app" or "agent" (this slug is both)' }, 400);
      if ((kind === "app" && !isApp) || (kind === "agent" && !isAgent)) return json({ ok: false, error: `slug is not a known ${kind}` }, 400);
      const at = new Date().toISOString();
      const u = num(b.uptimeSec);
      const beat = maskBeat({ slug, kind, host: str(b.host, 40), at, version: str(b.version, 60), userPlayable: b.userPlayable === true, ollamaPlayable: b.ollamaPlayable === true,
        uptimeSec: u !== null && u >= 0 ? Math.floor(u) : null, error: str(b.error, 200) });
      this.sql`INSERT INTO beats (slug, kind, body, at) VALUES (${slug}, ${kind}, ${JSON.stringify(beat)}, ${at}) ON CONFLICT(slug, kind) DO UPDATE SET body=excluded.body, at=excluded.at`;
      const idx = await getAgentByName(this.env.AppHeartbeatAgent, INDEX_NAME);
      await idx.fetch(new Request("https://internal/__record", { method: "POST", body: JSON.stringify(beat) }));
      return json({ ok: true, slug, kind, at });
    }
    return json({ ok: false, error: "POST /beat only (read via /api/heartbeats)" }, 405);
  }
}

async function heartbeatsResponse(env: Env): Promise<Response> {
  const idx = await getAgentByName(env.AppHeartbeatAgent, INDEX_NAME);
  const r = await idx.fetch(new Request("https://internal/__list"));
  const list: Beat[] = ((await r.json()) as any).beats || [];
  const known = (b: Beat) => (b.kind === "app" ? APP_SLUGS.includes(b.slug) : (AGENT_SLUGS as readonly string[]).includes(b.slug));
  const order = new Map<string, number>([...AGENT_SLUGS.map((s, i) => ["agent:" + s, i] as [string, number]), ...APP_SLUGS.map((s, i) => ["app:" + s, 100 + i] as [string, number])]);
  const beats = list.filter(known).map(maskBeat).sort((a, b) => (order.get(a.kind + ":" + a.slug) ?? 1e9) - (order.get(b.kind + ":" + b.slug) ?? 1e9))
    .map((b) => ({ slug: b.slug, kind: b.kind, host: b.host, at: b.at, version: b.version, userPlayable: b.userPlayable, ollamaPlayable: b.ollamaPlayable, uptimeSec: b.uptimeSec, error: b.error }));
  return json({ schema: "heartbeat-monitor/beats@1", generatedAt: new Date().toISOString(), beats });
}

// /monitor — Fotos's Heartbeat Monitor screen, served from the bundled monitor/site copy (README not served).
const MONITOR_TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json; charset=utf-8" };
function monitorResponse(pathname: string): Response {
  const rest = pathname.replace(/^\/monitor\/?/, "") || "index.html";
  const files = (MONITOR as any).files as Record<string, string>;
  if (rest === "README.md" || !Object.prototype.hasOwnProperty.call(files, rest)) return json({ ok: false, error: "not found" }, 404);
  const ext = rest.split(".").pop() || "";
  return new Response(files[rest], { headers: { "content-type": MONITOR_TYPES[ext] || "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}

// ───────────────────────── Worker entry
const ALLOWED: Record<string, string[]> = {
  "host-status-agent": [...HOSTS],
  "app-registry-agent": ["registry", "main", ...Object.keys(FACETS).map((f) => "group-" + f)],
  "job-queue-agent": ["jobs"],
  "app-heartbeat-agent": [...new Set([...APP_SLUGS, ...AGENT_SLUGS])], // 404 for anything else
};
const ALIAS: Record<string, string> = { hoststatusagent: "host-status-agent", appregistryagent: "app-registry-agent", jobqueueagent: "job-queue-agent", appheartbeatagent: "app-heartbeat-agent" };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    let url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "agents" && parts[1]) {
      const ns = ALIAS[parts[1].toLowerCase()] || parts[1];
      if (!ALLOWED[ns] || !ALLOWED[ns].includes(parts[2] || "")) return json({ ok: false, error: "unknown agent/instance", allowed: { ...ALLOWED, "app-heartbeat-agent": "<registry app slug | agent slug | private-seat>" } }, 404);
      if (ns === "app-registry-agent" && parts[2] === "main") parts[2] = "registry"; // "main" = the original registry instance (kept)
      if (ns !== parts[1] || parts[2] !== new URL(req.url).pathname.split("/").filter(Boolean)[2]) { parts[1] = ns; url.pathname = "/" + parts.join("/"); req = new Request(url.toString(), req); }
      return (await routeAgentRequest(req, env)) ?? json({ ok: false, error: "not routed" }, 404);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") return dashboard();
    if (parts[0] === "app" && parts[1]) return appPage(decodeURIComponent(parts[1]));
    if (url.pathname === "/api/registry") { const r = json(REGISTRY); r.headers.set("x-registry-built", (REGISTRY as any).built); return r; } // bundle = authoritative
    if (url.pathname === "/api/host-status") {
      const ageRaw = url.searchParams.get("ageSec");
      const ageSec = ageRaw != null && ageRaw !== "" ? Number(ageRaw) : NaN;
      const lastHeartbeat = Number.isFinite(ageSec) ? new Date(Date.now() - ageSec * 1000).toISOString() : (url.searchParams.get("lastHeartbeat") || null);
      const ollamaUp = /^(1|true|yes)$/i.test(url.searchParams.get("ollamaUp") || "");
      const error = url.searchParams.get("error") || null;
      return json({ status: classifyHostStatus({ lastHeartbeat, ollamaUp, error }), okSec: HOST_OK_SEC, warnSec: HOST_WARN_SEC, silentBadSec: HOST_SILENT_BAD_SEC });
    }
    if (url.pathname === "/api/heartbeats") return heartbeatsResponse(env); // owner sign-in (Access) in front
    if (url.pathname === "/monitor") return Response.redirect(new URL("/monitor/", url).toString(), 301); // relative links need the trailing slash
    if (parts[0] === "monitor" && url.pathname.startsWith("/monitor/")) return monitorResponse(url.pathname); // owner sign-in (Access) in front
    if (url.pathname === "/topology" || url.pathname === "/rhizome") return topologyPage();
    if (parts[0] === "group" && parts[1]) return groupPage(decodeURIComponent(parts[1]));
    if (url.pathname === "/health") return json({ ok: true, app: "edgardaiappswebsite", apps: (REGISTRY as any).count, writeKeyConfigured: !!env.WRITE_KEY });
    return json({ ok: false, error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
