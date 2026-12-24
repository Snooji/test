# Mover model pipeline

How the GLB movers in `client/public/models/movers/` are produced from the raw files the artist supplies.
Run from this folder; keep the untouched artist files in `orig/<id>.glb` (not committed).

1. **Decimate** (only for the heavy Tripo exports, 250k-500k tris). Needs `npm i meshoptimizer` next to the script:
   `node decim.mjs <raw.glb> orig/<id>.glb 60000` — simplifies to ~60k tris keeping UVs, normals and skin weights.
2. **Smooth + repack**: `ITERS=0 FEAT=50 TOL=0 BN=8 VIT=40 SIGR=0.5 python3 smoothglb.py <id> [<id>...]`
   - textures: 4K -> 2K, base colour median(7)+blur(1.4), saturation +12%, contrast -8%; normal map flattened; metal/rough flattened (matte)
   - geometry: bilateral normal filtering (BN passes, VIT vertex passes, SIGR edge sensitivity) flattens craters/wrinkles and keeps hard edges
   - normals: smoothing-group aware (FEAT = degrees above which an edge stays sharp)
   - `ITERS` (Taubin) and `TOL` (plane snapping) are experiments that wrecked faces: leave them at 0
   - Do NOT run it on Sprig or Nyx (flat colour already; it changed Sprig's leaf shapes).
   - Nova (2026 rig): run with `CLEAN=1 BN=4 VIT=12` — no median/blur on colour (UV islands are tiny, blur bleeds colours across them), crisp emissive light panels, visor glass flattened to navy.
3. **Shrink**: `python3 jpegbase.py ../../client/public/models/movers/<id>.glb` turns a PNG base colour into a JPEG (Nova: 8.2 MB -> 5.0 MB).
4. Runtime tweaks live in `client/src/imported-mover.js` (`SMOOTH`, `MODEL_SCALE`, `CLIP_MOVERS`, joint tables).
