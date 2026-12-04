# Modus Operandi — edgardaiappswebsite

- **Build** on the box or Studio → `npx wrangler types && npx tsc --noEmit` → `npx wrangler deploy --dry-run --minify --outdir dist`.
- **Deploy**: `./run.exe --deploy` (wrangler with `wrangler login`/`CLOUDFLARE_API_TOKEN`) **or** via the Cloudflare connector (Workers Scripts API upload of `dist/index.js` with DO bindings + `v1` `new_sqlite_classes` migration + `WRITE_KEY` secret_text binding). Never edit old migration tags; add `v2`, `v3`….
- **Registry refresh**: `python3 scripts/build-registry.py` → commit `src/registry.json` → redeploy (registry agent reseeds when `built` changes), or POST `/agents/app-registry-agent/registry/update`.
- **Heartbeats**: `./run.exe --install-heartbeat` once per host; launchd every 60 s; logs at `~/.edgar-ai-apps/heartbeat.log` (auto-trimmed).
- **Mirror**: Studio is canonical → rsync source (exclude `node_modules`, `dist`, `.wrangler`, `.dev.vars`) to Mini, Air, iCloud, box.
- **Ollama**: `./run.exe --ollama "…"` picks the best installed model per host (Studio qwen3-coder:30b / qwen2.5:7b; Mini qwen2.5:7b; box qwen2.5:1.5b).
