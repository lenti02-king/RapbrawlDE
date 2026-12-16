"""A rigged FBX (e.g. a Tripo export with a Mixamo-named skeleton) + its base-colour image -> game GLB (S19, 18 Karat).

  .cache/py311/bin/python tools/meshy/fbx2glb.py in.fbx base_color.jpg out.glb [--tex 2048] [--quality 92] [--preview dir]

The FBX's own skeleton and skin weights are kept (GlbRig retargets onto any Mixamo-named humanoid); the material gets the
image as base colour (Tripo's FBX references it as an external .fbm file that the upload does not carry), no metal, a
skin-like roughness. The figure is set on the floor (lowest vertex at z=0) and faces -Y in Blender (+Z in glTF).
--preview renders an orthographic front + side view for a first check.
"""
from __future__ import annotations

import argparse
import math
import os
import sys

import bpy
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('fbx')
ap.add_argument('image')
ap.add_argument('out')
ap.add_argument('--tex', type=int, default=2048)
ap.add_argument('--quality', type=int, default=92)
ap.add_argument('--roughness', type=float, default=0.7)
ap.add_argument('--preview', default='')
ap.add_argument('--metal-auto', action='store_true', help='metal/roughness map from the base colour: gold (hue 28-56, bright) and '
                'silver (grey, bright) texels become polished metal - chains, watch, a gold mask')
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=os.path.abspath(a.fbx), automatic_bone_orientation=False)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
print('armature', arm.name, len(arm.data.bones), 'bones; meshes', [(m.name, len(m.data.polygons)) for m in meshes], flush=True)

# texture: power-of-two copy next to the output's work dir
work = os.path.join(os.path.dirname(os.path.abspath(a.out)), '.fbx2glb')
os.makedirs(work, exist_ok=True)
tex_path = os.path.join(work, os.path.splitext(os.path.basename(a.out))[0] + '_base.jpg')
im = Image.open(a.image).convert('RGB')
if im.size != (a.tex, a.tex):
    im = im.resize((a.tex, a.tex), Image.LANCZOS)
im.save(tex_path, quality=a.quality)
img = bpy.data.images.load(tex_path)
img.colorspace_settings.name = 'sRGB'

mat = bpy.data.materials.new('fighter')
mat.use_backface_culling = True
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']
tn = nt.nodes.new('ShaderNodeTexImage')
tn.image = img
nt.links.new(tn.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = a.roughness
if a.metal_auto:
    import numpy as _np

    c = _np.asarray(im).astype(float) / 255
    mx, mn = c.max(2), c.min(2)
    sat = (mx - mn) / _np.maximum(mx, 1e-6)
    d = _np.maximum(mx - mn, 1e-6)
    r_, g_, b_ = c[..., 0], c[..., 1], c[..., 2]
    hue = _np.where(mx == r_, ((g_ - b_) / d) % 6, _np.where(mx == g_, (b_ - r_) / d + 2, (r_ - g_) / d + 4)) * 60
    metal = ((hue > 28) & (hue < 56) & (mx > 0.62) & (sat > 0.28)) | ((sat < 0.12) & (mx > 0.75))
    from PIL import ImageFilter as _F

    mimg = Image.fromarray((metal * 255).astype(_np.uint8)).filter(_F.MaxFilter(3)).filter(_F.GaussianBlur(1.0))
    mm = _np.asarray(mimg).astype(float) / 255
    mr = _np.zeros(c.shape, _np.uint8)
    mr[..., 0] = 255
    mr[..., 1] = (255 * (a.roughness * (1 - mm) + 0.28 * mm)).astype(_np.uint8)
    mr[..., 2] = (255 * mm).astype(_np.uint8)
    mr_path = tex_path.replace('_base.jpg', '_mr.png')
    Image.fromarray(mr).save(mr_path)
    mimg_ = bpy.data.images.load(mr_path)
    mimg_.colorspace_settings.name = 'Non-Color'
    tm = nt.nodes.new('ShaderNodeTexImage')
    tm.image = mimg_
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tm.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    print('metal texels', round(float(metal.mean()) * 100, 1), '%', flush=True)
for m in meshes:
    m.data.materials.clear()
    m.data.materials.append(mat)

# world-space bounds of the skinned meshes (rest pose): on the floor, centred in x/y
import numpy as np  # noqa: E402

dg = bpy.context.evaluated_depsgraph_get()
pts = []
for m in meshes:
    me = m.evaluated_get(dg).to_mesh()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    M = np.array(m.matrix_world)
    pts.append(co @ M[:3, :3].T + M[:3, 3])
    m.evaluated_get(dg).to_mesh_clear()
P = np.concatenate(pts)
lo, hi = P.min(0), P.max(0)
print('bounds before', lo.round(3), hi.round(3), 'height', round(float(hi[2] - lo[2]), 3), flush=True)
arm.location = (arm.location[0] - (lo[0] + hi[0]) / 2, arm.location[1] - (lo[1] + hi[1]) / 2, arm.location[2] - lo[2])
bpy.context.view_layer.update()

# which way does the face look? the nose is the front-most point near the top of the head (Blender: front = -Y)
top = P[P[:, 2] > hi[2] - 0.12 * (hi[2] - lo[2])]
front_y = float(top[:, 1].min() - (lo[1] + hi[1]) / 2)
back_y = float(top[:, 1].max() - (lo[1] + hi[1]) / 2)
print('head extent y: front', round(front_y, 3), 'back', round(back_y, 3), flush=True)

# GlbRig: fit to the fighter's gameplay height (not the cartoon reference rig's hip height), curl the open hands into fists
arm['rb_fit'] = 'height'
arm['rb_fist'] = True
arm['rb_head_pitch'] = 0.0
bpy.ops.export_scene.gltf(filepath=os.path.abspath(a.out), export_format='GLB', export_skins=True, export_animations=False, export_extras=True,
                          export_yup=True, export_apply=False, export_image_format='JPEG', export_jpeg_quality=a.quality,
                          export_morph=False, use_selection=False)
print('wrote', a.out, round(os.path.getsize(a.out) / 1e6, 2), 'MB', flush=True)

if a.preview:
    from mathutils import Vector

    os.makedirs(a.preview, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 16
    sc.cycles.device = 'CPU'
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.75, 0.77, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    h = float(hi[2] - lo[2])
    cam.data.ortho_scale = h * 1.08
    sc.render.resolution_x, sc.render.resolution_y = 700, 900
    for name, yaw in (('front', 0), ('side', 90), ('back', 180)):
        r = math.radians(yaw)
        cam.location = (math.sin(r) * 6, -math.cos(r) * 6, h / 2)
        cam.rotation_euler = (Vector((0, 0, h / 2)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(a.preview, f'{name}.png')
        bpy.ops.render.render(write_still=True)
    print('previews in', a.preview, flush=True)
