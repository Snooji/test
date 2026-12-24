# Status: what is done and what is left

Read this first. Update it in the same commit as your change. Details: `CHANGELOG.md`, `collab/LOG.md`, `collab/suggestions/`.
Last updated 12/24/2026.

## Branches
- `brando-second-edition`: newest and most complete (new menu look + everything in `beautiful-second-edition`).
- `claude/sharp-ptolemy-333xsj`: what the live site runs (d841cec). It lacks the faster loading and seven bug fixes.
- Comparison: `docs/BRANCH-COMPARISON-2026-12-24.md`.

## Done (12/24)
- New toy-plastic menu look applied in the game.
- Merged faster loading, steadier frame rate, chaos tests and seven server fixes.
- Full gate passes on 9a42709, which closes `collab/suggestions/2026-12-12-test-failures-after-merge.md`.

## To do
- [ ] Choose one working branch, merge into it, retire the rest.
- [ ] Deploy the faster loading to the live site (Render settings).
- [ ] Menu flow (`tools/menu-workshop/flow/Menu-flow.md`): check each in the running game. Code exists but is not verified for friend request filtering, account link code, reward claim states and the pause menu.
- [ ] Menu flow: couch ready flow, full-screen Crew and Record cards (not checked).
- [ ] Pause menu tabs do not yet match Settings tabs; landscape lobby chat overlap (`UPDATE.md`).
- [ ] New look not checked: results screen, how-to-play, keys and quit boxes, phone-size Locker and pause, meeting and sabotage screens, touch, controller, a real phone, sound.
- [ ] Sign-up form is still partly in the old style.
- [ ] New sounds and controller button glyphs are not wired in.
- [ ] `docs/UX-RESEARCH-2026-12-12.md`: unticked items not yet reviewed.

## Waiting on a person
- Style choices in `collab/suggestions/2026-12-12-ui-rules-leftovers.md` (needs Trever).
- Legal review items in the COPPA and terms drafts.
