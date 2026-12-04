# edgardaiappswebsite: Site Schematic v2 (approved by Edgar, t3882u)

Owner control room for **Edgar's AI Applications**. v2, 2026-12-03 ~9:45 PM ET. v1 was approved as-is. The 7 improvements below
are additive (nothing removed) and are now the modus operandi.
**Status:** v1 preview is live at https://edgar-ai-apps.edgaraiapps.workers.dev (Gmail Cloudflare account). v2 is built and passes local tests
(28/28). **Not deployed yet.** v3 (box, this folder) adds host tone `asleep` (grey) once a beat is at or past the existing 15-minute warn window (`900` s; the 3-minute / `180` s freshness window is unchanged). `bad` is only for a reported host `error` or silence longer than 6 hours (`21600` s). Unknown `/app/{slug}` now returns HTTP 404. The production deploy targets the **iCloud Cloudflare account `08b8873b6ed5b7cd18453ed2d2abb796`**, which is
pending email verification. **Domain locked to `edgaraiapps.com`**. It gets bought on that account by the owner-approved path, not by an agent.

## 1. Stack
| Layer | Choice | Cost |
|---|---|---|
| Hosting | Cloudflare Worker `edgar-ai-apps` (workers.dev first, then `edgaraiapps.com`) | Workers Free, $0 |
| Live state | Cloudflare Agents SDK (`agents` 0.34.1), SQLite-backed Durable Objects | included in Free |
| UI | Inline HTML + WebSocket in `src/index.ts` (v1/v2). Later option: static shell on Pages, agents unchanged | $0 |
| AI (optional) | Workers AI binding `AI`; local Ollama via `run.exe --ollama` | Free tier / local |
| Domain | Cloudflare Registrar `edgaraiapps.com` (iCloud account) | ~$10.46–11.17/yr (confirm at checkout) |
| Tooling | Node, Wrangler 4.171.0, `agents` per project in `Edgar's AI Applications/edgardaiappswebsite/` on all 4 hosts | free |

## 2. Durable Object topology (mirrors the rhizome)
| Agent | Instances | Holds |
|---|---|---|
| HostStatusAgent | `studio` · `mini` · `air` · `box` | latest heartbeat + 500-row history; broadcasts on every beat |
| AppRegistryAgent | `main` (= original `registry`, kept) + facets `group-01-core-hubs` (7) · `group-gbotar0-apps` (23) · `group-chaucer-apps` (70) · `group-02-independent-bot-apps` (15) · `group-03-extraneous-desktop-and-icloud-apps` (52) | identity from the bundled `registry.json` (authoritative); SQL holds only a live overlay (status/note) |
| JobQueueAgent | `jobs` | one pen per job; `?host=` lists the pens a host still holds |

## 3. Routes
| Route | Method | Who | What |
|---|---|---|---|
| `/` | GET | public now → **Access later** | control room: 4 host cards, registry grid, job feed (live WS) |
| `/topology` (alias `/rhizome`) | GET | public now → **Access later** | live graph hosts → groups → apps. Pure projection of the registry plus the existing host WebSocket stream; **no new storage** |
| `/monitor/` (`/monitor` → 301) | GET | **Access** (owner only) | Fotos's Heartbeat Monitor screen, bundled from `monitor/site/` (`scripts/build-monitor.py`) |
| `/api/heartbeats` | GET | **Access** (owner only) | `heartbeat-monitor/beats@1`; private entries (`private-app-NN`, `private-seat`, `le-droit-de-revenir`) have host/version/error blanked |
| `/agents/app-heartbeat-agent/{slug}/beat` | POST | public (no key) | `AppHeartbeatAgent`, one instance per app slug, agent slug and `private-seat`; unknown slug → 404 |
| `/group/{facet}` | GET | public | one group's apps + hosts; subscribes **only** to `group-{facet}` and its hosts |
| `/app/{slug}` | GET | public | one of 167 app pages; unknown slug → HTTP 404 |
| `/api/registry` | GET | public | the bundled `registry.json`, served verbatim with header `x-registry-built` |
| `/api/host-status` | GET | public | classify a host tone (`ok` / `warn` / `asleep` / `bad`) from `ageSec` (or `lastHeartbeat`), `ollamaUp`, `error`. Same function HostStatusAgent GET uses for `status` |
| `/health` | GET | public | `{ok, apps, writeKeyConfigured}` |
| `/agents/host-status-agent/{host}` | GET / WS | read-only sockets | live host state |
| `/agents/host-status-agent/{host}/heartbeat` | POST | **x-edgar-key** | heartbeat |
| `/agents/app-registry-agent/{main\|group-*}` | GET / WS | read | registry slice + overlay |
| `/agents/app-registry-agent/{main\|group-*}/update` | POST | **x-edgar-key** | overlay status for known slugs (unknown slugs are ignored, never created) |
| `/agents/job-queue-agent/jobs` (`?host=`) · `/claim` · `/complete` | GET / POST | write needs key | jobs; another host's pen → 409 `locked` |

## 4. Diagram
```mermaid
flowchart LR
  subgraph Hosts
    S[Mac Studio launchd 60 s] --> W
    M[Mac Mini launchd 60 s] --> W
    A[MacBook Air launchd 60 s] --> W
    B[Box systemd timer / nohup 60 s] --> W
  end
  REG[build-registry.py → src/registry.json  AUTHORITATIVE] --> W
  W[Worker edgar-ai-apps] --> H[(HostStatusAgent ×4)]
  W --> R[(AppRegistryAgent main)]
  W --> RG[(AppRegistryAgent group-* ×5)]
  W --> J[(JobQueueAgent jobs)]
  H -. WS .-> UI["/ · /topology · /group/* · /app/*"]
  RG -. WS slice .-> UI
  J -. WS .-> UI
  ACC{{Cloudflare Access: /, /topology, /monitor*, /api/heartbeats after domain}} -.-> UI
```

## 5. Registry rules
- `scripts/build-registry.py` reads `Edgar's AI Applications/00-schematics-and-audit/APPS-REGISTRY.json` and writes `src/registry.json`. It runs on **every deploy** (`npm run deploy` predeploy hook and `./run.exe --deploy`). If the source file is missing, it keeps the existing bundle.
- The Worker treats the bundle as authoritative on every deploy (each agent re-asserts it on start) and on every `/api/registry` call.
- No `paths`, `keeps`, file contents or secrets are serialized. AGNG2 (15 entries) = **name + pointer-only flag only**. 30 personal apps are masked `private-app-NN`.

## 6. Heartbeat + resume
- Cadence: 60 s (≈5,760 requests/day for 4 hosts, well inside the Free plan's 100k/day). 5 min is acceptable if battery or cost ever matters (`StartInterval 300`).
- On every successful beat, `state/LAST_EDGE.json` gets `heartbeat.lastSuccess`. It is always written in `~/.edgar-ai-apps/state/`, and best-effort in the app folder (launchd may lack Full Disk Access for ~/Desktop). After a gap of more than 5 min, it also records `resumedAfterGapSec` and `heldJobs`. On resume, the host continues the pens it still holds; it never claims a job held elsewhere (no double-claiming).
- Schedulers, side by side: `launchd/com.edgar.aiapps.heartbeat.plist` (Macs), `systemd/edgar-aiapps-heartbeat.{service,timer}` (box, user units), nohup loop fallback.

## 7. Naming hygiene
- One public domain: **edgaraiapps.com**. One folder: **`edgardaiappswebsite/`** inside `Edgar's AI Applications/` on every host. **No parallel tree, no rename.**

## 8. Security
- Public read-only status now. **Next step after the domain:** Cloudflare Access (Zero Trust Free) self-hosted app on `edgaraiapps.com/` and `edgaraiapps.com/topology*`, policy *Allow → emails: edgar.delacruz9@icloud.com, de0la0cruz@gmail.com* (one-time PIN or Google). `/api/registry`, `/health`, `/agents/*` stay public for status checks and heartbeats. Writes stay behind `x-edgar-key` regardless.
- The same Access policy also covers `edgaraiapps.com/monitor*` and `edgaraiapps.com/api/heartbeats`; `POST /agents/app-heartbeat-agent/*` stays public.

## 9. Deploy order
1. Tooling on all 4 hosts (**done**: see HOST-CHECKLIST.md).
2. iCloud Cloudflare account verified → buy `edgaraiapps.com` there (owner-approved).
3. Auth for that account: `npx wrangler login` as edgar.delacruz9@icloud.com on Studio, **or** `CLOUDFLARE_API_TOKEN` (Workers Scripts:Edit, Account Settings:Read, Workers Routes / Zone:Edit for the domain) from that account.
4. Uncomment the route → `./run.exe --deploy` (rebuilds registry, deploys, sets `WRITE_KEY`, writes new base_url).
5. Point heartbeats at the new URL (`~/.edgar-ai-apps/base_url` on each host) and verify 4 green cards.
6. Cloudflare Access on `/`, `/topology`, `/monitor*` and `/api/heartbeats`.
