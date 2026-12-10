#!/usr/bin/env bash
# Installs Playwright's system packages or browsers on a CI runner, with a time limit per attempt
# and up to 3 attempts. A stalled apt mirror or download then fails within minutes, clearly marked
# as an infrastructure problem, instead of hanging until the job's time limit.
#
# Usage: install-playwright.sh deps <browser>...       system packages (apt)
#        install-playwright.sh browsers <browser>...   browser binaries
set -uo pipefail

mode="${1:-}"
shift || true
if [[ $# -eq 0 || ! "$mode" =~ ^(deps|browsers)$ ]]; then
  echo "Usage: $0 deps|browsers <browser>..." >&2
  exit 2
fi

attempts="${PW_INSTALL_ATTEMPTS:-3}"
per_attempt="${PW_INSTALL_TIMEOUT:-4m}"

if [[ "$mode" == deps ]]; then
  # Let apt time out and retry individual connections instead of waiting on a slow mirror forever.
  printf 'Acquire::Retries "3";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' |
    sudo tee /etc/apt/apt.conf.d/80-ci-retries > /dev/null
  cmd=(npx playwright install-deps "$@")
else
  cmd=(npx playwright install "$@")
fi

for attempt in $(seq 1 "$attempts"); do
  if timeout --kill-after=15s "$per_attempt" "${cmd[@]}"; then
    exit 0
  fi
  echo "::warning title=Playwright $mode::Attempt $attempt of $attempts failed or stalled after $per_attempt"
  if [[ "$mode" == deps ]]; then
    # A killed apt run can leave dpkg locked or half-configured; clean up before trying again.
    sudo pkill -9 -x apt-get || true
    sudo pkill -9 -x dpkg || true
    sudo dpkg --configure -a || true
  fi
  sleep "${PW_INSTALL_PAUSE:-10}"
done

echo "::error title=Playwright $mode::Failed $attempts times. This is a runner or network problem, not a test failure; re-run the job."
exit 1
