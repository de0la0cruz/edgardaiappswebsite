# Modus Operandi — edgardaiappswebsite

- **Build** on the box or Studio → `npx wrangler types && npx tsc --noEmit` → `npx wrangler deploy --dry-run --minify --outdir dist`.
- **Deploy (target: iCloud Cloudflare account 08b8873b6ed5b7cd18453ed2d2abb796, domain edgaraiapps.com)**: `./run.exe --deploy` (wrangler with `wrangler login`/`CLOUDFLARE_API_TOKEN`) **or** via the Cloudflare connector (Workers Scripts API upload of `dist/index.js` with DO bindings + `v1` `new_sqlite_classes` migration + `WRITE_KEY` secret_text binding). Never edit old migration tags; add `v2`, `v3`….
- **Registry refresh**: `python3 scripts/build-registry.py` → commit `src/registry.json` → redeploy. The bundle is authoritative (every agent re-asserts it on start; `/api/registry` serves it verbatim). Live status goes through POST `/agents/app-registry-agent/{main|group-<facet>}/update` as an overlay for known slugs only.
- **Test before every deploy**: `npm test` (= `scripts/local-test.sh`: wrangler dev + 28 HTTP/WebSocket/registry/heartbeat/job checks).
- **Topology**: `/topology` (`/rhizome`) and `/group/<facet>` are projections. Never add storage for views.
- **Resume**: the heartbeat stamps `state/LAST_EDGE.json` → `./run.exe --resume` shows LAST_EDGE + held pens and continues them.
- **Box scheduler**: `systemd/edgar-aiapps-heartbeat.timer` (user unit) when systemd --user exists, otherwise the nohup loop.
- **Heartbeats**: `./run.exe --install-heartbeat` once per host; launchd every 60 s; logs at `~/.edgar-ai-apps/heartbeat.log` (auto-trimmed).
- **Mirror**: Studio is canonical → rsync source (exclude `node_modules`, `dist`, `.wrangler`, `.dev.vars`) to Mini, Air, iCloud, box.
- **Ollama**: `./run.exe --ollama "…"` picks the best installed model per host (Studio qwen3-coder:30b / qwen2.5:7b; Mini qwen2.5:7b; box qwen2.5:1.5b).
