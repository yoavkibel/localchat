#!/bin/zsh
# Start LocalChat automatically at login (runs the server only; open http://127.0.0.1:3000 or use the Dock app).
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
LABEL="com.localchat.server"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOGDIR="$HOME/Library/Logs/LocalChat"
mkdir -p "$LOGDIR" "$HOME/Library/LaunchAgents"

# make sure the web app is built
[ -f "$ROOT/web/dist/index.html" ] || (cd "$ROOT" && npm run build)

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$ROOT/node_modules/tsx/dist/cli.mjs</string>
    <string>$ROOT/server/index.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOGDIR/server.log</string>
  <key>StandardErrorPath</key><string>$LOGDIR/server.err.log</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. LocalChat now starts at login: http://127.0.0.1:3000"
echo "Logs: $LOGDIR   Remove with: scripts/uninstall-launchd.sh"
