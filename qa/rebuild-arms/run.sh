#!/bin/bash
# One command for every mover: rebuild torn arms in a copy, render six poses, make one sheet per mover.
# --apply copies the rebuilt models into the game (originals stay in qa/mover-fix/backup).
set -euo pipefail
cd "$(dirname "$0")/../.."
MOVERS="${ONLY:-nova glorp zibble rivet sprig nyx cosmo}"
rm -rf qa/rebuild-arms/out qa/rebuild-arms/shots; mkdir -p qa/rebuild-arms/out qa/rebuild-arms/sheets
for m in $MOVERS; do
  MOVER=$m /Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 -P qa/rebuild-arms/arms.py >qa/rebuild-arms/$m.log 2>&1 || { echo "$m FAILED"; tail -8 qa/rebuild-arms/$m.log; exit 1; }
  "${PY:-$HOME/Developer/crema-clip/worker/.venv/bin/python}" - "$m" <<'PY'
import sys
from PIL import Image, ImageDraw
m=sys.argv[1]; names=['rest-0','rest-35','rest-180','walk-20','carry-20','lift-20','wave-20','stretch-20']
c=Image.new('RGB',(1600,800))
for i,n in enumerate(names):
    im=Image.open(f'qa/rebuild-arms/shots/{m}/{n}.png').convert('RGB').resize((400,400)); ImageDraw.Draw(im).text((10,10),f'{m} {n.rsplit("-",1)[0]}',fill='black')
    c.paste(im,((i%4)*400,(i//4)*400))
c.save(f'qa/rebuild-arms/sheets/{m}.png')
PY
  echo "$m done: $(grep -oE '(REMOVED|RIGID).*' qa/rebuild-arms/$m.log || echo 'posed only')"
done
if [ "${1:-}" = "--apply" ]; then
  for f in qa/rebuild-arms/out/*.glb; do cp "$f" client/public/models/movers/; echo "applied $(basename "$f")"; done
fi
