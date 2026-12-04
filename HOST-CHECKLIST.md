# HOST-CHECKLIST — edgardaiappswebsite (verified 2026-12-03, 9:23–9:25 PM ET)

Every cell came from a real command on that host (`./run.exe --checklist`, `npx wrangler --version`,
`node_modules/agents/package.json`, `launchctl print`, `scripts/ws-verify.mjs`). Live URL: https://edgar-ai-apps.edgaraiapps.workers.dev

| Item | Air | Mini | Studio | Box |
|---|---|---|---|---|
| Node | yes v26.14.0 | yes v24.21.0 | yes v24.18.0 | yes v24.22.1 (fnm shell: v22.23.2) |
| npm | yes 11.21.3 | global 11.19.0 **broken** (minipass) → used portable npm 11.16.0 in `~/.edgar-ai-apps/npm-portable` | yes 11.16.0 | yes 11.21.1 |
| Wrangler (per-project) | yes 4.171.0 | yes 4.171.0 | yes 4.171.0 | yes 4.171.0 |
| Agents SDK (`agents`) | yes 0.34.1 | yes 0.34.1 | yes 0.34.1 | yes 0.34.1 |
| node_modules size | 403 MB | 402 MB | 401 MB | 430 MB |
| cloudflared | no | no | no | no |
| Cloudflare CLI auth (wrangler login / token) | no | no | no | no (deployed via the Cloudflare connector instead) |
| Project mirrored (22 tracked files, git @ origin/main) | yes | yes | yes (canonical) | yes |
| Heartbeat installed | yes launchd, last exit 0 | yes launchd, last exit 0 | yes launchd, last exit 0 | yes nohup loop |
| Heartbeat verified live (HTTP 200 + WebSocket broadcast) | yes 9:24:39 PM ET | yes 9:24:32 PM ET | yes 9:24:19 PM ET | yes 9:24:32 PM ET |
| Free disk | 17.7 GiB | 11.5 GiB (floor 5 GB, OK) | 601.6 GiB | 29.5 GiB |
| Ollama | up :11434, 3 models | up :11434, 2 models | up :11434, 10 models | up :11434, 2 models |

iCloud Drive `Edgar's AI Applications/edgardaiappswebsite/`: source mirror (no node_modules, no .git), rsync from Studio.

Re-run on any host: `./run.exe --checklist` (prints that host's row).
