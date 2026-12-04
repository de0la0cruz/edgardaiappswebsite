#!/bin/bash
# Local test suite: wrangler dev (AI binding stripped — it needs remote auth) + HTTP/WebSocket assertions. No deploy, no Cloudflare auth.
APP="$(cd "$(dirname "$0")/.." && pwd)"; cd "$APP"; PORT="${PORT:-8817}"; B="http://127.0.0.1:$PORT"
T="$(mktemp -d)"; KEY="localtest-$RANDOM$RANDOM"; PASS=0; FAIL=0
ok(){ if eval "$2"; then PASS=$((PASS+1)); echo "PASS  $1"; else FAIL=$((FAIL+1)); echo "FAIL  $1"; fi; }
grep -v '"ai":' wrangler.jsonc | grep -v '"account_id"' | sed "s#\"main\": \"src/index.ts\"#\"main\": \"$APP/src/index.ts\"#; s#node_modules/wrangler#$APP/node_modules/wrangler#" > "$T/wrangler.jsonc"
echo "WRITE_KEY=$KEY" > "$T/.dev.vars"
npx wrangler dev -c "$T/wrangler.jsonc" --port "$PORT" --ip 127.0.0.1 --persist-to "$T/state" > "$T/dev.log" 2>&1 & DEV=$!
for i in $(seq 1 60); do curl -s "$B/health" >/dev/null && break; sleep 1; done
K="x-edgar-key: $KEY"; J(){ python3 -c "import json,sys;d=json.load(sys.stdin);print($1)"; }
ok "health 167 + key"            '[ "$(curl -s $B/health | J "d[\"apps\"],d[\"writeKeyConfigured\"]")" = "167 True" ]'
ok "control room /"              'curl -s $B/ | grep -q "Owner Control Room"'
ok "topology /topology"          'curl -s $B/topology | grep -q "Rhizome topology"'
ok "alias /rhizome"              'curl -s $B/rhizome | grep -q "Rhizome topology"'
ok "group page chaucer-apps"     'curl -s $B/group/chaucer-apps | grep -q "Group · chaucer-apps"'
ok "unknown group handled"       'curl -s $B/group/nope | grep -q "No group"'
ok "app page"                    'curl -s $B/app/gbotar0 | grep -q "<h1>gbotar0"'
ok "unknown app page 404"        '[ "$(curl -s -o /dev/null -w %{http_code} $B/app/no-such-app)" = "404" ]'
ok "dashboard asleep legend"     'curl -s $B/ | grep -q "grey = asleep"'
ok "host tones ok/warn/asleep/bad" 'python3 -c "import json,urllib.request;B=\"$B\";st=lambda q:json.load(urllib.request.urlopen(B+\"/api/host-status?\"+q))[\"status\"];assert st(\"ageSec=10&ollamaUp=1\")==\"ok\" and st(\"ageSec=10\")==\"warn\" and st(\"ageSec=200\")==\"warn\" and st(\"ageSec=899\")==\"warn\" and st(\"ageSec=900\")==\"asleep\" and st(\"ageSec=21600\")==\"asleep\" and st(\"ageSec=21601\")==\"bad\" and st(\"ageSec=10&ollamaUp=1&error=boom\")==\"bad\""'
ok "registry main = 167"         '[ "$(curl -s $B/agents/app-registry-agent/main | J "d[\"count\"],len(d[\"apps\"])")" = "167 167" ]'
ok "legacy registry instance"    '[ "$(curl -s $B/agents/app-registry-agent/registry | J "len(d[\"apps\"])")" = "167" ]'
SUM=0; for f in 01-core-hubs gbotar0-apps chaucer-apps 02-independent-bot-apps 03-extraneous-desktop-and-icloud-apps; do n=$(curl -s $B/agents/app-registry-agent/group-$f | J 'len(d["apps"])'); echo "      facet group-$f = $n"; SUM=$((SUM+n)); done
ok "facets partition 167 (sum=$SUM)" '[ "$SUM" = "167" ]'
ok "unknown instance rejected"   '[ "$(curl -s -o /dev/null -w %{http_code} $B/agents/app-registry-agent/group-evil)" = "404" ]'
ok "/api/registry authoritative" '[ "$(curl -s -D - $B/api/registry -o /dev/null | tr -d "\r" | awk -F": " "tolower(\$1)==\"x-registry-built\"{print \$2}")" = "$(python3 -c "import json;print(json.load(open(\"src/registry.json\"))[\"built\"])")" ]'
ok "no paths/PII keys in registry" 'python3 -c "import json;d=json.load(open(\"src/registry.json\"));import sys;sys.exit(any(\"paths\" in a or \"keeps\" in a for a in d[\"apps\"]))"'
ok "AGNG2 = name + pointer flag only" 'python3 -c "import json,sys;d=json.load(open(\"src/registry.json\"));q=[a for a in d[\"apps\"] if a.get(\"quarantined\")];sys.exit(not(len(q)==15 and all(set(a)<= {\"slug\",\"title\",\"group\",\"hosts\",\"role\",\"quarantined\"} and \"pointer-only\" in a[\"role\"] for a in q)))"'
P_UNKNOWN='{"apps":[{"slug":"made-up","status":"x"}]}'; P_MINI='{"id":"j1","host":"mini"}'   # payloads in vars (bash 3.2-safe quoting on macOS)
ok "overlay: unknown slug ignored" '[ "$(curl -s -XPOST -H "$K" -d "$P_UNKNOWN" $B/agents/app-registry-agent/main/update | J "d[\"overlaid\"]")" = "0" ]'
curl -s -XPOST -H "$K" -d '{"apps":[{"slug":"chaucer-journal","status":"running","host":"studio"}]}' $B/agents/app-registry-agent/group-chaucer-apps/update >/dev/null
CJ=$(python3 -c "import json;print(next((a['slug'] for a in json.load(open('src/registry.json'))['apps'] if a['group'].endswith('chaucer-apps') and not a.get('private')),''))")
curl -s -XPOST -H "$K" -d "{\"apps\":[{\"slug\":\"$CJ\",\"status\":\"running\",\"host\":\"studio\"}]}" $B/agents/app-registry-agent/group-chaucer-apps/update >/dev/null
ok "overlay visible in facet ($CJ)" 'curl -s $B/agents/app-registry-agent/group-chaucer-apps | grep -q "\"running\""'
ok "write without key → 401"     '[ "$(curl -s -o /dev/null -w %{http_code} -XPOST -d "{}" $B/agents/host-status-agent/box/heartbeat)" = "401" ]'
curl -s -XPOST -H "$K" -d '{"hostname":"air","error":"test-error"}' $B/agents/host-status-agent/air/heartbeat >/dev/null
ok "reported error is bad"       '[ "$(curl -s $B/agents/host-status-agent/air | J "d[\"status\"]")" = "bad" ]'
node scripts/ws-verify.mjs "$B" box 20 > "$T/ws.json" & WS=$!; sleep 2
mkdir -p "$T/home/.edgar-ai-apps"; echo "$KEY" > "$T/home/.edgar-ai-apps/write_key"; echo "$B" > "$T/home/.edgar-ai-apps/base_url"; echo "$T/app" > "$T/home/.edgar-ai-apps/app_dir"; mkdir -p "$T/app/state"
HOME="$T/home" EDGAR_HOST=box bash scripts/heartbeat.sh --once > "$T/hb.out"; wait $WS
ok "heartbeat.sh → 200"          'grep -q "http=200" "$T/hb.out"'
ok "fresh box beat ok or warn"   'python3 -c "import json,urllib.request;d=json.load(urllib.request.urlopen(\"$B/agents/host-status-agent/box\"));assert d[\"status\"] in (\"ok\",\"warn\"), d.get(\"status\")"'
ok "WebSocket broadcast"         'grep -q "\"ok\":true" "$T/ws.json"'
ok "LAST_EDGE stamp (home state)" 'python3 -c "import json;e=json.load(open(\"$T/home/.edgar-ai-apps/state/LAST_EDGE.json\"));assert e[\"heartbeat\"][\"lastSuccess\"] and e[\"heartbeat\"][\"heldJobs\"]==[]"'
ok "LAST_EDGE stamp (app folder)" 'python3 -c "import json;e=json.load(open(\"$T/app/state/LAST_EDGE.json\"));assert e[\"heartbeat\"][\"host\"]==\"box\""'
ok "claim j1 by box"             'curl -s -XPOST -H "$K" -d "{\"id\":\"j1\",\"host\":\"box\",\"app\":\"x\"}" $B/agents/job-queue-agent/jobs/claim | grep -q claimed'
ok "mini blocked (one pen) 409"  '[ "$(curl -s -o /dev/null -w %{http_code} -XPOST -H "$K" -d "$P_MINI" $B/agents/job-queue-agent/jobs/claim)" = "409" ]'
ok "box re-claim idempotent"     'curl -s -XPOST -H "$K" -d "{\"id\":\"j1\",\"host\":\"box\",\"app\":\"x\"}" $B/agents/job-queue-agent/jobs/claim | grep -q claimed'
ok "held pens ?host=box"         '[ "$(curl -s "$B/agents/job-queue-agent/jobs?host=box" | J "\",\".join(j[\"id\"] for j in d[\"held\"])")" = "j1" ]'
HOME="$T/home" EDGAR_HOST=box bash scripts/heartbeat.sh --once >/dev/null
ok "stamp records held pen"      'python3 -c "import json;assert json.load(open(\"$T/home/.edgar-ai-apps/state/LAST_EDGE.json\"))[\"heartbeat\"][\"heldJobs\"]==[\"j1\"]"'
ok "complete by holder"          'curl -s -XPOST -H "$K" -d "{\"id\":\"j1\",\"host\":\"box\",\"status\":\"done\"}" $B/agents/job-queue-agent/jobs/complete | grep -q done'
# ── heartbeat agent + /api/heartbeats + /monitor (beat POST is public: no key header on purpose)
HB="$B/agents/app-heartbeat-agent"; PB(){ curl -s -o /dev/null -w %{http_code} -XPOST -d "$2" "$HB/$1/beat"; }
ok "beat: app ($CJ)"   '[ "$(PB $CJ "{\"kind\":\"app\",\"host\":\"studio\",\"version\":\"1.2.3\",\"userPlayable\":true,\"uptimeSec\":42}")" = "200" ]'
ok "beat: agent (gbotr1)"          '[ "$(PB gbotr1 "{\"kind\":\"agent\",\"host\":\"mini\",\"version\":\"9\",\"ollamaPlayable\":true}")" = "200" ]'
ok "beat: gbotar0 as agent AND app" '[ "$(PB gbotar0 "{\"kind\":\"agent\",\"host\":\"studio\"}")" = "200" ] && [ "$(PB gbotar0 "{\"kind\":\"app\",\"host\":\"air\"}")" = "200" ]'
ok "beat: gbotar0 w/o kind → 400"  '[ "$(PB gbotar0 "{}")" = "400" ]'
ok "beat: wrong kind → 400"        '[ "$(PB gbotr1 "{\"kind\":\"app\"}")" = "400" ]'
ok "beat: private-seat"            '[ "$(PB private-seat "{\"kind\":\"agent\",\"host\":\"SECRET-HOST\",\"version\":\"SECRET-VER\",\"error\":\"SECRET-ERR\"}")" = "200" ]'
ok "beat: private-app-01"          '[ "$(PB private-app-01 "{\"kind\":\"app\",\"host\":\"SECRET-HOST\",\"version\":\"SECRET-VER\",\"error\":\"SECRET-ERR\"}")" = "200" ]'
ok "beat: le-droit-de-revenir"     '[ "$(PB le-droit-de-revenir "{\"kind\":\"app\",\"host\":\"SECRET-HOST\",\"version\":\"SECRET-VER\",\"error\":\"SECRET-ERR\"}")" = "200" ]'
ok "unknown slug → 404"            '[ "$(PB no-such-slug "{\"kind\":\"app\"}")" = "404" ]'
ok "slug GET not exposed → 405"    '[ "$(curl -s -o /dev/null -w %{http_code} $HB/$CJ)" = "405" ]'
curl -s "$B/api/heartbeats" > "$T/hb.json"; curl -sI "$B/api/heartbeats" | tr -d "\r" > "$T/hb.hdr"
ok "/api/heartbeats schema + no-store" 'grep -qi "^cache-control: no-store" "$T/hb.hdr" && python3 -c "import json;d=json.load(open(\"$T/hb.json\"));assert d[\"schema\"]==\"heartbeat-monitor/beats@1\" and d[\"generatedAt\"];assert all(set(b)=={\"slug\",\"kind\",\"host\",\"at\",\"version\",\"userPlayable\",\"ollamaPlayable\",\"uptimeSec\",\"error\"} for b in d[\"beats\"])"'
ok "7 beats (gbotar0 x2), server at" 'python3 -c "import json;d=json.load(open(\"$T/hb.json\"))[\"beats\"];assert len(d)==7,len(d);assert sorted((b[\"kind\"],b[\"slug\"]) for b in d if b[\"slug\"]==\"gbotar0\")==[(\"agent\",\"gbotar0\"),(\"app\",\"gbotar0\")];assert all(b[\"at\"].endswith(\"Z\") for b in d)"'
ok "public beat fields kept"       'python3 -c "import json;d={(b[\"kind\"],b[\"slug\"]):b for b in json.load(open(\"$T/hb.json\"))[\"beats\"]};b=d[(\"app\",\"$CJ\")];assert (b[\"host\"],b[\"version\"],b[\"userPlayable\"],b[\"uptimeSec\"])==(\"studio\",\"1.2.3\",True,42);assert d[(\"agent\",\"gbotr1\")][\"ollamaPlayable\"] is True"'
ok "private entries masked"        'python3 -c "import json;d={b[\"slug\"]:b for b in json.load(open(\"$T/hb.json\"))[\"beats\"]};[(lambda b:(_ for _ in ()).throw(AssertionError(k)) if (b[\"host\"] or b[\"version\"] or b[\"error\"]) else 0)(d[k]) for k in (\"private-seat\",\"private-app-01\",\"le-droit-de-revenir\")]"; ! grep -q SECRET "$T/hb.json"'
ok "/monitor → 301 /monitor/"      '[ "$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" $B/monitor)" = "301 $B/monitor/" ]'
ok "/monitor/ renders"             'curl -s $B/monitor/ | grep -q "<title>Heartbeat Monitor</title>" && [ "$(curl -s -o /dev/null -w %{http_code} $B/monitor/app.js)" = "200" ] && [ "$(curl -s -o /dev/null -w %{http_code} $B/monitor/styles.css)" = "200" ] && curl -s $B/monitor/agents.json | grep -q private-seat'
ok "/monitor/README.md not served" '[ "$(curl -s -o /dev/null -w %{http_code} $B/monitor/README.md)" = "404" ]'
ok "dry-run bundle"              'npx wrangler deploy --dry-run --outdir "$T/dist" > "$T/dry.log" 2>&1 && grep -q "Total Upload" "$T/dry.log"'
kill $DEV 2>/dev/null; pkill -f "$T/wrangler.jsonc" 2>/dev/null
echo "RESULT: $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
