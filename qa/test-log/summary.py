#!/usr/bin/env python3
"""Summarize a Just Move It! test-build JSONL log.

Usage:
  python3 qa/test-log/summary.py [file-or-dir]

If a directory is passed (or omitted, defaults to ./data/testlogs), picks the
newest session-*.jsonl file inside it. Stdlib only.
"""
from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

BTN_LABELS = {
    "0": "A", "1": "B", "2": "X", "3": "Y",
    "4": "LB", "5": "RB", "6": "LT", "7": "RT",
    "8": "Back", "9": "Start", "10": "L3", "11": "R3",
    "12": "Up", "13": "Down", "14": "Left", "15": "Right",
}


def pick_file(target: Path) -> Path:
    if target.is_file():
        return target
    if target.is_dir():
        files = sorted(target.glob("session-*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
        if not files:
            files = sorted(target.glob("*.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
        if files:
            return files[0]
    raise SystemExit(f"No session JSONL log found at {target}")


def fmt_key(kind: str, key: str) -> str:
    if kind == "btn":
        return BTN_LABELS.get(key, f"btn:{key}")
    return key


def summarize(path: Path) -> str:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue

    rounds = []
    cur = None
    unscoped_ratings = []

    for r in rows:
        kind = r.get("kind")
        ts = r.get("ts") or r.get("wall") or 0
        if kind == "round_start":
            if cur:
                cur["end_ts"] = ts
                rounds.append(cur)
            mode = r.get("game") if r.get("game") == "sabotage" else r.get("mode", "unknown")
            cur = {
                "mode": mode,
                "start_ts": ts,
                "end_ts": None,
                "duration_s": None,
                "humans": r.get("humans", 0),
                "bots": r.get("bots", 0),
                "presses": defaultdict(list),
                "buttons": defaultdict(Counter),
                "ratings": {},
                "loads": Counter(),
                "unloads": Counter(),
                "reason": None,
            }
            continue
        if kind == "round_end":
            if not cur:
                mode = r.get("game") if r.get("game") == "sabotage" else r.get("mode", "unknown")
                cur = {
                    "mode": mode, "start_ts": ts, "end_ts": ts,
                    "duration_s": r.get("durationS"), "humans": 0, "bots": 0,
                    "presses": defaultdict(list), "buttons": defaultdict(Counter),
                    "ratings": {}, "loads": Counter(), "unloads": Counter(), "reason": r.get("reason"),
                }
            else:
                cur["end_ts"] = ts
                cur["duration_s"] = r.get("durationS")
                cur["reason"] = r.get("reason")
            rounds.append(cur)
            continue

        target = cur or (rounds[-1] if rounds else None)
        if kind == "rating":
            p = int(r.get("p") or 1)
            v = int(r.get("v") or 0)
            if target:
                target["ratings"][p] = v
            else:
                unscoped_ratings.append((p, v))
            continue

        if not cur:
            continue

        if kind in ("load", "unload"):
            by = str(r.get("by") or "?")
            if kind == "load":
                cur["loads"][by] += 1
            else:
                cur["unloads"][by] += 1
        elif kind in ("btn", "key") and r.get("v") == 1:
            p = int(r.get("p") or 1)
            cur["presses"][p].append(ts)
            cur["buttons"][p][fmt_key(kind, str(r.get("key", "")))] += 1

    if cur and cur not in rounds:
        if rows:
            cur["end_ts"] = rows[-1].get("ts") or cur["start_ts"]
        rounds.append(cur)

    # Also summarize raw input if no round_start events were recorded
    if not rounds:
        presses = defaultdict(list)
        buttons = defaultdict(Counter)
        t0 = rows[0].get("ts", 0) if rows else 0
        t1 = rows[-1].get("ts", 0) if rows else 0
        for r in rows:
            if r.get("kind") in ("btn", "key") and r.get("v") == 1:
                p = int(r.get("p") or 1)
                presses[p].append(r.get("ts") or r.get("wall") or 0)
                buttons[p][fmt_key(r["kind"], str(r.get("key", "")))] += 1
        rounds.append({
            "mode": "session", "start_ts": t0, "end_ts": t1,
            "duration_s": max(1, round((t1 - t0) / 1000)),
            "humans": len(presses), "bots": 0,
            "presses": presses, "buttons": buttons,
            "ratings": dict(unscoped_ratings), "loads": Counter(), "unloads": Counter(),
            "reason": "no round_start events",
        })

    out = [f"# Test Log Summary: {path.name}", f"Events: {len(rows)} · Rounds: {len(rounds)}", ""]
    by_mode = defaultdict(list)
    for i, rd in enumerate(rounds, 1):
        dur = rd["duration_s"]
        if dur is None and rd["end_ts"] and rd["start_ts"]:
            dur = max(1, round((rd["end_ts"] - rd["start_ts"]) / 1000))
        dur = dur or 0
        by_mode[rd["mode"]].append(dur)
        out.append(f"## Round {i}: {rd['mode']} ({dur}s, {rd['humans']} human / {rd['bots']} AI){' — ' + rd['reason'] if rd['reason'] else ''}")
        players = sorted(set(rd["presses"].keys()) | set(rd["ratings"].keys()))
        if not players:
            out.append("- No human input recorded.")
        for p in players:
            ts_list = sorted(rd["presses"].get(p, []))
            mins = max(dur / 60.0, 1 / 60.0)
            ppm = len(ts_list) / mins
            first_s = round((ts_list[0] - rd["start_ts"]) / 1000, 1) if ts_list and rd["start_ts"] else None
            # Idle time: gaps > 10s between consecutive presses (and tail after last press)
            idle_ms = 0
            for a, b in pairwise(ts_list):
                if b - a > 10_000:
                    idle_ms += (b - a)
            if ts_list and rd["end_ts"] and (rd["end_ts"] - ts_list[-1]) > 10_000:
                idle_ms += (rd["end_ts"] - ts_list[-1])
            top_btns = ", ".join(f"{k} ({n})" for k, n in rd["buttons"][p].most_common(4)) or "none"
            rate_map = {1: "good (😀)", 0: "okay (😐)", -1: "bad (😞)"}
            rate_str = rate_map.get(rd["ratings"].get(p), "none")
            first_str = f"{max(0.0, first_s)}s" if first_s is not None else "n/a"
            out.append(
                f"- Player {p}: {len(ts_list)} presses ({ppm:.1f}/min), "
                f"first input {first_str}, idle {round(idle_ms / 1000)}s, "
                f"top [{top_btns}], rating {rate_str}"
            )
        if rd["loads"] or rd["unloads"]:
            out.append(f"- Loads: {dict(rd['loads'])} · Unloads: {dict(rd['unloads'])}")
        out.append("")

    out.append("## By mode")
    for mode, durs in sorted(by_mode.items()):
        avg = round(sum(durs) / len(durs), 1)
        out.append(f"- {mode}: {len(durs)} round(s), avg {avg}s")
    return "\n".join(out)


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("data/testlogs")
    print(summarize(pick_file(target)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
