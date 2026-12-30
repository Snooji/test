"""Pure-Python geometry, weight-repair, UV, and GLB-audit helpers for mover models.

No Blender (`bpy`) imports here so every rule can be tested with plain `pytest`.
"""

from __future__ import annotations

import json
import struct
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path


def box_project_uv(
    co: tuple[float, float, float],
    normal: tuple[float, float, float],
    bounds_min: tuple[float, float, float],
    bounds_max: tuple[float, float, float],
) -> tuple[float, float]:
    """Deterministic triplanar box projection into [0, 1] x [0, 1]."""
    nx, ny, nz = abs(normal[0]), abs(normal[1]), abs(normal[2])
    span = tuple(max(bounds_max[i] - bounds_min[i], 1e-6) for i in range(3))
    norm = tuple((co[i] - bounds_min[i]) / span[i] for i in range(3))
    if nx >= ny and nx >= nz:
        u, v = norm[1], norm[2]
    elif ny >= nx and ny >= nz:
        u, v = norm[0], norm[2]
    else:
        u, v = norm[0], norm[1]
    return (min(max(u, 0.0), 1.0), min(max(v, 0.0), 1.0))


def expand_nyx_wing_vertices(
    coords: Sequence[tuple[float, float, float]],
    edges: Iterable[tuple[int, int]],
    initial_wing_weights: Mapping[int, tuple[str, float]],
    x_min_shoulder: float = 0.34,
    x_min_tip: float = 0.31,
    z_max_shoulder: float = 0.88,
    z_max_tip: float = 0.68,
    y_range: tuple[float, float] = (-0.35, 0.22),
) -> dict[int, dict[str, float]]:
    """Expand Nyx's WingArm_L / WingArm_R vertex sets to capture hanging wing tips.

    Every vertex reachable through wing geometry below the shoulder receives full
    1.0 weight on its WingArm bone so wing tips never stay pinned to Torso.
    Only vertices right in the shoulder hinge get a gentle Torso/WingArm blend.
    """
    adj: dict[int, list[int]] = defaultdict(list)
    for a, b in edges:
        adj[a].append(b)
        adj[b].append(a)

    y_lo, y_hi = y_range
    seeds: dict[str, set[int]] = {"WingArm_L": set(), "WingArm_R": set()}
    for idx, (group, weight) in initial_wing_weights.items():
        if group in seeds and weight > 0.05:
            x, y, z = coords[idx]
            if (
                ((group == "WingArm_L" and x < -0.25) or (group == "WingArm_R" and x > 0.25))
                and z < z_max_shoulder + 0.05
                and y_lo <= y <= y_hi
            ):
                seeds[group].add(idx)

    result: dict[int, dict[str, float]] = {}
    for group, seed_set in seeds.items():
        side = -1.0 if group == "WingArm_L" else 1.0
        reached = set(seed_set)
        queue = list(seed_set)
        while queue:
            u = queue.pop()
            for nb in adj[u]:
                if nb in reached:
                    continue
                x, y, z = coords[nb]
                ax = x * side
                if not (y_lo <= y <= y_hi):
                    continue
                # Lower hanging wing tips can tuck slightly inward to |x| > x_min_tip;
                # upper shoulder boundary stops cleanly at |x| > x_min_shoulder.
                in_tip = z < z_max_tip and ax > x_min_tip
                in_shoulder = z_max_tip <= z < z_max_shoulder and ax > x_min_shoulder
                if in_tip or in_shoulder:
                    reached.add(nb)
                    queue.append(nb)

        for idx in reached:
            x, _, z = coords[idx]
            ax = x * side
            if z < z_max_tip or ax >= 0.40:
                result[idx] = {group: 1.0}
            else:
                # Smooth hinge only at the upper-inner shoulder seam.
                t = (ax - x_min_shoulder) / max(0.40 - x_min_shoulder, 1e-6)
                w_wing = min(max(0.35 + 0.65 * t, 0.35), 1.0)
                if w_wing >= 0.98:
                    result[idx] = {group: 1.0}
                else:
                    result[idx] = {group: round(w_wing, 4), "Torso": round(1.0 - w_wing, 4)}
    return result


def is_sprig_stray_hip_badge(
    bbox_min: tuple[float, float, float],
    bbox_max: tuple[float, float, float],
    vert_count: int,
) -> bool:
    """Detect the small hip-belt piece on Sprig's back-right hip mis-assigned to WingArm_R."""
    return (
        vert_count <= 120
        and 0.25 <= bbox_min[0] <= 0.32
        and 0.30 <= bbox_max[0] <= 0.37
        and 0.02 <= bbox_min[1] <= 0.08
        and 0.38 <= bbox_min[2] <= 0.44
        and bbox_max[2] <= 0.50
    )


def classify_sprig_leg_vertex(x: float, z: float) -> dict[str, float]:
    """Split Sprig's welded shorts/legs mesh symmetrically into Leg_L, Leg_R, and Torso."""
    if z >= 0.37:
        return {"Torso": 1.0}
    if x < -0.015:
        if z > 0.32:
            t = (0.37 - z) / 0.05
            return {"Leg_L": round(t, 4), "Torso": round(1.0 - t, 4)}
        return {"Leg_L": 1.0}
    if x > 0.015:
        if z > 0.32:
            t = (0.37 - z) / 0.05
            return {"Leg_R": round(t, 4), "Torso": round(1.0 - t, 4)}
        return {"Leg_R": 1.0}
    return {"Torso": 1.0}


def parse_glb_json(path: Path) -> dict:
    """Read the JSON chunk of a binary glTF (.glb) file."""
    data = path.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise ValueError(f"Not a valid GLB file: {path}")
    json_len = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20 : 20 + json_len])


def audit_glb_file(path: Path, max_kb: float | None = None) -> dict:
    """Run static glTF/GLB audit checks matching docs/BLENDER.md."""
    gltf = parse_glb_json(path)
    size_kb = path.stat().st_size / 1024.0
    issues: list[str] = []

    # Scale check on all nodes
    for node in gltf.get("nodes", []):
        scale = node.get("scale")
        if scale and any(abs(s - 1.0) > 1e-3 for s in scale):
            issues.append(f"unapplied scale on node {node.get('name')}: {scale}")

    # Duplicate .001 name check across meshes, materials, nodes
    for section in ("nodes", "meshes", "materials"):
        for item in gltf.get(section, []):
            name = item.get("name", "")
            if len(name) >= 4 and name[-4] == "." and name[-3:].isdigit():
                issues.append(f"duplicate suffix in {section}: {name}")

    # UV and vertex count check
    accessors = gltf.get("accessors", [])
    total_verts = 0
    has_uv = True
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "TEXCOORD_0" not in attrs:
                has_uv = False
                issues.append(f"missing TEXCOORD_0 on mesh {mesh.get('name')}")
            if "POSITION" in attrs:
                total_verts += accessors[attrs["POSITION"]]["count"]

    if max_kb is not None and size_kb > max_kb:
        issues.append(f"size {size_kb:.1f} KB exceeds budget {max_kb:.1f} KB")

    return {
        "file": path.name,
        "size_kb": round(size_kb, 1),
        "verts": total_verts,
        "has_uv": has_uv,
        "animations": len(gltf.get("animations", [])),
        "images": len(gltf.get("images", [])),
        "issues": issues,
        "ok": len(issues) == 0,
    }
