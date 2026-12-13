# Just Move It! — Offline Couch Test Build

The test build strips out sign-in and online accounts so testers can pick up controllers and play locally, while logging inputs and post-round ratings for analysis.

## How to run

- **Desktop (Electron):**
  ```bash
  npm run test-build
  ```
- **Browser / local server:**
  ```bash
  npm run build && JMI_TEST=1 npm start
  ```
  Then open `http://localhost:2567`.

## What test mode (`JMI_TEST=1`) changes

1. **No login or email:** skips the New Hire form, clock-in, friends, employee record, and rewards. Nothing is saved to accounts or leaderboards.
2. **Player 1–4 names only:** server assigns `Player 1` through `Player 4` by join slot and ignores rename messages. Bots keep bot names.
3. **Couch co-op + 1–4 tally popup:** choosing Quick Play or a job from Select a Job opens a 1–4 player popup, then waits for controllers (or keyboard/mouse for 1 player). Empty crew seats fill with AI movers at round start. Sabotage runs solo (+ AI movers) since voting requires separate screens.
4. **Automatic controller detection:** pressing **any button** on a controller joins it to the next seat. If a controller disconnects mid-round, that player pauses with a reconnect toast and automatically rebinds when a controller with the same ID reconnects.
5. **5-minute cap on every mode:** every mode (including Full Load, Sabotage, and Training) ends cleanly at `5:00` (`300 s`), with the countdown shown in the HUD timer.
6. **Input tracking & after-round ratings:** button presses, key presses, stick movements, round starts/ends, loads/unloads, and after-round `😀 / 😐 / 😞` ratings are logged locally.

## Where logs go & how to analyze them

- **Desktop (Electron):** `~/Library/Application Support/Just Move It!/data/testlogs/session-<timestamp>.jsonl` (or `$DATA_DIR/testlogs/` when `DATA_DIR` is set).
- **Local `npm start`:** `./data/testlogs/session-<timestamp>.jsonl`.

Summarize the newest log (or pass a specific file/folder):

```bash
python3 qa/test-log/summary.py
python3 qa/test-log/summary.py path/to/testlogs
```
