Status: open

# Test failures on beautiful-ride + test suite

Found by `jmi-test` on the merge of `claude/beautiful-ride-6glnlc` with `demo/jmi-locker`.

1. **security-code-scan**: one new `innerHTML` with a variable, at `client/src/layout-editor.js:289` (baseline 11, now 12). If that value can hold player text it is an XSS risk. Fix: use `textContent` or build elements; if it's safe, raise the baseline in `qa/security-baseline.json` with a note why.
2. **ui-ratchet**: more pill shapes, emoji and hard-coded colors than before (new lobby, settings, layout editor). Fix the new ones, or if the new art is approved, re-baseline the ratchet once.
3. **cpu-ram-capacity**: at 30 rooms the snapshot rate dropped to 15.2/s (was 18.5/s) and p99 gap 303 ms (limit 250). Before the merge it held ~18/s and ~120 ms. Rerun `jmi-test cpu-ram-capacity` once to rule out a busy machine; if it repeats, profile the server tick for what beautiful-ride added.
