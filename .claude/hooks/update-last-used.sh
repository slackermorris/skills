#!/usr/bin/env bash
# update-last-used.sh — PostToolUse hook, registered with matcher "Skill".
# Records today's date against the invoked skill in a state file outside the
# skills repo, so using a skill never edits a tracked SKILL.md.

set -euo pipefail

state_file="$HOME/.local/state/skills/last-used.json"

skill_name=$(jq -r 'select(.tool_name == "Skill") | .tool_input.skill // empty')
[ -n "$skill_name" ] || exit 0

mkdir -p "$(dirname "$state_file")"
[ -s "$state_file" ] || echo '{}' > "$state_file"

tmp_file=$(mktemp)
jq --arg skill "$skill_name" --arg today "$(date +%Y-%m-%d)" '.[$skill] = $today' "$state_file" > "$tmp_file"
mv "$tmp_file" "$state_file"
