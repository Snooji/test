# Rebuild torn mover arms (or just pose a mover). Run through run.sh.
import math
import os

import bmesh
import bpy
from mathutils import Quaternion, Vector

NAME=os.environ['MOVER']
# shoulder, band, upper, forearm, cuff, glove, flank, hip. Movers not listed here are only posed, never changed.
CFG={'nova':  'd8d2c8 e07a26 1f2a44 d8d2c8 e07a26 15161c 1f2a44 e07a26',
     'glorp': 'eda21d e9ddc4 eda21d e9ddc4 5f2a7d 6e3390 eda21d 5a3a28',
     'zibble':'34284d 8a3d9e 34284d e3cb98 8a3d9e 1f8f8a 34284d 34284d'}
rebuild=NAME in CFG
kept=f'qa/mover-fix/backup/{NAME}.glb'
SRC=kept if os.path.exists(kept) else f'client/public/models/movers/{NAME}.glb'   # originals, so reruns never stack
OUT=f'qa/rebuild-arms/out/{NAME}.glb'; SHOTS=f'qa/rebuild-arms/shots/{NAME}'
os.makedirs('qa/rebuild-arms/out', exist_ok=True)
os.makedirs(SHOTS, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
arm=next(o for o in bpy.data.objects if o.type=='ARMATURE')
mesh=max((o for o in bpy.data.objects if o.type=='MESH' and not o.name.startswith('Ico')), key=lambda o:len(o.data.polygons))
for o in list(bpy.data.objects):
    if o.name.startswith('Icosphere'): bpy.data.objects.remove(o)
names=[g.name for g in mesh.vertex_groups]
bones={b.name.replace('Wing','').replace('_',''):b.name for b in arm.data.bones if 'Arm' in b.name}
def group(v):
    g=max(v.groups,key=lambda g:g.weight,default=None); return names[g.group] if g else '-'
grp=[group(v) for v in mesh.data.vertices]

if rebuild:
    bm=bmesh.new(); bm.from_mesh(mesh.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    dead=[]
    cut=[i for i,m in enumerate(mesh.data.materials) if m.name.endswith('_cut')]
    for f in bm.faces:
        g=[grp[v.index] for v in f.verts]; c=f.calc_center_median()
        if any(x.startswith('Arm') for x in g): dead.append(f); continue
        # scraps of the old arms left on the body: torso faces out past the flanks, between hip and shoulder
        if all(x=='Torso' for x in g) and abs(c.x)>0.285 and 0.36<c.z<0.90: dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    # islands too small to be a real part
    seen=set(); junk=[]
    for f in bm.faces:
        if f in seen: continue
        isl=[f]; seen.add(f); stack=[f]
        while stack:
            for e in stack.pop().edges:
                for n in e.link_faces:
                    if n not in seen: seen.add(n); stack.append(n); isl.append(n)
        cs=[x.calc_center_median() for x in isl]
        if len(isl)<60 and all(abs(c.x)>0.2 and 0.36<c.z<0.9 for c in cs): junk+=isl
    bmesh.ops.delete(bm, geom=junk, context='FACES')
    print('REMOVED', len(dead), 'arm/scrap faces and', len(junk), 'crumbs')
    bm.to_mesh(mesh.data); bm.free()

def mat(name,hexv,rough=0.6):
    m=bpy.data.materials.new(name); m.use_nodes=True
    b=m.node_tree.nodes['Principled BSDF']
    lin=lambda c: c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4
    b.inputs['Base Color'].default_value=(*[lin(int(hexv[i:i+2],16)/255) for i in (0,2,4)],1); b.inputs['Roughness'].default_value=rough
    return m
C=[mat(f'{NAME}Arm_{i}',h) for i,h in enumerate(CFG[NAME].split())] if rebuild else []

def block(name, bone, size, pos, rot, m, bevel=0.022):
    b=bmesh.new(); bmesh.ops.create_cube(b, size=1)
    for v in b.verts: v.co.x*=size[0]; v.co.y*=size[1]; v.co.z*=size[2]
    bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=2, profile=0.6, affect='EDGES')
    me=bpy.data.meshes.new(name); b.to_mesh(me); b.free(); me.materials.append(m)
    o=bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.rotation_mode='QUATERNION'; o.rotation_quaternion=rot; o.location=pos
    bpy.context.view_layer.update()
    me.transform(o.matrix_world); o.matrix_world.identity()
    g=o.vertex_groups.new(name=bone); g.add(range(len(me.vertices)),1,'REPLACE')
    return o

if rebuild:
    SH,BAND,UP,FORE,CUFF,GLOVE,FLANK,HIP=C
    parts=[]
    for side,key in ((-1,'ArmL'),(1,'ArmR')):
        bone=bones[key]; head=arm.matrix_world@arm.data.bones[bone].head_local
        px=abs(head.x)-0.046; k=(head.z-0.40)/0.364          # k: arm length compared with Nova's
        pivot=Vector((side*px,head.y,head.z))
        d=Vector((side*0.22,-0.03,-0.975)).normalized(); rot=Vector((0,0,-1)).rotation_difference(d)
        at=lambda t,dx=0,pivot=pivot,d=d,k=k,side=side: pivot+d*t*k+Vector((side*dx,0,0))
        z=lambda v,k=k: (v[0],v[1],v[2]*k)
        parts+=[block('shoulder'+key,bone,z((0.15,0.17,0.14)),at(0.01,0.015),rot,SH,0.035),
                block('band'+key,bone,(0.12,0.135,0.035),at(0.09,0.01),rot,BAND,0.01),
                block('upper'+key,bone,z((0.10,0.115,0.11)),at(0.14),rot,UP),
                block('fore'+key,bone,z((0.13,0.145,0.10)),at(0.23),rot,FORE),
                block('cuff'+key,bone,(0.15,0.165,0.05),at(0.295),rot,CUFF,0.014),
                block('glove'+key,bone,z((0.14,0.16,0.12)),at(0.375),rot,GLOVE,0.038),
                block('thumb'+key,bone,(0.055,0.06,0.075),at(0.355,-0.05)+Vector((0,-0.075,0)),rot,GLOVE,0.018)]
        q=Quaternion()                                        # solid flanks where the old arms were torn out
        parts+=[block('flank'+key,'Torso',(0.11,0.27,0.40*k),Vector((side*(px-0.12),head.y-0.008,head.z-0.165*k)),q,FLANK,0.035),
                block('hip'+key,'Torso',(0.115,0.275,0.055),Vector((side*(px-0.118),head.y-0.008,head.z-0.295*k)),q,HIP,0.012)]
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts+[mesh]: o.select_set(True)
    bpy.context.view_layer.objects.active=mesh
    bpy.ops.object.join()
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB')

if NAME=='sprig':     # second method: every separate piece follows exactly one bone, so nothing can stretch
    me=mesh.data; up=list(range(len(me.vertices)))
    def root(i):
        while up[i]!=i: up[i]=up[up[i]]; i=up[i]
        return i
    at={}
    for v in me.vertices:
        key=tuple(round(c,4) for c in v.co)
        if key in at: up[root(v.index)]=root(at[key])
        else: at[key]=v.index
    for e in me.edges: up[root(e.vertices[0])]=root(e.vertices[1])
    parts={}
    for v in me.vertices: parts.setdefault(root(v.index),[]).append(v.index)
    moved={}
    for ids in parts.values():
        score={}
        for i in ids:
            for g in me.vertices[i].groups: score[g.group]=score.get(g.group,0)+g.weight
        win=max(score,key=score.get)
        for g in mesh.vertex_groups: g.remove(ids)
        mesh.vertex_groups[win].add(ids,1,'REPLACE')
        moved[mesh.vertex_groups[win].name]=moved.get(mesh.vertex_groups[win].name,0)+len(ids)
    print('RIGID', len(parts), 'pieces', {k:v for k,v in moved.items() if 'rm' in k})
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB')

# ---- close-up renders
s=bpy.context.scene; s.render.engine='BLENDER_EEVEE'; s.render.resolution_x=s.render.resolution_y=800; s.render.film_transparent=False
s.view_settings.view_transform='Standard'
s.world=bpy.data.worlds.new('w'); s.world.use_nodes=True
bg=s.world.node_tree.nodes['Background']; bg.inputs[0].default_value=(0.45,0.42,0.38,1); bg.inputs[1].default_value=0.9
sun=bpy.data.objects.new('sun',bpy.data.lights.new('sun','SUN')); sun.data.energy=2.5; sun.rotation_euler=(math.radians(50),0,math.radians(-30)); s.collection.objects.link(sun)
cam=bpy.data.objects.new('cam',bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera=cam
cam.data.type='ORTHO'; cam.data.ortho_scale=1.55
def view(deg):
    a=math.radians(deg); target=Vector((0,0,0.75))
    cam.location=target+Vector((math.sin(a)*4,-math.cos(a)*4,0.5)); cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
# world-axis swings matching the game: x = forward/back, z = out to the side (game y is Blender z)
POSES={'rest':(0,0),'walk':(0.7,0),'carry':(-1.4,0.1),'lift':(-2.2,0.1),'wave':(-2.5,0.45),'stretch':(-3.0,0.35)}
def pose(x,z):
    for side,key in ((-1,'ArmL'),(1,'ArmR')):
        pb=arm.pose.bones[bones[key]]; rest=pb.bone.matrix_local.to_quaternion()
        world=Quaternion((0,1,0),-side*z)@Quaternion((1,0,0),x)
        pb.rotation_mode='QUATERNION'; pb.rotation_quaternion=rest.inverted()@world@rest
if arm.animation_data: arm.animation_data_clear()
for name,(x,z) in POSES.items():
    pose(x,z)
    for ang in ((0,35,180) if name=='rest' else (20,)):
        view(ang); s.render.filepath=os.path.abspath(f'{SHOTS}/{name}-{ang}.png'); bpy.ops.render.render(write_still=True)
