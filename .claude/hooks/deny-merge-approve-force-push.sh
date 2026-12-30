#!/usr/bin/env bash
# PreToolUse guardrail (matcher "Bash"): an agent may push to and comment on PRs
# and MRs, but merging, approving and overwriting a branch without a lease stay
# with a person. babysit-prs and address-pr-reviews run unattended under /loop,
# so their "Never" lists are enforced here rather than trusted to the prompt.
#
# Only the arguments of each gh/glab/git invocation are inspected, cut at the
# next shell separator, so a later command on the same line can't trigger a deny.
# Known gap: an approval sent as `gh api --input file.json` is not visible here.

set -euo pipefail
set -f

cmd=$(jq -r '.tool_input.command // ""')

deny() {
  jq -n --arg reason "$1" \
    '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$reason}}'
  exit 0
}

while IFS= read -r seg; do
  [[ -n "$seg" ]] || continue
  seg=${seg#[!g]}

  if [[ "$seg" =~ ^gh\ +pr\ +merge([[:space:]]|$) || "$seg" =~ ^glab\ +mr\ +merge([[:space:]]|$) ]]; then
    deny "Merging a PR or MR is left to a person. Report that it is ready instead."
  fi

  if [[ "$seg" =~ ^glab\ +mr\ +approve([[:space:]]|$) ]] ||
     [[ "$seg" =~ ^gh\ +pr\ +review([[:space:]]|$) && "$seg" =~ [[:space:]](--approve|-a)([[:space:]]|$) ]]; then
    deny "Approving a PR or MR is left to a person."
  fi

  if [[ "$seg" =~ ^(gh|glab)\ +api([[:space:]]|$) ]]; then
    if [[ "$seg" =~ merge_requests/[0-9]+/(approve|merge)([^[:alnum:]_]|$) || "$seg" =~ pulls/[0-9]+/merge([^[:alnum:]_]|$) ]]; then
      deny "Merging or approving through the API is left to a person."
    fi
    if [[ "$seg" =~ event[=:]\ *[\"\']?APPROVE ]]; then
      deny "Approving a PR or MR is left to a person."
    fi
  fi

  if [[ "$seg" =~ ^git(\ +-C\ +[^ ]+)?\ +push([[:space:]]|$) ]]; then
    for arg in ${seg#*push}; do
      case "$arg" in
        --force-with-lease* | --force-if-includes) ;;
        --force | -f | -[!-]*f* | +*)
          deny "Force-push only with --force-with-lease pinned to a fetched SHA." ;;
      esac
    done
  fi
done < <(grep -oE '(^|[^[:alnum:]_./-])(gh|glab|git)( +-C +[^ ]+)? +[^;&|]*' <<<"$cmd" || true)

exit 0
