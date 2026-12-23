#!/bin/zsh
set -eu
umask 077
base="$HOME/Library/Application Support/Star Gaze"
label=org.stargaze.example-tunnel
service="gui/$(id -u)/$label"
plist="$HOME/Library/LaunchAgents/$label.plist"

export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
action="${1:-start}"
link="$base/public-test-flight-url.txt"
if [[ -f "$base/service.env" ]] && command -v node >/dev/null 2>&1; then
  link=$(node --env-file="$base/service.env" -e 'console.log(require("node:path").join(process.env.STAR_GAZE_DATA||process.argv[1],"public-test-flight-url.txt"))' "$base")
fi
if [[ "$action" == "stop" ]]; then
  if launchctl print "$service" >/dev/null 2>&1; then launchctl bootout "$service"; fi
  rm -f "$plist"
  print 'Public test flight stopped. The local database and map remain available.'
  exit 0
fi
if [[ "$action" == "status" ]]; then
  if ! launchctl print "$service" >/dev/null 2>&1; then print 'Public test flight is stopped.'; exit 1; fi
  if [[ -s "$link" ]]; then cat "$link"; else print 'Waiting for the tunnel to connect.'; fi
  exit 0
fi
[[ "$action" == "start" ]] || { print -u2 'Usage: Public Test Flight.command [start|status|stop]'; exit 2; }
if ! launchctl print "gui/$(id -u)/org.stargaze.datalab" >/dev/null 2>&1; then
  print -u2 'Start the Data Lab with install-service.command, then start the test flight.'; exit 1
fi
if [[ -f "$plist" ]] && launchctl print "$service" >/dev/null 2>&1; then
  "$0" status; exit 0
fi
node_path="$(command -v node)" || { print -u2 'Install Node.js 24 or newer.'; exit 1; }
tunnel="$base/tools/cloudflared"
if [[ ! -x "$tunnel" ]]; then
  tunnel="$(command -v cloudflared)" || { print -u2 'Install cloudflared for this Mac, then reopen this command.'; exit 1; }
fi
dir="$base/example-tunnel"
mkdir -p "$dir" "${plist:h}"
cp "${0:A:h}/test-flight.mjs" "$dir/runner.new"
mv "$dir/runner.new" "$dir/runner.mjs"
# A prior manually started quick tunnel may have this same launchd label.
if launchctl print "$service" >/dev/null 2>&1; then launchctl bootout "$service"; fi
tmp="$dir/test-flight.new.plist"; rm -f "$tmp"
/usr/bin/plutil -create xml1 "$tmp"
/usr/bin/plutil -insert Label -string "$label" "$tmp"
/usr/bin/plutil -insert ProgramArguments -array "$tmp"
/usr/bin/plutil -insert ProgramArguments.0 -string "$node_path" "$tmp"
/usr/bin/plutil -insert ProgramArguments.1 -string "$dir/runner.mjs" "$tmp"
/usr/bin/plutil -insert ProgramArguments.2 -string "$tunnel" "$tmp"
/usr/bin/plutil -insert RunAtLoad -bool YES "$tmp"
/usr/bin/plutil -insert KeepAlive -bool YES "$tmp"
/usr/bin/plutil -insert ThrottleInterval -integer 20 "$tmp"
/usr/bin/plutil -insert StandardOutPath -string "$dir/test-flight.log" "$tmp"
/usr/bin/plutil -insert StandardErrorPath -string "$dir/test-flight-error.log" "$tmp"
/usr/bin/plutil -lint "$tmp" >/dev/null
mv "$tmp" "$plist"
# bootout returns while the previous job can still be unloading.
for attempt in {1..8}; do
  if launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null; then break; fi
  if (( attempt==8 )); then print -u2 "Could not start $label"; exit 1; fi
  sleep 1
done
print "Public test flight started. Current link: $link"
