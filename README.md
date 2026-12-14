# Just Move It! (by Starside Movers)

A 3D multiplayer moving-day party game in the browser. Up to 4 movers (astronauts and aliens) load a
Starside Movers truck Tetris-style. Heavy boxes crush fragile ones. When something breaks, call out the
crewmate who did it in a crew meeting. Two strikes and you're off the truck.

- **Three.js** top-down 3D. Works on phone (touch joystick + buttons) and desktop (keyboard). Nothing to download.
- **Colyseus** real-time multiplayer. Share the invite link and friends join the same crew.
- **Email gate** before the first match. Signups land in `data/signups.jsonl`.
- **Solo vs 3 AI movers** (Easy / Normal / Hard), or friends + AI in any mix.
- A **new procedurally generated house** every round.
- Games: **🏆 Competitive** (most points still on the truck wins) or **🕵️ Sabotage** (one secret saboteur).
- Rounds: **3 min**, **5 min**, or **🧩 Full load** (the house holds exactly one truckload; pack it perfectly).

## Playtest edition

This branch runs as a standalone Colyseus game. Use its own host, data directory, and credentials for any deployment. The Render blueprint uses the service name `starside-movers-next`.

- The Job Board includes Seasonal Ranked and Weekly Tournament. These are solo score competitions with fixed houses and Hard AI. The monthly and weekly boards track each player’s best attempt.
- Open **Locker → Suit shop** to spend the crew credits earned from completed jobs and wins. The shop sells cosmetic suit colors, and the mover builder includes additional accessories.
- The results screen includes a map replay of the current tab’s round, with jumps to the first load and the best scoring moment.
- English and Spanish cover the new controls and features. French and Portuguese cover the main interface, with English fallback for text still awaiting translation.

## Controls
| | Desktop | Phone |
|---|---|---|
| Move / aim in truck | WASD / arrows | left-side joystick |
| Grab, drop, load | tap **E** / Space | ✋ ACTION (tap) |
| Pad-wrap / disassemble | hold **E** | hold ✋ ACTION |
| Dash (ability) / back out of truck | Shift | 🚀 DASH / BACK |
| Rotate / flip furniture in truck | R | ⟳ ROTATE |
| Aim in the truck | move, or point at the grid | D-pad, or drag on the truck |
| Unload a piece (Full load) | hold **E** on the ramp | hold ✋ on the ramp |
| Call for help with a 2-mover lift | H | 🆘 HELP |
| Call out a crewmate | Q or the CALL OUT pill | 📣 CALL OUT |
| Chat (lobby + meetings) | Enter | tap the chat box |

## Run locally
```bash
npm install
npm run build        # builds the client into dist/
npm start            # http://localhost:2567
npm test             # rules + room unit tests
```
For development, run `npm run dev:server` and `npm run dev:client` (Vite on :5173) at the same time.

## Deploy to a public URL
It's a single Node service that serves both the game and the WebSocket, so any Node or Docker host works.

**Render (easiest):** push this folder to a GitHub repo, then go to Render → **New → Blueprint** → pick the repo.
`render.yaml` sets up the build, a health check, a persistent disk for signups, and secrets.
You'll get a `https://starside-movers-game.onrender.com`-style URL, and it keeps working.

**Custom domain (play.starsidemovers.com):** in Render → your service → Settings → Custom Domains add `play.starsidemovers.com`, then create the DNS record Render shows (a CNAME to the `.onrender.com` address). Set `PUBLIC_URL=https://play.starsidemovers.com` (already in `render.yaml`) so emailed links and invite/share links use it; list any extra addresses in `PUBLIC_HOSTS` (comma separated). Visitors on the old address see a one-tap "Move to the new address" banner (once the new one answers) that carries their settings and sign-in across, since browsers keep saved data per address. The menu's **Return to Starside Website** button opens https://www.starsidemovers.com in the same tab.

**Fly.io / Railway / any Docker host:** `docker build -t starside-movers . && docker run -p 2567:2567 -v $PWD/data:/data starside-movers`.

### Environment variables
| Var | Purpose |
|---|---|
| `PORT` | listen port (default 2567) |
| `DATA_DIR` | where `signups.jsonl` and the gate secret live (default `./data`) |
| `GATE_SECRET` | HMAC secret for gate tokens (auto-generated and saved if unset) |
| `ADMIN_KEY` | enables `GET /api/signups.csv?key=…` to download your email list |
| `ONBOARDING` | `required` (default: the new-hire form before the first match), `after-first` (one guest match first), or `ab` (each device gets one of the two, 50/50; compare them on `/admin/rewards`) |
| `OPS_WEBHOOK_URL` + `OPS_WEBHOOK_SECRET` | switch on syncing to **Starside Ops**: contacts, consent, moving plans and reward claims are POSTed as signed JSON (see below). Off when unset |
| `WIX_WEBHOOK_URL` + `WIX_WEBHOOK_SECRET` | the same feed to a **Wix** endpoint (e.g. a Wix Automations webhook trigger). Off when unset |
| `DEBUG_HOOKS` | `1` enables test-only hooks. **Leave unset in production.** |

### Rewards, leads and the Starside Ops / Wix hookup
- **Admin → Rewards, leads & sync** (`/admin/rewards`): turn the reward campaign on or off and set the discount, offer line, service area,
  terms, expiry and how many jobs a player must finish. No deploy needed. Each signed-in player earns one reward per campaign, with a
  unique code (`JMI-XXXX-XXXX`); claims are recorded server-side. The page also shows contacts by class (registered player → booked
  customer), the optional "next move" answers, and onboarding A vs B by moving leads and bookings.
- **Plugging in Ops or Wix later:** set the URL + secret pair above on Render. The server then POSTs each change to it:
  `{ "id": "…", "type": "contact" | "lead" | "reward_claimed", "at": "…", "data": { "email", "name", "newsletter", "consent_at", "lead_class", "timeframe", "zip", "services", … } }`
  with headers `x-jmi-signature` (hex HMAC-SHA256 of the raw body using your secret) and `x-jmi-id` (repeat deliveries keep the same id).
  Failed deliveries retry with backoff for about a day; the admin page shows anything stuck. Gaming stats are never sent.
- **Bookings back into the game:** the existing `/api/conversion` webhook and booking-page pixel (see `/admin`) mark a contact as
  *estimate requested* or *booked customer*.

## Project layout
```
shared/logic.js   pure rules: grid drop, crush, votes, points (unit-tested)
shared/world.js   house + truck layout used by server and client
server/           Express + Colyseus room (authoritative 20 Hz sim), email gate
client/           Vite + Three.js: scene, models, touch/keyboard input, UI
docs/             design spec, implementation plan, concept art
test/             node --test unit tests + Playwright e2e scripts
PROGRESS.md       build log
```

## Desktop build (offline demo)

`desktop/main.mjs` wraps the game in Electron and runs the game server on the same computer, so it works with no internet:
solo and AI matches, couch co-op, training, the locker. Every request that is not to `127.0.0.1` is blocked, and saves live in the
app's user-data folder (`%APPDATA%/starside-movers/data` on Windows).

- Try it: `npm run desktop`
- Windows single-file exe (run on Windows or a machine with Wine): `npm run dist:win` → `release/JustMoveIt-<version>-offline.exe`
- Windows folder build (also works from Linux/macOS): `npm run dist:win:dir` → `release/win-unpacked/Just Move It.exe`

F11 toggles fullscreen. Online rooms with friends are not available in this mode (there is no hosted server).

## Blender scripts
Rules for the `qa/` Blender scripts: [docs/BLENDER.md](docs/BLENDER.md).
