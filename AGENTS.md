# Just Move It!

Shared rules: read ~/AI-RULES.md first.

3D multiplayer browser & Electron moving-day party game (Three.js + Colyseus).
Layout: `shared/` (logic, world), `server/` (Express + Colyseus, port 2567), `client/` (Vite + Three.js), `desktop/` (Electron), `test/`.
Visual profile: `~/Developer/design/profiles/just-move-it/PROFILE.md`. Blender rules: `docs/BLENDER.md`.
Never read, print, or commit `.env`, `data/signups.jsonl`, or keys.

## Verify
- `npm test`
- `npm run build`
