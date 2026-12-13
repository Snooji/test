#!/bin/bash
# One command for the all-ages work: tests, design scan at 3 sizes, contrast pictures, grown-up link check.
set -uo pipefail
cd "$(dirname "$0")/../.."
rm -rf qa/all-ages/out; mkdir -p qa/all-ages/out
echo "== tests";  ~/bin/jmi-test quick 2>&1 | tail -5
node --test test/stickyhold.test.js 2>&1 | grep -E "pass|fail" | tail -2
echo "== design scan (text under 14px, targets under 44px)"; qa/design-scan/run.sh >/dev/null 2>&1; sed -n '/| Fault/,/^$/p' qa/design-scan/out/REPORT.md
echo "== pictures and link gate"
PORT=8981 node server/index.js >qa/all-ages/out/server.log 2>&1 & S=$!
for _ in $(seq 40); do curl -s -o /dev/null http://localhost:8981 && break; perl -e 'select(undef,undef,undef,.25)'; done
URL=http://localhost:8981 ./node_modules/.bin/electron qa/all-ages/shots.cjs 2>/dev/null | grep -E "PASS|FAIL"
kill $S
echo "== outside links in the game"; grep -rhoE "https?://[a-zA-Z0-9./_-]+" client/index.html client/public/*.html | grep -vE "w3.org|schema.org|og.png|play.starside" | sort -u
echo "== for you to decide"; echo "chat is free text (server/MoveRoom.js say): no word filter"; grep -q -i "child\|under 13" client/public/privacy.html || echo "privacy page says nothing about children"
