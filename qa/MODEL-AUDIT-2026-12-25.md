# 3D Model Polish Audit — 2026-12-25

Read-only headless Blender 5.3.1 audit of all 12 production `.glb` files in `client/public/models/` against `docs/BLENDER.md`, plus visual inspection of existing Dec 12 render sheets (`qa/mover-fix/sheet.png`, `qa/nova-arms/sheet.png`, `qa/rebuild-arms/sheets/*.png`).

**No `.glb` or `.blend` files were modified.** All proposed model-polish actions below wait for Stephen's visual OK.

---

## Executive Snapshot

| Check (`docs/BLENDER.md`) | Movers (7) | Items (5) | Summary |
|---|---:|---:|---|
| Unapplied scale (`scale != 1`) | **0 / 7** PASS | **5 / 5 FAIL** | Every item GLB has unapplied scale (up to `224x` on `lamp.glb`, `6x` on `table.glb`) |
| Duplicate `.001` names | **0 / 7** PASS | **1 / 5 FAIL** | `desk.glb` has `Material.001`–`Material.005` |
| Missing UVs | **2 / 7 FAIL** | **0 / 5** PASS | `nyx.glb` and `sprig.glb` have `0` UV layers (vertex-color FBX meshes with 100% split tris) |
| Armature / Rig consistency | **3 tiers** | N/A | `cosmo`/`nova`/`rivet` = 5-bone clip rigs (17 clips); `nyx`/`sprig` = wing rigs (15 clips, unused); `glorp`/`zibble` = 9–11-bone procedural rigs (0 clips, 9 mats) |
| Visual arm/wing defects | **Nyx severe** | N/A | `nyx` still pulls razor-thin wing spikes; `cosmo`/`nova`/`rivet` sheets are stale (Dec 12 pre-merge) |
| Total raw disk size | **22.98 MB** | **0.27 MB** | `nova.glb` (4.87 MB) still embeds 2048px ORM/extra maps ignored at runtime; `nyx.glb` (4.51 MB) has 70.7k split verts |

> **Audit note on Blender glTF import:** Blender 5.3.1 automatically creates a helper `Icosphere` (`used_as_bone_shape = true`) on glTF armature import. Raw GLB JSON inspection confirmed every mover GLB contains **1 mesh** and **0 `Icosphere` objects**; all bounding boxes below measure the true character mesh only.

---

## 1. Movers Audit (`client/public/models/movers/*.glb`)

Runtime reference (`client/src/imported-mover.js`): `MOVER_CAP = 1.70 m`; `MODEL_SCALE = { nyx: 0.828, sprig: 0.9 }`; `CLIP_MOVERS = { cosmo, rivet, nova }`.

| Model | Size (KB) | Tris | Verts | Scale=1 | `.001` | UVs | Bones / Clips | Char BBox W×D×H (m) | `min_z` | Effective Height | Textures / Mats | Status |
|---|---:|---:|---:|:---:|:---:|:---:|---|---|---:|---:|---|---|
| `cosmo.glb` | 3,397.5 | 60,000 | 37,083 | PASS | PASS | 1 | 5 (`Arm_L/R`) / **17** | 0.88 × 0.69 × **1.50** | +0.001 | 1.50 m | 1 mat; 2048 Color, 256 Nrm, 64 ORM | Clean clip rig (Dec 12 sheet is stale) |
| `nova.glb` | **4,865.4** | 59,980 | 41,206 | PASS | PASS | 1 | 5 (`Arm_L/R`) / **17** | 0.82 × 0.62 × **1.50** | -0.000 | 1.50 m | 1 mat; **3×2048** (`Color`, `Image_3`, `ORM`), 256 Nrm | Heaviest file; 2048 ORM unused at runtime; Dec 12 sheet is stale |
| `rivet.glb` | 3,224.0 | 60,000 | 35,618 | PASS | PASS | 1 | 5 (`Arm_L/R`) / **17** | 0.98 × 0.74 × **1.50** | +0.002 | 1.50 m | 1 mat; 2048 Color, 256 Nrm, 64 ORM | Replaced with Rigid-Belt clip rig in `31494ce`; re-verify belt/arm visually |
| `glorp.glb` | 2,458.6 | 43,367 | 28,009 | PASS | PASS | 1 | 9 (`ArmL/R`+Head/Ant/Pack) / **0** | 0.90 × 0.77 × **1.70** | +0.000 | 1.70 m | **9 mats** (`Glorp` + `glorpArm_0..7`); 2048/256/64 | Rigid arms clean in rest/carry/lift; clips cheeks on wave/stretch; no clips |
| `zibble.glb` | 2,516.6 | 44,475 | 28,501 | PASS | PASS | 1 | 11 (`ArmL/R`+Head/Ant/Fin/Pack) / **0** | 1.09 × 0.75 × **1.70** | +0.001 | 1.70 m | **9 mats** (`Zibble` + `zibbleArm_0..7`); 2048/256/64 | Slight shoulder gap & stray scarf tris in back view; clips scarf on wave/stretch; no clips |
| `nyx.glb` | **4,512.4** | 23,563 | **70,689** | PASS | PASS | **0 (FAIL)** | 5 (`WingArm_L/R`) / 15 | 1.48 × 1.15 × **2.07** | +0.000 | ~1.41 m* | 4 mats (`emissive`, `hardware`, `matte`, `metal`); 0 imgs | **CRITICAL:** severe wing-blade spikes, 0 UVs, 100% split tris (70.7k verts), oversized raw height |
| `sprig.glb` | 2,003.3 | 11,400 | **34,200** | PASS | PASS | **0 (FAIL)** | 5 (`WingArm_L/R`) / 15 | 1.06 × 1.05 × **1.94** | **-0.036** | ~1.53 m* | 3 mats (`emissive`, `hardware`, `matte`); 0 imgs | **FAIL:** 0 UVs, 100% split tris (34.2k verts), feet sink `-0.036m` below Z=0, arms clip head in wave/stretch |

*\*Effective height after runtime `capHeight(1.70)` + `MODEL_SCALE` (`nyx: 0.828`, `sprig: 0.9`).*

---

## 2. Items Audit (`client/public/models/items/*.glb`)

Runtime note (`client/src/voxel.js:415`): `attachModel()` normalizes item dimensions with `{ fit }`, which masks raw scale bugs in-game, but all 5 files violate `docs/BLENDER.md` export rules.

| Item | Size (KB) | Tris | Verts | Unapplied Scale (`!= 1`) | `.001` Names | UVs | Raw BBox W×D×H (m) | `min_z` | Notes |
|---|---:|---:|---:|---|---|---:|---|---:|---|
| `bed.glb` | 16.8 | 1,762 | 2,755 | **FAIL** (`Object_2`: `1.1`) | PASS | 1 | 2.20 × 1.40 × 1.40 | +0.000 | Clean low-poly, 256×1 palette; just apply scale |
| `couch.glb` | **191.4** | **17,036** | **34,072** | **FAIL** (4 nodes: `0.01`, `100`, `2.95`, `0.3465`) | PASS | 1 | 2.04 × 1.07 × 1.07 | +0.009 | Heavy for a prop (10× `bed.glb`); 100% split tris (`34k` verts), nested Sketchfab/FBX empties |
| `desk.glb` | 47.8 | 4,952 | 7,917 | **FAIL** (6 meshes: `0.05`–`4.65`) | **FAIL (5)** (`Material.001`–`.005`) | 1 | 5.90 × 9.30 × **4.90** | -0.000 | 6 separate mesh objects, duplicate material names, ~5m raw height |
| `lamp.glb` | 4.9 | 96 | 192 | **FAIL** (`Object_2`: `224.0`, `Sketchfab_model`: `0.0043`) | PASS | 1 | 0.48 × 0.36 × 1.92 | 0.000 | Tiny/clean geometry, just flatten & apply `224x` / `0.0043x` transforms |
| `table.glb` | 6.1 | 392 | 588 | **FAIL** (`default_palette_0`: `6.0`) | PASS | 1 | 12.00 × 12.00 × **9.00** | +0.000 | Giant raw world size (`12×12×9 m`), unapplied `6.0` scale |

---

## 3. Visual Inspection Findings (Existing Sheets)

Inspected visually with `read_file`:
- `qa/mover-fix/sheet.png` (Dec 12 11:29 — early lid-cap experiment): Dark shoulder spheres visibly bulge out of `nova`, `glorp`, and `zibble` in rest/walk; superseded by `qa/rebuild-arms/`.
- `qa/nova-arms/sheet.png` (Dec 12 11:44) & `qa/rebuild-arms/sheets/nova.png` (Dec 12 11:49): Blocky detached arms look crisp in `rest`, `walk`, `carry`, `lift`, `wave`. In `stretch`, arms rotate straight up into the orange helmet earpieces. **Note:** `nova.glb` was replaced later (`31494ce` + `3eca3c1`, Dec 13/23) with a 1-piece skinned clip rig, so `nova.png` is stale and should be re-rendered from the current production GLB.
- `qa/rebuild-arms/sheets/glorp.png` (Dec 12 11:49 — matches current rig): Very clean in `rest`, `walk`, `carry`, `lift`. In `wave` and `stretch`, upper arms clip slightly into the purple scarf and green cheeks.
- `qa/rebuild-arms/sheets/zibble.png` (Dec 12 11:49 — matches current rig): Clean in `carry` and `lift`. In `rest` (front/3⁄4/back), there is a noticeable air gap at the shoulders and tiny ragged stray triangles hanging under the back of the purple scarf (upper-left in back view). Hands tuck into the scarf/cheeks on `wave`/`stretch`.
- `qa/rebuild-arms/sheets/rivet.png` (Dec 12 11:49 — **STALE**, pre-Rigid-Belt merge): Shows a long stretched strip pulling from the right-hip tape roll up to the right arm in `carry`, `lift`, `wave`. Production `rivet.glb` was replaced with the "Rigid Belt" clip rig in `31494ce`; needs a fresh pose sheet from current `rivet.glb` to confirm the belt stretch is truly gone.
- `qa/rebuild-arms/sheets/nyx.png` (Dec 12 11:50 — **STILL PRODUCTION `nyx.glb`**): **Severe visual glitch.** In `walk`, `carry`, `lift`, `wave`, and `stretch`, wing-tip vertices stay pinned downward while the upper wings lift, creating long razor-thin blade spikes extending below the boots.
- `qa/rebuild-arms/sheets/sprig.png` (Dec 12 11:49 — **STILL PRODUCTION `sprig.glb`**): Cute and clean in `rest`, `walk`, `carry`. In `lift`, a small cyan/green stray vertex artifact appears under the left hand (viewer's right). In `wave` and `stretch`, arms clip inside the wide leafy head (in `stretch`, arms disappear into the cheeks).
- `qa/rebuild-arms/sheets/cosmo.png` (Dec 12 11:50 — **STALE**, pre-clip-rig merge): Clean T-pose rest (no stretching), though T-pose differs from the arms-down rest of the other 6 movers. Needs a fresh render from current clip-driven `cosmo.glb`.

---

## 4. Prioritized Next Polish Actions (Waiting on Stephen's OK)

### P0 — Visual Bug Fix (Blocks Shipping Nyx Cleanly)
1. **Fix `nyx.glb` wing stretching + UV/vertex bloat** (`nyx.glb`, 4.51 MB, 70.7k split verts, 0 UVs):
   - Either replace with a clean rigged Nyx matching the 2026 clip-rig pipeline (`cosmo`/`nova`/`rivet`), OR repair wing-tip vertex weights + merge-by-distance (`70.7k` -> ~`15k` verts), add a UV map, normalize height from `2.07 m` to `1.50 m`, and render a before/after sheet for Stephen's OK.

### P1 — Fresh Visual Verification & Quick Wins
2. **Re-render pose sheets from current production `nova.glb`, `cosmo.glb`, `rivet.glb`** (read-only render script, playing their baked `Idle`, `Walk`, `Carry`, `Heavy lift`, `Celebrate`, `Zero G` clips):
   - Confirms the Rigid-Belt `rivet.glb` actually fixed the hip tape-roll stretch seen in the stale Dec 12 sheet and verifies `nova.glb` after `3eca3c1`.
3. **Trim `nova.glb` unused textures (4.87 MB -> ~2.5–3.0 MB)**:
   - `nova.glb` packs a 2048×2048 `ORM` map (explicitly nulled out by `imported-mover.js:58`) and a 2048×2048 `Image_3` (`Mix.A`). Downsizing `ORM` to 64×64 (matching `cosmo`/`rivet`) and checking whether `Image_3` is needed cuts ~1.5–2 MB off the heaviest mover with zero visual loss.
4. **Fix `sprig.glb` geometry hygiene & arm clearance**:
   - Merge split vertices (`34.2k` -> ~`8k` verts, cutting file size ~50%), add UV map, lift `min_z` from `-0.036 m` to `0.000 m`, normalize height (`1.94 m` -> `1.53 m`), and remove the stray vertex under the left hand in `lift`.

### P2 — Rig Parity & Item Hygiene
5. **Bring `glorp.glb` & `zibble.glb` up to clip-rig / single-material parity**:
   - Currently the only 2 movers without baked clips (`0` clips) and with `9` separate materials each (`glorpArm_0..7`, `zibbleArm_0..7`). Clean up Zibble's stray under-scarf triangles & shoulder gap, and optionally bake matching clips.
6. **Batch-clean all 5 item GLBs (`bed`, `couch`, `desk`, `lamp`, `table`) via one headless Blender script**:
   - Apply transforms (`scale = 1,1,1`) on all 5 items and flatten Sketchfab/FBX empty wrappers.
   - Rename `desk.glb`'s `Material.001`–`Material.005` (or consolidate onto `palette`) and merge its 6 sub-meshes where appropriate.
   - Merge duplicate vertices / decimate `couch.glb` (`17,036` tris / `34,072` verts -> `< 5k` tris, cutting `191 KB` to ~`30–50 KB`).
   - Normalize raw heights (`table.glb` `9.0 m`, `desk.glb` `4.9 m`) to real-world meter scale so they match `bed`/`couch`/`lamp` even before `voxel.js` `fit`.
