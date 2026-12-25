# Status: what is done and what is left

Read this first. Update it in the same commit as your change. Details: `CHANGELOG.md`, `collab/LOG.md`, `collab/suggestions/`.
Last updated 12/25/2026.

## Branches
- `main`: the live site (play.starsidemovers.com). Do not work on it directly; a push there reaches players.
- `testing`: where everyone works. Run it locally (`npm ci`, `npm run build`, `npm start`), then merge into `main` once a round plays well.
- Old branches were removed on 12/24/2026. Each is kept as a tag named `archive/<old name>`. To bring one back: `git switch -c <new name> archive/<old name>`.

## Done (12/24)
- New toy-plastic menu look applied in the game.
- Merged faster loading, steadier frame rate, chaos tests and seven server fixes.
- Full gate passes on 9a42709, which closes `collab/suggestions/2026-12-12-test-failures-after-merge.md`.

- Merged game is live (12/24). A full guest round was played locally first.
- `npm test` no longer uses `--test-force-exit`: it dropped up to 42 of the 611 tests without failing. A stuck test now fails after 2 minutes.
- Home menu: the mover's name tag stays clear of the buttons (checked at 12 screen sizes); "Test artwork" link removed from the footer.

## To do
- [ ] Partners: switch local copies to `testing` (`git fetch --prune`, then `git switch testing`).
- [ ] Live site: offline-cache script (`client/public/sw.js`) failed to register in the Claude desktop browser; check in Chrome or Safari.
- [ ] Menu flow (`tools/menu-workshop/flow/Menu-flow.md`): check each in the running game. Code exists but is not verified for friend request filtering, account link code, reward claim states and the pause menu.
- [ ] Menu flow: couch ready flow, full-screen Crew and Record cards (not checked).
- [ ] Pause menu tabs do not yet match Settings tabs; landscape lobby chat overlap (`UPDATE.md`).
- [ ] New look not checked: how-to-play, keys and quit boxes, phone-size Locker and pause, meeting and sabotage screens, touch, controller, a real phone, sound.
- [ ] Sign-up form is still partly in the old style.
- [ ] New sounds and controller button glyphs are not wired in.
- [ ] `docs/UX-RESEARCH-2026-12-12.md`: unticked items not yet reviewed.

## Waiting on a person
- Style choices in `collab/suggestions/2026-12-12-ui-rules-leftovers.md` (needs Trever).
- Legal review items in the COPPA and terms drafts.
