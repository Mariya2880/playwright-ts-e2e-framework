#!/usr/bin/env bash
# Builds the pinned mcp-qa-assistant and writes the test-run summary for this CI run:
# reports/qa-summary.html plus a short version on the job page ($GITHUB_STEP_SUMMARY).
# When the last successful run on main left its results, this run is compared with it.
#
# Needs: reports/results.json, QA_ASSISTANT_REPO, QA_ASSISTANT_REF, RUN_TITLE, GH_TOKEN (actions: read),
# and the standard GitHub Actions variables.
set -euo pipefail

qa="$RUNNER_TEMP/qa-assistant"
git clone --quiet "$QA_ASSISTANT_REPO" "$qa"
git -C "$qa" checkout --quiet "$QA_ASSISTANT_REF"
npm ci --prefix "$qa" --no-audit --no-fund --silent
npm run build --prefix "$qa" --silent

# Baseline: the newest successful CI run on main. The current run is still in progress, so it is never picked.
baseline_args=()
baseline_run=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow ci.yml --branch main --status success \
  --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)
if [[ -n "$baseline_run" ]] &&
  gh run download "$baseline_run" --repo "$GITHUB_REPOSITORY" --name qa-results --dir reports/baseline 2>/dev/null &&
  [[ -f reports/baseline/results.json ]]; then
  baseline_args=(--baseline reports/baseline/results.json)
else
  baseline_run=""
fi

node "$qa/dist/index.js" summary reports/results.json --out reports/qa-summary.html --title "$RUN_TITLE" \
  "${baseline_args[@]}" | tee reports/summary.txt

{
  echo '### Test-run summary (mcp-qa-assistant)'
  echo
  sed '1d; s/^/- /' reports/summary.txt
  echo
  if [[ -n "$baseline_run" ]]; then
    echo "Compared with the last successful run on main: [run $baseline_run]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$baseline_run)."
  else
    echo 'No earlier results to compare with yet (the first run after this change, or the last one expired).'
  fi
  echo
  echo 'Full page: download the `qa-summary` artifact.'
} >> "$GITHUB_STEP_SUMMARY"
