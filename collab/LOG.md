# Work log (append only, newest at the bottom)

## 2026-12-12 Cody (Claude Code)
- Merged `demo/jmi-locker` (jmi-test suite, FR/PT game-setup and pause-menu text, Moon Mansion fix, network-test fix) into `claude/beautiful-ride-6glnlc` on local branch `merge/beautiful-ride-6glnlc-plus-tests`. No conflicts.
- Full test run on the merge: 7 pass, 3 fail; perf passed on rerun. The 2 real failures are new findings in the beautiful-ride code, not merge breakage. See `suggestions/`.
- Push to Snooji/test is refused for KingsAndCoffee-dev (403). Needs write access.

## 2026-12-12 Cody (Claude Code): UI rules pass
- Squared 9 pill-shaped chips and badges to the profile's 4px corners (style.css: .pill, quick-chat chips, tutorial badge, voxel tag, scoreboard rows, duel bar, toast, tag chips). Pills 25 -> 16; the 16 left are real circles (joystick, avatars, spinners, swatches).
- Checked home screen at desktop and phone width: no text overflow.
- Left as-is on purpose (part of the game's look): hazard stripes in the Quick Play art, emoji in chat and system messages, voxel 3D colors, gradients.
