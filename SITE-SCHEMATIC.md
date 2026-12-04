# edgardaiappswebsite: Site Schematic (for verification)

Owner control room for **Edgar's AI Applications**. Draft v1, 2026-12-03 9:25 PM ET. Status: **built on box, not yet deployed**. Domain `edgaraiapps.com` purchase in progress. Nothing here is LIVE until verified end-to-end.

## 1. Stack
| Layer | Choice | Cost |
|---|---|---|
| Hosting | Cloudflare Worker `edgar-ai-apps` (workers.dev first, then `edgaraiapps.com`) | Workers Free, $0 |
| Live state | Cloudflare Agents SDK (`agents` npm), SQLite-backed Durable Objects | included in Free |
| AI (optional) | Workers AI binding `AI`; local Ollama via `run.exe --ollama` | Free tier / local |
| Domain | Cloudflare Registrar, `edgaraiapps.com`, 1 yr | $11.17/yr |
| Tooling | Node, Wrangler, `agents` installed per project in `Edgar's AI Applications/edgardaiappswebsite/` on each host | free |

## 2. Page and route map
| Route | Method | Who | What it shows / does |
|---|---|---|---|
| `/` | GET | public (read-only) | Control room: 4 host cards (Studio, Mini, Air, Box) + app grid grouped by folder + job feed. Live over WebSocket. |
| `/app/{slug}` | GET | public | One app page: title, role, group, hosts it lives on, repo + head commit, flags (private / quarantined). |
| `/api/registry` | GET | public | Registry JSON (167 apps, 173 pointer links). Names/flags only. |
| `/health` | GET | public | `{ok, apps, writeKeyConfigured}` |
| `/agents/host-status-agent/{studio\|mini\|air\|box}` | GET / WS | public read | Live host state |
| `/agents/host-status-agent/{host}/heartbeat` | POST | **key required** | Host heartbeat (disk, Ollama, models, running apps) |
| `/agents/app-registry-agent/main/update` | POST | **key required** | Update an app's status |
| `/agents/job-queue-agent/main/claim` · `/complete` | POST | **key required** | Claim / complete a job |

Writes require the `WRITE_KEY` secret in header `x-edgar-key` (set with `wrangler secret put`, never in git).

## 3. Diagram
```mermaid
flowchart LR
  subgraph Hosts
    S[Mac Studio] -->|heartbeat every 5 min| W
    M[Mac Mini] -->|heartbeat| W
    A[MacBook Air] -->|heartbeat| W
    B[Box / Linux] -->|heartbeat| W
  end
  W[Worker edgar-ai-apps] --> H[(HostStatusAgent x4)]
  W --> R[(AppRegistryAgent)]
  W --> J[(JobQueueAgent)]
  W --> UI["/ control room + /app/slug pages"]
  H -. WebSocket live .-> UI
  R -. live .-> UI
  J -. live .-> UI
  E[Edgar browser] --> UI
  REG[registry.json built from Edgar's AI Applications folders] --> R
```

## 4. Content: app groups (from the Studio container)
| Group | Apps |
|---|---|
| `01-core-hubs` (GbotAR0, Chaucer, ...) | 7 |
| `01-core-hubs/gbotar0-apps` | 23 |
| `01-core-hubs/chaucer-apps` | 70 |
| `02-independent-bot-apps` | 15 |
| `03-extraneous-desktop-and-icloud-apps` | 52 |
| **Total** | **167** (30 private, 15 quarantined) |

AGNG2 is **pointer-only**: name + flag, never content, paths or secrets.

## 5. Project folder (same on every host, inside `Edgar's AI Applications/`)
```
edgardaiappswebsite/
  src/index.ts          Worker + 3 agents + HTML
  src/registry.json     generated app registry
  scripts/              build-registry.py, heartbeat.sh, install-heartbeat.sh, ws-verify.mjs
  launchd/              com.edgar.aiapps.heartbeat.plist (Macs)
  state/                LAST_EDGE.json (resume point)
  wrangler.jsonc        bindings, migrations, custom-domain route (on after purchase)
  run.exe               --status --checklist --heartbeat --deploy --resume --ollama
  README.md  SOP.md  MODUS_OPERANDI.md  HOST-CHECKLIST.md  SITE-SCHEMATIC.md
```

## 6. Security
- Public pages are read-only status. No paths, PII, tokens or AGNG2 content are ever rendered.
- All writes are key-protected (constant-time compare).
- Recommended next: Cloudflare Access (Zero Trust, free) in front of `/` once the domain is live, so only you can see the control room.

## 7. Deploy order
1. Install Node/Wrangler/`agents` on all 4 hosts (in progress) and post the version chart.
2. Domain purchase confirmed, then enable the `edgaraiapps.com` custom-domain route.
3. `wrangler deploy`, then set `WRITE_KEY`.
4. Install heartbeats on Studio, Mini, Air, Box; verify all 4 cards go green.
5. Only then report LIVE.

## 8. Open questions for Edgar
- Public control room, or lock `/` behind Cloudflare Access (you only)?
- Show private apps' names publicly, or hide them entirely?
