# UPDATE.md — handoff / how to continue

Read this first after a context compression. Full history: `CHANGELOG.md`. Older game history: `docs/archive/PROGRESS.md`.

## Repo / branch rules
- Work in `/home/user/test` (GitHub `Snooji/test`). Develop and push **only** to `claude/beautiful-ride-6glnlc`. No PR unless asked.
- Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01648degkkmPBSdbgPrb2hUK`. No secrets, no model identifiers in committed files, keep the user's personal details out of anything external.
- The Stop hook keeps claiming "N unpushed commits and no remote branch". It is wrong: check `git ls-remote --heads origin claude/beautiful-ride-6glnlc | cut -c1-7` against `git rev-parse --short HEAD`.

## Standing user preferences
- Never replace the user's art with CSS-drawn/self-made art — clean/edit the existing art instead.
- Buttons consistent: same size, centred text, matching borders, no buttons-in-buttons, any text size.
- Verify visual fixes with screenshots. Couch co-op requests are "all in couch coop".
- Characters: keep names ("Beep" is the AI bot name; Cosmo is its look). Models should be smooth/matte like Sprig, voxel layers flat, hard edges crisp, features (eyes, badges, belts) untouched.
- Layout editor: editing one thing must not change anything else; Shift-click multi-select.
- After feature batches the user says "rebuild the exe with these changes".

## Commands
- Build client: `npx vite build client --outDir ../dist --emptyOutDir`
- Serve: `fuser -k 2570/tcp; PORT=2570 node server/index.js &` (serves `dist/`; restart after each build)
- Tests: `node --test test/*.test.js` -> expect 557 pass / 1 known fail (i18n `general`). The random-house test "Moon Mansion twist builds a big house…" is flaky (occasionally 556/2); rerun before worrying.
- Windows exe: `npm run dist:win:dir` then `cd release && rm -f JustMoveIt-win64.zip && zip -qr JustMoveIt-win64.zip win-unpacked`; send with SendUserFile. Never run on Windows here; unsigned (SmartScreen warns).
- Screenshots: headless Chromium needs `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` or the 3D scene is black.

## Architecture notes that matter
- Imported (GLB) movers: `client/src/imported-mover.js`. `IMPORTED_MOVERS` id -> limb joint names; `CLIP_MOVERS` (cosmo, rivet) play baked clips through an `AnimationMixer` (`pick()` maps game state -> clip; lobby floating -> "Zero G"); others (nova, glorp, zibble, sprig, nyx) use the procedural pose driver + `EXTRA_BONES` secondary motion. `SMOOTH`, `MODEL_SCALE` tweak materials/size. `?smooth=0` disables material smoothing for comparison.
- `scene.js`: `animate()` (in-game, passes ctx incl. `S`), `floatLobbyCrew(t)` (lobby/locker, hover + ticks mixers), empty-Box3 guards for unloaded models.
- Portraits: `PHOTO_CLASSICS` + `client/public/chars/<id>.png` (300x360 transparent).
- jmi-v3 skin: `client/src/jmi-v3.css` (heavy `!important`; add overrides at the END of the file with equal/higher specificity); `layout-overrides.css` (the user's exported layout) loads after it.
- Layout editor: `layout-editor.js` (selection `sel` + `sels`; `collectPins`/`pinNeighbours` pin everything else on the screen during a resize), `layout-css.js` (`buildCss` boosts specificity, keeps `>` combinators, Hide = visibility:hidden with children revealed). Hidden elements can't be clicked in the frame: select them via Layers/Parent/Child or Undo. Debug handle: `window.__layoutEditor`.
- Model pipeline: `tools/model-pipeline/` (see its README). Raw artist GLBs: keep originals outside git.

## State at the end of this session
- Everything in `CHANGELOG.md` is done and pushed except the "Latest" block, which is committed with this file.
- Not verified on real hardware: Windows exe, real controllers, most Cosmo/Rivet clips triggering in a live round, Nyx at 92% on screen, 3-4 player couch layouts.
- Unwired clips: none (all 17 mapped). Unmapped nuance: Throw/Place are time-stretched to the game's 0.5s/0.4s; duel flourish timing is a guess.

## Open / ideas
- Pause-menu tab chips vs Settings tabs styling parity; landscape lobby panel/chat overlap beyond hiding chips.
- If any mover still looks "sloppy" the next step is hand-flattening those regions (per-model), not stronger global smoothing.
- Raw artist files used so far: Nova polished (Starside_Nova_Polished.zip), Rivet_Rigid_Belt.glb, Cosmo-animated.glb (uploads folder; may be gone — shipped results are in `client/public/models/movers/`).
