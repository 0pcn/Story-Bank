#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v codex >/dev/null; then
  echo 'Install Codex CLI first, then run this installer in your Codex terminal.' >&2
  exit 1
fi
url=https://story-bank.story-bank.workers.dev/mcp
dest="$HOME/.agents/skills/story-bank"
if config=$(codex mcp get story-bank 2>/dev/null); then
  if ! printf '%s\n' "$config" | grep -Fxq "  url: $url" ||
     ! printf '%s\n' "$config" | grep -Fxq '  enabled: true'; then
    echo 'Existing story-bank configuration differs. Check: codex mcp get story-bank' >&2
    exit 1
  fi
  action=login
else
  action=add
fi
mkdir -p "$dest"
cp SKILL.md "$dest/SKILL.md"
echo 'Authorize Story Bank in your browser. If needed, open the URL printed by Codex.'
if [ "$action" = add ]; then
  codex mcp add story-bank --url "$url"
else
  codex mcp login story-bank
fi
if [ "$(uname -s)" = Darwin ]; then node setup-schedule.mjs; fi
echo 'Ready. Start a new interactive Codex session in your project.'
