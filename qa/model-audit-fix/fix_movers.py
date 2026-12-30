"""Headless Blender fixer for nyx.glb, sprig.glb, and nova.glb.

Run via:
  /Applications/Blender.app/Contents/MacOS/blender --background --factory-startup \
    --python qa/model-audit-fix/fix_movers.py --python-exit-code 1 -- \
    --models nyx sprig nova --out-dir qa/model-audit-fix/out --sheets-dir qa/model-audit-fix/sheets
"""

from __future__ import annotations

import argparse
import math
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

import bmesh
import bpy
from mathutils import Quaternion, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from weights import (
    audit_glb_file,
    box_project_uv,
    classify_sprig_leg_vertex,
    expand_nyx_wing_vertices,
    is_sprig_stray_hip_badge,
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Fix nyx/sprig audit failures and shrink nova.glb.")
    parser.add_argument("--src-dir", default="client/public/models/movers")
    parser.add_argument("--out-dir", default="qa/model-audit-fix/out")
    parser.add_argument("--sheets-dir", default="qa/model-audit-fix/sheets")
    parser.add_argument("--models", nargs="+", default=["nyx", "sprig", "nova"])
    parser.add_argument("--no-render", action="store_true")
    return parser.parse_args(argv)


def load_glb(path: Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    for obj in list(bpy.data.objects):
        if obj.name.startswith("Icosphere"):
            bpy.data.objects.remove(obj, do_unlink=True)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = max(
        (o for o in bpy.data.objects if o.type == "MESH"),
        key=lambda o: len(o.data.polygons),
    )
    return arm, mesh


def clear_pose(arm) -> None:
    """Reset armature pose bones to rest so exports never bake a tilted frame."""
    if arm.animation_data:
        arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


def weld_and_add_uvs(mesh, dist: float = 1e-4) -> tuple[int, int]:
    """Weld split triangle vertices while preserving CORNER color attributes, then add box UVs."""
    before = len(mesh.data.vertices)
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=dist)
        bm.normal_update()

        uv_layer = bm.loops.layers.uv.verify()
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        bmin = (min(xs), min(ys), min(zs))
        bmax = (max(xs), max(ys), max(zs))

        for face in bm.faces:
            n = (face.normal.x, face.normal.y, face.normal.z)
            for loop in face.loops:
                co = (loop.vert.co.x, loop.vert.co.y, loop.vert.co.z)
                loop[uv_layer].uv = box_project_uv(co, n, bmin, bmax)

        bm.to_mesh(mesh.data)
    finally:
        bm.free()

    # Keep smooth shading matching runtime imported-mover.js expectations
    mesh.data.polygons.foreach_set("use_smooth", [True] * len(mesh.data.polygons))
    mesh.data.update()
    return before, len(mesh.data.vertices)


def set_vertex_weights(mesh, vertex_weights: dict[int, dict[str, float]]) -> None:
    """Replace vertex group memberships for the specified vertex indices."""
    vgroups = {g.name: g for g in mesh.vertex_groups}
    all_groups = list(mesh.vertex_groups)
    all_ids = list(vertex_weights.keys())
    for g in all_groups:
        g.remove(all_ids)
    by_group: dict[str, list[tuple[int, float]]] = defaultdict(list)
    for vid, mapping in vertex_weights.items():
        for gname, weight in mapping.items():
            if weight > 0.0:
                by_group[gname].append((vid, weight))
    for gname, pairs in by_group.items():
        vg = vgroups[gname]
        for vid, weight in pairs:
            vg.add([vid], weight, "REPLACE")


def fix_nyx(src: Path, dst: Path) -> None:
    arm, mesh = load_glb(src)
    clear_pose(arm)
    before, after = weld_and_add_uvs(mesh)
    me = mesh.data
    vg_names = [g.name for g in mesh.vertex_groups]

    coords = [(v.co.x, v.co.y, v.co.z) for v in me.vertices]
    edges = [(e.vertices[0], e.vertices[1]) for e in me.edges]
    initial_wings: dict[int, tuple[str, float]] = {}
    for v in me.vertices:
        best_wing = None
        best_w = 0.0
        for g in v.groups:
            gn = vg_names[g.group]
            if gn in ("WingArm_L", "WingArm_R") and g.weight > best_w:
                best_wing = gn
                best_w = g.weight
        if best_wing is not None:
            initial_wings[v.index] = (best_wing, best_w)

    wing_updates = expand_nyx_wing_vertices(coords, edges, initial_wings)
    set_vertex_weights(mesh, wing_updates)

    # Ensure feet sit >= 0 on Z
    min_z = min(v.co.z for v in me.vertices)
    if min_z < 0.0:
        for v in me.vertices:
            v.co.z -= min_z
        me.update()

    # Keep all 15 actions in NLA/export, rest pose clean
    print(f"[nyx] welded verts {before} -> {after}, repaired {len(wing_updates)} wing verts, uvs={len(me.uv_layers)}")
    export_glb(dst)


def fix_sprig(src: Path, dst: Path) -> None:
    arm, mesh = load_glb(src)
    clear_pose(arm)
    before, after = weld_and_add_uvs(mesh)
    me = mesh.data
    vg_names = [g.name for g in mesh.vertex_groups]

    # Build connected components on the welded mesh
    adj: dict[int, list[int]] = defaultdict(list)
    for e in me.edges:
        a, b = e.vertices[0], e.vertices[1]
        adj[a].append(b)
        adj[b].append(a)

    seen: set[int] = set()
    updates: dict[int, dict[str, float]] = {}
    reassigned_badge = 0
    reassigned_legs = 0

    for v in me.vertices:
        if v.index in seen:
            continue
        stack = [v.index]
        seen.add(v.index)
        comp: list[int] = []
        while stack:
            u = stack.pop()
            comp.append(u)
            for nb in adj[u]:
                if nb not in seen:
                    seen.add(nb)
                    stack.append(nb)

        xs = [me.vertices[i].co.x for i in comp]
        ys = [me.vertices[i].co.y for i in comp]
        zs = [me.vertices[i].co.z for i in comp]
        bmin = (min(xs), min(ys), min(zs))
        bmax = (max(xs), max(ys), max(zs))

        # Dominant group on this component
        gscores: dict[str, float] = defaultdict(float)
        for i in comp:
            for g in me.vertices[i].groups:
                gscores[vg_names[g.group]] += g.weight
        dom = max(gscores, key=gscores.get) if gscores else "Torso"

        if dom == "WingArm_R" and is_sprig_stray_hip_badge(bmin, bmax, len(comp)):
            for i in comp:
                updates[i] = {"Torso": 1.0}
            reassigned_badge += len(comp)
        elif dom in ("Leg_L", "Leg_R") and bmin[0] < -0.15 and bmax[0] > 0.15:
            # Welded shorts/both-legs component: split symmetrically across X=0
            for i in comp:
                co = me.vertices[i].co
                updates[i] = classify_sprig_leg_vertex(co.x, co.z)
            reassigned_legs += len(comp)

    if updates:
        set_vertex_weights(mesh, updates)

    # Ensure feet sit cleanly at Z >= 0
    min_z = min(v.co.z for v in me.vertices)
    if min_z < 0.0:
        for v in me.vertices:
            v.co.z -= min_z
        me.update()

    print(
        f"[sprig] welded verts {before} -> {after}, fixed hip badge ({reassigned_badge} verts), "
        f"split legs ({reassigned_legs} verts), uvs={len(me.uv_layers)}"
    )
    export_glb(dst)


def shrink_nova(src: Path, dst: Path) -> None:
    arm, _mesh = load_glb(src)
    clear_pose(arm)

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        replacements: dict[bpy.types.Image, bpy.types.Image] = {}
        for img in list(bpy.data.images):
            w, h = img.size[0], img.size[1]
            if img.name.startswith("ORM") and (w > 64 or h > 64):
                # Match cosmo.glb & rivet.glb: 64x64 JPEG ORM (roughness/metalness nulled at runtime)
                img.scale(64, 64)
                out_path = tmp / "orm_64.jpg"
                scene = bpy.context.scene
                prev_fmt = scene.render.image_settings.file_format
                prev_q = scene.render.image_settings.quality
                scene.render.image_settings.file_format = "JPEG"
                scene.render.image_settings.quality = 80
                img.save_render(str(out_path))
                scene.render.image_settings.file_format = prev_fmt
                scene.render.image_settings.quality = prev_q
                new_img = bpy.data.images.load(str(out_path))
                new_img.name = img.name + "_opt"
                new_img.colorspace_settings.name = img.colorspace_settings.name
                new_img.pack()
                replacements[img] = new_img
                print(f"[nova] downsized {img.name}: {w}x{h} -> 64x64 JPEG ({out_path.stat().st_size} B)")
            elif img.name.startswith("Color") and w >= 2048:
                # Re-encode oversized 1.25 MB JPEG at quality 80 (matching cosmo/rivet ~450-550 KB)
                out_path = tmp / "color_q80.jpg"
                scene = bpy.context.scene
                prev_fmt = scene.render.image_settings.file_format
                prev_q = scene.render.image_settings.quality
                scene.render.image_settings.file_format = "JPEG"
                scene.render.image_settings.quality = 80
                img.save_render(str(out_path))
                scene.render.image_settings.file_format = prev_fmt
                scene.render.image_settings.quality = prev_q
                new_img = bpy.data.images.load(str(out_path))
                new_img.name = img.name + "_opt"
                new_img.colorspace_settings.name = img.colorspace_settings.name
                new_img.pack()
                replacements[img] = new_img
                print(f"[nova] re-encoded {img.name} at JPEG q80 ({out_path.stat().st_size / 1024:.1f} KB)")

        for mat in bpy.data.materials:
            if not mat.node_tree:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image in replacements:
                    node.image = replacements[node.image]
        for old_img, new_img in replacements.items():
            orig_name = old_img.name
            bpy.data.images.remove(old_img)
            new_img.name = orig_name

    export_glb(dst, jpeg_quality=80)


def export_glb(dst: Path, jpeg_quality: int = 85) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    # Strip any Blender .001 suffixes before export
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials):
        for item in coll:
            if len(item.name) >= 4 and item.name[-4] == "." and item.name[-3:].isdigit():
                base = item.name[:-4]
                if base not in coll:
                    item.name = base

    bpy.ops.export_scene.gltf(
        filepath=str(dst),
        export_format="GLB",
        export_yup=True,
        export_apply=False,  # Preserve armature & animations; scales are already (1,1,1)
        export_animations=True,
        export_image_format="AUTO",
        export_jpeg_quality=jpeg_quality,
    )


def render_pose_sheet(glb_path: Path, sheet_path: Path, label: str) -> None:
    """Render a 4x2 contact sheet matching qa/rebuild-arms/sheets/ for visual QA."""
    arm, mesh = load_glb(glb_path)
    clear_pose(arm)

    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 16
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 2
    s.render.resolution_x = 400
    s.render.resolution_y = 400
    s.render.film_transparent = False
    s.view_settings.view_transform = "Standard"
    s.world = bpy.data.worlds.new("qa_world")
    bg = s.world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.45, 0.42, 0.38, 1.0)
    bg.inputs[1].default_value = 0.9

    sun = bpy.data.objects.new("qa_sun", bpy.data.lights.new("qa_sun", "SUN"))
    sun.data.energy = 2.5
    sun.rotation_euler = (math.radians(50), 0.0, math.radians(-30))
    s.collection.objects.link(sun)

    # Measure model height so camera frames any height cleanly
    zs = [v.co.z for v in mesh.data.vertices]
    h = max(zs) - min(zs)
    mid_z = (max(zs) + min(zs)) * 0.5

    cam = bpy.data.objects.new("qa_cam", bpy.data.cameras.new("qa_cam"))
    s.collection.objects.link(cam)
    s.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(h * 1.12, 1.55)

    def aim(deg: float) -> None:
        a = math.radians(deg)
        target = Vector((0.0, 0.0, mid_z))
        cam.location = target + Vector((math.sin(a) * 4.0, -math.cos(a) * 4.0, 0.45))
        cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()

    bones = {
        b.name.replace("Wing", "").replace("_", ""): b.name
        for b in arm.data.bones
        if "Arm" in b.name or "Leg" in b.name
    }

    poses = [
        ("rest-0", 0, (0.0, 0.0, 0.0)),
        ("rest-35", 35, (0.0, 0.0, 0.0)),
        ("rest-180", 180, (0.0, 0.0, 0.0)),
        ("walk", 20, (0.7, 0.0, 0.55)),
        ("carry", 20, (-1.4, 0.1, 0.0)),
        ("lift", 20, (-2.2, 0.1, 0.0)),
        ("wave", 20, (-2.5, 0.45, 0.0)),
        ("stretch", 20, (-3.0, 0.35, 0.0)),
    ]

    def apply_pose(arm_x: float, arm_z: float, leg_x: float) -> None:
        clear_pose(arm)
        for side, key in ((-1, "ArmL"), (1, "ArmR")):
            if key not in bones:
                continue
            pb = arm.pose.bones[bones[key]]
            rest = pb.bone.matrix_local.to_quaternion()
            world = Quaternion((0, 1, 0), -side * arm_z) @ Quaternion((1, 0, 0), arm_x)
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = rest.inverted() @ world @ rest
        for side, key in ((-1, "LegL"), (1, "LegR")):
            if key not in bones:
                continue
            pb = arm.pose.bones[bones[key]]
            rest = pb.bone.matrix_local.to_quaternion()
            world = Quaternion((1, 0, 0), side * leg_x)
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = rest.inverted() @ world @ rest
        bpy.context.view_layer.update()

    sheet_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        shots: list[Path] = []
        for pname, deg, (ax, az, lx) in poses:
            apply_pose(ax, az, lx)
            aim(deg)
            p = Path(tmpdir) / f"{pname}.png"
            s.render.filepath = str(p)
            bpy.ops.render.render(write_still=True)
            shots.append(p)

        # Stitch 4x2 contact sheet using Blender's built-in image API (no Pillow needed)
        tile_w, tile_h = 400, 400
        out_w, out_h = tile_w * 4, tile_h * 2
        sheet = bpy.data.images.new(f"sheet_{label}", width=out_w, height=out_h, alpha=False)
        pixels = [0.0] * (out_w * out_h * 4)
        for idx, shot in enumerate(shots):
            im = bpy.data.images.load(str(shot))
            src_px = list(im.pixels[:])
            col = idx % 4
            row = 1 - (idx // 4)  # Blender image row 0 is bottom
            for y in range(tile_h):
                dst_off = ((row * tile_h + y) * out_w + col * tile_w) * 4
                src_off = (y * tile_w) * 4
                pixels[dst_off : dst_off + tile_w * 4] = src_px[src_off : src_off + tile_w * 4]
            bpy.data.images.remove(im)
        sheet.pixels.foreach_set(pixels)
        sheet.filepath_raw = str(sheet_path)
        sheet.file_format = "PNG"
        sheet.save()
        bpy.data.images.remove(sheet)
    print(f"[{label}] rendered pose sheet -> {sheet_path}")


def main() -> int:
    args = parse_args()
    src_dir = Path(args.src_dir)
    out_dir = Path(args.out_dir)
    sheets_dir = Path(args.sheets_dir)

    fixers = {
        "nyx": (fix_nyx, 1600.0),
        "sprig": (fix_sprig, 900.0),
        "nova": (shrink_nova, 3800.0),
    }

    failures = 0
    for name in args.models:
        if name not in fixers:
            print(f"Unknown model: {name}", file=sys.stderr)
            return 1
        fn, budget_kb = fixers[name]
        src = src_dir / f"{name}.glb"
        dst = out_dir / f"{name}.glb"
        before_kb = src.stat().st_size / 1024.0
        fn(src, dst)
        report = audit_glb_file(dst, max_kb=budget_kb)
        print(
            f"[audit:{name}] {before_kb:.1f} KB -> {report['size_kb']:.1f} KB "
            f"(verts={report['verts']}, uv={report['has_uv']}, anims={report['animations']}, ok={report['ok']})"
        )
        if not report["ok"]:
            print(f"  FAIL: {report['issues']}", file=sys.stderr)
            failures += 1
        if not args.no_render:
            render_pose_sheet(dst, sheets_dir / f"{name}.png", name)

    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
