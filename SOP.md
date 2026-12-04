# SOP — edgardaiappswebsite

1. **Zero deletions.** Never delete, rename, move or restructure anything outside this folder. Inside it, only add/update.
2. **One pen per file.** Jobs are claimed through `JobQueueAgent` (`/claim`); a job held by another host returns 409 `locked`. Never steal work. Finish with `/complete`.
3. **Git:** separate tree `de0la0cruz/edgardaiappswebsite`. Fast-forward only. No force-push, no history merge, no submodules/subtrees. GbotAR0 links by pointer (`apps/edgardaiappswebsite-link.json`, `RHIZOME-BRIDGE.json`, `apps/room-playcard/hub-index.json`).
4. **Secrets:** `WRITE_KEY` lives only in Cloudflare secrets and `~/.edgar-ai-apps/write_key` (chmod 600) on each host. Never in git, chat, logs, or the registry. `.dev.vars` is git-ignored.
5. **AGNG2 pointer-only.** The public registry carries AGNG2 entries as name + `quarantined:true` only.
6. **Privacy:** public site shows metadata only. Personal apps (court, parenting, family, health, money, journal, contacts, gallery…) are masked as `private-app-NN`.
7. **Heartbeat outside ~/Desktop** (`~/.edgar-ai-apps/`) because launchd `/bin/bash` has no Full Disk Access (exit 126) on the Macs.
8. **Disk guards:** Mini hard floor 5 GB (6 GB guard) — skip installs below it. Air: docs + light installs only.
9. **No purchases / sign-ups by agents.** Domain `edgaraiapps.com` is bought only by the owner-approved path (Cloudflare Registrar, $10.46/yr quoted). Then uncomment the route in `wrangler.jsonc` and redeploy.
10. **Workers Free plan only.** SQLite Durable Objects are free-tier eligible; no paid add-ons.
11. **Resume:** every step writes `state/LAST_EDGE.json` (phase, last_step, timestamp, next_step). After a reboot run `./run.exe --resume`.
12. **Reporting:** times in America/Detroit (ET). Cosmos ledgers reported as VALID only.

## v2 modus operandi (approved t3882u, additive)
13. **Registry is authoritative:** `scripts/build-registry.py` → `src/registry.json` on every deploy. The Worker serves it verbatim at `/api/registry` and re-asserts it in every AppRegistryAgent on start. Live updates are an overlay for known slugs only. AGNG2 = name + pointer-only flag.
14. **Rhizomic DO topology:** HostStatusAgent ×4 hosts; AppRegistryAgent `main` + 5 group facets; JobQueueAgent `jobs`. Group pages subscribe only to their facet.
15. **Topology view** `/topology` (`/rhizome`) is a pure projection: no new storage.
16. **Resume after sleep:** read `heartbeat.lastSuccess`/`heldJobs` from `state/LAST_EDGE.json` (or `~/.edgar-ai-apps/state/LAST_EDGE.json`). Continue held pens; never claim another host's pen.
17. **Schedulers:** launchd (Macs), systemd user timer (box), nohup fallback, all running `~/.edgar-ai-apps/heartbeat.sh` outside ~/Desktop.
18. **Naming:** domain `edgaraiapps.com` only; folder `edgardaiappswebsite/` only; no parallel tree.
19. **Access:** after the domain, put Cloudflare Access on `/`, `/topology`, `/monitor*` and `/api/heartbeats`. Keep `/api/registry`, `/health`, `/agents/*` public.
20. **UI** stays inline in the Worker for v1. Move the static shell to Pages only if it grows heavy (agents unchanged).
21. **Deploy target:** iCloud Cloudflare account `08b8873b6ed5b7cd18453ed2d2abb796` (`account_id` in `wrangler.jsonc`). Deploy only after that account is verified and Edgar says go.
