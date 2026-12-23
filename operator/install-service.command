#!/bin/zsh
set -eu
umask 077
source_dir="${0:A:h}"
base="$HOME/Library/Application Support/Star Gaze"
validate=0
if [[ "${1:-}" == "--validate" ]]; then
  validate=1
  scratch="$(mktemp -d)"
  trap 'rm -rf "$scratch"' EXIT
  base="$scratch/Star Gaze"
elif (( $# )); then
  print -u2 'Usage: install-service.command [--validate]'
  exit 2
fi
dest="$base/runtime"
agents="$HOME/Library/LaunchAgents"
if (( validate )); then agents="$scratch/LaunchAgents"; fi
plist="$agents/org.stargaze.datalab.plist"
mkdir -p "$base" "$agents"
if [[ -e "$dest" || -e "$plist" ]]; then
  print -u2 'An installation already exists. Stop the service and back up the data before upgrading. See 00-OPEN-FIRST.'
  exit 1
fi
mkdir -p "$dest"
for item in server.mjs public data supabase node_modules licenses guide.html Start.command reviewer.mjs; do
  cp -R "$source_dir/$item" "$dest/$item"
done
/usr/bin/plutil -create xml1 "$plist"
/usr/bin/plutil -insert Label -string org.stargaze.datalab "$plist"
/usr/bin/plutil -insert ProgramArguments -array "$plist"
/usr/bin/plutil -insert ProgramArguments.0 -string "$dest/Start.command" "$plist"
/usr/bin/plutil -insert WorkingDirectory -string "$dest" "$plist"
/usr/bin/plutil -insert RunAtLoad -bool YES "$plist"
/usr/bin/plutil -insert KeepAlive -bool YES "$plist"
/usr/bin/plutil -insert ThrottleInterval -integer 20 "$plist"
/usr/bin/plutil -insert StandardOutPath -string "$base/service.log" "$plist"
/usr/bin/plutil -insert StandardErrorPath -string "$base/service-error.log" "$plist"
/usr/bin/plutil -lint "$plist"
if (( validate )); then
  [[ -x "$dest/Start.command" && -f "$dest/server.mjs" ]]
  print 'LaunchAgent file and runtime layout validated in a temporary folder.'
  exit 0
fi
launchctl bootstrap "gui/$(id -u)" "$plist"
print "Service installed for this user's login session. See $base/service.log"
