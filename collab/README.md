# collab: shared notes for Stephen, Trever and bots

| Path | What goes there |
| --- | --- |
| `LOG.md` | Dated, append-only work log. One short entry per session or test run. Newest at the bottom. |
| `suggestions/` | One file per suggestion: `YYYY-MM-DD-short-name.md`. Status line at the top: `open`, `taken (name)`, `done`, `dropped`. |
| `tools/` | Scripts any person or bot can run. Each starts with a comment saying what it does. |

## Rules
- Append to `LOG.md`; never rewrite old entries.
- Take a suggestion by changing its status to `taken (your name)` before you start.
- Tests are code-only (no screenshot or image tests). Run `jmi-test` (or `collab/tools/merge-check.sh`) before you commit.
- No keys or secrets in any file here.

## Tools
- `tools/merge-check.sh`: fetch the newest updated branch, merge our tested work in, run every test, log the result. Never pushes.
- `tools/log.sh "message"`: add a dated line to `LOG.md` with your name.
- `jmi-test` suite: see `qa/README.md`. `jmi-test <step>` reruns one step.
