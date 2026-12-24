# Render's branch vs beautiful-second-edition (checked 12/24/2026)

| | Render: claude/sharp-ptolemy-333xsj | beautiful-second-edition |
|---|---|---|
| Latest commit | d841cec, 12/23 10:56 PM (Starside) | 7380803, 12/24 8:39 AM (KingsAndCoffee-dev) |
| Commits the other lacks | 1 | 4 |
| Last shared commit | 6f14cb2, 12/23 3:45 PM | same |

## Only on Render (Ptolemy): 1 change, no player-facing changes
**d841cec, "qa: measure server memory on Windows so the capacity check can run there"**
- `qa/lib.mjs` (+17 / -1): the load test can read CPU and memory on Windows.
- Test tooling only. No game, menu, server or art change. **There are no quality-of-life changes in Ptolemy that beautiful-second-edition lacks.**

## Only on beautiful-second-edition (20 files, +543 / -32)

### Loading and smoothness (3eca3c1, Stephen Kimball, 12/23 11:57 PM)
- **Smaller downloads:** the server now sends 3D models compressed (`server/ops.js`, `server/index.js`). Mover models: 26.8 MB down to 9.65 MB (re-measured, matches). The live site sends Nova uncompressed today.
- **Smaller Nova:** `nova.glb` 8.2 MB to 5.0 MB (its colour image is now a JPEG). Tool added: `tools/model-pipeline/jpegbase.py`.
- **Steadier frame rate** (`client/src/scene.js`, auto quality only): lowers resolution below 48 fps (was 38); raises it above 56 fps (was 52); if a raise proves too much, it waits longer before trying again, so it stops bouncing. Slow computers will look slightly softer sooner.

### Bugs players could hit (8568c15, Stephen Kimball, 12/24 12:21 AM), `server/MoveRoom.js`
1. Junk stick input (Infinity, words) could break a mover's position.
2. Built-in object names were accepted as a job length or difficulty.
3. If the crew chief dropped, nobody could start or change jobs. Someone present now takes over; the chief gets the role back on return.
4. A dropped player held up the next job's ready check.
5. A player removed while away could reconnect into nothing; they are now let go.
6. A grab pressed just before a disconnect picked up a piece after the player was gone.
7. When a round ended, players could still be listed as holding a piece.

### Testing (same commit)
- `qa/chaos.mjs`: 24 games of random made-up players (not a gate step; `npm test` plays 3).
- `qa/rules.mjs`: shared game rules, also used by `qa/invariants.mjs`.
- New or extended tests: `chaos`, `speed`, `room`, `rewards` (rewards claims and admin page).

### Project notes (6166345, Claude, 12/24 1:39 PM UTC)
- `CONTEXT.md`, `_shared/plan.md`, `icm/INDEX.md` (mostly empty templates), `.claude/launch.json`, `.gitignore` line.

### Merge (7380803)
- Pull request 2, bringing the above in.

## Things to watch
- Compressed models are cached by browsers for 1 week (other files: 1 hour), so a replaced model can look old for up to a week.
- `.claude/launch.json` says port 3000; the server's usual port is 2567.
- Not measured: frame rate or load time on the live site after switching.

## Which is "most up to date"?
- Newest commit date: **brando-second-edition** (12/24 4:03 PM), but it lacks the 4 commits above.
- Most complete game code: **beautiful-second-edition**, but it lacks the new menu look.
- Neither has everything. Since this was written, both were merged and pushed to brando-second-edition (9a42709). The figures above describe the two branches before that merge.

## Other branches (all already contained in beautiful-second-edition)
| Branch | Latest | Commits behind |
|---|---|---|
| beautiful-second-edition-ragcak | 12/24 | 1 |
| claude/beautiful-ride-6glnlc | 12/14 | 20 |
| demo/jmi-locker | 12/12 | 90 |
| main | 11/21 (initial commit only) | 308 |
