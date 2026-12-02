# Just Move It! overhaul, Phase 1: core experience (design)

Source: the owner's redesign brief (2026-11-28) and their answers (newsletter opt-in; rename; Ops/Wix pluggable later; do
as much as possible). What exists today: `2026-11-28-overhaul-audit.md`. This doc records how Phase 1 is built and the
calls made where the brief leaves room.

## Scope

1. **Rename** to *Just Move It!* everywhere players or customers see it (title, menus, emails, pages, share image text,
   admin, booking-link `utm_source=justmoveit`). Storage keys stay (no one gets signed out).
2. **Design system**: CSS tokens for the brief's packaging palette (kraft `#C8A574`, label cream `#F5F0E3`, charcoal
   `#252826`, tape yellow `#E8BD45`, warning red `#C34A3B`, approval green `#477859`, space blue `#526D85`). Three type
   roles: *Bungee* (heavy signage headings, primary actions), *Barlow Condensed* (labels, stats, shipping info), *Rubik*
   (instructions, inputs). Reusable pieces: shipping label (cream, torn edge, barcode), tape strip, stamp, manifest rows.
   Golden-ratio spacing scale (8 · 13 · 21 · 34 px). Warning red only for warnings, green only for success.
3. **Main menu as a shipping label**: about 38% of the desktop width on the left; the live voxel demo house fills the rest.
   Phone: the label takes the bottom of the screen over the scene. Contents: logo, employee nickname + rank (when signed
   in), **Quick Play** (largest, with a one-line summary of what it will start), Select a Job, Play with Friends,
   Training, Locker, Employee Record, Rewards, Settings. The menu is open to everyone: no sign-in wall in front of it.
4. **New-hire form** (onboarding): "STARSIDE INTERGALACTIC — NEW HIRE FORM", nickname, email, an **unchecked** newsletter
   box ("Send me Starside moving tips, special offers and company news"), the game-account line ("We'll use your email
   to save your employee record and send sign-in codes."), Privacy link, **CLOCK IN**. The 6-digit email code step
   stays (proof of ownership). Opens when a signed-out player picks something that plays. Inputs survive a failed
   submit. The newsletter choice is sent to the server and stored with the consent time and source.
5. **Onboarding versions**: `ONBOARDING` env = `required` (A: hire form before the first match), `after-first`
   (B: one guest match, then the hire form to save progress and claim rewards) or `ab` (each device is assigned A or
   B once, 50/50). Guests get a signed guest token; their rounds aren't recorded. The variant is stored on the signup
   record, so leads and bookings can be compared per variant in the admin page. **Default: `required`** (today's
   behaviour, no guest rounds) until the owner switches it.
6. **Quick Play**: one tap for a signed-in player. Uses the remembered choices (contract, difficulty); the summary line
   under the button says what it will start ("Standard Move · Normal · 3 min · up to 4 movers"). The dispatch overlay
   replaces the plain "joining" spinner: rotating crew-dispatch lines, how many movers have joined, the countdown to the
   AI-filled start, and **Cancel** / **Start now with AI**. AI movers keep their "AI" label everywhere.
7. **Select a Job**: a contract board. Contracts map to what exists, nothing invented: *Standard Move* (competitive,
   3 min), *Full Load* (load the whole house), *Sabotage* (6 movers, roles), *Daily Contract* (today's shared house),
   *Custom Contract* (private crew, every setting). Each shows a short rule line and a difficulty mark, and offers
   **Solo vs AI** / **Public** / **Private crew** where that combination is supported.
8. **Settings in one place**: audio (sound, music), controls (keys), graphics (quality, camera, shake, arrow),
   accessibility (**reduced motion**, new), account (nickname, switch employee), communication (newsletter). Reached
   from the main menu and the pause menu.
9. **Analytics**: the brief's event names are added to the allow-list; each device gets an anonymous session id (random,
   in local storage); events never carry email or name. The session id and the referral (`?ref=`) are stored on the
   signup when someone registers.
10. **Locker, Employee Record, Rewards** in Phase 1 are real but minimal: Locker = character + suit picker (moved out of
    the lobby, lobby keeps a quick switch); Employee Record = games, wins, pieces loaded, today's daily rank; Rewards =
    the current offer (15% off, mention the game) and *Request an estimate*. Their full versions are Phases 3–4.

## Not in Phase 1

Walkable lobby, results invoice, ranks/XP, reward codes and campaigns, qualification form, Ops/Wix adapters, referrals
beyond storing `?ref=`. These follow in later phases.

## Calls made (owner to check)

- Fonts: Bungee / Barlow Condensed / Rubik (Rubik already in use, so body text doesn't change).
- `ONBOARDING` defaults to `required`; B and A/B are switched on by setting the env var on Render.
- On phones the label sits at the bottom (thumb reach), scene on top.
- Contracts only list modes the game already plays.

## Built so far (2026-11-28)

Phase 1 (all items above) plus the first slices of the later phases:

- **Phase 2:** results as a moving invoice (job number, itemized lines, XP), **Change the job** (crew chief takes the
  crew back to the lobby, no new codes), Play again counted as a rematch, Share results, invite links carry an
  anonymous `ref`, guests see "This round wasn't saved: clock in".
- **Phase 3:** eight employee ranks with XP from finishing, loading, wrapping, lifting help, wins and the daily contract
  (breakage costs a little); rank on the badge, progress bar on the Employee Record, +XP on the invoice. Performance
  awards renamed from real stats: Professional Stacker, Certified Couch Wrestler, Furniture Whisperer, Certified Box
  Goblin, Packing Tape Enthusiast, Fragile's Worst Enemy, Walking Insurance Claim.
- **Phase 4:** admin-controlled reward campaign (`/admin/rewards`; default = the live 15% offer), one reward per player
  per campaign with a unique `JMI-XXXX-XXXX` code and expiry, claim tracked server-side (Rewards page + "Claim reward" on
  the invoice), the optional "When are you planning your next move?" form, lead classes, onboarding A vs B by leads and
  bookings, and the Starside Ops / Wix outbox (signed webhooks, retries, off until `OPS_WEBHOOK_*` / `WIX_WEBHOOK_*`).
- Pause menu reads as a work-stoppage notice; "Leave match" explains what leaving does to the crew.

Still to do: walkable loading-dock lobby, matchmaking across public rooms by contract (Quick Play is Standard Move
only), friend leaderboards, cosmetic patches for finishing training, a shorter 60–90 s orientation, booking attribution
beyond the existing conversion webhook/pixel, real-device testing.

## Playtest round (owner's list, 2026-12)

- **Zero-G:** two-mover furniture is weightless, so one mover carries a couch or bed at a normal pace (server, AI and
  client all use `needsTwo(type, zeroG)` in `shared/logic.js`).
- **Steals:** the same mover can start a tap battle against the same person only once every 5 s (counted from when the
  last battle ended); a different victim is fine.
- **Hallways:** 1.9 m → 2.4 m (`HALL_W`), so a four-wheel dolly can swing round a corner. Exact-fill houses got a last-resort
  tighter placement pass so a Full load still holds all 64 cells.
- **Beds** are carried on their long edge: tall and narrow, along the line between the two carriers.
- **Tap battle:** one TAP button only (the bottom control cluster hides during a battle).
- **Stamina:** heavy-box drain 0.28 → 0.17 (team 0.26 → 0.2, solo lift 0.35 → 0.3).
- **Injuries:** the 5th injury in a job takes you off the truck (a warning at four); the count resets each job.
- **Crew chief controls:** kick any mover (AI movers are just removed); kicked players are turned away at the door by
  email (guest id for guests) until the chief clears the list or lets one back in; the list lives with the room, so the
  same crew keeps playing together between jobs.
- **Friends:** a short friend code per player (derived, no emails exposed), `+ Friend` on movers in your crew, requests
  accepted by asking back, a Friends page under Play with Friends, invites from the lobby (ten-minute banner with Join).
  Friends and invites live in `server/social.js` (invites are in memory; friends are in the store, file or Postgres).
- **Picture:** antialiasing now on for phones too, resolution up to 2× on phones (2.5× desktop), softer auto step-down,
  2048 shadow map everywhere.
- **Results on a phone** fit one screen: the long reports sit behind "Load report & details", the buttons and links are one
  sticky block, the promo is a single bar.

## Couch co-op (2026-12)

- **Bed:** a wrapped bed is one plain padded slab: no headboard frame, no pillow.
- **Couch co-op** (main menu → *Couch Co-op*): up to four controllers on one screen. Press **Start** on each controller to
  join (in press order: the first is Player 1), or use **Scan for controllers** and the Join buttons. A browser only sees a
  controller after a button press, so the scan says so when it finds nothing; Bluetooth pads are paired in the device's own
  settings first. 2 players split the screen side by side, 3 or 4 in a 2×2 grid (the spare quarter says how to join).
- **How it works:** Player 1 is this tab's account connection (keyboard and mouse still work for them); players 2–4 are
  extra connections to the same crew under the same verified token with `local: 1..3` (see `MoveRoom.onAuth`). They are
  ordinary movers on the server, but nothing about them is recorded (no email), they never hold up the Start, and they follow
  Player 1's *Play again* tick. Each player has their own camera (right stick turns it), controller input (`PadSlot`) and a
  small tag with name, stamina and what they carry. On the controller, Start pauses; in the lobby Player 1's Start starts
  the move; on the results screen it plays again.
- **Picture:** the scene renders one viewport per pane; with 3 or 4 panes graphics drop to the light setting to stay smooth.
- **Not in couch mode:** Sabotage (its meeting and vote screens are full-screen for one player; the server declines it while couch players are in the crew), per-pane prompts and hints
  beyond the tag, saving local players' rounds.
- **Couch names:** players 2–4 type their own name on the Couch Co-op page (remembered on the device), or use the *✎ Name*
  button next to them in the lobby / results (server message `name`: couch players only, lobby or results only).
- **Menu overlap fixes:** the main label compacts on 768 px-high screens so the last row isn't clipped; the corner ribbon no
  longer covers "From", Quick Play's summary clears its yellow end; the chat sits beside (not over) the lobby card on wide screens.

## Audio and game feel (2026-12)

- **Sounds from snapshots** (`client/src/feel.js`, client-only): pickup, light/heavy drop, load into the truck, wrap, dash,
  hurt, running low on stamina, dolly grab, tap battle, footsteps (one per 0.8 m walked), the pre-round count, a warning at
  30 s and a ticking clock for the last 10 s. Other movers' sounds are quieter with distance and panned left/right.
- **Mix** (`client/src/audio.js`): everything goes through a compressor; pitch varies a little on repeated sounds; new
  sounds for glass, tape wrap, the shutter and truck engine, menu open/close, win/lose stings; Effects and Music volume
  sliders (Settings and the pause menu, saved on the device); the music gains a pad, a little melody, and drums in the last
  20 s; the pause menu muffles and lowers it.
- **Feel:** dash widens the view briefly, heavy drops shake the camera slightly and kick up dust, pieces squash when they land
  or load, taking a hit flashes and shakes, tired / hurt / last-20-seconds screen-edge vignettes, the timer pulses each second
  of the last ten, the countdown numbers punch in. Reduced motion and the shake setting turn the motion effects off.
