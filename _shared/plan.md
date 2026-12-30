# just-move-it — Shared Plan & Decisions

Canonical home for lasting architectural and project decisions.

## Active Decisions
- Compare unchanged floor furniture before serializing. Preserve complete refreshes and mutable item comparisons.
- **Mover model audit fix (2026-12-29):** Headless Blender fixer (`qa/model-audit-fix/`) welded split tris, added deterministic box UVs, and repaired rigging on `nyx.glb` (4.51 MB -> 1.49 MB, wing-tip spikes removed) and `sprig.glb` (2.00 MB -> 0.84 MB, stray hip badge + symmetric leg weights fixed), and shrank `nova.glb` (4.87 MB -> 3.11 MB via 64x64 JPEG ORM + q80 Color JPEG, keeping emission/normal/17 clips). Pose sheets saved in `qa/model-audit-fix/sheets/`.

## Open Work
- See `~/AI-TODO.md` and `icm/INDEX.md`.
