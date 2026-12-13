# Just Move It! — Main menu and integration guide

**Beautiful Second Edition · UI kit v3**

Open [the standalone prototype](demo.html). The four middle buttons form a 2 × 2 grid. Rewards has its own button. Settings uses the gear next to Account. This keeps claims one tap away, separates device linking from friends and keeps the two deep screens consistent.

## Layout and return paths

```text
MAIN MENU
  Profile / Nova ────────────────────────────── Employee Record
  Account [×] ───────────────────────────────── Show link code
  Gear [‹] ──────────────────────────────────── Settings
  Character stage ───────────────────────────── Equipped mover + suit
  ┌───────────────────────┬────────────────────────┐
  │ Play Modes            │ Crew & Record          │
  │ Social              1 │ Rewards              • │
  └───────────────────────┴────────────────────────┘
  QUICK PLAY ────────────────────────────────── Gameplay
  Last launched setup

Play Modes [×]
  Solo & Online → Full Load / Sabotage / Contracts
    Job preview → Solo vs AI / Unranked / Ranked → Difficulty → Start Move
    Unranked → Public / Private
    Contracts → Daily / Weekly / Season / Tournament → Launch Contract
  Couch Co-op → P1–P4 → Scan → Two joined → Job lobby → Start the Move
  Training → Start Training → Coach steps 1–3 → Finish / Skip → Home
Crew & Record [‹]
  Locker → Movers / Suits / Colors / Gear → Equip → Profile and stage
  Employee Record → Rank / Stats / Boards → Play Contract → Play Modes
Social [×] → Requests → Code / Copy → Add friend → Invites
Rewards [×] → Earned → Claim reward → Claimed + code
Settings [‹] → Audio / Graphics / Controls / General
Gameplay → Menu → Resume / Restart / Settings / Quit to Main Menu
```

Use [navigation.json](navigation.json) for the 21 screen and state nodes and their directed links. A parent identifies the first entry path. Multiple triggers can share a destination. The diagram groups minor actions under their owning screen.

| Layer | Placement | Dismissal |
| --- | --- | --- |
| Home | Profile top left, logo centered, Account and gear top right, pedestal centered, grid above Quick Play | Keep the home view mounted in production |
| Sheet | Center a panel up to 555 logical px wide, inhibit controls underneath, pin heading and optional tabs above the scrolling body | Top-right X or Escape returns home, discarding unlaunched edits to the saved Quick Play setup |
| Full screen | Max width 1120, heading with back arrow on the left, master tabs on the right, content below | Back or Escape returns to the caller. From Pause, Settings returns to Pause |
| Gameplay | HUD across the top, Menu top right, coach below the HUD | Pause overlays the current scene. Resume restores it. Restart starts the same activity again |
| Pause | Center a compact 372 px panel, stack actions vertically | X and Escape resume. Quit clears the current activity and returns home |

## Files and coordinates

- [Added assets](added-assets.csv) lists the 510 new entries, JMI-1664 through JMI-2173. [Complete index](../sprite-index.csv) includes the original 1,663 entries. Existing aliases and atlas rectangles are preserved. Identical images share masters.
- [Controls](controls.json) lists all 82 button keys, labels, symbols, skin families and available state aliases. [References](refs.json) resolves the shorter preview keys to exact vector files relative to the kit root. Use the manifest for PNGs or sheet coordinates.
- [Placement](placement.json) records top-left x, y, width and height for controls, text inputs, selectors and art. Desktop samples use 1024 × 820. Phone samples use 390 × 844. These are measured examples in CSS pixels. Inert background controls are omitted. A button and its child image share space by design.
- [Layouts](layouts/) contains 21 transparent 4× PNG compositions. Use them as visual references or menu mockups. Each composition has a separate canvas and crop bounds in the placement file. Subtract the crop origin from the composition canvas coordinates, then multiply by four. Settings expands the scrolling page to show all sections. Its 4096 × 4384 reference exceeds a 4096 texture limit. Import the individual controls for runtime.
- [Demo source](menu.js) and [styles](menu.css) accompany the standalone HTML. The HTML includes fonts, the stage, art and sample data inline. The source expects the embedded A, C, R and S objects for images, controls, roster and suits. All data is illustrative. Demo preferences and interactions reset on reload.

## Component sizes

| Component | Logical size | PNG size |
| --- | --- | --- |
| Middle menu | 248 × 64 | 992 × 256 |
| Master switch | 248 × 60 | 992 × 240 |
| Mode switch | 164 × 60 | 656 × 240 |
| Job and queue tile | 164 × 80 | 656 × 320 |
| Small selector | 124 × 54 | 496 × 216 |
| Utility action | 164 × 54 | 656 × 216 |
| Main action | 496 × 68 | 1984 × 272 |
| Pause action | 328 × 60 | 1312 × 240 |
| Square control | 56 × 56 | 224 × 224 |
| Header | 504 × 68 | 2016 × 272 |
| Job preview | 496 × 138 | 1984 × 552 |

Start on a 4 px spacing grid. Preserve transparent margins, fixed icon proportions and the four internal light points. At 800 px and below, stack panels, keep the heading reachable and allow vertical scroll. Target 48 px hit areas where possible. If the label gets too small, use a live label over a blank skin and wrap the row. Never stretch outlined text. Preserve dark edges with straight alpha and no matte. Use Bungee 400 for headings, Barlow Semi Condensed 600–700 for labels, IBM Plex Mono 600 for counts and codes. Keep the bundled licenses.

Use only one rendering path per control. For fixed English labels, choose the outlined SVG, 4× PNG or 2× atlas. For dynamic counts, nicknames, translations or long strings, use a blank shell plus a glyph and live text. Keep badges on a separate layer so clearing a request never changes the button width. Use a 4 px physical gutter per side on the 2× atlas and read the rectangle from the manifest. Never assume aliases have neighboring atlas cells.

## Binding into the game

Stage the kit under client/public/starside-ui. See the parent README for the original Job Board overlay. This package leaves the game repository unchanged. Migrate each screen independently, remove old border-image and pseudo-element labels on reskinned controls, and retain the existing event handlers, localization keys, focus targets and accessible labels. The example below expects index.js and ui.js loaded from the kit root.

```js
function paintControl(button, key, state = 'rest') {
  const alias = 'flow-' + key + '-' + state
  const sprite = StarsideUI.get(alias)
  const image = StarsideUI.image(alias, '')
  image.style.width = '100%'
  image.style.height = 'auto'
  button.style.aspectRatio = sprite.w + ' / ' + sprite.h
  button.replaceChildren(image)
}
// Keep the accessible name on the native button.
paintControl(document.querySelector('#btn-jobs'), 'play-modes')
```

Prefer native disabled, pressed and selected semantics. A transient press must release to the current persistent choice. Prioritize disabled, pressed, keyboard focus, hover, selected and rest in that order. Use the focused mint outline for gamepad navigation. Respect reduced motion. Keep the existing switch, equip, loading and slot strips in motion/. For screens, the preview uses a 180 ms entrance and 90 ms press response. Close without a page reload and restore focus to the launching control.

| Current game IDs or scope | Replacement and state handoff |
| --- | --- |
| btn-jobs, btn-couch, btn-train | One Play Modes button opens Solo & Online. Move the other two handlers to their tabs. Only Start Training calls the training launcher. |
| btn-quick, qp-summary | Commit a setup snapshot only when launching. Reuse the committed job, queue, privacy, contract and difficulty on Quick Play. Recompute subtitle from that snapshot. |
| couch-scan, couch-play | Count distinct joined controller IDs. Disable entry below two, cap at four. Revalidate on disconnect before launch. Only the preview permits tapping slots as a substitute for Start. |
| btn-locker, btn-record, locker-back | Open one full-screen container with two master tabs. Commit real mover, suit and gear IDs on equip. Refresh both profile badge and stage on return. |
| Contract board | Preserve the selected board period when opening Contracts. Connect weekly, seasonal and tournament support to available game rules before enabling live queues. |
| btn-friends, fr-req-list, fr-copy, fr-add-code | Filter requests first, then code, Add, and invites. Update the red count after a successful response. |
| btn-clockin, fr-link-show | Move the device-link action to Account. Request a short-lived server code and expire it on time. |
| btn-rewards, data-claim | Clear the pip and reveal a real promo only after a successful claim. Keep earned state on failure. |
| btn-settings, data-set, data-vol | Gear opens Settings. Map Sharp to high, Fast to low and Close to close. Set jump offsets below the sticky header. Connect preferences to the existing game store. |
| hud-menu, gm-resume, gm-quit, gm-quit-yes, coach-skip | Keep pause state per caller. Restart needs game authority. Preserve the live multiplayer leave confirmation where required. |

The demo models navigation and visible UI state. It does not connect to matchmaking, gameplay physics, account services, reward redemption, live rankings or preference persistence. The eight illustrated mover bodies are recolored preview variants. Keep the game's existing character renderer and 25 actual mover IDs for production. Real unlocks, performance settings, controller reconnection and ranked eligibility must come from the game.
