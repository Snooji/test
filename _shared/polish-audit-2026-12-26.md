Warning: this sign-in ends between 2026-12-30 and 2027-01-02 (in 4 days at the earliest). Renewing it does not move those dates. Run claude auth login before then, or use claude setup-token for unattended jobs.
**Polish audit, 2026-12-26.** Commit 3cc41e5 is a clean UI-token pass. The 611 tests all pass, and the UI gate reports "pass: 889 known findings", which is an accepted baseline, not zero findings. This was read-only. I changed no files and ran no new checks, and I took the test and UI numbers from `_shared/jmi-checks-tmp.txt`.

**Top 5**

1. **UI: remaining pills (8, MED).**
   - 3cc41e5 squared off the swatches, chat toggle, suits and patches.
   - 8 pill shapes are still reported. Fix them first because the pill ban is a hard rule.
   - Dots and avatars may stay round.

2. **UI: 487 hardcoded colors (MED).**
   - The commit adds new fallback hexes in `builder.js` (`#15110d`, `#fff6`) and `jmi-v3.css` (`#5d5e58`).
   - Move them to named tokens. Do the Locker and Settings files first, since that is where this commit worked.

3. **UI: 341 emoji used as icons, plus 53 gradients (LOW).**
   - Examples are `content: " 👑"` and the `✓` badge.
   - Swap them for the icon set in one shared component.
   - The 14px text and 44px checkbox fixes in 3cc41e5 look right.
   - `max(14px, 11px)` expressions still pile up in `style.css`. Collapse them into one token.

4. **3D models: `nyx` and `sprig` fail the Dec 25 audit (`qa/MODEL-AUDIT-2026-12-25.md`).**
   - Both have 0 UVs and 100% split triangles (70.7k verts on `nyx`).
   - `nyx` has severe wing-blade spikes.
   - `sprig` sinks 0.036 m below Z=0 and its arms clip its head.
   - Also, all 5 item GLBs have unapplied scale (`lamp` is 224x), and `desk` has `.001` materials.
   - Model changes need your visual OK first.

5. **Tests and QA gaps.**
   - Nothing in the 611 tests covers 3cc41e5's behavior: the reduced-motion scroll in `gamepad.js` (`matchMedia?.()` is an unguarded global call), the 44px checkbox, or the 14px minimum.
   - The `cosmo`, `nova` and `rivet` render sheets are stale (Dec 12), and `rivet`'s belt/arm still needs visual re-verification.
   - `nova.glb` is 4.9 MB, mostly 2048px maps unused at runtime.
   - Add one jsdom test for scroll behavior and one `qa/screenCheck` assertion for font size and tap size.

**Starside is PR-only.** I found no Starside changes in this scope. If any of these fixes touch Starside, put them on a branch and open a PR. Don't push to main.

**Not checked:** I didn't run the app or view screenshots, and I read only the first part of the model audit. The untracked `.github/` and `docs/ui-styles/` are unreviewed.
