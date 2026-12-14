# Blender scripts in Just Move It

Full reference: `~/Developer/design/BLENDER-SCRIPTING.md` (Blender 5.2 LTS baseline). Load only the section you need.

Scripts live in `qa/` (`mover-fix/`, `rebuild-arms/`, `nova-arms/`). Rules for them:

- Run headless only: `blender model.blend --background --factory-startup --python script.py --python-exit-code 1 -- <args>`. The `.blend` comes before `--python`; script args go after `--`.
- Parse args from `sys.argv[sys.argv.index("--") + 1:]` with `argparse`; `sys.exit(1)` on failed checks.
- Edit through `bpy.data` / `bmesh`, not `bpy.ops` in loops. Wrap needed operators in `bpy.context.temp_override(...)`. Free every `bmesh.new()` in `try/finally`.
- Keep math (bone lengths, arm fixes) in plain Python functions so it can be tested with plain `pytest`.
- Export for three.js as GLB: `bpy.ops.export_scene.gltf(export_format="GLB", export_yup=True, export_apply=True)`. Before export: apply scale, check UVs, no `.001` names.
- Never overwrite a source `.blend`; write to a new file and compare.
- Don't cache `bpy.data` objects across file loads; store names and re-fetch.
