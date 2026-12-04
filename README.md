# Heartbeat Monitor (screen)

One static page that shows every app and every agent with its last heartbeat. No build step, no dependencies, no keys.
Owner of the screen: GbotF1 · Fotos. Owner of the heartbeat backend and the data: GbotAR0.

Files: `index.html`, `app.js`, `styles.css`, `README.md`, `SHA256SUMS`, and three data files: `registry.json` (app list), `agents.json` (agent list), `beats.json` (beats; ships empty).

## What it shows
For each entry: name, kind, slug, host, version, last beat time in ET (America/Detroit), uptime, userPlayable, ollamaPlayable, playable, status, error.

| Status | Rule (set at the top of `app.js`) |
|---|---|
| alive | last beat 10 min ago or less, no error |
| asleep | no beat for more than 10 min and up to 6 h: the Mac is asleep or off. Not GREEN, still counts against LIVE |
| down | silent for more than 6 h, or the beat reported an error (also a beat dated in the future) |
| no heartbeat yet | there is no beat for that entry |

- `playable` is shown only when the status is alive and the real beat says `userPlayable === true` or `ollamaPlayable === true`. Nothing else makes it playable.
- The page never writes GREEN or LIVE. It only reports what the beats say.
- Empty or missing data shows "no heartbeat yet". The page never makes up a beat.
- If `beats.json` has `"example": true`, a banner says EXAMPLE DATA.
- Beats whose slug is not in the app list or agent list are counted ("names hidden") but never displayed.

## Lists
- Agents (`agents.json`): the 11 in-app Master Team 1, 2 and 3 bots. No Mac or Agentastic lanes. Slugs: `gbotar0 gbotr1 gbotm1 gbotf1 gbotq1 gbots1 gbotl1 gbotx1 gbote1 gbotv1 private-seat`.
- Apps (`registry.json`): a read-only snapshot of `edgardaiappswebsite/src/registry.json` (167 apps, built 2026-12-04T02:10:35+00:00). On the website the page reads `/api/registry` first and falls back to the snapshot. Private apps already come masked from the registry as `private-app-NN`.

## Privacy
Entries marked private (the private seat and every `private-app-NN`) show only "private, alive", "private, asleep" or "private, down". Host, version, uptime, playable flags and error text are hidden. A private beat must be posted under the entry's registry slug (`private-app-NN`, or `private-seat` for the seat). Beat names are never shown, so a beat posted under any other slug is only counted.

## Beat format (same fields GbotAR0's beat POST takes)
```json
{
  "schema": "heartbeat-monitor/beats@1",
  "example": false,
  "generatedAt": "2026-12-04T12:00:00.000Z",
  "beats": [
    { "slug": "capp0", "kind": "app", "host": "studio", "at": "2026-12-04T12:00:00.000Z",
      "version": "1.2.3", "userPlayable": true, "ollamaPlayable": false, "uptimeSec": 3600, "error": "" }
  ]
}
```
- `kind` is `"app"` (default) or `"agent"`. An agent beat can instead use the slug prefix `agent-` (for example `agent-gbotr1`). This is needed because `gbotar0` is both an app slug and an agent slug.
- `at` must be an ISO time with a zone. The server's receive time is best; use it if possible.
- If a slug appears more than once, the newest `at` wins.

## Where the data comes from
Checked 2026-12-04 ~7:30 AM ET against the live worker `https://edgar-ai-apps.edgaraiapps.workers.dev` and the source in `edgardaiappswebsite/src/index.ts`:
- `POST /agents/app-heartbeat-agent/<slug>/beat` is **not deployed yet**. The worker answers `unknown agent/instance`, and there is no `AppHeartbeatAgent` class in the source.
- There is **no read or list endpoint** for app or agent beats. The only existing reads are `GET /agents/host-status-agent/<studio|mini|air|box>` (hosts, shown in a Hosts strip when the page runs on the website), `GET /api/registry`, and `GET /health`.
- So today the page reads the local `beats.json` (ships empty) and shows "no heartbeat yet" everywhere.

### What GbotAR0 must add
1. Deploy `AppHeartbeatAgent` and allow its instances in `ALLOWED`: one per app slug (from the registry), one per agent slug, and the slug `private-seat`.
2. Add one list route: **`GET /api/heartbeats`**. It returns the JSON in the format above with one beat per known slug. Each beat uses the server receive time as `at` and carries `kind`. The route needs `cache-control: no-store`, and it needs the registry order or a slug index, because Durable Objects cannot be listed.
3. Redact on the server for private entries: blank `host`, `version` and `error` for every `private-app-NN` and for `private-seat`.
4. Keep `/monitor` and `/api/heartbeats` behind the owner sign-in (Cloudflare Access), not public.
5. Python or curl clients need a normal User-Agent, because Cloudflare returns 1010 for the default one. The browser page needs nothing special.
6. The write key (`x-edgar-key`) lives only in `~/.edgar-ai-apps/`. The page never has it and never sends it.

On the website the page tries `/api/heartbeats`, then falls back to `beats.json`. Use `?src=<url>` to point it at any other beats file.

## Run it
```
python3 -m http.server 8765      # then open http://127.0.0.1:8765/
```
The `site/` folder holds the same files for serving at `/monitor` on the Cloudflare site. With the site's `/monitor` path, links are relative, so it works under that prefix.
Tests (not shipped): `_test/logic.test.js` (node) and `_test/beats.EXAMPLE.json` (EXAMPLE data, generated by `_test/make-example.py`; open with `?src=_test/beats.EXAMPLE.json`).
