#!/bin/bash
# Installs the heartbeat OUTSIDE ~/Desktop: ~/.edgar-ai-apps/heartbeat.sh
#   macOS: LaunchAgent com.edgar.aiapps.heartbeat (every 60 s, survives reboot)
#   box:   nohup loop (restart with this script after a box refresh)
set -e
APP="$(cd "$(dirname "$0")/.." && pwd)"; CFG="$HOME/.edgar-ai-apps"
mkdir -p "$CFG"; chmod 700 "$CFG"
cp "$APP/scripts/heartbeat.sh" "$CFG/heartbeat.sh"; chmod 755 "$CFG/heartbeat.sh"
if [ "$(uname)" = "Darwin" ]; then
  PL="$HOME/Library/LaunchAgents/com.edgar.aiapps.heartbeat.plist"
  sed "s#__HOME__#$HOME#g" "$APP/launchd/com.edgar.aiapps.heartbeat.plist" > "$PL"
  launchctl bootout "gui/$(id -u)/com.edgar.aiapps.heartbeat" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PL"
  echo "launchd: com.edgar.aiapps.heartbeat loaded (every 60 s)"
else
  if ! pgrep -f 'edgar-ai-apps/heartbeat.sh --loop' >/dev/null; then
    nohup "$CFG/heartbeat.sh" --loop >/dev/null 2>&1 &
    echo "box: nohup heartbeat loop started"
  else echo "box: heartbeat loop already running"; fi
fi
"$CFG/heartbeat.sh" --once
