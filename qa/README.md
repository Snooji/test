# qa/: the Just Move It! test suite

Run everything with one command:

```bash
jmi-test            # everything, about 3-4 min
jmi-test quick      # code-only checks, about 30 s
jmi-test cpu-ram-capacity   # one step by name (names are in gate.json)
```

`jmi-test` is `~/bin/jmi-test`. It runs `gate.json` through the toolkit's `gate.py`. Full logs go to `.toolkit/logs/`.

Every test reads code or talks to the server over HTTP and WebSocket. **None of them use a browser, screenshots or image comparison.** The older Playwright scripts (`test/e2e-*.mjs`, `test/perf-compare.mjs`) take screenshots, so they are left out on purpose.

| Step | What it checks |
|---|---|
| tree | Conflict markers, whitespace damage, secret-looking files (toolkit) |
| unit-and-room-tests | The existing `npm test` suite |
| game-rules (`qa/invariants.mjs`) | Plays whole rounds (classic, Full load, Sabotage, 2-floor) with 4 hard AI movers inside the real room code, with no network. On every tick it checks the rules in `qa/rules.mjs`: no NaN positions, nobody leaves the world, energy stays in 0..1, at most 2 carriers per item, movers, pieces, dollies and the truck agree on who has what, and players' screens match the server. Also checks that the same seed always builds the same house. |
| security-code-scan (`qa/security-static.mjs`) | Reads the source for eval, shell calls, SQL built from strings, weak random tokens, non-timing-safe secret compares, innerHTML with variables, open CORS, TLS off, hard-coded keys, and debug handlers outside `debugHooksOn()`. Also runs `npm audit` on the shipped dependencies. It's a ratchet: known findings are in `qa/security-baseline.json`, and the step fails only when a count goes up. |
| ui-ratchet | The toolkit's UI rules on `client/src` (counts may only go down) |
| build, secrets-in-build | Vite build, then the toolkit secret scan on `dist/` |
| security-live (`qa/security-probe.mjs`) | A throwaway local server with a one-time admin key. Checks headers, locked admin pages, forged admin cookie, path traversal, oversized and broken bodies, and debug routes being off. On the game side: forged and swapped join tokens, a non-host trying host actions, a speed hack, chat flood, join flood, and a fuzzer that sends junk to every message type listed in `server/MoveRoom.js`. |
| multiplayer-bad-network (`qa/netchaos.mjs`) | A proxy adds 120 ms ± 60 ms lag to 3 real players. It cuts one player's connection mid-round, then checks that the others keep getting updates, the dropped player gets back into the same seat, and all players agree on crew, phase and scores. |
| cpu-ram-capacity (`qa/perf.mjs`) | A "virtual small server": JS heap capped at 512 MB and, on a Mac, the server pinned to the slow efficiency cores. It ramps to 5, 15, then 30 rooms (1 real player + 3 AI each, 120 movers) and records CPU, RAM, snapshot rate and lag. Then it checks that all rooms close afterwards. |

Settings for the CPU/RAM test: `RAM_MB=256 CPU=normal STEPS=5,10,20 SECS=30 jmi-test cpu-ram-capacity`. Keep STEPS at 38 rooms or fewer, because the server allows 40 joins a minute per visitor.
Settings for the network test: `LAG_MS=250 JITTER_MS=100 jmi-test multiplayer-bad-network`.

Ideas for later, not installed: fast-check (property-based testing of `shared/logic.js`), k6 or Artillery for load from many machines, and Toxiproxy for more network faults (packet stalls, bandwidth caps).

## Chaos crew (`node qa/chaos.mjs`, about 20 s)

Not a gate step; `npm test` plays three short games of it (`test/chaos.test.js`).

24 games of made-up people who press random buttons, send junk, drop out, come back, leave, join, vote and fight over boxes, with the same rules checked every tick, plus: there is always a crew chief who is present. A failure names its seed; replay it with `SEED=7 node qa/chaos.mjs`.
