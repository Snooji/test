Status: done

# Test failures on beautiful-ride + test suite

Found by `jmi-test` on the merge of `claude/beautiful-ride-6glnlc` with `demo/jmi-locker`.

1. **security-code-scan**: one new `innerHTML` with a variable, at `client/src/layout-editor.js:289` (baseline 11, now 12). If that value can hold player text it is an XSS risk. Fix: use `textContent` or build elements; if it's safe, raise the baseline in `qa/security-baseline.json` with a note why.
2. **ui-ratchet**: more pill shapes, emoji and hard-coded colors than before (new lobby, settings, layout editor). Fix the new ones, or if the new art is approved, re-baseline the ratchet once.
3. **cpu-ram-capacity**: failed once on the merge (15.2/s, p99 303 ms), passed on rerun (18.0/s). Likely a busy machine; watch it, no action yet.

Closed 12/24/2026: the full gate passes on 9a42709 (security-code-scan, ui-ratchet, cpu-ram-capacity).
