#!/bin/bash
# One command design scan: build, serve on a spare port, visit every menu at 3 sizes, run the style check,
# write out/REPORT.md and one picture sheet per size. Read-only: it changes no game code.
set -euo pipefail
cd "$(dirname "$0")/../.."
npx vite build client --outDir ../dist --emptyOutDir >/dev/null 2>&1
rm -rf qa/design-scan/out; mkdir -p qa/design-scan/out
PORT=8977 node server/index.js >qa/design-scan/out/server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 40); do curl -s -o /dev/null http://localhost:8977 && break; perl -e 'select(undef,undef,undef,.25)'; done
URL=http://localhost:8977 ./node_modules/.bin/electron qa/design-scan/scan.cjs 2>/dev/null | grep -c SCANNED
~/bin/jmi-test ui-ratchet >qa/design-scan/out/style.log 2>&1 || true
"${PY:-$HOME/Developer/crema-clip/worker/.venv/bin/python}" - <<'EOF'
import json, collections
from PIL import Image, ImageDraw
out = 'qa/design-scan/out'
res = json.load(open(f'{out}/results.json'))
groups = collections.defaultdict(set)
for r in res:
    for f in r['found']:
        groups[(f['rule'], f['el'], f['text'])].add(f"{r['screen']}/{r['size']}")
by_rule = collections.defaultdict(list)
for (rule, el, text), where in groups.items():
    by_rule[rule].append((len(where), el, text, sorted(where)))
lines = ['# Design scan', '', '| Fault | Distinct items |', '|---|---|']
lines += [f'| {k} | {len(v)} |' for k, v in sorted(by_rule.items(), key=lambda kv: -len(kv[1]))]
for rule, items in sorted(by_rule.items()):
    lines += ['', f'## {rule}']
    lines += [f"- `{el}` {text!r}: {', '.join(where[:4])}{' …' if n > 4 else ''}" for n, el, text, where in sorted(items, reverse=True)[:15]]
lines += ['', '## Style check (source code)', '```'] + open(f'{out}/style.log').read().strip().splitlines()[-9:] + ['```']
open(f'{out}/REPORT.md', 'w').write('\n'.join(lines) + '\n')
screens = list(dict.fromkeys(r['screen'] for r in res))
for size in dict.fromkeys(r['size'] for r in res):
    ims = [Image.open(f'{out}/{s}-{size}.png').convert('RGB') for s in screens]
    w, h = (400, int(400 * ims[0].height / ims[0].width)) if size != 'phone' else (195, int(195 * ims[0].height / ims[0].width))
    cols = 5 if size != 'phone' else 7
    sheet = Image.new('RGB', (cols * w, -(-len(ims) // cols) * h), 'white')
    d = ImageDraw.Draw(sheet)
    for i, (s, im) in enumerate(zip(screens, ims)):
        x, y = (i % cols) * w, (i // cols) * h
        sheet.paste(im.resize((w, h)), (x, y))
        d.rectangle((x, y, x + 8 * len(s) + 8, y + 14), fill='black'); d.text((x + 3, y + 2), s, fill='yellow')
    sheet.save(f'{out}/sheet-{size}.png')
print('\n'.join(lines[:14]))
EOF
