# Operations: health checks, uptime monitoring, errors

## `GET /health`

A cheap JSON status for health checks and uptime monitors. It is never cached
(`Cache-Control: no-store`) and contains no secrets, emails or room codes:

```json
{ "ok": true, "uptime": 5321, "version": "3f9c2ab41d07", "rooms": 4, "players": 11, "rssMB": 182 }
```

| Field     | Meaning                                                                   |
|-----------|---------------------------------------------------------------------------|
| `uptime`  | seconds since this server process started (drops to ~0 after a restart)   |
| `version` | first 12 characters of `RENDER_GIT_COMMIT` (Render sets it), else the `package.json` version |
| `rooms`   | live game rooms (crews, Quick Play and the menu's demo game)              |
| `players` | connected clients across all rooms                                        |
| `rssMB`   | resident memory of the Node process, in MB                                |

## Render health check

`render.yaml` already sets `healthCheckPath: /health`. If the service was created
by hand: Render dashboard → the web service → **Settings → Health Check Path** →
`/health`. Render then restarts the instance if it stops answering, and holds a
new deploy back until `/health` returns 200.

## UptimeRobot (or any external monitor)

Render's check only works while Render itself is healthy; an outside monitor also
tells you when the whole site is unreachable.

1. UptimeRobot → **Add New Monitor** → type **HTTP(s)** (or **Keyword** for a stricter check).
2. URL: `https://<your-domain>/health`
3. Interval: 5 minutes is plenty. For a Keyword monitor, alert when the keyword
   `"ok":true` is **not** found.
4. Alert contacts: whoever is on call. Nothing secret is in the URL, so the
   monitor can be shared.

There is no self-ping script: a monitor polling `/health` every few minutes also
keeps a free-plan instance from sleeping, if that matters for your plan.

Things worth watching in the numbers: `uptime` resetting without a deploy (a
crash, see the error log), `version` not changing after a deploy (the deploy
failed), and `rssMB` climbing steadily over days (a leak).

## Error log (`/admin/errors`)

Client crashes (`/api/error`), server exceptions and HTTP 500s are stored by
`store.logError`. Sign in at `/admin` (needs `ADMIN_KEY`, 16+ characters) and
open **Error log**: errors are grouped by source + message with a count, first
and last seen, the latest user agent, and the stack trace on expand, newest
first. Filter with `?where=client`, `server` or `http`.

## Dropped players (reconnects)

Mid-round, a player whose connection drops (phone app switch, page refresh, a
killed tab) keeps their mover for 2 minutes (`MoveRoom.HOLD_S`) while an AI
mover keeps working in their place (classic and team games; sabotage roles stay
with the person). The browser remembers the rejoin token in `localStorage` for
2 minutes and offers **Rejoin your crew** on the home screen.
