# Changelog — Just Move It! / Starside Movers

Branch: `claude/beautiful-ride-6glnlc` (repo `Snooji/test`). Newest first. Hashes are commits on that branch; items marked *(this commit)* are in the commit that adds this file.
The earlier game history (rounds 1-3, solo AI, houses, sabotage etc.) is in `PROGRESS.md`; this file covers the art / UI / models / tooling work since.

## 12/24/2026, brando-second-edition
- New toy-plastic menu look applied in the game; layouts and the 3D mover unchanged.
- Merged `beautiful-second-edition`: compressed model downloads, smaller Nova, steadier auto quality, chaos tests, seven server fixes.
- UI check: the two new-look style files are exempt from the gradient rule (and one from the emoji rule).
- Added `docs/STATUS.md` (done and to do) and `docs/BRANCH-COMPARISON-2026-12-24.md`.

## Latest-latest (this commit)
- **Layout editor — real fix for "other layers still change".** Root cause: `cleanSelector` stripped `>` from generated selectors, so an edit to `div.mv-pick > div.locker-actions` was exported as the *descendant* selector and hit every matching element inside. Child combinators are kept now. (Older exports, incl. `layout-overrides.css`, may contain such over-broad rules: re-export from the editor.)
- **Pinning is now screen-wide**: on a resize every other element on the screen (siblings, contents, containers that don't clip) keeps its size and place; positions are compensated cumulatively (a child only gets the part of the shift its pinned ancestors didn't already apply), sizes to 0.01px. Test: resizing/hiding the Locker inventory changes 0 other elements.
- **Hide only hides that element**: it uses `visibility:hidden` (layout/space unchanged, siblings don't move) and keeps its children visible (`E > *{visibility:visible}`); the hide rule outranks everything (`:not(#_e4)`). Old `display:none` edits still load; the Show button clears both.
- Nyx and Sprig a further 10% smaller (`MODEL_SCALE`: nyx 0.828 = 0.92 x 0.9, sprig 0.9).

## Latest (previous commit)
- **Layout editor — resizing a section keeps its contents.** Resizing e.g. the Locker inventory no longer rescales the tiles/icons inside it: everything inside the selection and everything next to it is "pinned" to its old size and place (only things that really changed get an edit). A button's own face/artwork (a child that fills its width) *does* follow the button.
- **Layout editor — edits now beat the game's CSS.** Every generated rule gets three `:not(#_eN)` terms (+3 ids of specificity) so `!important` edits win over heavily qualified game rules.
- **Layout editor — artwork scales with the element.** Elements drawn with a fixed-pixel `background-size` (Quick Play on web: 235px art) get that size, and `padding-top`, scaled with the resize.
- **Quick Play can be made bigger** on web, phone portrait and phone landscape (art follows the button; `jmi-v3.css` end of file, phone rule limited to `max-width:900px`).
- Added `CHANGELOG.md`, `UPDATE.md` and `tools/model-pipeline/` (the scripts that make the mover GLBs).

## Layout editor (`client/layout-editor.html`, `client/src/layout-editor.js`, `layout-css.js`)
- `78fa5d8` Shift-click multi-select: dashed outlines, move/resize/arrow-nudge/restyle all selected together, "Reset selected". Resizing no longer shifts or resizes neighbours (sibling pinning).
- `1f74678` Resizing no longer stops at the game's own minimum sizes (min-width/height 0, padding zeroed when shrinking below padding, floor 2px).
- `c183a03` Alignment guides and snapping to centres/edges.
- `9002b7e` Editor created: drag, resize, restyle any screen at web / phone-portrait / phone-landscape, export HTML+CSS+JSON. `1a10ed3` linked from Settings → General.
- `802e8c8` Applied the user's exported overrides (`client/src/layout-overrides.css`, loaded after `jmi-v3.css`).

## Characters / models
- `ef60963` Cosmo and Rivet play all 17 baked clips: Idle, Walk, Dash, Carry, Heavy lift, Wrap, Disassemble, Place, Dolly push, Team lift, Tap battle, Injured, Zero G, Throw, Celebrate, Battle spin kick, Battle aerial flip (picked in `pick()` in `imported-mover.js` from the game state `S` that `scene.js animate()` now passes as `ctx.S`; Throw 0.5s / Place 0.4s one-shots; duels loop Tap battle with a spin kick / aerial flip every ~2.4s).
- `8b87827` New Rivet ("Rigid Belt") and Cosmo ("Cosmo-animated") GLBs replace the old ones (decimated 250k/516k -> 60k tris, ~3 MB each, smoothed). New portraits `client/public/chars/{rivet,cosmo}.png`. Both float with the **Zero G** clip in the lobby.
- `c27e548` Nyx scaled to 92% (`MODEL_SCALE` in `imported-mover.js`).
- `ad738bc` / `3ac96ef` / `87b4d61` Smoothing pass on Nova, Cosmo, Glorp, Zibble, Rivet: matte materials, flattened maps, calmer base colour, smoothing-group-aware normals, bilateral normal filtering (flatter voxel layers, crisper hard edges). Sprig and Nyx intentionally untouched. Plane-snapping and Taubin smoothing were tried and rejected (tore/melted faces).
- `6f596d9` First polished Cosmo (the "Beep" look; the AI bot is still *named* Beep) replaces the voxel Cosmo; clips via `AnimationMixer` (README rule: never mix mixer and pose driver). `PHOTO_CLASSICS` now includes cosmo.
- `802e8c8` Crew movers hover with an anti-gravity float in the lobby (`floatLobbyCrew` in `scene.js`; lobby/locker movers get `applyImportedPose` ticked there).
- `d242f02` Fixed the blank 3D scene (NaN camera from the empty Box3 of a mover whose GLB hadn't loaded) — `scene.js` guards.
- `e5fa9fb`, `1c3d46e`, `0b07046`, `66edca4`, `96e5514`, `94e5f5a` Rigged Nova/Glorp/Zibble (sliced arms, secondary motion, idle fidgets), Sprig and Nyx added.

## Couch co-op (`main.js`, `couch.js`, `style.css`)
- `f13d3e3` Per-pane crew-meeting voting, per-player points/strikes, controller help strip on every pane, centred scrollable results, one full-screen results card.
- `468cc9e` Couch crews share one full-screen lobby and only split when the round starts (countdown/playing/meeting/driveoff); only player 1 changes game settings, everyone picks their own mover (LB/RB). Carried-box icon badge top-left in the HUD (`item-icon.js`, `#hud-carry`).

## Locker / lobby / settings UI (`jmi-v3.css`)
- `6f596d9` Locker on web: Movers panel spread across the bottom (identity card | 6-tile grid | actions), phones keep the column.
- `7328c8b`, `15714e8`, `757c25e`, `f8c64d7` Lobby: tabs full-width with live text, pop-up panel beside the button column (max 340px), chat chips hidden while a panel is open, web/landscape layout (chat bottom-left, tabs above Start/Leave).
- `dc14ee2`, `808ef14`, `ebd0bb0` Settings/Locker tab frames: clean art, no cut borders/dark nubs/white edging, symmetric frames, glyphs cleaned.
- `0889bbf`, `a4fa3a9`, `913de58`, `696851c`, `e6320b1`, `7ea7659`, `cfe1eda` Audit fixes: equal quick-chat chips, matching Setup/House/Rules tabs and Simple/Advanced chips, white crust removed from art (art edited, never replaced by CSS drawings), slider thumb, controller icon for Couch Co-op.

## Desktop / offline build
- `7935743` Electron desktop build (`desktop/main.mjs`) that runs game + server fully offline; `npm run dist:win:dir` -> `release/win-unpacked`, zipped to `release/JustMoveIt-win64.zip` (git-ignored). `2cc864a` README: no online rooms in the desktop build.
- Latest zip built from `ef60963`; rebuild after any change with the two commands in `UPDATE.md`.

## Tests
`node --test test/*.test.js` -> 557 pass, **1 known failure** (`test/i18n.test.js` "every data-i18n key used in index.html exists", key `general`) that predates this work.

## Locker web layout (latest)
- Web (>=900x560): full-screen 3D stage shifted left and zoomed out, small "Locker" tag top-right, vertical tab column (Movers/Suits/Colors/Gear) top-aligned with one cream panel on the right. Movers tiles show only the portrait in the box with the name below; identity card, Rename/Manage and Equip buttons stay in the panel. Same panel on Suits/Colors/Gear. Phone layout unchanged.

## New Nova model
- `nova.glb` replaced by the new Nova-animated rig (737k tris decimated to 60k, smoothed with the pipeline). Nova now uses the baked clips (CLIP_MOVERS) so he floats in Zero G in the lobby like Cosmo/Rivet; the old head/antenna/pack extra bones are removed. New portrait `chars/nova.png`.

## Nova clean-up
- Re-processed `nova.glb` with `CLEAN=1`: no colour blur (it was bleeding neighbouring colours across tiny UV islands), crisp cyan light panels, visor glass flattened to clean navy, lighter geometry smoothing (BN=4 VIT=12) so the visor/light-bar squaring is kept straight.

## Beautiful Second Edition merge + HD UI kit v3 (first pass)
- Merged `beautiful-second-edition` into this work (kept: clip-driven Cosmo/Rivet/Nova, rigid-arm Glorp/Zibble re-smoothed, Locker web layout).
- Staged the HD UI kit under `client/public/starside-ui/` (ui.css, ui.js, index.js, fonts, motion, vectors, logo) and the Job Board atlas; `tools/menu-workshop/` holds the editable node maps (flowmap + map + servers), flow docs, navigation/placement JSON (`python3 server.py`).
- New main menu (`home-v4`, `menu-v4.css`): profile chip, logo, Account + gear, 2x2 Play Modes / Crew & Record / Social / Rewards, Quick Play with setup subtitle. The 3D scene, camera and old handlers are unchanged; the new buttons drive the existing ones.
- Flow: Play Modes hub (Solo & Online / Couch Co-op / Training tabs + Start Training pane) and Crew & Record hub (Locker / Employee Record). Settings is the gear.
- Still to do from Menu-flow.md: Social request filtering, Account link-code screen, Rewards claim states, pause menu, couch ready flow, full-screen Crew & Record cards.

## Starside demo menu ported (replaces the first-pass home)
- `client/src/starside-menu.js` + `starside-menu.css`: the demo's (Kit/flow) markup, CSS and baked button art for Home, Play Modes (Solo & Online / Couch Co-op / Training), Social, Account, Rewards and the Crew & Record header + Employee Record. Rendered in a shadow root so the game's own styles can't leak in. Every button drives the existing game handlers (legacy panes stay mounted underneath) and values are read back from the game.
- Game background and camera untouched. Settings, sign-in, player-count, Locker, pause and in-game HUD still use the game's own screens.

## Menu node map reachable from Settings; Settings / Pause / Locker in the demo layout
- Settings → General now links to the menu node map (`/flowmap/`) and the original menu map (`/map/`); both apps ship in `client/public/`.
- `server/menu-notes.js` stores map notes (add / edit / resolve / reopen, revisions, 409 on conflict) in the data folder; works in the desktop build too.
- Settings, the pause sheet and the Locker follow the demo layout (header with tabs, cream drawer). Restart on the pause sheet is omitted: it needs game logic, not layout.

## Crew lobby in the Lobby kit layout
- The lobby follows `Starside-Lobby.zip`: cream header with back, stripes, room code and Copy code; dark summary box; Game / Crew / Your mover / Chat tabs on one cream drawer; orange Confirm bar; Start the move and a red Leave lobby along the bottom. Desktop, phone landscape and phone portrait layouts.
- The kit's flat placeholder movers and truck are not used: the real 3D movers, truck and background stay, framed in the left column.
- Time and AI level now show in Simple setup (the kit's Time / Level rows); Mode only in Advanced. Chat moved into its own tab. The drawer always shows one pane, so Confirm setup keeps it open.
- The saved layout-editor nudges for the old lobby are neutralised in this layout only (`client/src/lobby-demo.css`, every rule under `body.sm-lobby`).

## Role balance trial (no gameplay change)
- `shared/roles.js` holds three trial roles for Full Load: Wrapper, Hauler, Loader. The hooks in `server/MoveRoom.js` and `server/bot.js` do nothing unless a mover has a role, so the game plays exactly as before.
- `tools/rolesim.mjs` plays headless Full Load rounds with a Wrapper, Hauler, Loader and a no-role bot, and sweeps the share of saved points paid to the Wrapper.
