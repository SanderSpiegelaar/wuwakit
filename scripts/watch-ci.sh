#!/usr/bin/env bash
# Wait for GitHub Actions runs. Exit 1 at the first failed job, while its siblings still run.
set -euo pipefail

query='([.jobs[] | select(.conclusion | IN("failure", "timed_out", "startup_failure"))
  | "\(.name) \(.conclusion). Log: gh api repos/{owner}/{repo}/actions/jobs/\(.databaseId)/logs"]) as $failed
  | if $failed != [] then "failed", $failed[]
    elif .status == "completed" then .conclusion
    else "waiting" end'
errors=0
while (($#)); do
  pending=()
  failed=0
  for run in "$@"; do
    if ! state=$(gh run view "$run" --json status,conclusion,jobs --jq "$query"); then
      failed=1
      pending+=("$run")
      continue
    fi
    case $state in
      waiting) pending+=("$run") ;;
      success) echo "$run success" ;;
      *) echo "$run $state"; exit 1 ;;
    esac
  done
  ((${#pending[@]})) || exit 0
  # Give up after five rounds in a row with a failed lookup.
  errors=$((failed ? errors + 1 : 0))
  ((errors < 5)) || exit 2
  set -- "${pending[@]}"
  sleep "${WATCH_CI_INTERVAL:-20}"
done
