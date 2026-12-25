# Work log (append only, newest at the bottom)

## 2026-12-12 Cody (Claude Code)
- Merged `demo/jmi-locker` (jmi-test suite, FR/PT game-setup and pause-menu text, Moon Mansion fix, network-test fix) into `claude/beautiful-ride-6glnlc` on local branch `merge/beautiful-ride-6glnlc-plus-tests`. No conflicts.
- Full test run on the merge: 7 pass, 3 fail; perf passed on rerun. The 2 real failures are new findings in the beautiful-ride code, not merge breakage. See `suggestions/`.
- Push to Snooji/test is refused for KingsAndCoffee-dev (403). Needs write access.

## 2026-12-12 Cody (Claude Code): UI rules pass
- Squared 9 pill-shaped chips and badges to the profile's 4px corners (style.css: .pill, quick-chat chips, tutorial badge, voxel tag, scoreboard rows, duel bar, toast, tag chips). Pills 25 -> 16; the 16 left are real circles (joystick, avatars, spinners, swatches).
- Checked home screen at desktop and phone width: no text overflow.
- Left as-is on purpose (part of the game's look): hazard stripes in the Quick Play art, emoji in chat and system messages, voxel 3D colors, gradients.

## 2026-12-12 01:01 merge-check (stephenkimball)
- Branch: `merge/beautiful-ride-6glnlc-plus-tests` = `claude/beautiful-ride-6glnlc` @ 6f596d9 + `demo/jmi-locker` @ 1c595f9
- Result: FAIL
  - security-code-scan (1s)
  - ui-ratchet (0s)
  - cpu-ram-capacity (161s)
- Details: .toolkit/logs/<step>.log
- 2026-12-12 01:04 Cody: Quick Play: painted the squeezed hazard stripes out of quick-frame.png; removed the full-screen 'native artwork trial' that swapped in a baked-text picture (quick.png look, summary outside the button). Window and full screen now use the same frame with live text.
- 2026-12-12 01:05 Cody: Windows 'choking' movers: likely mid-round shader compiles when a mover model finishes loading (slow on Windows/ANGLE). Fix on branch cody/windows-mover-warmup: preload + compileAsync all mover models when a house is built. Not verified on a Windows machine yet. merge-check now also merges local cody/* branches.
- 2026-12-12 01:17 Cody: Lighting: pink-orange cast fixed with soft neutral white (~4500-5000K) on branch cody/soft-white-light (sky 0xfff6ec, sun 0xfffaf3, neutral ground bounce). Night background unchanged.
- 2026-12-24 Claude: applied the new menu look, merged beautiful-second-edition into brando-second-edition (9a42709), added docs/STATUS.md. Live site still runs d841cec.
- 2026-12-24 Claude: merged game pushed to claude/sharp-ptolemy-333xsj and live (d75f827). Work on that branch now; a push there deploys.
- 2026-12-24 Claude: branches are now main (live) and testing (work here). Old branches kept as archive/ tags.
- 2026-12-25 Claude: `npm test` counts all 611 tests again (forced exit removed), home name tag clear of the buttons, "Test artwork" footer link removed. In a pull request to testing.
