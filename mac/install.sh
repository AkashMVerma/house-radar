#!/bin/bash
# Installs a daily 07:15 job on this Mac (launchd). Run once from the repo folder:  bash mac/install.sh
# Remove again with:  launchctl unload ~/Library/LaunchAgents/be.houseradar.daily.plist
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
PLIST="$HOME/Library/LaunchAgents/be.houseradar.daily.plist"
chmod +x "$REPO/mac/run-daily.sh"
mkdir -p "$HOME/Library/LaunchAgents" "$REPO/logs"
cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>be.houseradar.daily</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$REPO/mac/run-daily.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>15</integer></dict>
  <key>StandardOutPath</key><string>$REPO/logs/launchd.log</string>
  <key>StandardErrorPath</key><string>$REPO/logs/launchd.log</string>
</dict>
</plist>
EOF
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
echo "Installed. It runs every day at 07:15 (or as soon as the Mac wakes after that)."
echo "Run it now with:  bash $REPO/mac/run-daily.sh   and check logs/ for the result."
