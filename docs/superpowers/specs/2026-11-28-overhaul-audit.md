# Just Move It! overhaul: audit of what exists (2026-11-28)

What the redesign brief asks for, against what the game already has. **Exists** = works today (needs the new look at
most). **Partial** = some of it. **Missing** = new work. File pointers are where it lives now.

## Platform and data

| Area | State | Where / notes |
|---|---|---|
| Multiplayer rooms (Colyseus 0.18), server-authoritative, 20 Hz | Exists | `server/MoveRoom.js` |
| Room codes + invite links (`?room=`), join by code/link | Exists | `client/src/main.js` `parseCode`, lobby `#share-link`, `#btn-copy` |
| Quick Play (join an open public game, else create one) | Exists | `btn-quick` → `client.joinOrCreate('move', {quick})` |
| Solo vs AI with difficulty | Exists | `btn-solo`, `home-diff` (remembered in `localStorage sm_diff`) |
| AI movers labelled as AI | Exists | `bot: true` in snapshots, "AI" tag in lists/results |
| Reconnect after a drop / page reload, server-restart warning | Exists | `sessionStorage sm_rt`, `netBox`, `onBeforeShutdown` |
| Persistent crew between rounds (Play again keeps the room) | Partial | results "Play again" restarts in the same room; no "next job / change mode" step on the results screen |
| Host controls: mode, game, crew size, floors, twist, AI, difficulty, seed re-roll | Exists | lobby sections in `client/index.html`, messages in `MoveRoom` |
| Host migration | Partial | host passes to the next mover when the host leaves (check during Phase 2) |
| Storage | Exists | `server/store.js`: Postgres when `DATABASE_URL` set, else a JSON file on disk |
| Sign-in: name + email, 6-digit email code, account token per device | Exists | `/api/signup`, `/api/verify`, `server/signups.js` |
| Newsletter consent | Partial | **auto opt-in today** (`marketing = true`). Brief: unchecked box, opt-in only |
| Confirm / unsubscribe links, one-click unsubscribe, settings toggle (double opt-in to turn on) | Exists | `/confirm`, `/unsubscribe`, `/api/prefs` |
| Privacy page | Exists | `/privacy` |
| Duplicate contacts | Exists | signups keyed by email (upsert) |
| Funnel analytics | Partial | `/api/event` with a fixed allow-list, daily counters, no session ids; admin funnel table |
| Conversions: quote/booking webhook, pixel, manual entry, "played the game?" match | Exists | `/api/conversion`, `/api/px`, `/admin/conversion` |
| Admin dashboard (signups CSV, funnel, conversions, errors) | Exists | `/admin` behind `ADMIN_KEY` |
| Daily house (shared seed) + daily leaderboard | Exists | `btn-daily`, `/api/leaderboard`, `store.addScore` |
| Player profile stats (games, wins, loaded) | Exists | `/api/profile`, `store.recordGame` |
| Client error reports | Exists | `/api/error` |
| Starside Ops / Wix sync | Missing | owner: build so it can be plugged in later (adapter + queue, off until configured) |
| Reward codes, campaigns, redemption tracking | Missing | today: a static "15% off, mention this game" promo box |
| Customer qualification (move timing, ZIP, service) | Missing | |
| Referral ids | Missing | `utm_*` on the booking link only |
| Guest play before registering (brief's Version B) | Missing | rooms require a signed-in token (`MoveRoom.onAuth`) |

## Screens

| Screen in the brief | State | Today |
|---|---|---|
| Main menu | Partial | `#home`: Quick Play (primary), Solo, Daily, Play with friends + join box, How to play, Training, Settings, Switch mover; live demo room plays behind it (`DemoRoom`) |
| Menu viewable before registering | Missing | `#gate` comes first |
| Onboarding / hire form | Partial | `#gate` (name, email, code step). Copy, consent and timing change |
| Quick Play summary + matchmaking with cancel + AI fallback | Partial | "Finding an open game…" overlay, no cancel, no fallback offer |
| Select a Job (contract board) | Partial | modes are chosen inside the lobby (`#games`, `#modes`); Solo / Daily on home |
| Play with Friends | Exists | create crew, invite link, join by code |
| Training | Exists | tutorial room with a Coach AI (`tutorial: true`); 60–90 s target to check |
| Locker | Partial | character carousel and suits live inside the lobby; unlock rules in `shared/roster.js`, `SUITS` |
| Employee record | Partial | home stats line from `/api/profile`; daily board |
| Rewards | Missing | promo box only |
| Settings | Partial | home: newsletter toggle; pause menu: sound, music, camera, graphics, arrow, shake, keys. Not one place |
| Lobby | Exists | card-style form; no walkable dock |
| Pause | Exists | `#game-menu`: resume, settings, how to play, keys, quit with confirm; doesn't pause others |
| Results | Partial | placement, points, awards ("Wrap master" etc.), Sabotage lines, Play again / Main menu, promo |
| Progression / ranks / XP | Missing | character unlocks by games/wins only |
| Mobile controls | Exists | dynamic joystick zone, contextual action button, dash, help, D-pad in truck, no page zoom/scroll |
| Accessibility | Partial | focus states, aria labels, screen shake toggle; no reduced-motion setting |

## Decisions from the owner (2026-11-28)

1. Newsletter becomes opt-in: unchecked box, never automatic.
2. The game is renamed **Just Move It!** everywhere.
3. Starside Ops and Wix: build so they can be plugged in afterwards (no fake integration).
4. Get as much done as possible, phase by phase.
