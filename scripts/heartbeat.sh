#!/bin/bash
# heartbeat.sh — posts this host's status to the Owner Control Room (HostStatusAgent/<host>).
# Installed OUTSIDE ~/Desktop (~/.edgar-ai-apps/heartbeat.sh) so launchd works without Full Disk Access.
# Config: ~/.edgar-ai-apps/base_url  and  ~/.edgar-ai-apps/write_key (chmod 600, never in git).
#   heartbeat.sh --once | --loop (every 60 s)
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
CFG="$HOME/.edgar-ai-apps"; mkdir -p "$CFG"; LOG="$CFG/heartbeat.log"
once() {
  BASE="$(tr -d '[:space:]' < "$CFG/base_url" 2>/dev/null)"; BASE="${EDGAR_AI_APPS_URL:-$BASE}"
  if [ -z "$BASE" ]; then echo "$(date '+%F %T %Z') not-configured: no $CFG/base_url (deploy first)" | tee -a "$LOG"; return 0; fi
  if [ "$(uname)" = "Darwin" ]; then N="$(scutil --get ComputerName 2>/dev/null | tr 'A-Z' 'a-z')"; else N="box"; fi
  case "$N" in *studio*) H=studio;; *mini*) H=mini;; *air*|*macbook*) H=air;; box) H=box;; *) H=studio;; esac
  H="${EDGAR_HOST:-$H}"
  FREE_KB="$(df -k "$HOME" | awk 'NR==2{print $4}')"
  OL=false; MODELS="[]"
  for P in 11434 11450; do
    T="$(curl -s -m 3 "http://127.0.0.1:$P/api/tags")"
    if [ -n "$T" ]; then OL=true; MODELS="$(printf '%s' "$T" | python3 -c 'import sys,json;print(json.dumps([m["name"] for m in json.load(sys.stdin).get("models",[])]))' 2>/dev/null || echo '[]')"; break; fi
  done
  RUN="$(ps -axo command 2>/dev/null | grep -E 'ollama-fleet-workers|ollama-parallel-agents|ollama-workers' | grep -v grep | wc -l | tr -d ' ')"
  BODY="$(python3 -c 'import json,sys;print(json.dumps({"hostname":sys.argv[1],"freeDiskGiB":round(int(sys.argv[2])/1048576,1),"ollamaUp":sys.argv[3]=="true","lastRun":sys.argv[4],"runningApps":(["ollama-workers x"+sys.argv[5]] if sys.argv[5]!="0" else []),"models":json.loads(sys.argv[6])}))' "$(hostname -s)" "${FREE_KB:-0}" "$OL" "heartbeat $(date '+%F %T %Z')" "${RUN:-0}" "$MODELS")"
  KEY="$(cat "$CFG/write_key" 2>/dev/null)"
  OUT="$(curl -s -m 15 -w ' http=%{http_code}' -X POST -H 'content-type: application/json' -H "x-edgar-key: $KEY" --data "$BODY" "$BASE/agents/host-status-agent/$H/heartbeat" | tr -d '\n')"
  echo "$(date '+%F %T %Z') $H $OUT" | tee -a "$LOG"
  case "$OUT" in *'"ok": true'*) date '+%F %T %Z' > "$CFG/heartbeat.last";; esac
  if [ "$(wc -l < "$LOG")" -gt 2000 ]; then tail -500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
  return 0
}
if [ "$1" = "--loop" ]; then while true; do once >/dev/null 2>&1; sleep 60; done; else once; fi
