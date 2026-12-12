# Coding AI for Just Move It!

- Coding work on this game is done by **Claude Code** (Cody). Codex is not used for coding here.
- The coding AI never commits or pushes. Stephen or Cody commits and pushes to origin once `~/bin/jmi-test` passes.
- Sandbox and permissions stay on. Never use `bypassPermissions` or `--dangerously-skip-permissions`.
- Test before handing back: `~/bin/jmi-test quick` for code changes, `~/bin/jmi-test` for anything touching the server or multiplayer.
- No screenshot or image-based tests. Image work is started by Stephen himself.
- Keep changes small: one feature or fix per task, with a regression test where possible.
