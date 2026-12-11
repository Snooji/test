# Coding AI for Just Move It!

- Coding work on this game runs through **Codex on Azure**: `~/bin/jmi-code "task"` (or `~/bin/codex-azure` for an interactive session). This keeps the work off Grok usage.
- The coding AI never commits or pushes. Cody commits and pushes to origin once `~/bin/jmi-test` passes.
- Sandbox stays on (workspace-write, no network). The key is read from the Keychain at run time; never paste it into a file or prompt.
- Test before handing back: `~/bin/jmi-test quick` for code changes, `~/bin/jmi-test` for anything touching the server or multiplayer.
- No screenshot or image-based tests. Image work is started by Stephen himself.
- Keep changes small: one feature or fix per task, with a regression test where possible.
