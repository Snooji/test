# UI / UX research for all ages (2026-12-12)

Source: Gemini (gemini-ask). Not web-grounded and no source links: verify legal points (COPPA) before relying on them.

## What the game appears to have (from a code search)
Music and sound-effect volume, text size, reduced motion, controller button remap, keyboard / controller menus, several languages.

## Gaps found by a code search (confirm in game)
1. High-contrast and colour-blind options (teams must not rely on colour alone).
2. Hold-or-toggle choice for held actions; no button mashing.
3. Controller vibration with an off switch.
4. Bigger touch targets and no tiny text (design scan: 17 small-text and 11 small-button items).
5. Button prompts that switch with the device in use.
6. Child safety: review chat (free text?), data collected, and a parent gate on outside links.

## Gemini's full answer

### Priority 1: Legal, Safety & Core Accessibility (Non-Negotiable)

#### Child Safety (COPPA / Age-Appropriate Design)
* [ ] **No Free-Text/Voice Chat:** Restrict communication entirely to pre-set canned emotes, pings, or icons.
* [ ] **Parental Gate:** Require an adult confirmation gate (e.g., multiplication problem or text-based challenge) before accessing external links, settings resets, or real-money transactions.
* [ ] **Zero Data Collection by Default:** No requirements for full names, emails, location, or persistent cross-site tracking to play. Use guest accounts or auto-generated usernames.

#### Sensory & Visual (XAG 101, 102)
* [ ] **High Contrast Text:** Minimum 4.5:1 contrast ratio for normal text; 3:1 for large text and UI components.
* [ ] **Color Independence:** Never use color alone to convey game state, teams, or player identity. Pair colors with distinct shapes, patterns, or icons (e.g., P1 = Red Circle, P2 = Blue Triangle).
* [ ] **Scalable, Legible Typography:** Use simple, sans-serif fonts. Minimum body text size of 18px on desktop/browser. Avoid stylized or handwriting fonts for functional UI.
* [ ] **Independent Audio Sliders:** Separate volume controls for Master, Music, Sound Effects, and UI feedback.

---

### Priority 2: Universal Input & Cross-Platform Usability

#### Multi-Input Architecture (Touch, Mouse, Keyboard, Controller)
* [ ] **Dynamic Glyph Swapping:** Instantly switch on-screen prompts to match the active input device (e.g., switch from "Press Space" to "Tap" or "Press A" seamlessly).
* [ ] **Full Menu Navigability:** Every menu item must be reachable via D-pad/Arrow keys (Tab/Arrow navigation for keyboard; HTML `focus` states clearly visible).
* [ ] **Touch Target Sizing:** Minimum touch target size of **48×48 dp/px** with at least 8px padding between interactive elements.
* [ ] **Browser Key Capture:** Prevent default browser actions on keypresses (e.g., prevent `Spacebar` from scrolling the page, prevent `Backspace` from navigating back, disable right-click context menu in-game).

#### Motor Accessibility (XAG 107, 108)
* [ ] **Toggles Over Holds:** Default or provide options to convert "Hold button" actions into "Toggle on/off."
* [ ] **No Button-Mashing:** Replace rapid-button-mashing mechanics with a hold action, single-tap, or an accessibility toggle.
* [ ] **Generous Timing Windows:** Avoid strict reaction-time gates for critical game progress; allow latency buffers for browser play.

---

### Priority 3: Intergenerational UX (Kids + Older Adults)

#### Cognitive & Information Design
* [ ] **Visual/Animated Instructions:** Use short loops or iconography instead of paragraphs of text to explain rules. 
* [ ] **Flat Menu Architecture:** Limit menu depth to a maximum of 2 levels. Keep the "Play" button front and center on load.
* [ ] **Persistent "Back" / "Cancel":** Always provide a clear, visible exit/back button in the exact same screen position (usually top-left or bottom-left).
* [ ] **Forgiving Fail States:** Implement low-penalty gameplay (e.g., infinite lives, quick respawns, or simple catch-up mechanics for lagging players).

---

### Priority 4: Casual Co-op & Party Play

#### Local & Shared-Screen Clarity
* [ ] **High-Visibility Avatars:** Ensure player indicators (rings, arrows, player numbers) stay legible when the camera zooms out on browser/small screens.
* [ ] **Seamless Drop-In / Drop-Out:** Players can join or leave the session at any point without forcing the game to restart or freezing the screen.
* [ ] **Shared Device / Pass-and-Play Safeguards:** If turn-based, clearly indicate whose turn it is using audio cues, screen flashes, and large text/avatars before enabling inputs.
* [ ] **Unified Pause State:** If one player pauses or loses focus (e.g., switching browser tabs), display a clear pause screen across all views and auto-mute game audio.
