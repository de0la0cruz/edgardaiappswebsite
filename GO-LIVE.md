# GO-LIVE — edgaraiapps.com

LIVE means only one thing: https://edgaraiapps.com loads from start to finish and every check in step 6 passes. A workers.dev preview is not LIVE.

## Current state (Dec 4, 2026, 7:27 AM ET)
- The domain edgaraiapps.com is registered on Cloudflare in the **iCloud** account (`08b8873b6ed5b7cd18453ed2d2abb796`), paid through Dec 2027. **Never buy it again.**
- The site code is at main `de76560`, built and tested. `wrangler.jsonc` already targets the iCloud account.
- BLOCKER: Wrangler on the Studio is signed in as **de0la0cruz@gmail.com** (account `f7c4c72d…`), which doesn't own the domain.

## Steps
1. **Edgar, on the Studio only (one of these):**
   - **A.** In Terminal, run `npx wrangler logout`. In the browser, sign out of dash.cloudflare.com. Then run `npx wrangler login` and sign in as **edgar.delacruz9@icloud.com**, and click Allow.
   - **B.** Keep the Gmail login. In the iCloud Cloudflare dashboard, go to Manage Account, then Members, and invite de0la0cruz@gmail.com as Super Administrator. Then accept the invite from Gmail.
2. **Verify** with `npx wrangler whoami`. It must list account `08b8873b6ed5b7cd18453ed2d2abb796`.
3. **Deploy** with `npx wrangler deploy` from this repo, using route `{ "pattern": "edgaraiapps.com", "custom_domain": true }` plus `www.edgaraiapps.com`.
4. **Protect** the owner pages: put Cloudflare Access on `/` (the owner control room), `/topology`, `/monitor*` (the Heartbeat Monitor screen) and `/api/heartbeats` (the beat list). Public routes stay `/api/registry`, `/api/host-status`, `/health` and `/agents/app-heartbeat-agent/*` (POST `/beat`; the slug GET returns 405, so beats are readable only through `/api/heartbeats`).
5. **Hosts:** run the heartbeat installer on the Mini, Studio and Air, and confirm with `launchctl print`.
6. **Verify end to end** (all must pass):
   - `curl -sI https://edgaraiapps.com` returns 200 or 302 to Access, with a valid TLS cert.
   - `curl -s https://edgaraiapps.com/health` returns ok.
   - `/api/registry` returns the app list, with private apps masked.
   - `/api/host-status` shows fresh beats from each host.
   - An app heartbeat POST returns 2xx, and the queued AGNG2 check-ins drain.
   - `/monitor/` and `/api/heartbeats` go to Access when signed out, and load when signed in. `/api/heartbeats` masks host, version and error for private entries.
   - www redirects to the apex.
7. **Only then** report LIVE, with the curl output as proof.
