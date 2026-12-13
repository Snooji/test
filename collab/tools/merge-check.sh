#!/bin/bash
# One command: take the newest updated branch, merge our tested work into it, run every test, log the result.
#   collab/tools/merge-check.sh            (or just: jmi-merge)
# Env: NEW_BRANCH (default claude/beautiful-ride-6glnlc), OUR_BRANCH (default demo/jmi-locker)
# Never pushes. Writes a dated entry to collab/LOG.md and full logs to .toolkit/logs/.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
NEW="${NEW_BRANCH:-claude/beautiful-ride-6glnlc}"
OURS="${OUR_BRANCH:-demo/jmi-locker}"
MERGE="merge/$(basename "$NEW")-plus-tests"
cd "$REPO"

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "Stopped: you have uncommitted changes. Commit or stash them first." >&2; exit 1
fi

echo "== Fetching $NEW =="
git fetch -q origin "+refs/heads/$NEW:refs/remotes/origin/$NEW" || { echo "Fetch failed." >&2; exit 1; }

echo "== Building $MERGE = $NEW + $OURS $(git for-each-ref --format='%(refname:short)' 'refs/heads/cody/*' | tr '\n' ' ')=="
git switch -q -C "$MERGE" "origin/$NEW" || exit 1
# also fold in local fix branches named cody/* (each based on $NEW)
EXTRA="$(git for-each-ref --format='%(refname:short)' 'refs/heads/cody/*')"
if ! git merge -q --no-edit "$OURS" $EXTRA; then
  echo "Merge conflict. Files:"; git diff --name-only --diff-filter=U
  git merge --abort; echo "Stopped: fix the conflict by hand or ask Cody." >&2; exit 1
fi

npm ci --no-audit --no-fund >/dev/null 2>&1 || { echo "npm ci failed." >&2; exit 1; }

echo "== Running every test (about 4 min) =="
out="$("$HOME/bin/jmi-test" 2>&1)"; code=$?
echo "$out"

# log it
fails="$(echo "$out" | grep -E '^- FAIL' | sed 's/^- FAIL /  - /')"
{
  echo
  echo "## $(date '+%Y-%m-%d %H:%M') merge-check ($(whoami))"
  echo "- Branch: \`$MERGE\` = \`$NEW\` @ $(git rev-parse --short "origin/$NEW") + \`$OURS\` @ $(git rev-parse --short "$OURS")"
  if [[ $code -eq 0 ]]; then echo "- Result: all tests pass"; else echo "- Result: FAIL"; echo "$fails"; echo "- Details: .toolkit/logs/<step>.log"; fi
} >> collab/LOG.md
echo
echo "Logged to collab/LOG.md. Nothing was pushed."
exit $code
