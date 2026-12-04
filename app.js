/* Heartbeat Monitor screen. Static, no dependencies, no keys, read-only.
 * Reads: apps list (registry), agents list (agents.json), beats (beats.json or /api/heartbeats).
 * Never invents a beat. No beat => "no heartbeat yet". */
(function (root) {
  "use strict";
  var STALE_SEC = 600;   // > 10 min since last beat => asleep (Mac asleep or off; still not LIVE)
  var DOWN_SEC = 21600;  // > 6 h silent (or a reported error) => down, same as /topology
  var TZ = "America/Detroit";
  var REFRESH_MS = 30000;

  /* ---------- pure logic (also used by the node test) ---------- */
  function parseAt(v) { var t = typeof v === "string" ? Date.parse(v) : NaN; return isFinite(t) ? t : null; }

  function classify(beat, nowMs) {
    if (!beat) return { status: "none", ageSec: null, reason: "no heartbeat yet" };
    var t = parseAt(beat.at);
    if (t === null) return { status: "none", ageSec: null, reason: "beat has no valid time" };
    var age = (nowMs - t) / 1000;
    if (age < -60) return { status: "down", ageSec: 0, reason: "beat time is in the future (clock skew)" };
    if (age < 0) age = 0;
    var err = typeof beat.error === "string" ? beat.error.trim() : (beat.error ? "error" : "");
    if (err) return { status: "down", ageSec: age, reason: "beat reported an error" };
    if (age > DOWN_SEC) return { status: "down", ageSec: age, reason: "silent for over 6 h" };
    if (age > STALE_SEC) return { status: "asleep", ageSec: age, reason: "no beat for over 10 min (asleep or off)" };
    return { status: "alive", ageSec: age, reason: "" };
  }

  // playable needs a real beat, a user/ollama flag === true, and status alive (fresh beat, no error, no clock skew)
  function isPlayable(beat, status) {
    if (!beat || status !== "alive") return false;
    return beat.userPlayable === true || beat.ollamaPlayable === true;
  }

  function beatKey(b) {
    var slug = String(b && b.slug || "");
    var kind = b && b.kind === "agent" ? "agent" : (b && b.kind === "app" ? "app" : (slug.indexOf("agent-") === 0 ? "agent" : "app"));
    if (kind === "agent" && slug.indexOf("agent-") === 0) slug = slug.slice(6);
    return { kind: kind, slug: slug };
  }

  function indexBeats(data) {
    var list = Array.isArray(data) ? data : (data && Array.isArray(data.beats) ? data.beats : []);
    var map = {};
    list.forEach(function (b) {
      if (!b || typeof b !== "object" || !b.slug) return;
      var k = beatKey(b), id = k.kind + ":" + k.slug;
      var prev = map[id];
      if (!prev || (parseAt(b.at) || 0) >= (parseAt(prev.at) || 0)) map[id] = b;
    });
    return map;
  }

  function buildRows(apps, agents, beatMap, nowMs) {
    var used = {}, rows = [];
    function add(kind, e, name) {
      var id = kind + ":" + e.slug, b = beatMap[id] || null;
      used[id] = true;
      var c = classify(b, nowMs);
      rows.push({
        kind: kind, slug: e.slug, name: name, priv: !!e.private, beat: b, status: c.status, ageSec: c.ageSec, reason: c.reason,
        playable: isPlayable(b, c.status)
      });
    }
    agents.forEach(function (a) { add("agent", a, a.name); });
    apps.forEach(function (a) { add("app", a, a.title || a.slug); });
    var unlisted = Object.keys(beatMap).filter(function (id) { return !used[id]; }).length;
    return { rows: rows, unlisted: unlisted };
  }

  function summarize(rows) {
    var s = { total: rows.length, alive: 0, asleep: 0, down: 0, none: 0, playable: 0 };
    rows.forEach(function (r) { s[r.status]++; if (r.playable) s.playable++; });
    return s;
  }

  function fmtET(iso) {
    var t = parseAt(iso);
    if (t === null) return "—";
    return new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZoneName: "short" }).format(new Date(t));
  }
  function fmtDur(sec) {
    if (typeof sec !== "number" || !isFinite(sec) || sec < 0) return "—";
    sec = Math.floor(sec);
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    if (d) return d + "d " + h + "h";
    if (h) return h + "h " + m + "m";
    if (m) return m + "m " + (sec % 60) + "s";
    return sec + "s";
  }
  function ago(sec) { return sec === null ? "" : fmtDur(sec) + " ago"; }

  var api = { classify: classify, isPlayable: isPlayable, indexBeats: indexBeats, buildRows: buildRows, summarize: summarize,
              fmtET: fmtET, fmtDur: fmtDur, STALE_SEC: STALE_SEC, DOWN_SEC: DOWN_SEC };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  /* ---------- screen ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var state = { apps: [], agents: [], beatData: null, beatMap: {}, hosts: [], example: false, sourceNote: "", loadError: "" };

  var params = new URLSearchParams(location.search);
  var onSite = /(^|\.)edgaraiapps\.(com|workers\.dev)$/.test(location.hostname) && /^https:$/.test(location.protocol);
  var BEAT_SOURCES = params.get("src") ? [params.get("src")] : (onSite ? ["/api/heartbeats", "beats.json"] : ["beats.json"]);
  var REGISTRY_SOURCES = onSite ? ["/api/registry", "registry.json"] : ["registry.json"];
  var HOSTS = ["studio", "mini", "air", "box"];

  function getJSON(url) {
    return fetch(url, { cache: "no-store", credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }
  function firstOk(urls) {
    return urls.reduce(function (p, u) {
      return p.catch(function () { return getJSON(u).then(function (d) { return { url: u, data: d }; }); });
    }, Promise.reject(new Error("start")));
  }

  function loadStatic() {
    return Promise.all([
      firstOk(REGISTRY_SOURCES).then(function (x) {
        state.apps = (x.data.apps || []).map(function (a) {
          return { slug: a.slug, title: a.title, private: !!a.private };
        });
      }).catch(function () { state.apps = []; state.loadError += "App list could not be loaded. "; }),
      getJSON("agents.json").then(function (d) { state.agents = d.agents || []; })
        .catch(function () { state.agents = []; state.loadError += "Agent list could not be loaded. "; })
    ]);
  }

  function loadBeats() {
    return firstOk(BEAT_SOURCES).then(function (x) {
      state.beatData = x.data; state.beatMap = indexBeats(x.data); state.example = !!(x.data && x.data.example);
      state.sourceNote = "beats: " + x.url + (x.data && x.data.generatedAt ? " (generated " + fmtET(x.data.generatedAt) + ")" : "");
    }).catch(function () {
      state.beatData = null; state.beatMap = {}; state.example = false;
      state.sourceNote = "beats: source unavailable";
    });
  }

  function loadHosts() {
    if (!onSite) { state.hosts = []; return Promise.resolve(); }
    return Promise.all(HOSTS.map(function (h) {
      return getJSON("/agents/host-status-agent/" + h).then(function (s) { return { host: h, at: s.lastHeartbeat || null, ollamaUp: s.ollamaUp === true, error: s.error || "" }; })
        .catch(function () { return { host: h, at: null, ollamaUp: false, error: "" }; });
    })).then(function (list) { state.hosts = list; });
  }

  function td(text, cls) { var e = document.createElement("td"); e.textContent = text; if (cls) e.className = cls; return e; }
  function badge(text, cls) { var s = document.createElement("span"); s.className = "badge " + cls; s.textContent = text; return s; }
  function tdNode(n) { var e = document.createElement("td"); e.appendChild(n); return e; }
  function yn(v) { return v === true ? "yes" : (v === false ? "no" : "—"); }

  var STATUS_WORD = { alive: "alive", asleep: "asleep", down: "down", none: "no heartbeat yet" };

  function render() {
    var now = Date.now();
    var built = buildRows(state.apps, state.agents, state.beatMap, now);
    var rows = built.rows;

    var banner = $("banner");
    var msgs = [];
    if (state.example) msgs.push("EXAMPLE DATA. These beats are made up for testing and are not real.");
    if (state.loadError) msgs.push(state.loadError);
    banner.hidden = msgs.length === 0;
    banner.className = "banner" + (state.loadError ? " err" : "");
    banner.textContent = msgs.join(" ");

    var s = summarize(rows), sum = $("summary");
    sum.textContent = "";
    [["Entries", s.total], ["alive", s.alive], ["asleep", s.asleep], ["down", s.down], ["no heartbeat yet", s.none], ["playable", s.playable]].forEach(function (p) {
      var d = document.createElement("div"); d.className = "tile";
      var b = document.createElement("b"); b.textContent = p[1]; d.appendChild(b); d.appendChild(document.createTextNode(p[0])); sum.appendChild(d);
    });
    if (built.unlisted) {
      var u = document.createElement("div"); u.className = "tile";
      var ub = document.createElement("b"); ub.textContent = built.unlisted; u.appendChild(ub);
      u.appendChild(document.createTextNode("beats from slugs not in the lists (names hidden)")); sum.appendChild(u);
    }

    var fk = $("f-kind").value, fs = $("f-status").value, q = $("f-q").value.trim().toLowerCase();
    var body = $("rows"); body.textContent = "";
    var shown = 0;
    rows.forEach(function (r) {
      if (fk !== "all" && r.kind !== fk) return;
      if (fs !== "all" && r.status !== fs) return;
      if (q && (r.name + " " + r.slug).toLowerCase().indexOf(q) < 0) return;
      shown++;
      var b = r.beat, tr = document.createElement("tr");
      tr.appendChild(td(r.name));
      tr.appendChild(td(r.kind));
      tr.appendChild(td(r.slug));
      var statusText, statusNode;
      if (r.priv) {
        statusText = r.status === "none" ? "private, no heartbeat yet" : "private, " + r.status;
        tr.appendChild(td("—")); tr.appendChild(td("—"));
        tr.appendChild(td(b ? fmtET(b.at) + " (" + ago(r.ageSec) + ")" : "no heartbeat yet"));
        tr.appendChild(td("—")); tr.appendChild(td("—")); tr.appendChild(td("—")); tr.appendChild(td("—"));
        statusNode = badge(statusText, r.status);
        tr.appendChild(tdNode(statusNode));
        tr.appendChild(td(b && b.error ? "hidden" : "—", "err"));
      } else {
        tr.appendChild(td(b ? String(b.host || "—") : "—"));
        tr.appendChild(td(b ? String(b.version || "—") : "—"));
        tr.appendChild(td(b ? fmtET(b.at) + (r.ageSec !== null ? " (" + ago(r.ageSec) + ")" : "") : "no heartbeat yet"));
        tr.appendChild(td(b ? fmtDur(b.uptimeSec) : "—"));
        tr.appendChild(td(b ? yn(b.userPlayable) : "—"));
        tr.appendChild(td(b ? yn(b.ollamaPlayable) : "—"));
        tr.appendChild(tdNode(r.playable ? badge("playable", "playable") : (b ? badge("not playable", "no") : badge("—", "no"))));
        statusNode = badge(STATUS_WORD[r.status], r.status);
        tr.appendChild(tdNode(statusNode));
        tr.appendChild(td(b && b.error ? String(b.error).slice(0, 200) : (r.status === "asleep" || r.status === "down") && r.reason ? r.reason : "—", "err"));
      }
      statusNode.title = r.reason || "";
      body.appendChild(tr);
    });
    $("empty").hidden = shown !== 0;
    $("source").textContent = state.sourceNote + " · refreshed " + fmtET(new Date(now).toISOString());

    $("hosts-wrap").hidden = state.hosts.length === 0;
    var hw = $("hosts"); hw.textContent = "";
    state.hosts.forEach(function (h) {
      var c = classify({ at: h.at, error: h.error }, now);
      var d = document.createElement("div"); d.className = "tile";
      var dot = document.createElement("span"); dot.className = "dot " + c.status; d.appendChild(dot);
      var b = document.createElement("b"); b.textContent = h.host; d.appendChild(b);
      d.appendChild(document.createTextNode(h.at ? fmtET(h.at) + " · ollama " + (h.ollamaUp ? "up" : "down") + " · " + STATUS_WORD[c.status] : "no heartbeat yet"));
      hw.appendChild(d);
    });
  }

  function refresh() { return loadBeats().then(loadHosts).then(render); }

  ["f-kind", "f-status", "f-q"].forEach(function (id) { $(id).addEventListener("input", render); });
  loadStatic().then(refresh);
  setInterval(refresh, REFRESH_MS);
  setInterval(render, 5000);
})(typeof window !== "undefined" ? window : this);
