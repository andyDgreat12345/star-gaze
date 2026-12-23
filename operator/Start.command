#!/bin/zsh
set -eu
cd "${0:A:h}"
for candidate in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do
  export PATH="$PATH:$candidate"
done
if ! command -v node >/dev/null || ! node -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)'; then
  print -u2 'Install Node.js 24 LTS or newer from nodejs.org, then reopen Start.command.'
  exit 1
fi
config="$HOME/Library/Application Support/Star Gaze/service.env"
if [[ -f "$config" ]]; then
  exec node --env-file="$config" server.mjs
else
  exec node server.mjs
fi
