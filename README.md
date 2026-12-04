# edgardaiappswebsite — Edgar's AI Applications · Owner Control Room

Live, real-time web dashboard for the whole **Edgar's AI Applications** container: host health (Studio / Mini / Air / box),
the 167-app registry (one page per app at `/app/<slug>`), and the job queue (one pen per job, no work stealing).
Built on **Cloudflare Workers + Agents SDK** (three SQLite-backed Durable Objects). Graphical status only — no shopping, no video.

| | |
|---|---|
| Live URL (free plan) | https://edgar-ai-apps.edgaraiapps.workers.dev |
| Custom domain | **edgaraiapps.com — NOT purchased.** Awaiting Edgar's approval (Cloudflare Registrar, quoted $10.46/yr). Route stays commented in `wrangler.jsonc` until bought. |
| GitHub | https://github.com/de0la0cruz/edgardaiappswebsite (public; separate tree, linked from GbotAR0 by pointer only) |
| Cloudflare account | de0la0cruz@gmail.com's Account (Workers **Free** plan) |
| Canonical folder | Studio `~/Desktop/Edgar's AI Applications/edgardaiappswebsite/` |

## Hosts & mirrors (same folder name everywhere)
| Host | Machine id | Folder | Heartbeat |
|---|---|---|---|
| Mac Studio (primary) | `46e57831-ef46-426d-857d-81572bbb9e31` | `~/Desktop/Edgar's AI Applications/edgardaiappswebsite/` | launchd `com.edgar.aiapps.heartbeat` (60 s) |
| Mac Mini (lean, 5 GB floor) | `ec55850d-8914-40e2-afb3-bdf0e8476172` | same | launchd (60 s) |
| MacBook Air (nearly full) | `9a4a92f7-c8b9-4095-aca1-cbaf0587a54d` | same | launchd (60 s) |
| Box (Linux, Grok Bot) | — | `/workspace/edgars-ai-applications/edgardaiappswebsite/` | nohup loop |
| iCloud Drive | — | `Edgar's AI Applications/edgardaiappswebsite/` (docs/source mirror, no node_modules) | — |

## Endpoints
| Purpose | Method + path | Auth |
|---|---|---|
| Owner control room | `GET /` | public read |
| App detail (167 pages) | `GET /app/<slug>` | public read |
| Host status / live socket | `GET` or WebSocket `/agents/host-status-agent/{studio,mini,air,box}` | read-only sockets |
| Heartbeat | `POST /agents/host-status-agent/<host>/heartbeat` `{hostname, freeDiskGiB, ollamaUp, lastRun, runningApps[], models[]}` | header `x-edgar-key` |
| Registry | `GET /agents/app-registry-agent/registry` · `POST …/registry/update {apps:[…]}` | write needs key |
| Jobs | `GET /agents/job-queue-agent/jobs` · `POST …/jobs/claim {id,app,host}` · `POST …/jobs/complete {id,host,status,summary}` | write needs key; claim held by another host → 409 `locked` |
| Health | `GET /health`, `GET /api/registry` | public |

`/agents/HostStatusAgent/studio` (Edgar's spelling) is also accepted and rewritten to the kebab-case route.

## References (read-only pointers — never copied in)
- **167-app registry:** `~/Desktop/Edgar's AI Applications/00-schematics-and-audit/APPS-REGISTRY.json` → sanitized public copy `src/registry.json` (`python3 scripts/build-registry.py`). Paths, contents and PII are stripped; 30 personal apps are masked as `private-app-NN`.
- **173 pointer links** in the Studio container (counted before/after every change; never removed).
- **RHIZOME-BRIDGE:** `~/Desktop/GbotAR0/00-Olympus/bridge/RHIZOME-BRIDGE.json` (node `edgardaiappswebsite` + edge GbotAR0 → edgardaiappswebsite).
- **Cosmos double-ledger:** `GbotAR0/00-Olympus/cosmos/cosmos-ledger.jsonl` — report status as **VALID** only (A action + B documentation entries). AGNG2 ledger: report VALID/height/tip only.
- **AGNG2:** QUARANTINED, pointer-only. Name + "pointer-only" flag only; never copy content, never read `.env`/`AG_NG_GITHUB_TOKEN`.
- **Cloudflare Tunnel / Access:** none exist on the account yet (checked 2026-12-03). Recommended next: Cloudflare Access (Zero Trust free) in front of `/` once the custom domain is live; write routes are already key-protected.

## Run
```bash
./run.exe --status            # versions, auth, heartbeat, LAST_EDGE
./run.exe --checklist         # this host's HOST-CHECKLIST row
./run.exe --heartbeat         # one heartbeat now
./run.exe --install-heartbeat # install ~/.edgar-ai-apps/heartbeat.sh + launchd/nohup
./run.exe --deploy            # wrangler deploy (needs wrangler login or CLOUDFLARE_API_TOKEN)
./run.exe --resume            # continue from state/LAST_EDGE.json
./run.exe --ollama "what is next?"   # local Ollama (:11434 → :11450) with README/SOP/TASKS loaded
```
Per-host checklist: [HOST-CHECKLIST.md](HOST-CHECKLIST.md).
