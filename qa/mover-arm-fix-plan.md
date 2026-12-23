# Plan: fix mover arm glitches (2026-12-12)

Status: waiting for Stephen's OK. No model has been changed.

## What's wrong
Each mover is one solid mesh. The skin between arm and body is still joined, so when an arm goes up those faces stretch into spikes.

## Reproduced off-screen (one arm-raise pose, the game's wave angles)
| Mover | Glitch | Priority |
| --- | --- | --- |
| Nova | White spikes at both shoulders (your screenshot) | 1 |
| Glorp | Stretched strips at the armpits | 1 |
| Zibble | Stretched strips at the armpits | 1 |
| Rivet | Long strips down both arms | 1 |
| Nyx | Wings pull into thin blades | 2, confirm in game (wing rig) |
| Sprig | Stretched sheets beside the body | 2, confirm in game (wing rig) |
| Cosmo | No visible stretching | leave alone |

## Steps
1. **Test first.** A Blender script poses every mover (wave, stretch, carry, lift, walk), counts faces stretched past 2x, and renders one picture sheet. This is the before score.
2. **Nova only.** Script: cut the faces joining arm to body, give each arm vertex to the arm bone only, close the two holes, hide the seam with a small shoulder joint in Nova's own colors.
3. **You compare** before and after pictures. Nothing else moves until you like Nova.
4. **Glorp, Zibble, Rivet** with the same script.
5. **Nyx and Sprig:** check them in the game first. Wings may need gentler angles instead of cutting.
6. **Finish:** run `jmi-test`, check movers in the Locker, commit only after your OK.

## Rules
- Originals are copied to a backup folder before any change.
- Shapes, colors and textures stay the same; only the shoulder join changes.
- Free tools only (Blender, already installed).

## Done when
No stretched faces in any pose for that mover, and it looks right to you.
