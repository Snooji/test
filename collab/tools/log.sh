#!/bin/bash
# Add a dated line to collab/LOG.md:  collab/tools/log.sh "what you did"   (name from git config, or WHO=name)
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $# -gt 0 ]] || { echo 'Usage: log.sh "message"' >&2; exit 1; }
who="${WHO:-$(git config user.name || whoami)}"
echo "- $(date '+%Y-%m-%d %H:%M') $who: $*" >> LOG.md
echo "Logged."
